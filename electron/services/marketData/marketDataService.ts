import {
  formatSymbolDisplayName,
  FX_USDTRY_SYMBOL,
  getBaseSymbol,
  isUsdTrySymbol,
  parseSearchQuery,
  toUsdTrySymbol,
} from '../../../shared/symbolUtils';
import type {
  Candle,
  CandlesLoadResult,
  LiveCandleUpdate,
  MarketType,
  Quote,
  SymbolInfo,
  Timeframe,
} from '../../../shared/types';
import type { TradingDatabase } from '../../db/database';
import {
  fetchBinanceCandles,
  fetchBinanceQuotes,
  searchBinanceSymbols,
  subscribeBinanceKline,
} from './binanceAdapter';
import { mergeCandles } from './resampleCandles';
import { detectMarketType, routeProvider, toYahooCryptoSymbol } from './router';
import { convertCandlesToUsd, convertQuoteToUsd } from './usdConversion';
import {
  fetchYahooCandles,
  fetchYahooQuotes,
  searchYahooSymbols,
} from './yahooAdapter';

export interface MarketDataDeps {
  fetchBinanceCandles: typeof fetchBinanceCandles;
  fetchBinanceQuotes: typeof fetchBinanceQuotes;
  searchBinanceSymbols: typeof searchBinanceSymbols;
  subscribeBinanceKline: typeof subscribeBinanceKline;
  fetchYahooCandles: typeof fetchYahooCandles;
  fetchYahooQuotes: typeof fetchYahooQuotes;
  searchYahooSymbols: typeof searchYahooSymbols;
}

const DEFAULT_DEPS: MarketDataDeps = {
  fetchBinanceCandles,
  fetchBinanceQuotes,
  searchBinanceSymbols,
  subscribeBinanceKline,
  fetchYahooCandles,
  fetchYahooQuotes,
  searchYahooSymbols,
};

const POLL_INTERVAL_MS = 30_000;

export class MarketDataService {
  private readonly db: TradingDatabase;
  private readonly deps: MarketDataDeps;
  private activeCleanup: (() => void) | null = null;

  constructor(db: TradingDatabase, deps: Partial<MarketDataDeps> = {}) {
    this.db = db;
    this.deps = { ...DEFAULT_DEPS, ...deps };
  }

  getCachedCandles(symbol: string, timeframe: Timeframe): Candle[] {
    return this.db.getCachedCandles(symbol, timeframe);
  }

  async fetchCandles(
    symbol: string,
    timeframe: Timeframe,
    marketType?: MarketType
  ): Promise<CandlesLoadResult> {
    const cached = this.db.getCachedCandles(symbol, timeframe);

    // Synthetic USD-denominated TRY instrument (e.g. THYAO.IS/USDTRY)
    if (isUsdTrySymbol(symbol)) {
      const baseSymbol = getBaseSymbol(symbol);
      try {
        const [baseCandles, fxCandles] = await Promise.all([
          this.deps.fetchYahooCandles(baseSymbol, timeframe),
          this.deps.fetchYahooCandles(FX_USDTRY_SYMBOL, timeframe),
        ]);
        const usdCandles = convertCandlesToUsd(baseCandles, fxCandles);
        if (usdCandles.length > 0) {
          this.db.upsertCachedCandles(symbol, timeframe, usdCandles);
        }
        return {
          symbol,
          timeframe,
          candles: mergeCandles(cached, usdCandles),
          provider: 'yahoo',
          fromCache: false,
          offline: false,
        };
      } catch {
        return {
          symbol,
          timeframe,
          candles: cached,
          provider: 'cache',
          fromCache: true,
          offline: true,
          warning: 'Offline — showing cached USD-converted candles',
        };
      }
    }

    const primary = routeProvider(symbol, marketType);

    if (primary === 'binance') {
      try {
        const fresh = await this.deps.fetchBinanceCandles(symbol, timeframe);
        if (fresh.length > 0) {
          this.db.upsertCachedCandles(symbol, timeframe, fresh);
        }
        return {
          symbol,
          timeframe,
          candles: mergeCandles(cached, fresh),
          provider: 'binance',
          fromCache: false,
          offline: false,
        };
      } catch {
        const fallbackSymbol = toYahooCryptoSymbol(symbol);
        try {
          const fallbackCandles = await this.deps.fetchYahooCandles(fallbackSymbol, timeframe);
          if (fallbackCandles.length > 0) {
            this.db.upsertCachedCandles(symbol, timeframe, fallbackCandles);
          }
          return {
            symbol,
            timeframe,
            candles: mergeCandles(cached, fallbackCandles),
            provider: 'yahoo',
            fromCache: false,
            offline: false,
            warning: `Binance unreachable — using Yahoo Finance (${fallbackSymbol})`,
          };
        } catch {
          return {
            symbol,
            timeframe,
            candles: cached,
            provider: 'cache',
            fromCache: true,
            offline: true,
            warning: 'Offline — showing cached candles',
          };
        }
      }
    }

    try {
      const fresh = await this.deps.fetchYahooCandles(symbol, timeframe);
      if (fresh.length > 0) {
        this.db.upsertCachedCandles(symbol, timeframe, fresh);
      }
      return {
        symbol,
        timeframe,
        candles: mergeCandles(cached, fresh),
        provider: 'yahoo',
        fromCache: false,
        offline: false,
      };
    } catch {
      return {
        symbol,
        timeframe,
        candles: cached,
        provider: 'cache',
        fromCache: true,
        offline: true,
        warning: 'Offline — showing cached candles',
      };
    }
  }

  async searchSymbols(query: string): Promise<SymbolInfo[]> {
    const { baseQuery, wantsUsd } = parseSearchQuery(query);
    if (!baseQuery) {
      return [];
    }

    const [yahooRes, binanceRes] = await Promise.allSettled([
      this.deps.searchYahooSymbols(baseQuery),
      wantsUsd ? Promise.resolve([]) : this.deps.searchBinanceSymbols(baseQuery),
    ]);

    const seen = new Set<string>();
    const combined: SymbolInfo[] = [];

    const addItems = (items: SymbolInfo[]) => {
      for (const item of items) {
        const resolved =
          wantsUsd && item.marketType === 'bist'
            ? {
                ...item,
                symbol: toUsdTrySymbol(item.symbol),
                displayName: formatSymbolDisplayName(toUsdTrySymbol(item.symbol)),
                name: `${item.name} (USD via USDTRY)`,
                exchange: `${item.exchange} · USD`,
              }
            : item;

        const key = resolved.symbol.toUpperCase();
        if (!seen.has(key)) {
          seen.add(key);
          combined.push(resolved);
        }
      }
    };

    if (binanceRes.status === 'fulfilled') addItems(binanceRes.value);
    if (yahooRes.status === 'fulfilled') addItems(yahooRes.value);

    return combined.slice(0, 20);
  }

  async getQuotes(
    items: Array<{ symbol: string; marketType?: MarketType }>
  ): Promise<Record<string, Quote>> {
    const binanceItems: string[] = [];
    const yahooDirectItems = new Set<string>();
    const usdTryItems: Array<{ symbol: string; baseSymbol: string }> = [];

    for (const item of items) {
      if (isUsdTrySymbol(item.symbol)) {
        const baseSymbol = getBaseSymbol(item.symbol);
        usdTryItems.push({ symbol: item.symbol, baseSymbol });
        yahooDirectItems.add(baseSymbol);
        yahooDirectItems.add(FX_USDTRY_SYMBOL);
        continue;
      }

      const mType = item.marketType ?? detectMarketType(item.symbol);
      if (mType === 'crypto' && !item.symbol.includes('-')) {
        binanceItems.push(item.symbol);
      } else {
        yahooDirectItems.add(item.symbol);
      }
    }

    const output: Record<string, Quote> = {};

    if (binanceItems.length > 0) {
      try {
        const bQuotes = await this.deps.fetchBinanceQuotes(binanceItems);
        Object.assign(output, bQuotes);
      } catch {
        const mapped = binanceItems.map((orig) => ({
          orig,
          yahooSym: toYahooCryptoSymbol(orig),
        }));
        try {
          const fallbackQuotes = await this.deps.fetchYahooQuotes(mapped.map((m) => m.yahooSym));
          for (const pair of mapped) {
            const q = fallbackQuotes[pair.yahooSym];
            if (q) {
              output[pair.orig] = { ...q, symbol: pair.orig };
            }
          }
        } catch {
          // Offline — skip
        }
      }
    }

    if (yahooDirectItems.size > 0) {
      try {
        const yQuotes = await this.deps.fetchYahooQuotes(Array.from(yahooDirectItems));
        Object.assign(output, yQuotes);

        const fxQuote = yQuotes[FX_USDTRY_SYMBOL];
        if (fxQuote) {
          for (const item of usdTryItems) {
            const baseQuote = yQuotes[item.baseSymbol];
            if (baseQuote) {
              output[item.symbol] = convertQuoteToUsd(baseQuote, fxQuote, item.symbol);
            }
          }
        }
      } catch {
        // Offline — skip
      }
    }

    return output;
  }

  subscribeLive(
    symbol: string,
    timeframe: Timeframe,
    marketType: MarketType | undefined,
    onUpdate: (update: LiveCandleUpdate) => void
  ): void {
    this.unsubscribeLive();

    let disposed = false;
    let pollTimer: NodeJS.Timeout | null = null;
    let wsCleanup: (() => void) | null = null;

    const startPolling = (providerKind: 'yahoo' | 'binance') => {
      if (disposed || pollTimer) return;
      const targetSym =
        providerKind === 'binance' ? toYahooCryptoSymbol(symbol) : symbol;

      const pollOnce = async () => {
        if (disposed) return;
        try {
          let last: Candle | undefined;
          if (isUsdTrySymbol(targetSym)) {
            const [baseCandles, fxCandles] = await Promise.all([
              this.deps.fetchYahooCandles(getBaseSymbol(targetSym), timeframe),
              this.deps.fetchYahooCandles(FX_USDTRY_SYMBOL, timeframe),
            ]);
            const usdCandles = convertCandlesToUsd(baseCandles, fxCandles);
            last = usdCandles[usdCandles.length - 1];
          } else {
            const candles = await this.deps.fetchYahooCandles(targetSym, timeframe);
            last = candles[candles.length - 1];
          }

          if (last && !disposed) {
            this.db.upsertCachedCandles(symbol, timeframe, [last]);
            onUpdate({
              symbol,
              timeframe,
              candle: last,
              provider: 'yahoo',
            });
          }
        } catch {
          // Keep silent during transient network drops
        }
      };

      pollTimer = setInterval(() => {
        void pollOnce();
      }, POLL_INTERVAL_MS);
    };

    const primary = routeProvider(symbol, marketType);
    if (primary === 'binance') {
      wsCleanup = this.deps.subscribeBinanceKline(
        symbol,
        timeframe,
        (candle) => {
          if (disposed) return;
          this.db.upsertCachedCandles(symbol, timeframe, [candle]);
          onUpdate({
            symbol,
            timeframe,
            candle,
            provider: 'binance',
          });
        },
        () => {
          if (!disposed) {
            wsCleanup?.();
            wsCleanup = null;
            startPolling('binance');
          }
        }
      );
    } else {
      startPolling('yahoo');
    }

    this.activeCleanup = () => {
      disposed = true;
      if (wsCleanup) {
        wsCleanup();
        wsCleanup = null;
      }
      if (pollTimer) {
        clearInterval(pollTimer);
        pollTimer = null;
      }
    };
  }

  unsubscribeLive(): void {
    if (this.activeCleanup) {
      this.activeCleanup();
      this.activeCleanup = null;
    }
  }

  dispose(): void {
    this.unsubscribeLive();
  }
}
