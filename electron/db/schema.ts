import type {
  IndicatorSettingRecord,
  MarketType,
} from '../../shared/types';

export const SCHEMA_VERSION = 3;

export const REQUIRED_TABLES = [
  'drawings',
  'drawing_defaults',
  'drawing_templates',
  'watchlist_groups',
  'watchlist_items',
  'indicator_settings',
  'candles_cache',
  'app_state',
] as const;

export const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS schema_meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS drawings (
  id TEXT PRIMARY KEY,
  symbol TEXT NOT NULL,
  tool_type TEXT NOT NULL,
  pane TEXT NOT NULL DEFAULT 'main',
  timeframe TEXT,
  points_json TEXT NOT NULL,
  style_json TEXT NOT NULL,
  locked INTEGER NOT NULL DEFAULT 0,
  visible INTEGER NOT NULL DEFAULT 1,
  z_index INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_drawings_symbol ON drawings(symbol, z_index);

CREATE TABLE IF NOT EXISTS drawing_defaults (
  tool_type TEXT PRIMARY KEY,
  style_json TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS drawing_templates (
  id TEXT PRIMARY KEY,
  tool_type TEXT NOT NULL,
  name TEXT NOT NULL,
  style_json TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_drawing_templates_tool ON drawing_templates(tool_type, name);

CREATE TABLE IF NOT EXISTS watchlist_groups (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS watchlist_items (
  id TEXT PRIMARY KEY,
  group_id TEXT NOT NULL,
  symbol TEXT NOT NULL,
  display_name TEXT NOT NULL,
  market_type TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  FOREIGN KEY (group_id) REFERENCES watchlist_groups(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_watchlist_items_group ON watchlist_items(group_id, sort_order);

CREATE TABLE IF NOT EXISTS indicator_settings (
  id TEXT PRIMARY KEY,
  indicator_type TEXT NOT NULL,
  config_json TEXT NOT NULL,
  visible INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS candles_cache (
  symbol TEXT NOT NULL,
  timeframe TEXT NOT NULL,
  time INTEGER NOT NULL,
  open REAL NOT NULL,
  high REAL NOT NULL,
  low REAL NOT NULL,
  close REAL NOT NULL,
  volume REAL NOT NULL,
  PRIMARY KEY (symbol, timeframe, time)
);

CREATE INDEX IF NOT EXISTS idx_candles_cache_lookup ON candles_cache(symbol, timeframe, time);

CREATE TABLE IF NOT EXISTS app_state (
  key TEXT PRIMARY KEY,
  value_json TEXT NOT NULL
);
`;

export interface SeedWatchlistGroup {
  id: string;
  name: string;
  sortOrder: number;
  items: Array<{
    id: string;
    symbol: string;
    displayName: string;
    marketType: MarketType;
  }>;
}

export const SEED_WATCHLIST_GROUPS: readonly SeedWatchlistGroup[] = [
  {
    id: 'grp-bist',
    name: 'BIST',
    sortOrder: 0,
    items: [
      { id: 'wl-xu100', symbol: 'XU100.IS', displayName: 'XU100', marketType: 'bist' },
      { id: 'wl-thyao', symbol: 'THYAO.IS', displayName: 'THYAO', marketType: 'bist' },
      { id: 'wl-akbnk', symbol: 'AKBNK.IS', displayName: 'AKBNK', marketType: 'bist' },
    ],
  },
  {
    id: 'grp-crypto',
    name: 'Crypto',
    sortOrder: 1,
    items: [
      { id: 'wl-btcusdt', symbol: 'BTCUSDT', displayName: 'BTCUSDT', marketType: 'crypto' },
      { id: 'wl-ethusdt', symbol: 'ETHUSDT', displayName: 'ETHUSDT', marketType: 'crypto' },
      { id: 'wl-solusdt', symbol: 'SOLUSDT', displayName: 'SOLUSDT', marketType: 'crypto' },
    ],
  },
  {
    id: 'grp-us',
    name: 'US',
    sortOrder: 2,
    items: [
      { id: 'wl-aapl', symbol: 'AAPL', displayName: 'AAPL', marketType: 'us' },
      { id: 'wl-nvda', symbol: 'NVDA', displayName: 'NVDA', marketType: 'us' },
      { id: 'wl-spy', symbol: 'SPY', displayName: 'SPY', marketType: 'us' },
    ],
  },
  {
    id: 'grp-commodities',
    name: 'Commodities',
    sortOrder: 3,
    items: [
      { id: 'wl-gcf', symbol: 'GC=F', displayName: 'GOLD (GC=F)', marketType: 'commodity' },
      { id: 'wl-xauusd', symbol: 'XAUUSD=X', displayName: 'XAUUSD', marketType: 'commodity' },
    ],
  },
] as const;

export const SEED_INDICATORS: readonly IndicatorSettingRecord[] = [
  {
    id: 'ema-20',
    indicatorType: 'ema',
    config: { period: 20, color: '#2962ff', lineWidth: 1.5 },
    visible: true,
  },
  {
    id: 'ema-50',
    indicatorType: 'ema',
    config: { period: 50, color: '#ff9800', lineWidth: 1.5 },
    visible: true,
  },
  {
    id: 'ema-80',
    indicatorType: 'ema',
    config: { period: 80, color: '#e91e63', lineWidth: 1.5 },
    visible: true,
  },
  {
    id: 'ema-200',
    indicatorType: 'ema',
    config: { period: 200, color: '#9c27b0', lineWidth: 1.8 },
    visible: true,
  },
  {
    id: 'rsi-default',
    indicatorType: 'rsi',
    config: {
      period: 14,
      maPeriod: 14,
      maType: 'SMA',
      color: '#7e57c2',
      maColor: '#f5c542',
      upperBand: 70,
      lowerBand: 30,
    },
    visible: true,
  },
  {
    id: 'obv-default',
    indicatorType: 'obv',
    config: {
      color: '#26a69a',
      lineWidth: 2,
      showMa: false,
      maPeriod: 20,
      maType: 'SMA',
      maColor: '#f5c542',
    },
    visible: false,
  },
  {
    id: 'volume-default',
    indicatorType: 'volume',
    config: {
      upColor: 'rgba(8, 153, 129, 0.45)',
      downColor: 'rgba(242, 54, 69, 0.45)',
    },
    visible: true,
  },
] as const;

export const SEED_APP_STATE: Readonly<Record<string, unknown>> = {
  theme: 'dark',
  activeSymbol: 'XU100.IS',
  activeMarketLabel: 'BIST',
  activeTimeframe: '1D',
  chartType: 'candles',
  logScale: false,
  symbolLogScale: {},
  autoScale: true,
  sidebarOpen: true,
  sidebarTab: 'watchlist',
  magnetEnabled: false,
  windowBounds: { width: 1440, height: 900, isMaximized: false },
  favoriteTools: ['trend_line', 'horizontal_line', 'fib_retracement', 'frvp', 'avp'],
  favoritesBarPosition: { x: 14, y: 64 },
};
