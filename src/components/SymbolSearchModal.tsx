import { useEffect, useState } from 'react';
import { Plus, Search, X } from 'lucide-react';
import {
  formatSymbolDisplayName,
  isTryDenominatedSymbol,
  isUsdTrySymbol,
  toUsdTrySymbol,
} from '../../shared/symbolUtils';
import type { SymbolInfo, WatchlistData } from '../../shared/types';

interface SymbolSearchModalProps {
  open: boolean;
  watchlist: WatchlistData;
  targetGroupName?: string;
  onClose: () => void;
  onSelectSymbol: (symbol: string, marketLabel: string) => void;
  onAddToWatchlist: (item: SymbolInfo) => Promise<void>;
}

const MARKET_LABEL_MAP = {
  bist: 'BIST',
  crypto: 'CRYPTO',
  us: 'US',
  commodity: 'COMMODITY',
} as const;

export function SymbolSearchModal({
  open,
  watchlist,
  targetGroupName,
  onClose,
  onSelectSymbol,
  onAddToWatchlist,
}: SymbolSearchModalProps) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<SymbolInfo[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!open) {
      return;
    }
    setQuery('');
    setResults([]);
  }, [open]);

  useEffect(() => {
    if (!open) {
      return;
    }
    const trimmed = query.trim();
    if (!trimmed) {
      setResults([]);
      return;
    }

    const timer = setTimeout(() => {
      if (!window.tradingAPI?.market) {
        return;
      }
      setLoading(true);
      window.tradingAPI.market
        .searchSymbols(trimmed)
        .then(setResults)
        .catch(() => setResults([]))
        .finally(() => setLoading(false));
    }, 300);

    return () => clearTimeout(timer);
  }, [open, query]);

  if (!open) {
    return null;
  }

  const existingSymbols = new Set(watchlist.items.map((item) => item.symbol.toUpperCase()));

  const buildUsdVariant = (item: SymbolInfo): SymbolInfo => {
    const usdSym = toUsdTrySymbol(item.symbol);
    return {
      ...item,
      symbol: usdSym,
      displayName: formatSymbolDisplayName(usdSym),
      name: `${item.name} (USD via USDTRY)`,
      exchange: `${item.exchange} · USD`,
    };
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card modal-card-wide" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div className="modal-title">
            <Search size={16} />
            <span>Symbol Search</span>
            {targetGroupName && (
              <span className="market-badge">Adding to: {targetGroupName}</span>
            )}
          </div>
          <button className="tv-btn icon-only" onClick={onClose} title="Close">
            <X size={16} />
          </button>
        </div>

        <div className="modal-body">
          <div className="search-input-wrap">
            <Search size={14} className="search-input-icon" />
            <input
              autoFocus
              className="search-input"
              placeholder="Search BIST (THYAO, THYAO/USDTRY), US (AAPL), Crypto (BTCUSDT), Gold (GC=F)..."
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>

          <div className="search-results-list">
            {loading && <div className="search-hint">Searching markets...</div>}
            {!loading && query.trim() && results.length === 0 && (
              <div className="search-hint">No matching symbols found.</div>
            )}
            {!loading && !query.trim() && (
              <div className="search-hint">
                Type a ticker or company name. For TRY stocks, use <strong>/USDTRY</strong> or
                click USD on any BIST result.
              </div>
            )}
            {!loading &&
              results.map((item) => {
                const inWatchlist = existingSymbols.has(item.symbol.toUpperCase());
                const canOfferUsd =
                  isTryDenominatedSymbol(item.symbol) && !isUsdTrySymbol(item.symbol);
                const usdItem = canOfferUsd ? buildUsdVariant(item) : null;
                const usdInWatchlist = usdItem
                  ? existingSymbols.has(usdItem.symbol.toUpperCase())
                  : false;

                return (
                  <div
                    key={`${item.provider}-${item.symbol}`}
                    className="search-result-row"
                    onClick={() => {
                      onSelectSymbol(item.symbol, MARKET_LABEL_MAP[item.marketType]);
                      onClose();
                    }}
                  >
                    <div className="search-result-main">
                      <span className="search-result-sym">{item.displayName}</span>
                      <span className="search-result-name">{item.name}</span>
                    </div>
                    <div className="search-result-right">
                      <span className="market-badge">{item.exchange}</span>
                      {usdItem && (
                        <>
                          <button
                            className="mini-action-btn"
                            title={`Open ${usdItem.displayName} Chart`}
                            onClick={(e) => {
                              e.stopPropagation();
                              onSelectSymbol(usdItem.symbol, 'BIST');
                              onClose();
                            }}
                          >
                            USD
                          </button>
                          <button
                            className="mini-action-btn"
                            title={
                              usdInWatchlist
                                ? `${usdItem.displayName} already in Watchlist`
                                : `Add ${usdItem.displayName} to Watchlist`
                            }
                            disabled={usdInWatchlist}
                            onClick={(e) => {
                              e.stopPropagation();
                              void onAddToWatchlist(usdItem);
                            }}
                          >
                            + USD
                          </button>
                        </>
                      )}
                      <button
                        className="tv-btn icon-only"
                        title={inWatchlist ? 'Already in Watchlist' : 'Add to Watchlist'}
                        disabled={inWatchlist}
                        onClick={(e) => {
                          e.stopPropagation();
                          void onAddToWatchlist(item);
                        }}
                      >
                        <Plus size={14} />
                      </button>
                    </div>
                  </div>
                );
              })}
          </div>
        </div>
      </div>
    </div>
  );
}
