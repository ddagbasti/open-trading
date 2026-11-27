import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { TradingDatabase } from '../electron/db/database';
import { MarketDataService } from '../electron/services/marketData/marketDataService';
import { convertCandlesToUsd, convertQuoteToUsd } from '../electron/services/marketData/usdConversion';
import {
  formatSymbolDisplayName,
  getBaseSymbol,
  isTryDenominatedSymbol,
  isUsdTrySymbol,
  parseSearchQuery,
  toTrySymbol,
  toUsdTrySymbol,
} from '../shared/symbolUtils';
import type { Candle, DrawingRecord, Quote } from '../shared/types';

const tempDirs: string[] = [];

function createTempDbPath(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tradingdd-usd-'));
  tempDirs.push(dir);
  return path.join(dir, 'usd.db');
}

afterEach(() => {
  while (tempDirs.length > 0) {
    fs.rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe('USDTRY symbol helpers & conversion (T3.6)', () => {
  it('parses and formats TRY vs USDTRY symbols cleanly', () => {
    expect(isTryDenominatedSymbol('THYAO.IS')).toBe(true);
    expect(isTryDenominatedSymbol('THYAO.IS/USDTRY')).toBe(true);
    expect(isTryDenominatedSymbol('BTCUSDT')).toBe(false);

    expect(isUsdTrySymbol('THYAO.IS')).toBe(false);
    expect(isUsdTrySymbol('THYAO.IS/USDTRY')).toBe(true);

    expect(toUsdTrySymbol('THYAO.IS')).toBe('THYAO.IS/USDTRY');
    expect(toTrySymbol('THYAO.IS/USDTRY')).toBe('THYAO.IS');
    expect(getBaseSymbol('XU100.IS/USDTRY')).toBe('XU100.IS');

    expect(formatSymbolDisplayName('THYAO.IS')).toBe('THYAO');
    expect(formatSymbolDisplayName('THYAO.IS/USDTRY')).toBe('THYAO/USDTRY');

    expect(parseSearchQuery('THYAO/USDTRY')).toEqual({ baseQuery: 'THYAO', wantsUsd: true });
    expect(parseSearchQuery('XU100/USD')).toEqual({ baseQuery: 'XU100', wantsUsd: true });
    expect(parseSearchQuery('THYAO')).toEqual({ baseQuery: 'THYAO', wantsUsd: false });
  });

  it('converts TRY OHLCV candles to USD using time-aligned TRY=X candles', () => {
    const base: Candle[] = [
      { time: 1704067200, open: 300, high: 330, low: 290, close: 320, volume: 1000 },
      { time: 1704153600, open: 320, high: 340, low: 310, close: 336, volume: 1500 },
    ];
    // FX timestamp slightly earlier than second BIST bar
    const fx: Candle[] = [
      { time: 1704067200, open: 30, high: 30, low: 30, close: 30, volume: 0 },
      { time: 1704150000, open: 32, high: 32, low: 32, close: 32, volume: 0 },
    ];

    const usd = convertCandlesToUsd(base, fx);
    expect(usd).toHaveLength(2);
    expect(usd[0].open).toBeCloseTo(10, 6);
    expect(usd[0].high).toBeCloseTo(11, 6);
    expect(usd[0].low).toBeCloseTo(290 / 30, 6);
    expect(usd[0].close).toBeCloseTo(320 / 30, 6);
    expect(usd[0].volume).toBe(1000);

    expect(usd[1].open).toBeCloseTo(10, 6);
    expect(usd[1].close).toBeCloseTo(10.5, 6);
    expect(usd[1].high).toBeGreaterThanOrEqual(Math.max(usd[1].open, usd[1].close));
    expect(usd[1].low).toBeLessThanOrEqual(Math.min(usd[1].open, usd[1].close));
  });

  it('converts TRY quote to USD quote including daily change percentage', () => {
    const baseQuote: Quote = {
      symbol: 'THYAO.IS',
      price: 330, // prev close = 300 (+10%)
      change: 30,
      changePercent: 10,
      timestamp: 1000,
      provider: 'yahoo',
    };
    const fxQuote: Quote = {
      symbol: 'TRY=X',
      price: 33, // prev close = 30 (+10%)
      change: 3,
      changePercent: 10,
      timestamp: 1005,
      provider: 'yahoo',
    };

    const usdQuote = convertQuoteToUsd(baseQuote, fxQuote, 'THYAO.IS/USDTRY');
    expect(usdQuote.symbol).toBe('THYAO.IS/USDTRY');
    expect(usdQuote.price).toBeCloseTo(10, 6);
    expect(usdQuote.change).toBeCloseTo(0, 6);
    expect(usdQuote.changePercent).toBeCloseTo(0, 6);
  });
});

describe('USDTRY cache, quotes, watchlist & drawing isolation (T3.6)', () => {
  it('isolates drawings, candles cache, and watchlist entries between THYAO.IS and THYAO.IS/USDTRY', async () => {
    const db = new TradingDatabase(createTempDbPath());
    await db.init();

    // Watchlist can store both THYAO (TRY) and THYAO/USDTRY (USD) separately
    const tryItem = db.addWatchlistItem({
      groupId: 'grp-bist',
      symbol: 'THYAO.IS',
      displayName: 'THYAO',
      marketType: 'bist',
    });
    const usdItem = db.addWatchlistItem({
      groupId: 'grp-bist',
      symbol: 'THYAO.IS/USDTRY',
      displayName: 'THYAO/USDTRY',
      marketType: 'bist',
    });

    const wl = db.getWatchlist();
    expect(wl.items.some((i) => i.id === tryItem.id && i.symbol === 'THYAO.IS')).toBe(true);
    expect(wl.items.some((i) => i.id === usdItem.id && i.symbol === 'THYAO.IS/USDTRY')).toBe(true);

    // Drawings isolation: TRY drawings must never appear on USDTRY chart and vice versa
    const tryDrawing: DrawingRecord = {
      id: 'd-try-1',
      symbol: 'THYAO.IS',
      toolType: 'horizontal_line',
      points: [{ time: 1704067200, price: 320 }],
      style: { color: '#2962ff', label: 'TRY Resistance' },
      locked: false,
      visible: true,
      zIndex: 0,
      createdAt: 100,
      updatedAt: 100,
    };
    const usdDrawing: DrawingRecord = {
      id: 'd-usd-1',
      symbol: 'THYAO.IS/USDTRY',
      toolType: 'trend_line',
      points: [
        { time: 1704067200, price: 8.5 },
        { time: 1704153600, price: 10.2 },
      ],
      style: { color: '#089981' },
      locked: false,
      visible: true,
      zIndex: 0,
      createdAt: 100,
      updatedAt: 100,
    };
    db.upsertDrawing(tryDrawing);
    db.upsertDrawing(usdDrawing);

    expect(db.listDrawingsBySymbol('THYAO.IS').map((d) => d.id)).toEqual(['d-try-1']);
    expect(db.listDrawingsBySymbol('THYAO.IS/USDTRY').map((d) => d.id)).toEqual(['d-usd-1']);

    // MarketDataService synthetic fetch + quotes + offline fallback
    const service = new MarketDataService(db, {
      fetchYahooCandles: async (sym) => {
        if (sym === 'THYAO.IS') {
          return [{ time: 1704067200, open: 300, high: 330, low: 295, close: 320, volume: 500 }];
        }
        if (sym === 'TRY=X') {
          return [{ time: 1704067200, open: 32, high: 32, low: 32, close: 32, volume: 0 }];
        }
        return [];
      },
      fetchYahooQuotes: async (syms) => {
        const out: Record<string, Quote> = {};
        for (const s of syms) {
          if (s === 'THYAO.IS') {
            out[s] = { symbol: s, price: 320, change: 0, changePercent: 0, timestamp: 1, provider: 'yahoo' };
          } else if (s === 'TRY=X') {
            out[s] = { symbol: s, price: 32, change: 0, changePercent: 0, timestamp: 1, provider: 'yahoo' };
          }
        }
        return out;
      },
    });

    const resUsd = await service.fetchCandles('THYAO.IS/USDTRY', '1D', 'bist');
    expect(resUsd.offline).toBe(false);
    expect(resUsd.candles).toHaveLength(1);
    expect(resUsd.candles[0].close).toBeCloseTo(10, 6);

    const quotes = await service.getQuotes([
      { symbol: 'THYAO.IS', marketType: 'bist' },
      { symbol: 'THYAO.IS/USDTRY', marketType: 'bist' },
    ]);
    expect(quotes['THYAO.IS']?.price).toBeCloseTo(320, 6);
    expect(quotes['THYAO.IS/USDTRY']?.price).toBeCloseTo(10, 6);

    // Offline cache serves USDTRY candles independently
    const offlineService = new MarketDataService(db, {
      fetchYahooCandles: async () => {
        throw new Error('Offline');
      },
    });
    const resOffline = await offlineService.fetchCandles('THYAO.IS/USDTRY', '1D', 'bist');
    expect(resOffline.offline).toBe(true);
    expect(resOffline.fromCache).toBe(true);
    expect(resOffline.candles[0].close).toBeCloseTo(10, 6);

    db.close();
  });
});
