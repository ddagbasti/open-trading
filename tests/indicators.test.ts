import { describe, expect, it } from 'vitest';
import { calculateEMA, calculateRSI } from '../src/engine/indicators';
import type { Candle } from '../shared/types';

function makeCandles(closes: number[]): Candle[] {
  return closes.map((close, idx) => ({
    time: 1704067200 + idx * 86400,
    open: close,
    high: close + 1,
    low: close - 1,
    close,
    volume: 1000 + idx * 10,
  }));
}

describe('Indicator calculations (Phase 4)', () => {
  it('computes EMA seeded with SMA and returns empty when insufficient bars', () => {
    expect(calculateEMA(makeCandles([10, 11]), 5)).toEqual([]);

    // Closes: 10, 12, 14 (SMA3 = 12), then 16 (k = 2/(3+1) = 0.5 -> 14)
    const ema3 = calculateEMA(makeCandles([10, 12, 14, 16]), 3);
    expect(ema3).toHaveLength(2);
    expect(ema3[0].value).toBeCloseTo(12, 6);
    expect(ema3[1].value).toBeCloseTo(14, 6);
  });

  it('computes Wilder RSI edge cases (all gains, all losses, flat) and RSI-based MA', () => {
    const rising = makeCandles(Array.from({ length: 20 }, (_, i) => 100 + i));
    const resUp = calculateRSI(rising, 14, 3, 'SMA');
    expect(resUp.rsi).toHaveLength(6);
    expect(resUp.rsi[0].value).toBe(100);
    expect(resUp.ma).toHaveLength(4);
    expect(resUp.ma[0].value).toBe(100);

    const falling = makeCandles(Array.from({ length: 20 }, (_, i) => 100 - i));
    const resDown = calculateRSI(falling, 14, 3, 'SMA');
    expect(resDown.rsi[0].value).toBe(0);

    const flat = makeCandles(Array.from({ length: 20 }, () => 50));
    const resFlat = calculateRSI(flat, 14, 3, 'SMA');
    expect(resFlat.rsi[0].value).toBe(50);

    // Mixed series with both SMA and EMA modes for RSI-based MA
    const mixed = makeCandles([
      44, 44.34, 44.09, 43.61, 44.33, 44.83, 45.1, 45.42, 45.84, 46.08, 45.89, 46.03,
      45.61, 46.28, 46.28, 46.0, 46.03, 46.41, 46.22, 45.64,
    ]);
    const resMixedSma = calculateRSI(mixed, 14, 3, 'SMA');
    const resMixedEma = calculateRSI(mixed, 14, 3, 'EMA');
    expect(resMixedSma.rsi).toHaveLength(6);
    expect(resMixedSma.rsi[0].value).toBeCloseTo((3.62 / (3.62 + 1.34)) * 100, 6);
    expect(resMixedSma.rsi[1].value).toBeLessThan(resMixedSma.rsi[0].value);
    expect(resMixedSma.ma).toHaveLength(4);
    expect(resMixedEma.ma).toHaveLength(4);
  });
});
