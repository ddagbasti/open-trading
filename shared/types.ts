export type ThemeMode = 'dark' | 'light';

export interface WindowBoundsState {
  x?: number;
  y?: number;
  width: number;
  height: number;
  isMaximized: boolean;
}

export type Timeframe = '15m' | '1h' | '2h' | '4h' | '1D' | '1W' | '1M';

export const TIMEFRAMES: readonly Timeframe[] = [
  '15m',
  '1h',
  '2h',
  '4h',
  '1D',
  '1W',
  '1M',
] as const;

export type ChartType = 'candles' | 'line';

export type MarketType = 'crypto' | 'bist' | 'us' | 'commodity';

export type DrawingToolId =
  | 'cursor'
  | 'trend_line'
  | 'horizontal_line'
  | 'vertical_line'
  | 'parallel_channel'
  | 'fib_retracement'
  | 'frvp'
  | 'avp'
  | 'rectangle'
  | 'long_position'
  | 'short_position'
  | 'measure'
  | 'text';

export type DrawableToolId = Exclude<DrawingToolId, 'cursor'>;

export type DrawingPaneId = 'main' | 'volume' | 'rsi' | 'obv';

export interface DrawingToolMeta {
  id: DrawingToolId;
  label: string;
  shortLabel: string;
  group: 'cursor' | 'lines' | 'fib' | 'volume_profile' | 'shapes' | 'position' | 'annotation';
}

export const DRAWING_TOOLS: readonly DrawingToolMeta[] = [
  { id: 'cursor', label: 'Crosshair / Select', shortLabel: 'Cursor', group: 'cursor' },
  { id: 'trend_line', label: 'Trend Line', shortLabel: 'Trend', group: 'lines' },
  { id: 'horizontal_line', label: 'Horizontal Line', shortLabel: 'H-Line', group: 'lines' },
  { id: 'vertical_line', label: 'Vertical Line', shortLabel: 'V-Line', group: 'lines' },
  { id: 'parallel_channel', label: 'Parallel Channel', shortLabel: 'Channel', group: 'lines' },
  { id: 'fib_retracement', label: 'Fib Retracement', shortLabel: 'Fibo', group: 'fib' },
  { id: 'frvp', label: 'Fixed Range Volume Profile', shortLabel: 'FRVP', group: 'volume_profile' },
  { id: 'avp', label: 'Anchored Volume Profile', shortLabel: 'AVP', group: 'volume_profile' },
  { id: 'rectangle', label: 'Rectangle', shortLabel: 'Rect', group: 'shapes' },
  { id: 'long_position', label: 'Long Position', shortLabel: 'Long', group: 'position' },
  { id: 'short_position', label: 'Short Position', shortLabel: 'Short', group: 'position' },
  { id: 'measure', label: 'Measure', shortLabel: 'Ruler', group: 'annotation' },
  { id: 'text', label: 'Text', shortLabel: 'Text', group: 'annotation' },
] as const;

export interface Candle {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export interface DrawingPoint {
  time: number;
  price: number;
}

export interface DrawingRecord {
  id: string;
  symbol: string;
  toolType: DrawableToolId;
  pane?: DrawingPaneId;
  timeframe?: Timeframe;
  points: DrawingPoint[];
  style: Record<string, unknown>;
  locked: boolean;
  visible: boolean;
  zIndex: number;
  createdAt: number;
  updatedAt: number;
}

export interface DrawingDefaultRecord {
  toolType: DrawableToolId;
  style: Record<string, unknown>;
  updatedAt: number;
}

export interface DrawingTemplateRecord {
  id: string;
  toolType: DrawableToolId;
  name: string;
  style: Record<string, unknown>;
  createdAt: number;
}

export interface WatchlistGroup {
  id: string;
  name: string;
  sortOrder: number;
}

export interface WatchlistItem {
  id: string;
  groupId: string;
  symbol: string;
  displayName: string;
  marketType: MarketType;
  sortOrder: number;
}

export interface WatchlistData {
  groups: WatchlistGroup[];
  items: WatchlistItem[];
}

export type IndicatorType = 'ema' | 'rsi' | 'obv' | 'volume';

export interface IndicatorSettingRecord {
  id: string;
  indicatorType: IndicatorType;
  config: Record<string, unknown>;
  visible: boolean;
}

export interface DbStatus {
  dbPath: string;
  sizeBytes: number;
}

export interface BackupResult {
  ok: boolean;
  canceled?: boolean;
  filePath?: string;
  error?: string;
}

export type DataProvider = 'binance' | 'yahoo' | 'cache';

export interface SymbolInfo {
  symbol: string;
  displayName: string;
  name: string;
  exchange: string;
  marketType: MarketType;
  provider: 'binance' | 'yahoo';
}

export interface Quote {
  symbol: string;
  price: number;
  change: number;
  changePercent: number;
  timestamp: number;
  provider: 'binance' | 'yahoo';
}

export interface CandlesLoadResult {
  symbol: string;
  timeframe: Timeframe;
  candles: Candle[];
  provider: DataProvider;
  fromCache: boolean;
  offline: boolean;
  warning?: string;
}

export interface LiveCandleUpdate {
  symbol: string;
  timeframe: Timeframe;
  candle: Candle;
  provider: 'binance' | 'yahoo';
}

export interface AppInfo {
  name: string;
  version: string;
  electronVersion: string;
  nodeVersion: string;
  platform: string;
}

export interface TradingAPI {
  getAppInfo: () => Promise<AppInfo>;
  db: {
    getStatus: () => Promise<DbStatus>;
    exportBackup: () => Promise<BackupResult>;
    importBackup: () => Promise<BackupResult>;
  };
  drawings: {
    listBySymbol: (symbol: string) => Promise<DrawingRecord[]>;
    upsert: (drawing: DrawingRecord) => Promise<void>;
    bulkReplaceBySymbol: (symbol: string, drawings: DrawingRecord[]) => Promise<void>;
    delete: (id: string) => Promise<void>;
    deleteBySymbol: (symbol: string) => Promise<void>;
  };
  drawingDefaults: {
    list: () => Promise<DrawingDefaultRecord[]>;
    set: (toolType: DrawableToolId, style: Record<string, unknown>) => Promise<void>;
  };
  templates: {
    list: (toolType?: DrawableToolId) => Promise<DrawingTemplateRecord[]>;
    save: (template: DrawingTemplateRecord) => Promise<void>;
    delete: (id: string) => Promise<void>;
  };
  watchlist: {
    getAll: () => Promise<WatchlistData>;
    createGroup: (name: string) => Promise<WatchlistGroup>;
    renameGroup: (id: string, name: string) => Promise<void>;
    deleteGroup: (id: string) => Promise<void>;
    addItem: (input: {
      groupId: string;
      symbol: string;
      displayName: string;
      marketType: MarketType;
    }) => Promise<WatchlistItem>;
    removeItem: (id: string) => Promise<void>;
    reorderItems: (updates: Array<{ id: string; groupId: string; sortOrder: number }>) => Promise<void>;
  };
  indicators: {
    list: () => Promise<IndicatorSettingRecord[]>;
    upsert: (indicator: IndicatorSettingRecord) => Promise<void>;
    delete: (id: string) => Promise<void>;
  };
  candlesCache: {
    get: (symbol: string, timeframe: Timeframe) => Promise<Candle[]>;
    upsertMany: (symbol: string, timeframe: Timeframe, candles: Candle[]) => Promise<void>;
    clear: (symbol?: string, timeframe?: Timeframe) => Promise<void>;
  };
  appState: {
    getAll: () => Promise<Record<string, unknown>>;
    get: <T = unknown>(key: string) => Promise<T | null>;
    set: (key: string, value: unknown) => Promise<void>;
  };
  market: {
    getCachedCandles: (symbol: string, timeframe: Timeframe) => Promise<Candle[]>;
    fetchCandles: (
      symbol: string,
      timeframe: Timeframe,
      marketType?: MarketType
    ) => Promise<CandlesLoadResult>;
    searchSymbols: (query: string) => Promise<SymbolInfo[]>;
    getQuotes: (
      items: Array<{ symbol: string; marketType?: MarketType }>
    ) => Promise<Record<string, Quote>>;
    subscribeLive: (
      symbol: string,
      timeframe: Timeframe,
      marketType?: MarketType
    ) => Promise<void>;
    unsubscribeLive: () => Promise<void>;
    onLiveCandle: (callback: (update: LiveCandleUpdate) => void) => () => void;
  };
}
