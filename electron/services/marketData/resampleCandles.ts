import type { Candle } from '../../../shared/types';

const BUCKET_SECONDS: Record<'2h' | '4h', number> = {
  '2h': 7200,
  '4h': 14400,
};

function normalizeSorted(candles: Candle[]): Candle[] {
  if (candles.length === 0) {
    return [];
  }
  const byTime = new Map<number, Candle>();
  for (const c of candles) {
    if (
      Number.isFinite(c.time) &&
      Number.isFinite(c.open) &&
      Number.isFinite(c.high) &&
      Number.isFinite(c.low) &&
      Number.isFinite(c.close)
    ) {
      byTime.set(c.time, {
        time: c.time,
        open: c.open,
        high: c.high,
        low: c.low,
        close: c.close,
        volume: Number.isFinite(c.volume) ? c.volume : 0,
      });
    }
  }
  return Array.from(byTime.values()).sort((a, b) => a.time - b.time);
}

/**
 * Resamples 1h candles into deterministic UTC-aligned 2h or 4h OHLCV candles.
 */
export function resampleCandles(candles: Candle[], target: '2h' | '4h'): Candle[] {
  const sorted = normalizeSorted(candles);
  if (sorted.length === 0) {
    return [];
  }

  const bucketSize = BUCKET_SECONDS[target];
  const buckets = new Map<number, Candle>();

  for (const c of sorted) {
    const bucketTime = Math.floor(c.time / bucketSize) * bucketSize;
    const existing = buckets.get(bucketTime);
    if (!existing) {
      buckets.set(bucketTime, {
        time: bucketTime,
        open: c.open,
        high: c.high,
        low: c.low,
        close: c.close,
        volume: c.volume,
      });
    } else {
      existing.high = Math.max(existing.high, c.high);
      existing.low = Math.min(existing.low, c.low);
      existing.close = c.close;
      existing.volume += c.volume;
    }
  }

  return Array.from(buckets.values()).sort((a, b) => a.time - b.time);
}

/**
 * Resamples daily candles into canonical UTC-midnight Monday (`1W`) or 1st-of-month (`1M`) bars.
 */
export function resampleDailyToHigherTimeframe(
  candles: Candle[],
  target: '1W' | '1M'
): Candle[] {
  const sorted = normalizeSorted(candles);
  if (sorted.length === 0) {
    return [];
  }

  const buckets = new Map<number, Candle>();

  for (const c of sorted) {
    const d = new Date(c.time * 1000);
    const y = d.getUTCFullYear();
    const m = d.getUTCMonth();
    const day = d.getUTCDate();

    let bucketTime: number;
    if (target === '1W') {
      const dow = d.getUTCDay(); // 0=Sun..6=Sat
      const diffToMonday = (dow + 6) % 7;
      bucketTime = Math.floor(Date.UTC(y, m, day - diffToMonday) / 1000);
    } else {
      bucketTime = Math.floor(Date.UTC(y, m, 1) / 1000);
    }

    const existing = buckets.get(bucketTime);
    if (!existing) {
      buckets.set(bucketTime, {
        time: bucketTime,
        open: c.open,
        high: c.high,
        low: c.low,
        close: c.close,
        volume: c.volume,
      });
    } else {
      existing.high = Math.max(existing.high, c.high);
      existing.low = Math.min(existing.low, c.low);
      existing.close = c.close;
      existing.volume += c.volume;
    }
  }

  return Array.from(buckets.values()).sort((a, b) => a.time - b.time);
}

export function mergeCandles(existing: Candle[], incoming: Candle[]): Candle[] {
  if (existing.length === 0) {
    return normalizeSorted(incoming);
  }
  if (incoming.length === 0) {
    return normalizeSorted(existing);
  }
  const map = new Map<number, Candle>();
  for (const c of existing) {
    map.set(c.time, c);
  }
  for (const c of incoming) {
    map.set(c.time, c);
  }
  return normalizeSorted(Array.from(map.values()));
}
