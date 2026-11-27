import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { TradingDatabase } from '../electron/db/database';
import { MarketDataService } from '../electron/services/marketData/marketDataService';
import { resampleCandles } from '../electron/services/marketData/resampleCandles';
import { detectMarketType, routeProvider, toYahooCryptoSymbol } from '../electron/services/marketData/router';
import type { Candle } from '../shared/types';

const tempDirs: string[] = [];

function createTempDbPath(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tradingdd-mkt-'));
  tempDirs.push(dir);
  return path.join(dir, 'mkt.db');
}

afterEach(() => {
  while (tempDirs.length > 0) {
    fs.rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe('Market router & resampleCandles (Phase 3)', () => {
  it('routes symbols to the expected market type and provider', () => {
    expect(detectMarketType('XU100.IS')).toBe('bist');
    expect(detectMarketType('BTCUSDT')).toBe('crypto');
    expect(detectMarketType('AAPL')).toBe('us');
    expect(detectMarketType('GC=F')).toBe('commodity');
    expect(detectMarketType('XAUUSD=X')).toBe('commodity');

    expect(routeProvider('BTCUSDT')).toBe('binance');
    expect(routeProvider('XU100.IS')).toBe('yahoo');
    expect(toYahooCryptoSymbol('BTCUSDT')).toBe('BTC-USD');
    expect(toYahooCryptoSymbol('ETHUSDC')).toBe('ETH-USD');
  });

  it('resamples 1h candles accurately into 2h and 4h buckets', () => {
    // 2024-01-01 00:00:00 UTC = 1704067200 (divisible by 14400)
    const base = 1704067200;
    const hourly: Candle[] = [
      { time: base + 7200, open: 105, high: 112, low: 101, close: 108, volume: 30 },
      { time: base, open: 100, high: 110, low: 98, close: 105, volume: 20 },
      { time: base + 3600, open: 105, high: 115, low: 103, close: 106, volume: 25 },
      { time: base + 10800, open: 108, high: 120, low: 104, close: 118, volume: 40 },
      // duplicate timestamp override check
      { time: base + 10800, open: 108, high: 122, low: 104, close: 119, volume: 45 },
    ];

    const res2h = resampleCandles(hourly, '2h');
    expect(res2h).toHaveLength(2);
    expect(res2h[0]).toEqual({
      time: base,
      open: 100,
      high: 115,
      low: 98,
      close: 106,
      volume: 45,
    });
    expect(res2h[1]).toEqual({
      time: base + 7200,
      open: 105,
      high: 122,
      low: 101,
      close: 119,
      volume: 75,
    });

    const res4h = resampleCandles(hourly, '4h');
    expect(res4h).toHaveLength(1);
    expect(res4h[0]).toEqual({
      time: base,
      open: 100,
      high: 122,
      low: 98,
      close: 119,
      volume: 120,
    });
  });
});

describe('MarketDataService cache-first, fallback & offline mode', () => {
  it('falls back from Binance to Yahoo <BASE>-USD and serves cached candles when offline', async () => {
    const db = new TradingDatabase(createTempDbPath());
    await db.init();

    const sampleCandles: Candle[] = [
      { time: 1704067200, open: 42000, high: 42500, low: 41800, close: 42300, volume: 1000 },
      { time: 1704070800, open: 42300, high: 43000, low: 42200, close: 42900, volume: 1200 },
    ];

    const onlineService = new MarketDataService(db, {
      fetchBinanceCandles: async () => {
        throw new Error('ECONNRESET');
      },
      fetchYahooCandles: async (sym) => {
        expect(sym).toBe('BTC-USD');
        return sampleCandles;
      },
    });

    const resOnline = await onlineService.fetchCandles('BTCUSDT', '1h', 'crypto');
    expect(resOnline.offline).toBe(false);
    expect(resOnline.provider).toBe('yahoo');
    expect(resOnline.warning).toContain('BTC-USD');
    expect(resOnline.candles).toHaveLength(2);

    // Offline service should serve persisted SQLite cache
    const offlineService = new MarketDataService(db, {
      fetchBinanceCandles: async () => {
        throw new Error('Offline');
      },
      fetchYahooCandles: async () => {
        throw new Error('Offline');
      },
    });

    const resOffline = await offlineService.fetchCandles('BTCUSDT', '1h', 'crypto');
    expect(resOffline.offline).toBe(true);
    expect(resOffline.fromCache).toBe(true);
    expect(resOffline.provider).toBe('cache');
    expect(resOffline.candles).toHaveLength(2);
    expect(resOffline.candles[1].close).toBe(42900);

    db.close();
  });

  it('falls back to Yahoo crypto quotes when Binance ticker is unreachable', async () => {
    const db = new TradingDatabase(createTempDbPath());
    await db.init();

    const service = new MarketDataService(db, {
      fetchBinanceQuotes: async () => {
        throw new Error('ECONNRESET');
      },
      fetchYahooQuotes: async (symbols) => {
        const out: Record<string, { symbol: string; price: number; change: number; changePercent: number; timestamp: number; provider: 'yahoo' }> = {};
        for (const s of symbols) {
          out[s] = {
            symbol: s,
            price: s === 'BTC-USD' ? 95000 : 10200,
            change: 150,
            changePercent: 1.5,
            timestamp: 1704070800,
            provider: 'yahoo',
          };
        }
        return out;
      },
    });

    const quotes = await service.getQuotes([
      { symbol: 'BTCUSDT', marketType: 'crypto' },
      { symbol: 'XU100.IS', marketType: 'bist' },
    ]);

    expect(quotes.BTCUSDT?.price).toBe(95000);
    expect(quotes['XU100.IS']?.price).toBe(10200);

    db.close();
  });
});
