import {
  Activity,
  CandlestickChart,
  DatabaseBackup,
  LineChart,
  Moon,
  PanelRight,
  Plus,
  Redo2,
  Search,
  Sun,
  Undo2,
} from 'lucide-react';
import {
  formatSymbolDisplayName,
  isTryDenominatedSymbol,
  isUsdTrySymbol,
} from '../../shared/symbolUtils';
import { TIMEFRAMES, type ChartType, type ThemeMode, type Timeframe } from '../../shared/types';

interface TopBarProps {
  symbol: string;
  marketLabel: string;
  timeframe: Timeframe;
  chartType: ChartType;
  theme: ThemeMode;
  sidebarOpen: boolean;
  isCurrentInWatchlist: boolean;
  onOpenSymbolSearch: () => void;
  onOpenIndicators: () => void;
  onSwitchCurrency: (currency: 'TRY' | 'USD') => void;
  onAddCurrentToWatchlist: () => void;
  onTimeframeChange: (tf: Timeframe) => void;
  onChartTypeChange: (type: ChartType) => void;
  onToggleTheme: () => void;
  onOpenBackup: () => void;
  onToggleSidebar: () => void;
}

export function TopBar({
  symbol,
  marketLabel,
  timeframe,
  chartType,
  theme,
  sidebarOpen,
  isCurrentInWatchlist,
  onOpenSymbolSearch,
  onOpenIndicators,
  onSwitchCurrency,
  onAddCurrentToWatchlist,
  onTimeframeChange,
  onChartTypeChange,
  onToggleTheme,
  onOpenBackup,
  onToggleSidebar,
}: TopBarProps) {
  const showCurrencySwitch = isTryDenominatedSymbol(symbol);
  const isUsd = isUsdTrySymbol(symbol);

  return (
    <header className="top-bar">
      <div className="top-bar-group">
        <button className="tv-btn symbol-btn" onClick={onOpenSymbolSearch} title="Symbol Search">
          <Search size={14} />
          <span>{formatSymbolDisplayName(symbol)}</span>
          <span className="market-badge">{isUsd ? `${marketLabel} · USD` : marketLabel}</span>
        </button>

        {showCurrencySwitch && (
          <div className="currency-switch" role="group" aria-label="Quote Currency">
            <button
              className={`currency-btn ${!isUsd ? 'is-active' : ''}`}
              onClick={() => onSwitchCurrency('TRY')}
              title="View in TRY"
            >
              TRY
            </button>
            <button
              className={`currency-btn ${isUsd ? 'is-active' : ''}`}
              onClick={() => onSwitchCurrency('USD')}
              title="View in USD (via USDTRY)"
            >
              USD
            </button>
          </div>
        )}

        {!isCurrentInWatchlist && (
          <button
            className="tv-btn icon-only"
            onClick={onAddCurrentToWatchlist}
            title={`Add ${formatSymbolDisplayName(symbol)} to Watchlist`}
          >
            <Plus size={14} />
          </button>
        )}

        <div className="top-divider" />

        <div className="top-bar-group" role="group" aria-label="Timeframes">
          {TIMEFRAMES.map((tf) => (
            <button
              key={tf}
              className={`tv-btn ${timeframe === tf ? 'is-active' : ''}`}
              onClick={() => onTimeframeChange(tf)}
            >
              {tf}
            </button>
          ))}
        </div>

        <div className="top-divider" />

        <div className="top-bar-group" role="group" aria-label="Chart Type">
          <button
            className={`tv-btn ${chartType === 'candles' ? 'is-active' : ''}`}
            onClick={() => onChartTypeChange('candles')}
            title="Candles"
          >
            <CandlestickChart size={15} />
            <span>Candles</span>
          </button>
          <button
            className={`tv-btn ${chartType === 'line' ? 'is-active' : ''}`}
            onClick={() => onChartTypeChange('line')}
            title="Line"
          >
            <LineChart size={15} />
            <span>Line</span>
          </button>
        </div>

        <div className="top-divider" />

        <button className="tv-btn" onClick={onOpenIndicators} title="Manage Indicators">
          <Activity size={15} />
          <span>Indicators</span>
        </button>

        <div className="top-divider" />

        <button className="tv-btn icon-only is-muted" title="Undo (Ctrl+Z)" disabled>
          <Undo2 size={15} />
        </button>
        <button className="tv-btn icon-only is-muted" title="Redo (Ctrl+Y)" disabled>
          <Redo2 size={15} />
        </button>
      </div>

      <div className="top-bar-group">
        <button
          className="tv-btn"
          onClick={onOpenBackup}
          title="Export / Import SQLite Backup"
        >
          <DatabaseBackup size={15} />
          <span>Backup</span>
        </button>

        <button
          className="tv-btn"
          onClick={onToggleTheme}
          title={theme === 'dark' ? 'Switch to Light Theme' : 'Switch to Dark Theme'}
        >
          {theme === 'dark' ? <Sun size={15} /> : <Moon size={15} />}
          <span>{theme === 'dark' ? 'Light' : 'Dark'}</span>
        </button>

        <button
          className={`tv-btn icon-only ${sidebarOpen ? 'is-active' : ''}`}
          onClick={onToggleSidebar}
          title="Toggle Right Panel"
        >
          <PanelRight size={16} />
        </button>
      </div>
    </header>
  );
}
