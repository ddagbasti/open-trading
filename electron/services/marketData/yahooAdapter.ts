import type { Candle, Quote, SymbolInfo, Timeframe } from '../../../shared/types';
import { resampleCandles, resampleDailyToHigherTimeframe } from './resampleCandles';
import { detectMarketType } from './router';

const YAHOO_HEADERS = {
  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
  Accept: 'application/json',
};

const REQUEST_TIMEOUT_MS = 8000;

interface YahooChartResponse {
  chart?: {
    result?: Array<{
      meta?: {
        symbol?: string;
        exchangeTimezoneName?: string;
        gmtoffset?: number;
        dataGranularity?: string;
        regularMarketPrice?: number;
        chartPreviousClose?: number;
        previousClose?: number;
        regularMarketTime?: number;
      };
      timestamp?: number[];
      indicators?: {
        quote?: Array<{
          open?: Array<number | null>;
          high?: Array<number | null>;
          low?: Array<number | null>;
          close?: Array<number | null>;
          volume?: Array<number | null>;
        }>;
      };
    }>;
    error?: { description?: string } | null;
  };
}

async function fetchYahooChartRaw(
  symbol: string,
  interval: string,
  range: string
): Promise<YahooChartResponse> {
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(
    symbol
  )}?interval=${encodeURIComponent(interval)}&range=${encodeURIComponent(range)}`;

  const res = await fetch(url, {
    headers: YAHOO_HEADERS,
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });

  if (!res.ok) {
    throw new Error(`Yahoo HTTP ${res.status}`);
  }

  return (await res.json()) as YahooChartResponse;
}

const tzFormatterCache = new Map<string, Intl.DateTimeFormat>();

function getExchangeCalendarDate(
  unixSec: number,
  tzName?: string,
  gmtoffset?: number
): { year: number; month: number; day: number } {
  if (tzName) {
    try {
      let fmt = tzFormatterCache.get(tzName);
      if (!fmt) {
        fmt = new Intl.DateTimeFormat('en-CA', {
          timeZone: tzName,
          year: 'numeric',
          month: '2-digit',
          day: '2-digit',
        });
        tzFormatterCache.set(tzName, fmt);
      }
      const parts = fmt.formatToParts(new Date(unixSec * 1000));
      let year = 0;
      let month = 0;
      let day = 0;
      for (const p of parts) {
        if (p.type === 'year') year = Number(p.value);
        else if (p.type === 'month') month = Number(p.value);
        else if (p.type === 'day') day = Number(p.value);
      }
      if (year > 0 && month > 0 && day > 0) {
        return { year, month, day };
      }
    } catch {
      // Fallback to gmtoffset below if timezone string is invalid
    }
  }

  const offset = typeof gmtoffset === 'number' && Number.isFinite(gmtoffset) ? gmtoffset : 0;
  const shifted = new Date((unixSec + offset) * 1000);
  return {
    year: shifted.getUTCFullYear(),
    month: shifted.getUTCMonth() + 1,
    day: shifted.getUTCDate(),
  };
}

/**
 * Normalizes Yahoo Finance raw bars:
 * - For `1D` / `1W` / `1M`: maps timestamps via exchange local calendar date into
 *   canonical UTC `00:00` buckets (Monday for `1W`, 1st of month for `1M`) and merges
 *   Yahoo's live `regularMarketTime` tail snapshot into the active bar.
 * - For `15m` / `1h`: deduplicates timestamps and merges a trailing intra-bar live snapshot.
 */
export function normalizeYahooCandles(
  candles: Candle[],
  timeframe: Exclude<Timeframe, '2h' | '4h'>,
  exchangeTimezoneName?: string,
  gmtoffset?: number
): Candle[] {
  if (candles.length === 0) {
    return [];
  }

  const sorted = candles.slice().sort((a, b) => a.time - b.time);

  if (timeframe === '1D' || timeframe === '1W' || timeframe === '1M') {
    const buckets = new Map<number, Candle>();
    for (const c of sorted) {
      const { year, month, day } = getExchangeCalendarDate(
        c.time,
        exchangeTimezoneName,
        gmtoffset
      );
      let bucketTime: number;
      if (timeframe === '1D') {
        bucketTime = Math.floor(Date.UTC(year, month - 1, day) / 1000);
      } else if (timeframe === '1W') {
        const dow = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
        const diffToMonday = (dow + 6) % 7;
        bucketTime = Math.floor(Date.UTC(year, month - 1, day - diffToMonday) / 1000);
      } else {
        bucketTime = Math.floor(Date.UTC(year, month - 1, 1) / 1000);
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

  const byTime = new Map<number, Candle>();
  for (const c of sorted) {
    byTime.set(c.time, { ...c });
  }
  const out = Array.from(byTime.values()).sort((a, b) => a.time - b.time);
  const intervalSec = timeframe === '15m' ? 900 : 3600;

  if (out.length >= 2) {
    const last = out[out.length - 1];
    const prev = out[out.length - 2];
    if (last.time - prev.time < intervalSec) {
      prev.high = Math.max(prev.high, last.high);
      prev.low = Math.min(prev.low, last.low);
      prev.close = last.close;
      prev.volume += last.volume;
      out.pop();
    }
  }

  return out;
}

function extractCandles(
  payload: YahooChartResponse,
  timeframe?: Exclude<Timeframe, '2h' | '4h'>
): Candle[] {
  const result = payload.chart?.result?.[0];
  if (!result || !Array.isArray(result.timestamp)) {
    return [];
  }
  const quote = result.indicators?.quote?.[0];
  if (!quote) {
    return [];
  }

  const timestamps = result.timestamp;
  const opens = quote.open ?? [];
  const highs = quote.high ?? [];
  const lows = quote.low ?? [];
  const closes = quote.close ?? [];
  const volumes = quote.volume ?? [];

  const byTime = new Map<number, Candle>();
  for (let i = 0; i < timestamps.length; i += 1) {
    const t = timestamps[i];
    const o = opens[i];
    const h = highs[i];
    const l = lows[i];
    const c = closes[i];
    const v = volumes[i];

    if (
      typeof t !== 'number' ||
      o == null ||
      h == null ||
      l == null ||
      c == null ||
      !Number.isFinite(o) ||
      !Number.isFinite(h) ||
      !Number.isFinite(l) ||
      !Number.isFinite(c)
    ) {
      continue;
    }

    byTime.set(t, {
      time: t,
      open: o,
      high: h,
      low: l,
      close: c,
      volume: typeof v === 'number' && Number.isFinite(v) ? v : 0,
    });
  }

  const raw = Array.from(byTime.values()).sort((a, b) => a.time - b.time);
  if (!timeframe) {
    return raw;
  }
  return normalizeYahooCandles(
    raw,
    timeframe,
    result.meta?.exchangeTimezoneName,
    result.meta?.gmtoffset
  );
}

export async function fetchYahooCandles(symbol: string, timeframe: Timeframe): Promise<Candle[]> {
  const cleanSymbol = symbol.trim();

  if (timeframe === '2h' || timeframe === '4h') {
    const hourly = await fetchYahooCandles(cleanSymbol, '1h');
    return resampleCandles(hourly, timeframe);
  }

  const mapping: Record<
    Exclude<Timeframe, '2h' | '4h'>,
    { interval: string; range: string; fallbackRange?: string }
  > = {
    '15m': { interval: '15m', range: '60d', fallbackRange: '30d' },
    '1h': { interval: '1h', range: '730d', fallbackRange: '1y' },
    '1D': { interval: '1d', range: '10y', fallbackRange: '5y' },
    '1W': { interval: '1wk', range: '20y', fallbackRange: '10y' },
    '1M': { interval: '1mo', range: '20y', fallbackRange: '10y' },
  };

  const spec = mapping[timeframe];
  let payload: YahooChartResponse;
  try {
    payload = await fetchYahooChartRaw(cleanSymbol, spec.interval, spec.range);
  } catch (err) {
    if (spec.fallbackRange) {
      payload = await fetchYahooChartRaw(cleanSymbol, spec.interval, spec.fallbackRange);
    } else {
      throw err;
    }
  }

  const actualGranularity = payload.chart?.result?.[0]?.meta?.dataGranularity;
  if (
    (timeframe === '1W' && actualGranularity && actualGranularity !== '1wk') ||
    (timeframe === '1M' && actualGranularity && actualGranularity !== '1mo')
  ) {
    const daily = await fetchYahooCandles(cleanSymbol, '1D');
    return resampleDailyToHigherTimeframe(daily, timeframe);
  }

  return extractCandles(payload, timeframe);
}

export async function fetchYahooQuote(symbol: string): Promise<Quote | null> {
  const payload = await fetchYahooChartRaw(symbol, '1d', '5d');
  const result = payload.chart?.result?.[0];
  if (!result) {
    return null;
  }

  const candles = extractCandles(payload);
  const meta = result.meta ?? {};
  const lastCandle = candles[candles.length - 1];
  const prevCandle = candles.length >= 2 ? candles[candles.length - 2] : undefined;

  const price =
    typeof meta.regularMarketPrice === 'number' && Number.isFinite(meta.regularMarketPrice)
      ? meta.regularMarketPrice
      : lastCandle?.close;

  if (typeof price !== 'number' || !Number.isFinite(price)) {
    return null;
  }

  const prevCloseCandidate =
    prevCandle?.close ??
    (typeof meta.previousClose === 'number' ? meta.previousClose : undefined) ??
    (typeof meta.chartPreviousClose === 'number' ? meta.chartPreviousClose : undefined) ??
    price;

  const change = price - prevCloseCandidate;
  const changePercent = prevCloseCandidate !== 0 ? (change / prevCloseCandidate) * 100 : 0;

  return {
    symbol,
    price,
    change,
    changePercent,
    timestamp:
      typeof meta.regularMarketTime === 'number'
        ? meta.regularMarketTime
        : lastCandle?.time ?? Math.floor(Date.now() / 1000),
    provider: 'yahoo',
  };
}

export async function fetchYahooQuotes(symbols: string[]): Promise<Record<string, Quote>> {
  const unique = Array.from(new Set(symbols.map((s) => s.trim()).filter(Boolean)));
  const result: Record<string, Quote> = {};
  const CONCURRENCY = 4;

  for (let i = 0; i < unique.length; i += CONCURRENCY) {
    const batch = unique.slice(i, i + CONCURRENCY);
    const settled = await Promise.allSettled(batch.map((sym) => fetchYahooQuote(sym)));
    settled.forEach((entry, idx) => {
      if (entry.status === 'fulfilled' && entry.value) {
        result[batch[idx]] = entry.value;
      }
    });
  }

  return result;
}

export async function searchYahooSymbols(query: string): Promise<SymbolInfo[]> {
  const trimmed = query.trim();
  if (!trimmed) {
    return [];
  }

  const url = `https://query1.finance.yahoo.com/v1/finance/search?q=${encodeURIComponent(
    trimmed
  )}&quotesCount=15&newsCount=0`;

  const res = await fetch(url, {
    headers: YAHOO_HEADERS,
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  if (!res.ok) {
    throw new Error(`Yahoo search HTTP ${res.status}`);
  }

  const data = (await res.json()) as {
    quotes?: Array<{
      symbol?: string;
      shortname?: string;
      longname?: string;
      exchDisp?: string;
      exchange?: string;
      quoteType?: string;
    }>;
  };

  return (data.quotes ?? [])
    .filter((q) => Boolean(q.symbol))
    .map((q) => {
      const sym = q.symbol!;
      const marketType =
        q.quoteType === 'CRYPTOCURRENCY' ? 'crypto' : detectMarketType(sym);
      return {
        symbol: sym,
        displayName: sym.replace(/\.IS$/, ''),
        name: q.shortname || q.longname || sym,
        exchange: q.exchDisp || q.exchange || 'YAHOO',
        marketType,
        provider: 'yahoo' as const,
      };
    });
}
