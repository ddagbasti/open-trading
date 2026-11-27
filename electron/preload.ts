import { contextBridge, ipcRenderer } from 'electron';
import type {
  Candle,
  DrawableToolId,
  DrawingRecord,
  DrawingTemplateRecord,
  IndicatorSettingRecord,
  LiveCandleUpdate,
  MarketType,
  Timeframe,
  TradingAPI,
} from '../shared/types';

const api: TradingAPI = {
  getAppInfo: () => ipcRenderer.invoke('app:get-info'),
  db: {
    getStatus: () => ipcRenderer.invoke('db:get-status'),
    exportBackup: () => ipcRenderer.invoke('db:export-backup'),
    importBackup: () => ipcRenderer.invoke('db:import-backup'),
  },
  drawings: {
    listBySymbol: (symbol: string) => ipcRenderer.invoke('drawings:list-by-symbol', symbol),
    upsert: (drawing: DrawingRecord) => ipcRenderer.invoke('drawings:upsert', drawing),
    bulkReplaceBySymbol: (symbol: string, drawings: DrawingRecord[]) =>
      ipcRenderer.invoke('drawings:bulk-replace-by-symbol', symbol, drawings),
    delete: (id: string) => ipcRenderer.invoke('drawings:delete', id),
    deleteBySymbol: (symbol: string) => ipcRenderer.invoke('drawings:delete-by-symbol', symbol),
  },
  drawingDefaults: {
    list: () => ipcRenderer.invoke('drawing-defaults:list'),
    set: (toolType: DrawableToolId, style: Record<string, unknown>) =>
      ipcRenderer.invoke('drawing-defaults:set', toolType, style),
  },
  templates: {
    list: (toolType?: DrawableToolId) => ipcRenderer.invoke('templates:list', toolType),
    save: (template: DrawingTemplateRecord) => ipcRenderer.invoke('templates:save', template),
    delete: (id: string) => ipcRenderer.invoke('templates:delete', id),
  },
  watchlist: {
    getAll: () => ipcRenderer.invoke('watchlist:get-all'),
    createGroup: (name: string) => ipcRenderer.invoke('watchlist:create-group', name),
    renameGroup: (id: string, name: string) =>
      ipcRenderer.invoke('watchlist:rename-group', id, name),
    deleteGroup: (id: string) => ipcRenderer.invoke('watchlist:delete-group', id),
    addItem: (input: {
      groupId: string;
      symbol: string;
      displayName: string;
      marketType: MarketType;
    }) => ipcRenderer.invoke('watchlist:add-item', input),
    removeItem: (id: string) => ipcRenderer.invoke('watchlist:remove-item', id),
    reorderItems: (updates: Array<{ id: string; groupId: string; sortOrder: number }>) =>
      ipcRenderer.invoke('watchlist:reorder-items', updates),
  },
  indicators: {
    list: () => ipcRenderer.invoke('indicators:list'),
    upsert: (indicator: IndicatorSettingRecord) =>
      ipcRenderer.invoke('indicators:upsert', indicator),
    delete: (id: string) => ipcRenderer.invoke('indicators:delete', id),
  },
  candlesCache: {
    get: (symbol: string, timeframe: Timeframe) =>
      ipcRenderer.invoke('candles-cache:get', symbol, timeframe),
    upsertMany: (symbol: string, timeframe: Timeframe, candles: Candle[]) =>
      ipcRenderer.invoke('candles-cache:upsert-many', symbol, timeframe, candles),
    clear: (symbol?: string, timeframe?: Timeframe) =>
      ipcRenderer.invoke('candles-cache:clear', symbol, timeframe),
  },
  appState: {
    getAll: () => ipcRenderer.invoke('app-state:get-all'),
    get: <T = unknown>(key: string) => ipcRenderer.invoke('app-state:get', key) as Promise<T | null>,
    set: (key: string, value: unknown) => ipcRenderer.invoke('app-state:set', key, value),
  },
  market: {
    getCachedCandles: (symbol: string, timeframe: Timeframe) =>
      ipcRenderer.invoke('market:get-cached-candles', symbol, timeframe),
    fetchCandles: (symbol: string, timeframe: Timeframe, marketType?: MarketType) =>
      ipcRenderer.invoke('market:fetch-candles', symbol, timeframe, marketType),
    searchSymbols: (query: string) => ipcRenderer.invoke('market:search-symbols', query),
    getQuotes: (items: Array<{ symbol: string; marketType?: MarketType }>) =>
      ipcRenderer.invoke('market:get-quotes', items),
    subscribeLive: (symbol: string, timeframe: Timeframe, marketType?: MarketType) =>
      ipcRenderer.invoke('market:subscribe-live', symbol, timeframe, marketType),
    unsubscribeLive: () => ipcRenderer.invoke('market:unsubscribe-live'),
    onLiveCandle: (callback: (update: LiveCandleUpdate) => void) => {
      const listener = (_event: Electron.IpcRendererEvent, update: LiveCandleUpdate) => {
        callback(update);
      };
      ipcRenderer.on('market:live-candle', listener);
      return () => {
        ipcRenderer.removeListener('market:live-candle', listener);
      };
    },
  },
};

contextBridge.exposeInMainWorld('tradingAPI', api);
