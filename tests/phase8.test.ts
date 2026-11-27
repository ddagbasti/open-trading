import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { TradingDatabase } from '../electron/db/database';
import { MarketDataService } from '../electron/services/marketData/marketDataService';
import { resampleCandles } from '../electron/services/marketData/resampleCandles';
import {
  captureWindowBounds,
  DEFAULT_WINDOW_HEIGHT,
  DEFAULT_WINDOW_WIDTH,
  MIN_WINDOW_HEIGHT,
  MIN_WINDOW_WIDTH,
  parseWindowBounds,
  resolveRestoredWindowBounds,
  type DisplayWorkArea,
} from '../electron/windowState';
import type {
  Candle,
  DrawableToolId,
  DrawingPoint,
  DrawingRecord,
  DrawingTemplateRecord,
} from '../shared/types';
import { applyTemplateStyle } from '../src/engine/drawingActions';
import {
  createDrawingHistory,
  pushDrawingHistory,
  redoDrawingHistory,
  undoDrawingHistory,
} from '../src/engine/drawingHistory';
import {
  createInitialPositionPoints,
  getDefaultDrawingStyle,
  sanitizeDefaultStyleForSave,
} from '../src/engine/drawingTypes';

const BASE_TIME = 1704067200;
const tempDirs: string[] = [];

function createTempDbPath(fileName = 'phase8.db'): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tradingdd-p8-'));
  tempDirs.push(dir);
  return path.join(dir, fileName);
}

afterEach(() => {
  while (tempDirs.length > 0) {
    fs.rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

const ALL_12_TOOLS: readonly DrawableToolId[] = [
  'trend_line',
  'horizontal_line',
  'vertical_line',
  'parallel_channel',
  'fib_retracement',
  'frvp',
  'avp',
  'rectangle',
  'long_position',
  'short_position',
  'measure',
  'text',
];

function makeSamplePoints(tool: DrawableToolId): DrawingPoint[] {
  switch (tool) {
    case 'horizontal_line':
    case 'vertical_line':
    case 'text':
    case 'avp':
      return [{ time: BASE_TIME + 3600, price: 250 }];
    case 'long_position':
      return createInitialPositionPoints('long', { time: BASE_TIME + 3600, price: 250 }, 20, 3600);
    case 'short_position':
      return createInitialPositionPoints('short', { time: BASE_TIME + 3600, price: 250 }, 20, 3600);
    case 'parallel_channel':
      return [
        { time: BASE_TIME, price: 240 },
        { time: BASE_TIME + 14400, price: 260 },
        { time: BASE_TIME + 14400, price: 248 },
      ];
    default:
      return [
        { time: BASE_TIME, price: 240 },
        { time: BASE_TIME + 14400, price: 265 },
      ];
  }
}

describe('Phase 8 — Window Bounds Session Restore (T8.1)', () => {
  const primaryDisplay: DisplayWorkArea = { x: 0, y: 0, width: 1920, height: 1040 };
  const secondaryDisplay: DisplayWorkArea = { x: 1920, y: 0, width: 1920, height: 1040 };

  it('restores valid saved bounds on primary and multi-monitor secondary displays', () => {
    const onPrimary = resolveRestoredWindowBounds(
      { x: 120, y: 80, width: 1280, height: 820, isMaximized: false },
      [primaryDisplay, secondaryDisplay]
    );
    expect(onPrimary).toEqual({
      x: 120,
      y: 80,
      width: 1280,
      height: 820,
      isMaximized: false,
    });

    const onSecondary = resolveRestoredWindowBounds(
      { x: 2100, y: 100, width: 1360, height: 860, isMaximized: true },
      [primaryDisplay, secondaryDisplay]
    );
    expect(onSecondary).toEqual({
      x: 2100,
      y: 100,
      width: 1360,
      height: 860,
      isMaximized: true,
    });
  });

  it('clamps below-minimum dimensions and recovers from disconnected off-screen displays', () => {
    const clampedMin = resolveRestoredWindowBounds(
      { x: 50, y: 50, width: 400, height: 300, isMaximized: false },
      [primaryDisplay]
    );
    expect(clampedMin).toEqual({
      x: 50,
      y: 50,
      width: MIN_WINDOW_WIDTH,
      height: MIN_WINDOW_HEIGHT,
      isMaximized: false,
    });

    // Saved on disconnected secondary monitor -> omit x/y to center on primary
    const disconnected = resolveRestoredWindowBounds(
      { x: 2400, y: 120, width: 1600, height: 900, isMaximized: false },
      [primaryDisplay]
    );
    expect(disconnected).toEqual({
      width: 1600,
      height: 900,
      isMaximized: false,
    });
    expect(disconnected.x).toBeUndefined();
    expect(disconnected.y).toBeUndefined();
  });

  it('handles corrupt/null saved bounds safely and captures normal bounds when maximized', () => {
    expect(parseWindowBounds(null)).toBeNull();
    expect(parseWindowBounds({ width: 'bad', height: 800 })).toBeNull();

    expect(resolveRestoredWindowBounds(null, [primaryDisplay])).toEqual({
      width: DEFAULT_WINDOW_WIDTH,
      height: DEFAULT_WINDOW_HEIGHT,
      isMaximized: false,
    });

    const captured = captureWindowBounds({
      getNormalBounds: () => ({ x: 100.4, y: 60.6, width: 1280.2, height: 800.8 }),
      isMaximized: () => true,
    });
    expect(captured).toEqual({
      x: 100,
      y: 61,
      width: 1280,
      height: 801,
      isMaximized: true,
    });
  });
});

describe('Phase 8 — Full Session Restore Across SQLite Reopen (T8.1)', () => {
  it('persists and restores all session state keys across database close/reopen', async () => {
    const dbPath = createTempDbPath('session.db');
    const db1 = new TradingDatabase(dbPath);
    await db1.init();

    const sessionUpdates: Record<string, unknown> = {
      windowBounds: { x: 140, y: 75, width: 1320, height: 840, isMaximized: true },
      activeSymbol: 'THYAO.IS/USDTRY',
      activeMarketLabel: 'BIST',
      activeTimeframe: '4h',
      chartType: 'line',
      theme: 'light',
      logScale: true,
      autoScale: false,
      sidebarOpen: false,
      sidebarTab: 'object_tree',
      favoriteTools: ['frvp', 'avp', 'trend_line'],
      favoritesBarPosition: { x: 220, y: 110 },
      magnetEnabled: true,
    };

    for (const [k, v] of Object.entries(sessionUpdates)) {
      db1.setAppState(k, v);
    }
    db1.close();

    const db2 = new TradingDatabase(dbPath);
    await db2.init();
    const restored = db2.getAllAppState();

    for (const [k, v] of Object.entries(sessionUpdates)) {
      expect(restored[k]).toEqual(v);
    }
    db2.close();
  });
});

describe('Phase 8 — All 12 Drawing Tools E2E Lifecycle, Undo/Redo, Templates & Isolation (T8.3)', () => {
  it('creates all 12 tools, runs undo/redo, applies templates, persists defaults, and isolates TRY vs USD', async () => {
    const dbPath = createTempDbPath('drawings-e2e.db');
    const db1 = new TradingDatabase(dbPath);
    await db1.init();

    const symbolTry = 'THYAO.IS';
    const symbolUsd = 'THYAO.IS/USDTRY';

    let history = createDrawingHistory([]);
    const createdRecords: DrawingRecord[] = ALL_12_TOOLS.map((tool, index) => {
      const style = getDefaultDrawingStyle(tool);
      if (tool === 'horizontal_line') {
        style.label = 'Weekly Resistance';
      }
      if (tool === 'text') {
        style.text = 'Breakout Zone';
      }
      return {
        id: `drw-${tool}`,
        symbol: symbolTry,
        toolType: tool,
        points: makeSamplePoints(tool),
        style,
        locked: false,
        visible: true,
        zIndex: index,
        createdAt: 1000 + index,
        updatedAt: 1000 + index,
      };
    });

    for (const rec of createdRecords) {
      history = pushDrawingHistory(history, [...history.present, rec]);
      db1.upsertDrawing(rec);
    }
    expect(history.present).toHaveLength(12);
    expect(db1.listDrawingsBySymbol(symbolTry)).toHaveLength(12);

    // Ctrl+Z (Undo) & Ctrl+Y (Redo) synced to SQLite
    history = undoDrawingHistory(history);
    expect(history.present).toHaveLength(11);
    db1.bulkReplaceDrawingsBySymbol(symbolTry, history.present);
    expect(db1.listDrawingsBySymbol(symbolTry)).toHaveLength(11);

    history = redoDrawingHistory(history);
    expect(history.present).toHaveLength(12);
    db1.bulkReplaceDrawingsBySymbol(symbolTry, history.present);
    expect(db1.listDrawingsBySymbol(symbolTry)).toHaveLength(12);

    // Template save & apply + drawing defaults persistence
    const frvpTemplate: DrawingTemplateRecord = {
      id: 'tpl-frvp-pro',
      toolType: 'frvp',
      name: 'Session Profile',
      style: {
        ...getDefaultDrawingStyle('frvp'),
        rowSize: 36,
        extendPocRight: true,
        showDevelopingPoc: true,
      },
      createdAt: 5000,
    };
    db1.saveTemplate(frvpTemplate);

    const frvpDrawing = history.present.find((d) => d.toolType === 'frvp')!;
    const styledFrvp: DrawingRecord = {
      ...frvpDrawing,
      style: applyTemplateStyle(frvpDrawing, frvpTemplate.style),
      updatedAt: 6000,
    };
    db1.upsertDrawing(styledFrvp);
    db1.setDrawingDefault('frvp', sanitizeDefaultStyleForSave('frvp', styledFrvp.style));

    // TRY vs USD drawing isolation
    const usdOnlyDrawing: DrawingRecord = {
      id: 'drw-usd-only',
      symbol: symbolUsd,
      toolType: 'trend_line',
      points: [
        { time: BASE_TIME, price: 8.2 },
        { time: BASE_TIME + 7200, price: 9.1 },
      ],
      style: getDefaultDrawingStyle('trend_line'),
      locked: false,
      visible: true,
      zIndex: 0,
      createdAt: 7000,
      updatedAt: 7000,
    };
    db1.upsertDrawing(usdOnlyDrawing);
    db1.close();

    // Reopen SQLite and verify everything persisted cleanly
    const db2 = new TradingDatabase(dbPath);
    await db2.init();

    const restoredTry = db2.listDrawingsBySymbol(symbolTry);
    const restoredUsd = db2.listDrawingsBySymbol(symbolUsd);
    expect(restoredTry).toHaveLength(12);
    expect(restoredTry.map((d) => d.toolType)).toEqual(ALL_12_TOOLS);
    expect(restoredUsd).toHaveLength(1);
    expect(restoredUsd[0].id).toBe('drw-usd-only');

    const restoredFrvp = restoredTry.find((d) => d.toolType === 'frvp')!;
    expect(restoredFrvp.style.rowSize).toBe(36);
    expect(restoredFrvp.style.extendPocRight).toBe(true);
    expect(restoredFrvp.style.showDevelopingPoc).toBe(true);

    const frvpDefault = db2.listDrawingDefaults().find((d) => d.toolType === 'frvp');
    expect(frvpDefault?.style.rowSize).toBe(36);
    expect(db2.listTemplates('frvp').map((t) => t.name)).toEqual(['Session Profile']);

    db2.close();
  });
});

describe('Phase 8 — Offline Cache & Full .db Backup Export/Import Round-Trip (T8.3)', () => {
  it('serves cached resampled candles offline and restores full DB state from .db backup', async () => {
    const primaryDbPath = createTempDbPath('primary.db');
    const backupDbPath = createTempDbPath('backup.db');

    const db1 = new TradingDatabase(primaryDbPath);
    await db1.init();

    const hourlyCandles: Candle[] = [
      { time: BASE_TIME, open: 9800, high: 9850, low: 9780, close: 9830, volume: 1000 },
      { time: BASE_TIME + 3600, open: 9830, high: 9900, low: 9820, close: 9890, volume: 1200 },
      { time: BASE_TIME + 7200, open: 9890, high: 9950, low: 9870, close: 9940, volume: 1400 },
      { time: BASE_TIME + 10800, open: 9940, high: 10000, low: 9920, close: 9980, volume: 1600 },
    ];
    const candles2h = resampleCandles(hourlyCandles, '2h');
    const candles4h = resampleCandles(hourlyCandles, '4h');
    expect(candles2h).toHaveLength(2);
    expect(candles4h).toHaveLength(1);

    db1.upsertCachedCandles('XU100.IS', '2h', candles2h);
    db1.upsertCachedCandles('XU100.IS', '4h', candles4h);
    db1.upsertDrawing({
      id: 'drw-bkp-1',
      symbol: 'XU100.IS',
      toolType: 'avp',
      points: [{ time: BASE_TIME, price: 9800 }],
      style: { ...getDefaultDrawingStyle('avp'), extendPocRight: true },
      locked: false,
      visible: true,
      zIndex: 0,
      createdAt: 100,
      updatedAt: 100,
    });
    db1.setAppState('theme', 'light');
    db1.setAppState('activeTimeframe', '2h');
    db1.exportToFile(backupDbPath);

    // Mutate active DB before restoring from backup
    db1.clearCandlesCache('XU100.IS', '2h');
    db1.deleteDrawingsBySymbol('XU100.IS');
    db1.setAppState('theme', 'dark');

    // Import backup, reopen DB, and test offline cache access
    db1.importFromFile(backupDbPath);
    db1.close();

    const db2 = new TradingDatabase(primaryDbPath);
    await db2.init();

    expect(db2.getAppState('theme')).toBe('light');
    expect(db2.getAppState('activeTimeframe')).toBe('2h');
    expect(db2.listDrawingsBySymbol('XU100.IS')).toHaveLength(1);
    expect(db2.listDrawingsBySymbol('XU100.IS')[0].toolType).toBe('avp');

    const offlineService = new MarketDataService(db2, {
      fetchBinanceCandles: async () => {
        throw new Error('Network down');
      },
      fetchYahooCandles: async () => {
        throw new Error('Network down');
      },
    });

    const cached2h = await offlineService.fetchCandles('XU100.IS', '2h', 'bist');
    expect(cached2h.offline).toBe(true);
    expect(cached2h.fromCache).toBe(true);
    expect(cached2h.provider).toBe('cache');
    expect(cached2h.candles).toHaveLength(2);
    expect(cached2h.candles[1].close).toBe(9980);

    db2.close();
  });
});
