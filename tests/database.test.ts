import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { TradingDatabase } from '../electron/db/database';
import type { Candle, DrawingRecord, DrawingTemplateRecord } from '../shared/types';

const tempDirs: string[] = [];

function createTempDbPath(fileName = 'tradingdd-test.db'): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tradingdd-db-'));
  tempDirs.push(dir);
  return path.join(dir, fileName);
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('TradingDatabase (Phase 2)', () => {
  it('initializes schema, creates sqlite file, and seeds watchlist, indicators, and app_state', async () => {
    const dbPath = createTempDbPath();
    const db = new TradingDatabase(dbPath);
    await db.init();

    const status = db.getStatus();
    expect(status.dbPath).toBe(dbPath);
    expect(status.sizeBytes).toBeGreaterThan(0);

    const watchlist = db.getWatchlist();
    expect(watchlist.groups.map((g) => g.name)).toEqual(['BIST', 'Crypto', 'US', 'Commodities']);
    expect(watchlist.items.some((i) => i.symbol === 'XU100.IS')).toBe(true);
    expect(watchlist.items.some((i) => i.symbol === 'BTCUSDT')).toBe(true);

    const indicators = db.listIndicators();
    const emaPeriods = indicators
      .filter((i) => i.indicatorType === 'ema')
      .map((i) => i.config.period)
      .sort((a, b) => Number(a) - Number(b));
    expect(emaPeriods).toEqual([20, 50, 80, 200]);
    expect(indicators.some((i) => i.indicatorType === 'rsi')).toBe(true);
    expect(indicators.some((i) => i.indicatorType === 'obv')).toBe(true);
    expect(indicators.some((i) => i.indicatorType === 'volume')).toBe(true);

    expect(db.getAppState('activeSymbol')).toBe('XU100.IS');
    expect(db.getAppState('theme')).toBe('dark');

    db.close();
  });

  it('persists drawings CRUD and bulkReplace across database reopen', async () => {
    const dbPath = createTempDbPath();
    const db1 = new TradingDatabase(dbPath);
    await db1.init();

    const drawing1: DrawingRecord = {
      id: 'drw-1',
      symbol: 'XU100.IS',
      toolType: 'frvp',
      points: [
        { time: 1700000000, price: 9800 },
        { time: 1700500000, price: 10200 },
      ],
      style: { rowSize: 24, valueAreaPct: 70, extendRight: true },
      locked: false,
      visible: true,
      zIndex: 1,
      createdAt: 1000,
      updatedAt: 1000,
    };

    db1.upsertDrawing(drawing1);
    expect(db1.listDrawingsBySymbol('XU100.IS')).toHaveLength(1);
    db1.close();

    const db2 = new TradingDatabase(dbPath);
    await db2.init();
    const loaded = db2.listDrawingsBySymbol('XU100.IS');
    expect(loaded).toHaveLength(1);
    expect(loaded[0].toolType).toBe('frvp');
    expect(loaded[0].style.rowSize).toBe(24);

    const drawing2: DrawingRecord = {
      ...drawing1,
      id: 'drw-2',
      toolType: 'trend_line',
      zIndex: 2,
    };
    db2.bulkReplaceDrawingsBySymbol('XU100.IS', [drawing2]);
    expect(db2.listDrawingsBySymbol('XU100.IS').map((d) => d.id)).toEqual(['drw-2']);

    db2.deleteDrawing('drw-2');
    expect(db2.listDrawingsBySymbol('XU100.IS')).toHaveLength(0);
    db2.close();
  });

  it('manages drawing defaults, templates, watchlist drag/reorder, indicators, and candles cache', async () => {
    const dbPath = createTempDbPath();
    const db = new TradingDatabase(dbPath);
    await db.init();

    // Defaults & Templates
    db.setDrawingDefault('fib_retracement', { showLabels: true, levels: [0, 0.618, 1] });
    expect(db.listDrawingDefaults()).toHaveLength(1);

    const tpl: DrawingTemplateRecord = {
      id: 'tpl-1',
      toolType: 'fib_retracement',
      name: 'Golden Pocket',
      style: { levels: [0.618, 0.65] },
      createdAt: 1234,
    };
    db.saveTemplate(tpl);
    expect(db.listTemplates('fib_retracement').map((t) => t.name)).toEqual(['Golden Pocket']);
    db.deleteTemplate('tpl-1');
    expect(db.listTemplates('fib_retracement')).toHaveLength(0);

    // Watchlist groups, add, reorder across groups
    const customGroup = db.createWatchlistGroup('Favorites');
    const addedItem = db.addWatchlistItem({
      groupId: customGroup.id,
      symbol: 'SISE.IS',
      displayName: 'SISE',
      marketType: 'bist',
    });
    db.renameWatchlistGroup(customGroup.id, 'My Picks');
    db.reorderWatchlistItems([{ id: addedItem.id, groupId: 'grp-bist', sortOrder: 99 }]);

    const wlAfter = db.getWatchlist();
    expect(wlAfter.groups.some((g) => g.name === 'My Picks')).toBe(true);
    const moved = wlAfter.items.find((i) => i.id === addedItem.id);
    expect(moved?.groupId).toBe('grp-bist');
    expect(moved?.sortOrder).toBe(99);

    db.removeWatchlistItem(addedItem.id);
    db.deleteWatchlistGroup(customGroup.id);

    // Candles cache upsert & deduplication
    const candles: Candle[] = [
      { time: 200, open: 10, high: 12, low: 9, close: 11, volume: 100 },
      { time: 100, open: 8, high: 11, low: 7, close: 10, volume: 80 },
    ];
    db.upsertCachedCandles('BTCUSDT', '1h', candles);
    db.upsertCachedCandles('BTCUSDT', '1h', [
      { time: 200, open: 10, high: 15, low: 9, close: 14, volume: 250 },
    ]);

    const cached = db.getCachedCandles('BTCUSDT', '1h');
    expect(cached).toHaveLength(2);
    expect(cached[0].time).toBe(100);
    expect(cached[1].close).toBe(14);
    expect(cached[1].volume).toBe(250);

    db.clearCandlesCache('BTCUSDT', '1h');
    expect(db.getCachedCandles('BTCUSDT', '1h')).toHaveLength(0);

    // App state update
    db.setAppState('theme', 'light');
    expect(db.getAppState('theme')).toBe('light');

    db.close();
  });

  it('exports and imports valid sqlite backups while rejecting invalid files', async () => {
    const dbPath = createTempDbPath('primary.db');
    const backupPath = createTempDbPath('backup.db');
    const invalidPath = createTempDbPath('corrupt.db');

    const db = new TradingDatabase(dbPath);
    await db.init();

    db.upsertDrawing({
      id: 'keep-me',
      symbol: 'BTCUSDT',
      toolType: 'horizontal_line',
      points: [{ time: 1700000000, price: 90000 }],
      style: { color: '#2962ff', label: 'Key Level' },
      locked: false,
      visible: true,
      zIndex: 0,
      createdAt: 100,
      updatedAt: 100,
    });
    db.exportToFile(backupPath);

    // Modify primary DB after export
    db.deleteDrawing('keep-me');
    expect(db.listDrawingsBySymbol('BTCUSDT')).toHaveLength(0);

    // Reject invalid file without corrupting active DB
    fs.writeFileSync(invalidPath, 'not a sqlite file');
    expect(() => db.importFromFile(invalidPath)).toThrow(/SQLite 3/i);
    expect(db.listDrawingsBySymbol('BTCUSDT')).toHaveLength(0);

    // Import valid backup and verify state is restored
    db.importFromFile(backupPath);
    const restored = db.listDrawingsBySymbol('BTCUSDT');
    expect(restored).toHaveLength(1);
    expect(restored[0].style.label).toBe('Key Level');

    db.close();
  });

  it('auto-seeds missing built-in indicators like obv when reopening an existing database', async () => {
    const dbPath = createTempDbPath('migrate-obv.db');
    const db1 = new TradingDatabase(dbPath);
    await db1.init();

    // Simulate an older database without obv-default while preserving user EMA customization
    db1.deleteIndicator('obv-default');
    db1.upsertIndicator({
      id: 'ema-20',
      indicatorType: 'ema',
      config: { period: 21, color: '#112233', lineWidth: 2 },
      visible: false,
    });
    expect(db1.listIndicators().some((i) => i.indicatorType === 'obv')).toBe(false);
    db1.close();

    const db2 = new TradingDatabase(dbPath);
    await db2.init();
    const loaded = db2.listIndicators();
    const obv = loaded.find((i) => i.indicatorType === 'obv');
    expect(obv).toBeDefined();
    expect(obv?.id).toBe('obv-default');
    expect(obv?.visible).toBe(false);

    const customEma = loaded.find((i) => i.id === 'ema-20');
    expect(customEma?.config.period).toBe(21);
    expect(customEma?.visible).toBe(false);
    db2.close();
  });

  it('persists drawing pane/timeframe, normalizes vertical_line to main, and migrates v2 drawings table', async () => {
    const dbPath = createTempDbPath('pane-migration.db');
    const db1 = new TradingDatabase(dbPath);
    await db1.init();

    const rsiDrawing: DrawingRecord = {
      id: 'drw-rsi-1',
      symbol: 'BTCUSDT',
      toolType: 'trend_line',
      pane: 'rsi',
      timeframe: '4h',
      points: [
        { time: 1700000000, price: 32.5 },
        { time: 1700100000, price: 68.2 },
      ],
      style: { color: '#2962ff' },
      locked: false,
      visible: true,
      zIndex: 1,
      createdAt: 1000,
      updatedAt: 1000,
    };
    const vLineDrawing: DrawingRecord = {
      id: 'drw-vline-1',
      symbol: 'BTCUSDT',
      toolType: 'vertical_line',
      pane: 'obv',
      timeframe: '1h',
      points: [{ time: 1700050000, price: 100 }],
      style: { color: '#ff9800' },
      locked: false,
      visible: true,
      zIndex: 2,
      createdAt: 1100,
      updatedAt: 1100,
    };

    db1.upsertDrawing(rsiDrawing);
    db1.upsertDrawing(vLineDrawing);
    db1.close();

    const db2 = new TradingDatabase(dbPath);
    await db2.init();
    const loaded = db2.listDrawingsBySymbol('BTCUSDT');
    expect(loaded).toHaveLength(2);

    const loadedRsi = loaded.find((d) => d.id === 'drw-rsi-1')!;
    expect(loadedRsi.pane).toBe('rsi');
    expect(loadedRsi.timeframe).toBe('4h');

    const loadedVline = loaded.find((d) => d.id === 'drw-vline-1')!;
    expect(loadedVline.pane).toBe('main');
    expect(loadedVline.timeframe).toBeUndefined();
    db2.close();

    // Simulate a legacy v2 database whose drawings table lacks pane & timeframe columns
    const initSqlJs = (await import('sql.js')).default;
    const sql = await initSqlJs({
      locateFile: () => path.resolve(process.cwd(), 'node_modules/sql.js/dist/sql-wasm.wasm'),
    });
    const legacyDbPath = createTempDbPath('legacy-v2.db');
    const rawDb = new sql.Database();
    rawDb.run(`
      CREATE TABLE schema_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
      INSERT INTO schema_meta (key, value) VALUES ('version', '2');
      CREATE TABLE drawings (
        id TEXT PRIMARY KEY,
        symbol TEXT NOT NULL,
        tool_type TEXT NOT NULL,
        points_json TEXT NOT NULL,
        style_json TEXT NOT NULL,
        locked INTEGER NOT NULL DEFAULT 0,
        visible INTEGER NOT NULL DEFAULT 1,
        z_index INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );
      INSERT INTO drawings (id, symbol, tool_type, points_json, style_json, locked, visible, z_index, created_at, updated_at)
      VALUES ('legacy-1', 'XU100.IS', 'horizontal_line', '[{"time":1700000000,"price":9500}]', '{"color":"#2962ff"}', 0, 1, 0, 100, 100);
      CREATE TABLE candles_cache (symbol TEXT NOT NULL, timeframe TEXT NOT NULL, time INTEGER NOT NULL, open REAL NOT NULL, high REAL NOT NULL, low REAL NOT NULL, close REAL NOT NULL, volume REAL NOT NULL, PRIMARY KEY (symbol, timeframe, time));
      INSERT INTO candles_cache VALUES ('XU100.IS', '1D', 1700000000, 1, 2, 1, 2, 100);
    `);
    const fsModule = await import('node:fs');
    fsModule.writeFileSync(legacyDbPath, Buffer.from(rawDb.export()));
    rawDb.close();

    const migrated = new TradingDatabase(legacyDbPath);
    await migrated.init();
    const migratedDrawings = migrated.listDrawingsBySymbol('XU100.IS');
    expect(migratedDrawings).toHaveLength(1);
    expect(migratedDrawings[0].pane).toBe('main');
    expect(migratedDrawings[0].timeframe).toBeUndefined();
    // Ensure v2->v3 migration did not wipe cached candles
    expect(migrated.getCachedCandles('XU100.IS', '1D')).toHaveLength(1);
    migrated.close();
  });
});
