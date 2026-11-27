import type { Candle, Quote, SymbolInfo, Timeframe } from '../../../shared/types';

const BINANCE_REST_MIRRORS = [
  'https://data-api.binance.vision',
  'https://api.binance.com',
];

const REQUEST_TIMEOUT_MS = 4500;

const BINANCE_INTERVAL_MAP: Record<Timeframe, string> = {
  '15m': '15m',
  '1h': '1h',
  '2h': '2h',
  '4h': '4h',
  '1D': '1d',
  '1W': '1w',
  '1M': '1M',
};

let exchangeInfoCache: { fetchedAt: number; symbols: SymbolInfo[] } | null = null;
const EXCHANGE_INFO_TTL_MS = 60 * 60 * 1000;

async function fetchFromMirrors(pathWithQuery: string): Promise<unknown> {
  let lastErr: unknown = null;
  for (const base of BINANCE_REST_MIRRORS) {
    try {
      const response = await fetch(`${base}${pathWithQuery}`, {
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
      if (!response.ok) {
        throw new Error(`Binance HTTP ${response.status}`);
      }
      return await response.json();
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error('Binance request failed');
}

export async function fetchBinanceCandles(
  symbol: string,
  timeframe: Timeframe,
  limit = 500
): Promise<Candle[]> {
  const cleanSymbol = symbol.trim().toUpperCase();
  const interval = BINANCE_INTERVAL_MAP[timeframe];
  const raw = (await fetchFromMirrors(
    `/api/v3/klines?symbol=${encodeURIComponent(cleanSymbol)}&interval=${encodeURIComponent(interval)}&limit=${limit}`
  )) as Array<[number, string, string, string, string, string]>;

  if (!Array.isArray(raw)) {
    return [];
  }

  return raw.map((row) => ({
    time: Math.floor(Number(row[0]) / 1000),
    open: Number(row[1]),
    high: Number(row[2]),
    low: Number(row[3]),
    close: Number(row[4]),
    volume: Number(row[5]),
  }));
}

export async function fetchBinanceQuotes(symbols: string[]): Promise<Record<string, Quote>> {
  const unique = Array.from(new Set(symbols.map((s) => s.trim().toUpperCase()).filter(Boolean)));
  if (unique.length === 0) {
    return {};
  }

  const encodedSymbols = encodeURIComponent(JSON.stringify(unique));
  const raw = (await fetchFromMirrors(`/api/v3/ticker/24hr?symbols=${encodedSymbols}`)) as Array<{
    symbol: string;
    lastPrice: string;
    priceChange: string;
    priceChangePercent: string;
    closeTime: number;
  }>;

  const result: Record<string, Quote> = {};
  if (!Array.isArray(raw)) {
    return result;
  }

  for (const item of raw) {
    const price = Number(item.lastPrice);
    if (!Number.isFinite(price)) continue;
    result[item.symbol] = {
      symbol: item.symbol,
      price,
      change: Number(item.priceChange) || 0,
      changePercent: Number(item.priceChangePercent) || 0,
      timestamp: Math.floor((Number(item.closeTime) || Date.now()) / 1000),
      provider: 'binance',
    };
  }
  return result;
}

export async function searchBinanceSymbols(query: string): Promise<SymbolInfo[]> {
  const needle = query.trim().toUpperCase();
  if (!needle) {
    return [];
  }

  const now = Date.now();
  if (!exchangeInfoCache || now - exchangeInfoCache.fetchedAt > EXCHANGE_INFO_TTL_MS) {
    const data = (await fetchFromMirrors('/api/v3/exchangeInfo')) as {
      symbols?: Array<{
        symbol: string;
        baseAsset: string;
        quoteAsset: string;
        status: string;
      }>;
    };

    const parsed: SymbolInfo[] = (data.symbols ?? [])
      .filter((s) => s.status === 'TRADING' && (s.quoteAsset === 'USDT' || s.quoteAsset === 'USDC'))
      .map((s) => ({
        symbol: s.symbol,
        displayName: s.symbol,
        name: `${s.baseAsset} / ${s.quoteAsset}`,
        exchange: 'BINANCE',
        marketType: 'crypto' as const,
        provider: 'binance' as const,
      }));

    exchangeInfoCache = { fetchedAt: now, symbols: parsed };
  }

  return exchangeInfoCache.symbols
    .filter((item) => item.symbol.includes(needle) || item.name.toUpperCase().includes(needle))
    .slice(0, 15);
}

export function subscribeBinanceKline(
  symbol: string,
  timeframe: Timeframe,
  onCandle: (candle: Candle) => void,
  onError: (err: unknown) => void
): () => void {
  const wsCtor = globalThis.WebSocket;
  if (!wsCtor) {
    onError(new Error('WebSocket is unavailable in this runtime'));
    return () => {};
  }

  const streamSymbol = symbol.trim().toLowerCase();
  const interval = BINANCE_INTERVAL_MAP[timeframe];
  const url = `wss://stream.binance.com:9443/ws/${streamSymbol}@kline_${interval}`;

  let closedByClient = false;
  let ws: WebSocket;
  try {
    ws = new wsCtor(url);
  } catch (err) {
    onError(err);
    return () => {};
  }

  ws.addEventListener('message', (event) => {
    try {
      const payload = JSON.parse(String(event.data)) as {
        k?: {
          t: number;
          o: string;
          h: string;
          l: string;
          c: string;
          v: string;
        };
      };
      if (!payload.k) return;
      onCandle({
        time: Math.floor(Number(payload.k.t) / 1000),
        open: Number(payload.k.o),
        high: Number(payload.k.h),
        low: Number(payload.k.l),
        close: Number(payload.k.c),
        volume: Number(payload.k.v),
      });
    } catch {
      // Ignore malformed frame
    }
  });

  ws.addEventListener('error', (err) => {
    if (!closedByClient) {
      onError(err);
    }
  });

  ws.addEventListener('close', () => {
    if (!closedByClient) {
      onError(new Error('Binance WebSocket closed'));
    }
  });

  return () => {
    closedByClient = true;
    try {
      ws.close();
    } catch {
      // Ignore close error
    }
  };
}
