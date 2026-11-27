import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Logical } from 'lightweight-charts';
import { afterEach, describe, expect, it } from 'vitest';
import { TradingDatabase } from '../electron/db/database';
import { SCHEMA_VERSION } from '../electron/db/schema';
import { resampleDailyToHigherTimeframe } from '../electron/services/marketData/resampleCandles';
import { normalizeYahooCandles } from '../electron/services/marketData/yahooAdapter';
import type { Candle, DrawingRecord } from '../shared/types';
import {
  interpolateLogicalToX,
  isDrawingVisibleInTimeframe,
} from '../src/engine/drawingCoords';
import { getDefaultDrawingStyle } from '../src/engine/drawingTypes';
import {
  formatChartCrosshairTime,
  formatChartTickMark,
  formatVerticalLineAxisTime,
} from '../src/engine/timeFormat';
import { selectRangeCandles } from '../src/engine/volumeProfile';

const tempDirs: string[] = [];

function createTempDbPath(fileName = 'fixes.db'): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tradingdd-fix-'));
  tempDirs.push(dir);
  return path.join(dir, fileName);
}

afterEach(() => {
  while (tempDirs.length > 0) {
    fs.rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe('Yahoo 1W / 1M normalization, canonical dates & live-tail deduplication', () => {
  it('normalizes BIST 1M bars to the 1st of month and merges live tail into active month', () => {
    const raw: Candle[] = [
      // 2026-09-30T21:00:00Z = 2026-10-01 00:00:00 TRT
      { time: Date.UTC(2026, 8, 30, 21, 0, 0) / 1000, open: 100, high: 110, low: 95, close: 105, volume: 1000 },
      // 2026-10-31T21:00:00Z = 2026-11-01 00:00:00 TRT
      { time: Date.UTC(2026, 9, 31, 21, 0, 0) / 1000, open: 105, high: 115, low: 102, close: 112, volume: 800 },
      // Live tail snapshot inside November 2026
      { time: Date.UTC(2026, 10, 27, 10, 43, 50) / 1000, open: 111, high: 120, low: 101, close: 118, volume: 200 },
    ];

    const normalized = normalizeYahooCandles(raw, '1M', 'Europe/Istanbul', 10800);
    expect(normalized).toHaveLength(2);
    expect(normalized[0].time).toBe(Date.UTC(2026, 9, 1, 0, 0, 0) / 1000);
    expect(normalized[1]).toEqual({
      time: Date.UTC(2026, 10, 1, 0, 0, 0) / 1000,
      open: 105,
      high: 120,
      low: 101,
      close: 118,
      volume: 1000,
    });
  });

  it('normalizes BIST 1W bars to Monday UTC 00:00 and merges live tail into active week', () => {
    const raw: Candle[] = [
      // 2026-11-22T21:00:00Z = 2026-11-23 00:00:00 TRT (Monday)
      { time: Date.UTC(2026, 10, 22, 21, 0, 0) / 1000, open: 11000, high: 11200, low: 10800, close: 10900, volume: 5000 },
      // Friday 2026-11-27 live tail
      { time: Date.UTC(2026, 10, 27, 10, 43, 50) / 1000, open: 10900, high: 11300, low: 10750, close: 11250, volume: 500 },
    ];

    const normalized = normalizeYahooCandles(raw, '1W', 'Europe/Istanbul', 10800);
    expect(normalized).toHaveLength(1);
    const monday = new Date(normalized[0].time * 1000);
    expect(monday.getUTCDay()).toBe(1); // Monday
    expect(normalized[0].time).toBe(Date.UTC(2026, 10, 23, 0, 0, 0) / 1000);
    expect(normalized[0].open).toBe(11000);
    expect(normalized[0].high).toBe(11300);
    expect(normalized[0].low).toBe(10750);
    expect(normalized[0].close).toBe(11250);
    expect(normalized[0].volume).toBe(5500);
  });

  it('handles DST shifts (TRY=X Europe/London) and merges intraday live tail snapshots', () => {
    const fxMonthly: Candle[] = [
      // 2026-09-30T23:00:00Z = 2026-10-01 00:00:00 BST (UTC+1)
      { time: Date.UTC(2026, 8, 30, 23, 0, 0) / 1000, open: 34, high: 35, low: 33.8, close: 34.5, volume: 0 },
      { time: Date.UTC(2026, 10, 1, 0, 0, 0) / 1000, open: 34.5, high: 36, low: 34.2, close: 35.4, volume: 0 },
    ];
    const normFx = normalizeYahooCandles(fxMonthly, '1M', 'Europe/London', 0);
    expect(normFx.map((c) => c.time)).toEqual([
      Date.UTC(2026, 9, 1, 0, 0, 0) / 1000,
      Date.UTC(2026, 10, 1, 0, 0, 0) / 1000,
    ]);

    const intraday: Candle[] = [
      { time: Date.UTC(2026, 10, 27, 9, 0, 0) / 1000, open: 100, high: 102, low: 99, close: 101, volume: 50 },
      { time: Date.UTC(2026, 10, 27, 10, 0, 0) / 1000, open: 101, high: 103, low: 100, close: 102, volume: 60 },
      { time: Date.UTC(2026, 10, 27, 10, 35, 27) / 1000, open: 102, high: 105, low: 101, close: 104, volume: 20 },
    ];
    const normHourly = normalizeYahooCandles(intraday, '1h', 'UTC', 0);
    expect(normHourly).toHaveLength(2);
    expect(normHourly[1].time).toBe(Date.UTC(2026, 10, 27, 10, 0, 0) / 1000);
    expect(normHourly[1].high).toBe(105);
    expect(normHourly[1].close).toBe(104);
    expect(normHourly[1].volume).toBe(80);
  });

  it('resamples daily candles into canonical 1W (Monday) and 1M (1st) buckets', () => {
    const daily: Candle[] = [
      // Wed 2026-11-25, Thu 2026-11-26, Mon 2026-11-30, Tue 2026-12-01
      { time: Date.UTC(2026, 10, 25) / 1000, open: 10, high: 12, low: 9, close: 11, volume: 100 },
      { time: Date.UTC(2026, 10, 26) / 1000, open: 11, high: 15, low: 10, close: 14, volume: 200 },
      { time: Date.UTC(2026, 10, 30) / 1000, open: 14, high: 16, low: 13, close: 15, volume: 150 },
      { time: Date.UTC(2026, 11, 1) / 1000, open: 15, high: 18, low: 14, close: 17, volume: 250 },
    ];

    const weekly = resampleDailyToHigherTimeframe(daily, '1W');
    expect(weekly).toHaveLength(2);
    expect(weekly[0].time).toBe(Date.UTC(2026, 10, 23) / 1000); // Mon Nov 23
    expect(weekly[1].time).toBe(Date.UTC(2026, 10, 30) / 1000); // Mon Nov 30
    expect(weekly[0].volume).toBe(300);

    const monthly = resampleDailyToHigherTimeframe(daily, '1M');
    expect(monthly).toHaveLength(2);
    expect(monthly[0].time).toBe(Date.UTC(2026, 10, 1) / 1000); // Nov 1
    expect(monthly[1].time).toBe(Date.UTC(2026, 11, 1) / 1000); // Dec 1
    expect(monthly[0].volume).toBe(450);
  });
});

describe('SQLite v1 -> v2 cache-cleanup migration', () => {
  it('clears stale v1 candles_cache once while preserving drawings and app_state', async () => {
    const dbPath = createTempDbPath('migrate.db');
    const db1 = new TradingDatabase(dbPath);
    await db1.init();

    db1.upsertCachedCandles('BTCUSDT', '1W', [
      { time: 1704067200, open: 100, high: 110, low: 90, close: 105, volume: 10 },
    ]);
    db1.upsertDrawing({
      id: 'keep-drawing',
      symbol: 'BTCUSDT',
      toolType: 'trend_line',
      points: [
        { time: 1704067200, price: 100 },
        { time: 1704672000, price: 110 },
      ],
      style: getDefaultDrawingStyle('trend_line'),
      locked: false,
      visible: true,
      zIndex: 0,
      createdAt: 1,
      updatedAt: 1,
    });
    db1.setAppState('theme', 'light');
    db1.flushSync(true);

    // Simulate legacy v1 database by downgrading schema_meta version to '1'
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (db1 as any).db.run("UPDATE schema_meta SET value = '1' WHERE key = 'version';");
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (db1 as any).dirty = true;
    db1.close();

    // Reopen -> migrates v1 -> v2, clears candles_cache, keeps drawings & app_state
    const db2 = new TradingDatabase(dbPath);
    await db2.init();
    expect(SCHEMA_VERSION).toBe(2);
    expect(db2.getCachedCandles('BTCUSDT', '1W')).toHaveLength(0);
    expect(db2.listDrawingsBySymbol('BTCUSDT')).toHaveLength(1);
    expect(db2.getAppState('theme')).toBe('light');

    // Insert fresh v2 candles and reopen again -> must NOT clear candles_cache on v2
    db2.upsertCachedCandles('BTCUSDT', '1W', [
      { time: 1704067200, open: 200, high: 210, low: 190, close: 205, volume: 20 },
    ]);
    db2.close();

    const db3 = new TradingDatabase(dbPath);
    await db3.init();
    expect(db3.getCachedCandles('BTCUSDT', '1W')).toHaveLength(1);
    db3.close();
  });
});

describe('TRT (UTC+3) formatting & cross-timeframe drawing visibility/interpolation', () => {
  it('formats intraday charts in TRT (+03:00) and 1W/1M in canonical calendar dates', () => {
    const tIntraday = Date.UTC(2026, 10, 27, 10, 0, 0) / 1000; // 10:00 UTC -> 13:00 TRT
    expect(formatChartCrosshairTime(tIntraday, '1h')).toBe("27 Nov '26  13:00");
    expect(formatChartTickMark(tIntraday, 3, '1h')).toBe('13:00');
    expect(formatVerticalLineAxisTime(tIntraday, '15m')).toBe('27 Nov 13:00');

    const tMonthly = Date.UTC(2026, 10, 1, 0, 0, 0) / 1000; // 2026-11-01
    expect(formatChartCrosshairTime(tMonthly, '1M')).toBe("01 Nov '26");
    expect(formatVerticalLineAxisTime(tMonthly, '1M')).toBe("01 Nov '26");

    const tWeekly = Date.UTC(2026, 10, 23, 0, 0, 0) / 1000; // Mon 2026-11-23
    expect(formatChartCrosshairTime(tWeekly, '1W')).toBe("Mon 23 Nov '26");
  });

  it('interpolates fractional logical coordinates instead of returning 0 like raw LWC v5', () => {
    // Reproduces Lightweight Charts v5: !Number.isInteger(index) => 0
    const mockTimeScale = {
      logicalToCoordinate: (logical: Logical) =>
        Number.isInteger(logical) ? 100 + Number(logical) * 20 : 0,
    };

    expect(interpolateLogicalToX(mockTimeScale, 132)).toBe(100 + 132 * 20);
    expect(interpolateLogicalToX(mockTimeScale, 132.25)).toBeCloseTo(100 + 132.25 * 20, 6);
    expect(interpolateLogicalToX(mockTimeScale, 132.25)).not.toBe(0);
  });

  it('hides only volume profiles older than loaded candles or FRVP smaller than 1 bar', () => {
    const weeklyCandles: Candle[] = Array.from({ length: 10 }, (_, i) => ({
      time: Date.UTC(2026, 8, 7 + i * 7) / 1000,
      open: 100,
      high: 110,
      low: 90,
      close: 105,
      volume: 1000,
    }));
    const interval = 604800;

    const makeDrw = (
      toolType: DrawingRecord['toolType'],
      points: DrawingRecord['points']
    ): DrawingRecord => ({
      id: `d-${toolType}`,
      symbol: 'BTCUSDT',
      toolType,
      points,
      style: getDefaultDrawingStyle(toolType),
      locked: false,
      visible: true,
      zIndex: 0,
      createdAt: 1,
      updatedAt: 1,
    });

    // Non-volume-profile drawings stay visible even if older than candles[0]
    const hLineOld = makeDrw('horizontal_line', [{ time: weeklyCandles[0].time - 86400 * 365, price: 100 }]);
    const trendOld = makeDrw('trend_line', [
      { time: weeklyCandles[0].time - 86400, price: 100 },
      { time: weeklyCandles[2].time, price: 105 },
    ]);
    const rectOld = makeDrw('rectangle', [
      { time: weeklyCandles[0].time - 86400 * 5, price: 100 },
      { time: weeklyCandles[1].time, price: 105 },
    ]);
    expect(isDrawingVisibleInTimeframe(hLineOld, weeklyCandles, interval)).toBe(true);
    expect(isDrawingVisibleInTimeframe(trendOld, weeklyCandles, interval)).toBe(true);
    expect(isDrawingVisibleInTimeframe(rectOld, weeklyCandles, interval)).toBe(true);

    // AVP & FRVP older than candles[0] -> hidden
    const avpOld = makeDrw('avp', [{ time: weeklyCandles[0].time - 86400, price: 100 }]);
    const frvpOld = makeDrw('frvp', [
      { time: weeklyCandles[0].time - 86400 * 10, price: 100 },
      { time: weeklyCandles[2].time, price: 105 },
    ]);
    expect(isDrawingVisibleInTimeframe(avpOld, weeklyCandles, interval)).toBe(false);
    expect(isDrawingVisibleInTimeframe(frvpOld, weeklyCandles, interval)).toBe(false);

    // FRVP < 1 bar wide -> hidden; >= 1 bar wide -> visible
    const frvpNarrow = makeDrw('frvp', [
      { time: weeklyCandles[3].time + 3600, price: 100 },
      { time: weeklyCandles[3].time + 3600 * 12, price: 105 },
    ]);
    const frvpWide = makeDrw('frvp', [
      { time: weeklyCandles[3].time, price: 100 },
      { time: weeklyCandles[5].time, price: 105 },
    ]);
    expect(isDrawingVisibleInTimeframe(frvpNarrow, weeklyCandles, interval)).toBe(false);
    expect(isDrawingVisibleInTimeframe(frvpWide, weeklyCandles, interval)).toBe(true);
  });

  it('persists per-symbol logScale map across SQLite reopen', async () => {
    const dbPath = createTempDbPath('symbol-log.db');
    const db1 = new TradingDatabase(dbPath);
    await db1.init();

    expect(db1.getAppState('symbolLogScale')).toEqual({});
    const logMap = {
      BTCUSDT: true,
      'XU100.IS': false,
      'THYAO.IS/USDTRY': true,
    };
    db1.setAppState('symbolLogScale', logMap);
    db1.close();

    const db2 = new TradingDatabase(dbPath);
    await db2.init();
    expect(db2.getAppState('symbolLogScale')).toEqual(logMap);
    db2.close();
  });

  it('includes enclosing bar in selectRangeCandles when anchor falls mid-bar on higher timeframe', () => {
    const monthly: Candle[] = [
      { time: Date.UTC(2026, 8, 1) / 1000, open: 100, high: 110, low: 95, close: 105, volume: 500 },
      { time: Date.UTC(2026, 9, 1) / 1000, open: 105, high: 120, low: 100, close: 115, volume: 700 },
      { time: Date.UTC(2026, 10, 1) / 1000, open: 115, high: 125, low: 110, close: 120, volume: 600 },
    ];

    // Anchor placed on Oct 7 -> enclosing bar is Oct 1 (index 1)
    const oct7 = Date.UTC(2026, 9, 7) / 1000;
    const selectedAvp = selectRangeCandles(monthly, oct7);
    expect(selectedAvp.map((c) => c.time)).toEqual([monthly[1].time, monthly[2].time]);
  });
});
