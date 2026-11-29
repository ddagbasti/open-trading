import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import initSqlJs, { type Database, type SqlJsStatic } from 'sql.js';
import type {
  Candle,
  DbStatus,
  DrawableToolId,
  DrawingDefaultRecord,
  DrawingPaneId,
  DrawingPoint,
  DrawingRecord,
  DrawingTemplateRecord,
  IndicatorSettingRecord,
  IndicatorType,
  MarketType,
  Timeframe,
  WatchlistData,
  WatchlistGroup,
  WatchlistItem,
} from '../../shared/types';
import {
  REQUIRED_TABLES,
  SCHEMA_SQL,
  SCHEMA_VERSION,
  SEED_APP_STATE,
  SEED_INDICATORS,
  SEED_WATCHLIST_GROUPS,
} from './schema';

const SQLITE_MAGIC_HEADER = 'SQLite format 3\0';

function resolveSqlWasmPath(): string {
  const candidates: string[] = [];
  if (typeof require === 'function' && typeof require.resolve === 'function') {
    try {
      candidates.push(require.resolve('sql.js/dist/sql-wasm.wasm'));
    } catch {
      // Ignore if running in pure ESM without CJS resolve
    }
  }
  candidates.push(path.resolve(process.cwd(), 'node_modules', 'sql.js', 'dist', 'sql-wasm.wasm'));
  candidates.push(path.resolve(__dirname, '../../node_modules/sql.js/dist/sql-wasm.wasm'));

  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }

  throw new Error('Unable to locate sql-wasm.wasm for SQLite initialization');
}

function normalizeDrawingPane(raw: unknown): DrawingPaneId {
  if (raw === 'volume' || raw === 'rsi' || raw === 'obv' || raw === 'main') {
    return raw;
  }
  return 'main';
}

function parseJson<T>(raw: unknown, fallback: T): T {
  if (typeof raw !== 'string') {
    return fallback;
  }
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export class TradingDatabase {
  private readonly dbPath: string;
  private sql: SqlJsStatic | null = null;
  private db: Database | null = null;
  private saveTimer: NodeJS.Timeout | null = null;
  private dirty = false;

  constructor(dbPath: string) {
    this.dbPath = path.resolve(dbPath);
  }

  async init(): Promise<void> {
    if (this.db) {
      return;
    }

    const dir = path.dirname(this.dbPath);
    fs.mkdirSync(dir, { recursive: true });

    const wasmPath = resolveSqlWasmPath();
    this.sql = await initSqlJs({
      locateFile: () => wasmPath,
    });

    const existed = fs.existsSync(this.dbPath);
    if (existed) {
      const fileBuffer = fs.readFileSync(this.dbPath);
      this.db = new this.sql.Database(fileBuffer);
    } else {
      this.db = new this.sql.Database();
    }

    this.applySchemaAndSeed(this.db);
    this.flushSync(!existed);
  }

  private getDatabase(): Database {
    if (!this.db) {
      throw new Error('TradingDatabase has not been initialized');
    }
    return this.db;
  }

  private applySchemaAndSeed(database: Database): void {
    database.run('PRAGMA foreign_keys = ON;');
    database.run(SCHEMA_SQL);

    const versionRow = this.queryOne<{ value: string }>(
      database,
      "SELECT value FROM schema_meta WHERE key = 'version';"
    );
    const prevVersion = versionRow ? Number(versionRow.value) : 0;
    if (Number.isFinite(prevVersion) && prevVersion > 0 && prevVersion < 2) {
      database.run('DELETE FROM candles_cache;');
      this.dirty = true;
    }

    const drawingCols = this.queryAll<{ name: string }>(
      database,
      'PRAGMA table_info(drawings);'
    );
    const colNames = new Set(drawingCols.map((c) => c.name));
    if (!colNames.has('pane')) {
      database.run("ALTER TABLE drawings ADD COLUMN pane TEXT NOT NULL DEFAULT 'main';");
      this.dirty = true;
    }
    if (!colNames.has('timeframe')) {
      database.run('ALTER TABLE drawings ADD COLUMN timeframe TEXT;');
      this.dirty = true;
    }

    database.run(
      `INSERT INTO schema_meta (key, value) VALUES ('version', ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value;`,
      [String(SCHEMA_VERSION)]
    );

    const groupCountRow = this.queryOne<{ count: number }>(
      database,
      'SELECT COUNT(*) AS count FROM watchlist_groups;'
    );
    if (!groupCountRow || groupCountRow.count === 0) {
      this.seedWatchlist(database);
      this.dirty = true;
    }

    const indicatorCountRow = this.queryOne<{ count: number }>(
      database,
      'SELECT COUNT(*) AS count FROM indicator_settings;'
    );
    if (!indicatorCountRow || indicatorCountRow.count === 0) {
      this.seedIndicators(database);
      this.dirty = true;
    }

    for (const seed of SEED_INDICATORS) {
      if (seed.indicatorType === 'ema') continue;
      const existingInd = this.queryOne<{ id: string }>(
        database,
        'SELECT id FROM indicator_settings WHERE indicator_type = ? LIMIT 1;',
        [seed.indicatorType]
      );
      if (!existingInd) {
        database.run(
          'INSERT INTO indicator_settings (id, indicator_type, config_json, visible) VALUES (?, ?, ?, ?);',
          [seed.id, seed.indicatorType, JSON.stringify(seed.config), seed.visible ? 1 : 0]
        );
        this.dirty = true;
      }
    }

    for (const [key, value] of Object.entries(SEED_APP_STATE)) {
      const existing = this.queryOne<{ key: string }>(
        database,
        'SELECT key FROM app_state WHERE key = ?;',
        [key]
      );
      if (!existing) {
        database.run('INSERT INTO app_state (key, value_json) VALUES (?, ?);', [
          key,
          JSON.stringify(value),
        ]);
        this.dirty = true;
      }
    }
  }

  private seedWatchlist(database: Database): void {
    const insertGroup = database.prepare(
      'INSERT INTO watchlist_groups (id, name, sort_order) VALUES (?, ?, ?);'
    );
    const insertItem = database.prepare(
      'INSERT INTO watchlist_items (id, group_id, symbol, display_name, market_type, sort_order) VALUES (?, ?, ?, ?, ?, ?);'
    );

    try {
      for (const group of SEED_WATCHLIST_GROUPS) {
        insertGroup.run([group.id, group.name, group.sortOrder]);
        group.items.forEach((item, index) => {
          insertItem.run([item.id, group.id, item.symbol, item.displayName, item.marketType, index]);
        });
      }
    } finally {
      insertGroup.free();
      insertItem.free();
    }
  }

  private seedIndicators(database: Database): void {
    const stmt = database.prepare(
      'INSERT INTO indicator_settings (id, indicator_type, config_json, visible) VALUES (?, ?, ?, ?);'
    );
    try {
      for (const ind of SEED_INDICATORS) {
        stmt.run([ind.id, ind.indicatorType, JSON.stringify(ind.config), ind.visible ? 1 : 0]);
      }
    } finally {
      stmt.free();
    }
  }

  private queryAll<T extends Record<string, unknown>>(
    database: Database,
    sqlText: string,
    params: (string | number | null)[] = []
  ): T[] {
    const stmt = database.prepare(sqlText);
    const rows: T[] = [];
    try {
      stmt.bind(params);
      while (stmt.step()) {
        rows.push(stmt.getAsObject() as T);
      }
    } finally {
      stmt.free();
    }
    return rows;
  }

  private queryOne<T extends Record<string, unknown>>(
    database: Database,
    sqlText: string,
    params: (string | number | null)[] = []
  ): T | null {
    const rows = this.queryAll<T>(database, sqlText, params);
    return rows.length > 0 ? rows[0] : null;
  }

  private runInTransaction(fn: (database: Database) => void): void {
    const database = this.getDatabase();
    database.run('BEGIN TRANSACTION;');
    try {
      fn(database);
      database.run('COMMIT;');
      this.markDirty();
    } catch (err) {
      try {
        database.run('ROLLBACK;');
      } catch {
        // Ignore rollback failure if transaction was already closed
      }
      throw err;
    }
  }

  private markDirty(): void {
    this.dirty = true;
    this.scheduleSave();
  }

  private scheduleSave(): void {
    if (this.saveTimer) {
      clearTimeout(this.saveTimer);
    }
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null;
      this.flushSync();
    }, 200);
  }

  flushSync(force = false): void {
    if (this.saveTimer) {
      clearTimeout(this.saveTimer);
      this.saveTimer = null;
    }
    if (!this.db || (!this.dirty && !force)) {
      return;
    }

    const exported = Buffer.from(this.db.export());
    const dir = path.dirname(this.dbPath);
    fs.mkdirSync(dir, { recursive: true });

    const tmpPath = `${this.dbPath}.${process.pid}.tmp`;
    fs.writeFileSync(tmpPath, exported);

    try {
      fs.renameSync(tmpPath, this.dbPath);
    } catch {
      fs.copyFileSync(tmpPath, this.dbPath);
      if (fs.existsSync(tmpPath)) {
        fs.unlinkSync(tmpPath);
      }
    }

    this.dirty = false;
  }

  close(): void {
    if (!this.db) {
      return;
    }
    this.flushSync();
    this.db.close();
    this.db = null;
  }

  getStatus(): DbStatus {
    this.flushSync();
    const sizeBytes = fs.existsSync(this.dbPath) ? fs.statSync(this.dbPath).size : 0;
    return {
      dbPath: this.dbPath,
      sizeBytes,
    };
  }

  exportToFile(destPath: string): void {
    this.flushSync(true);
    const resolvedDest = path.resolve(destPath);
    fs.mkdirSync(path.dirname(resolvedDest), { recursive: true });
    fs.copyFileSync(this.dbPath, resolvedDest);
  }

  importFromFile(srcPath: string): void {
    if (!this.sql) {
      throw new Error('SQLite runtime is not initialized');
    }
    const resolvedSrc = path.resolve(srcPath);
    if (!fs.existsSync(resolvedSrc)) {
      throw new Error('Selected backup file does not exist');
    }

    const buffer = fs.readFileSync(resolvedSrc);
    if (
      buffer.length < SQLITE_MAGIC_HEADER.length ||
      buffer.subarray(0, SQLITE_MAGIC_HEADER.length).toString('utf8') !== SQLITE_MAGIC_HEADER
    ) {
      throw new Error('Selected file is not a valid SQLite 3 database');
    }

    const candidate = new this.sql.Database(buffer);
    try {
      const tableRows = this.queryAll<{ name: string }>(
        candidate,
        "SELECT name FROM sqlite_master WHERE type = 'table';"
      );
      const existingTables = new Set(tableRows.map((row) => row.name));

      const missingTables = REQUIRED_TABLES.filter((table) => !existingTables.has(table));
      if (missingTables.length > 0) {
        throw new Error(
          `Backup database is missing required TradingDD tables: ${missingTables.join(', ')}`
        );
      }

      this.applySchemaAndSeed(candidate);
    } catch (err) {
      candidate.close();
      throw err;
    }

    const previous = this.db;
    this.db = candidate;
    if (previous) {
      previous.close();
    }
    this.flushSync(true);
  }

  // --- Drawings ---

  listDrawingsBySymbol(symbol: string): DrawingRecord[] {
    const rows = this.queryAll<{
      id: string;
      symbol: string;
      tool_type: string;
      pane: string | null;
      timeframe: string | null;
      points_json: string;
      style_json: string;
      locked: number;
      visible: number;
      z_index: number;
      created_at: number;
      updated_at: number;
    }>(this.getDatabase(), 'SELECT * FROM drawings WHERE symbol = ? ORDER BY z_index ASC, created_at ASC;', [
      symbol,
    ]);

    return rows.map((row) => {
      const pane = normalizeDrawingPane(row.pane);
      const record: DrawingRecord = {
        id: row.id,
        symbol: row.symbol,
        toolType: row.tool_type as DrawableToolId,
        pane,
        points: parseJson<DrawingPoint[]>(row.points_json, []),
        style: parseJson<Record<string, unknown>>(row.style_json, {}),
        locked: row.locked === 1,
        visible: row.visible === 1,
        zIndex: Number(row.z_index),
        createdAt: Number(row.created_at),
        updatedAt: Number(row.updated_at),
      };
      if (typeof row.timeframe === 'string' && row.timeframe.length > 0) {
        record.timeframe = row.timeframe as Timeframe;
      }
      return record;
    });
  }

  upsertDrawing(drawing: DrawingRecord): void {
    const database = this.getDatabase();
    const pane = drawing.toolType === 'vertical_line' ? 'main' : normalizeDrawingPane(drawing.pane);
    const tf =
      drawing.toolType === 'vertical_line' || pane === 'main'
        ? null
        : (drawing.timeframe ?? null);
    database.run(
      `INSERT INTO drawings (
        id, symbol, tool_type, pane, timeframe, points_json, style_json, locked, visible, z_index, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        symbol = excluded.symbol,
        tool_type = excluded.tool_type,
        pane = excluded.pane,
        timeframe = excluded.timeframe,
        points_json = excluded.points_json,
        style_json = excluded.style_json,
        locked = excluded.locked,
        visible = excluded.visible,
        z_index = excluded.z_index,
        updated_at = excluded.updated_at;`,
      [
        drawing.id,
        drawing.symbol,
        drawing.toolType,
        pane,
        tf,
        JSON.stringify(drawing.points),
        JSON.stringify(drawing.style),
        drawing.locked ? 1 : 0,
        drawing.visible ? 1 : 0,
        drawing.zIndex,
        drawing.createdAt,
        drawing.updatedAt,
      ]
    );
    this.markDirty();
  }

  bulkReplaceDrawingsBySymbol(symbol: string, drawings: DrawingRecord[]): void {
    this.runInTransaction((database) => {
      database.run('DELETE FROM drawings WHERE symbol = ?;', [symbol]);
      const stmt = database.prepare(
        `INSERT INTO drawings (
          id, symbol, tool_type, pane, timeframe, points_json, style_json, locked, visible, z_index, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);`
      );
      try {
        for (const drawing of drawings) {
          const pane =
            drawing.toolType === 'vertical_line' ? 'main' : normalizeDrawingPane(drawing.pane);
          const tf =
            drawing.toolType === 'vertical_line' || pane === 'main'
              ? null
              : (drawing.timeframe ?? null);
          stmt.run([
            drawing.id,
            symbol,
            drawing.toolType,
            pane,
            tf,
            JSON.stringify(drawing.points),
            JSON.stringify(drawing.style),
            drawing.locked ? 1 : 0,
            drawing.visible ? 1 : 0,
            drawing.zIndex,
            drawing.createdAt,
            drawing.updatedAt,
          ]);
        }
      } finally {
        stmt.free();
      }
    });
  }

  deleteDrawing(id: string): void {
    this.getDatabase().run('DELETE FROM drawings WHERE id = ?;', [id]);
    this.markDirty();
  }

  deleteDrawingsBySymbol(symbol: string): void {
    this.getDatabase().run('DELETE FROM drawings WHERE symbol = ?;', [symbol]);
    this.markDirty();
  }

  // --- Drawing Defaults ---

  listDrawingDefaults(): DrawingDefaultRecord[] {
    const rows = this.queryAll<{
      tool_type: string;
      style_json: string;
      updated_at: number;
    }>(this.getDatabase(), 'SELECT * FROM drawing_defaults ORDER BY tool_type ASC;');

    return rows.map((row) => ({
      toolType: row.tool_type as DrawableToolId,
      style: parseJson<Record<string, unknown>>(row.style_json, {}),
      updatedAt: Number(row.updated_at),
    }));
  }

  setDrawingDefault(toolType: DrawableToolId, style: Record<string, unknown>): void {
    const now = Date.now();
    this.getDatabase().run(
      `INSERT INTO drawing_defaults (tool_type, style_json, updated_at)
       VALUES (?, ?, ?)
       ON CONFLICT(tool_type) DO UPDATE SET
         style_json = excluded.style_json,
         updated_at = excluded.updated_at;`,
      [toolType, JSON.stringify(style), now]
    );
    this.markDirty();
  }

  // --- Drawing Templates ---

  listTemplates(toolType?: DrawableToolId): DrawingTemplateRecord[] {
    const sqlText = toolType
      ? 'SELECT * FROM drawing_templates WHERE tool_type = ? ORDER BY name ASC, created_at ASC;'
      : 'SELECT * FROM drawing_templates ORDER BY tool_type ASC, name ASC;';
    const params = toolType ? [toolType] : [];

    const rows = this.queryAll<{
      id: string;
      tool_type: string;
      name: string;
      style_json: string;
      created_at: number;
    }>(this.getDatabase(), sqlText, params);

    return rows.map((row) => ({
      id: row.id,
      toolType: row.tool_type as DrawableToolId,
      name: row.name,
      style: parseJson<Record<string, unknown>>(row.style_json, {}),
      createdAt: Number(row.created_at),
    }));
  }

  saveTemplate(template: DrawingTemplateRecord): void {
    this.getDatabase().run(
      `INSERT INTO drawing_templates (id, tool_type, name, style_json, created_at)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         tool_type = excluded.tool_type,
         name = excluded.name,
         style_json = excluded.style_json;`,
      [
        template.id,
        template.toolType,
        template.name,
        JSON.stringify(template.style),
        template.createdAt,
      ]
    );
    this.markDirty();
  }

  deleteTemplate(id: string): void {
    this.getDatabase().run('DELETE FROM drawing_templates WHERE id = ?;', [id]);
    this.markDirty();
  }

  // --- Watchlist ---

  getWatchlist(): WatchlistData {
    const database = this.getDatabase();
    const groupRows = this.queryAll<{
      id: string;
      name: string;
      sort_order: number;
    }>(database, 'SELECT * FROM watchlist_groups ORDER BY sort_order ASC, name ASC;');

    const itemRows = this.queryAll<{
      id: string;
      group_id: string;
      symbol: string;
      display_name: string;
      market_type: string;
      sort_order: number;
    }>(database, 'SELECT * FROM watchlist_items ORDER BY sort_order ASC, symbol ASC;');

    const groups: WatchlistGroup[] = groupRows.map((row) => ({
      id: row.id,
      name: row.name,
      sortOrder: Number(row.sort_order),
    }));

    const items: WatchlistItem[] = itemRows.map((row) => ({
      id: row.id,
      groupId: row.group_id,
      symbol: row.symbol,
      displayName: row.display_name,
      marketType: row.market_type as MarketType,
      sortOrder: Number(row.sort_order),
    }));

    return { groups, items };
  }

  createWatchlistGroup(name: string): WatchlistGroup {
    const database = this.getDatabase();
    const maxRow = this.queryOne<{ max_order: number | null }>(
      database,
      'SELECT MAX(sort_order) AS max_order FROM watchlist_groups;'
    );
    const sortOrder = maxRow?.max_order != null ? Number(maxRow.max_order) + 1 : 0;
    const group: WatchlistGroup = {
      id: `grp-${crypto.randomUUID().slice(0, 8)}`,
      name: name.trim() || 'New List',
      sortOrder,
    };

    database.run('INSERT INTO watchlist_groups (id, name, sort_order) VALUES (?, ?, ?);', [
      group.id,
      group.name,
      group.sortOrder,
    ]);
    this.markDirty();
    return group;
  }

  renameWatchlistGroup(id: string, name: string): void {
    const trimmed = name.trim();
    if (!trimmed) {
      return;
    }
    this.getDatabase().run('UPDATE watchlist_groups SET name = ? WHERE id = ?;', [trimmed, id]);
    this.markDirty();
  }

  deleteWatchlistGroup(id: string): void {
    this.getDatabase().run('DELETE FROM watchlist_groups WHERE id = ?;', [id]);
    this.markDirty();
  }

  addWatchlistItem(input: {
    groupId: string;
    symbol: string;
    displayName: string;
    marketType: MarketType;
  }): WatchlistItem {
    const database = this.getDatabase();
    const maxRow = this.queryOne<{ max_order: number | null }>(
      database,
      'SELECT MAX(sort_order) AS max_order FROM watchlist_items WHERE group_id = ?;',
      [input.groupId]
    );
    const sortOrder = maxRow?.max_order != null ? Number(maxRow.max_order) + 1 : 0;
    const item: WatchlistItem = {
      id: `wl-${crypto.randomUUID().slice(0, 8)}`,
      groupId: input.groupId,
      symbol: input.symbol,
      displayName: input.displayName,
      marketType: input.marketType,
      sortOrder,
    };

    database.run(
      'INSERT INTO watchlist_items (id, group_id, symbol, display_name, market_type, sort_order) VALUES (?, ?, ?, ?, ?, ?);',
      [item.id, item.groupId, item.symbol, item.displayName, item.marketType, item.sortOrder]
    );
    this.markDirty();
    return item;
  }

  removeWatchlistItem(id: string): void {
    this.getDatabase().run('DELETE FROM watchlist_items WHERE id = ?;', [id]);
    this.markDirty();
  }

  reorderWatchlistItems(
    updates: Array<{ id: string; groupId: string; sortOrder: number }>
  ): void {
    this.runInTransaction((database) => {
      const stmt = database.prepare(
        'UPDATE watchlist_items SET group_id = ?, sort_order = ? WHERE id = ?;'
      );
      try {
        for (const item of updates) {
          stmt.run([item.groupId, item.sortOrder, item.id]);
        }
      } finally {
        stmt.free();
      }
    });
  }

  // --- Indicators ---

  listIndicators(): IndicatorSettingRecord[] {
    const rows = this.queryAll<{
      id: string;
      indicator_type: string;
      config_json: string;
      visible: number;
    }>(this.getDatabase(), 'SELECT * FROM indicator_settings ORDER BY indicator_type ASC, id ASC;');

    return rows.map((row) => ({
      id: row.id,
      indicatorType: row.indicator_type as IndicatorType,
      config: parseJson<Record<string, unknown>>(row.config_json, {}),
      visible: row.visible === 1,
    }));
  }

  upsertIndicator(indicator: IndicatorSettingRecord): void {
    this.getDatabase().run(
      `INSERT INTO indicator_settings (id, indicator_type, config_json, visible)
       VALUES (?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         indicator_type = excluded.indicator_type,
         config_json = excluded.config_json,
         visible = excluded.visible;`,
      [
        indicator.id,
        indicator.indicatorType,
        JSON.stringify(indicator.config),
        indicator.visible ? 1 : 0,
      ]
    );
    this.markDirty();
  }

  deleteIndicator(id: string): void {
    this.getDatabase().run('DELETE FROM indicator_settings WHERE id = ?;', [id]);
    this.markDirty();
  }

  // --- Candles Cache ---

  getCachedCandles(symbol: string, timeframe: Timeframe): Candle[] {
    const rows = this.queryAll<{
      time: number;
      open: number;
      high: number;
      low: number;
      close: number;
      volume: number;
    }>(
      this.getDatabase(),
      'SELECT time, open, high, low, close, volume FROM candles_cache WHERE symbol = ? AND timeframe = ? ORDER BY time ASC;',
      [symbol, timeframe]
    );

    return rows.map((row) => ({
      time: Number(row.time),
      open: Number(row.open),
      high: Number(row.high),
      low: Number(row.low),
      close: Number(row.close),
      volume: Number(row.volume),
    }));
  }

  upsertCachedCandles(symbol: string, timeframe: Timeframe, candles: Candle[]): void {
    if (candles.length === 0) {
      return;
    }
    this.runInTransaction((database) => {
      const stmt = database.prepare(
        `INSERT INTO candles_cache (symbol, timeframe, time, open, high, low, close, volume)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(symbol, timeframe, time) DO UPDATE SET
           open = excluded.open,
           high = excluded.high,
           low = excluded.low,
           close = excluded.close,
           volume = excluded.volume;`
      );
      try {
        for (const candle of candles) {
          stmt.run([
            symbol,
            timeframe,
            candle.time,
            candle.open,
            candle.high,
            candle.low,
            candle.close,
            candle.volume,
          ]);
        }
      } finally {
        stmt.free();
      }
    });
  }

  clearCandlesCache(symbol?: string, timeframe?: Timeframe): void {
    const database = this.getDatabase();
    if (symbol && timeframe) {
      database.run('DELETE FROM candles_cache WHERE symbol = ? AND timeframe = ?;', [
        symbol,
        timeframe,
      ]);
    } else if (symbol) {
      database.run('DELETE FROM candles_cache WHERE symbol = ?;', [symbol]);
    } else {
      database.run('DELETE FROM candles_cache;');
    }
    this.markDirty();
  }

  // --- App State ---

  getAllAppState(): Record<string, unknown> {
    const rows = this.queryAll<{ key: string; value_json: string }>(
      this.getDatabase(),
      'SELECT key, value_json FROM app_state;'
    );
    const result: Record<string, unknown> = {};
    for (const row of rows) {
      result[row.key] = parseJson<unknown>(row.value_json, null);
    }
    return result;
  }

  getAppState<T = unknown>(key: string): T | null {
    const row = this.queryOne<{ value_json: string }>(
      this.getDatabase(),
      'SELECT value_json FROM app_state WHERE key = ?;',
      [key]
    );
    if (!row) {
      return null;
    }
    return parseJson<T | null>(row.value_json, null);
  }

  setAppState(key: string, value: unknown): void {
    this.getDatabase().run(
      `INSERT INTO app_state (key, value_json) VALUES (?, ?)
       ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json;`,
      [key, JSON.stringify(value)]
    );
    this.markDirty();
  }
}
