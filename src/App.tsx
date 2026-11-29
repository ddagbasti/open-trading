import { useCallback, useEffect, useRef, useState } from 'react';
import {
  formatSymbolDisplayName,
  isTryDenominatedSymbol,
  isUsdTrySymbol,
  toTrySymbol,
  toUsdTrySymbol,
} from '../shared/symbolUtils';
import {
  TIMEFRAMES,
  type AppInfo,
  type Candle,
  type ChartType,
  type DataProvider,
  type DbStatus,
  type DrawableToolId,
  type DrawingRecord,
  type DrawingTemplateRecord,
  type DrawingToolId,
  type IndicatorSettingRecord,
  type MarketType,
  type Quote,
  type SymbolInfo,
  type ThemeMode,
  type Timeframe,
  type WatchlistData,
} from '../shared/types';
import { BackupModal } from './components/BackupModal';
import { ChartArea } from './components/ChartArea';
import { DrawingSettingsModal } from './components/DrawingSettingsModal';
import { IndicatorsModal } from './components/IndicatorsModal';
import { LeftToolbar } from './components/LeftToolbar';
import { RightSidebar, type SidebarTab } from './components/RightSidebar';
import { SaveTemplateModal } from './components/SaveTemplateModal';
import { SymbolSearchModal } from './components/SymbolSearchModal';
import { TopBar } from './components/TopBar';
import { applyTemplateStyle, cloneDrawingRecord } from './engine/drawingActions';
import { inferBarIntervalSeconds } from './engine/drawingCoords';
import {
  createDrawingHistory,
  pushDrawingHistory,
  redoDrawingHistory,
  undoDrawingHistory,
  type DrawingHistoryState,
} from './engine/drawingHistory';
import { getDrawingPane, sanitizeDefaultStyleForSave } from './engine/drawingTypes';
import { computeWatchlistReorder } from './engine/watchlistUtils';

const FALLBACK_WATCHLIST: WatchlistData = {
  groups: [{ id: 'grp-bist', name: 'BIST', sortOrder: 0 }],
  items: [
    {
      id: 'wl-xu100',
      groupId: 'grp-bist',
      symbol: 'XU100.IS',
      displayName: 'XU100',
      marketType: 'bist',
      sortOrder: 0,
    },
  ],
};

function computeDefaultCloneLogFactor(candleList: Candle[]): number {
  const recent = candleList.slice(-140);
  if (recent.length > 0) {
    let minLow = Infinity;
    let maxHigh = -Infinity;
    for (const c of recent) {
      if (c.low > 0 && c.low < minLow) minLow = c.low;
      if (c.high > 0 && c.high > maxHigh) maxHigh = c.high;
    }
    if (Number.isFinite(minLow) && Number.isFinite(maxHigh) && minLow > 0 && maxHigh > minLow) {
      const ratio = Math.log(maxHigh / minLow);
      return Math.exp(Math.min(Math.max(ratio * 0.04, 0.015), 0.18));
    }
  }
  return 1.06;
}

function computeDefaultClonePriceOffset(source: DrawingRecord, candleList: Candle[]): number {
  const recent = candleList.slice(-140);
  if (recent.length > 0) {
    let minLow = Infinity;
    let maxHigh = -Infinity;
    for (const c of recent) {
      if (c.low < minLow) minLow = c.low;
      if (c.high > maxHigh) maxHigh = c.high;
    }
    const span = maxHigh - minLow;
    if (Number.isFinite(span) && span > 0) {
      return span * 0.04;
    }
  }
  return Math.max(Math.abs(source.points[0]?.price ?? 1) * 0.015, 0.01);
}

function mergeLiveCandle(prev: Candle[], incoming: Candle): Candle[] {
  if (prev.length === 0) return [incoming];
  const last = prev[prev.length - 1];
  if (last.time === incoming.time) {
    const next = prev.slice();
    next[next.length - 1] = incoming;
    return next;
  }
  if (incoming.time > last.time) {
    return [...prev, incoming];
  }
  return prev;
}

export function App() {
  const [theme, setTheme] = useState<ThemeMode>('dark');
  const [symbol, setSymbol] = useState<string>('XU100.IS');
  const [marketLabel, setMarketLabel] = useState<string>('BIST');
  const [timeframe, setTimeframe] = useState<Timeframe>('1D');
  const [chartType, setChartType] = useState<ChartType>('candles');
  const [activeTool, setActiveTool] = useState<DrawingToolId>('cursor');
  const [favorites, setFavorites] = useState<DrawingToolId[]>([
    'trend_line',
    'horizontal_line',
    'fib_retracement',
    'frvp',
    'avp',
  ]);
  const [magnetEnabled, setMagnetEnabled] = useState<boolean>(false);
  const [lockAll, setLockAll] = useState<boolean>(false);
  const [hideAll, setHideAll] = useState<boolean>(false);
  const [logScale, setLogScale] = useState<boolean>(false);
  const [symbolLogScale, setSymbolLogScale] = useState<Record<string, boolean>>({});
  const [autoScale, setAutoScale] = useState<boolean>(true);
  const [sidebarOpen, setSidebarOpen] = useState<boolean>(true);
  const [sidebarTab, setSidebarTab] = useState<SidebarTab>('watchlist');
  const [backupOpen, setBackupOpen] = useState<boolean>(false);
  const [searchOpen, setSearchOpen] = useState<boolean>(false);
  const [searchTargetGroupId, setSearchTargetGroupId] = useState<string | null>(null);
  const [indicatorsOpen, setIndicatorsOpen] = useState<boolean>(false);
  const [settingsDrawingId, setSettingsDrawingId] = useState<string | null>(null);
  const [saveTemplateDrawingId, setSaveTemplateDrawingId] = useState<string | null>(null);
  const [favoritesBarPosition, setFavoritesBarPosition] = useState<{ x: number; y: number }>({
    x: 14,
    y: 64,
  });

  const [appInfo, setAppInfo] = useState<AppInfo | null>(null);
  const [dbStatus, setDbStatus] = useState<DbStatus | null>(null);
  const [watchlist, setWatchlist] = useState<WatchlistData>(FALLBACK_WATCHLIST);
  const [indicators, setIndicators] = useState<IndicatorSettingRecord[]>([]);
  const [templates, setTemplates] = useState<DrawingTemplateRecord[]>([]);

  const [candles, setCandles] = useState<Candle[]>([]);
  const [provider, setProvider] = useState<DataProvider | null>(null);
  const [offline, setOffline] = useState<boolean>(false);
  const [loadingCandles, setLoadingCandles] = useState<boolean>(false);
  const [dataWarning, setDataWarning] = useState<string | undefined>(undefined);
  const [quotes, setQuotes] = useState<Record<string, Quote>>({});

  const [drawingHistory, setDrawingHistory] = useState<DrawingHistoryState>(() =>
    createDrawingHistory([])
  );
  const [selectedDrawingId, setSelectedDrawingId] = useState<string | null>(null);
  const [drawingDefaults, setDrawingDefaults] = useState<
    Partial<Record<DrawableToolId, Record<string, unknown>>>
  >({});
  const [drawingsReloadToken, setDrawingsReloadToken] = useState<number>(0);
  const [stateHydrated, setStateHydrated] = useState<boolean>(() => !window.tradingAPI);
  const clipboardDrawingRef = useRef<DrawingRecord | null>(null);

  const drawings = drawingHistory.present;

  const loadPersistedState = useCallback(async () => {
    const api = window.tradingAPI;
    if (!api) {
      return;
    }

    const [info, status, wl, inds, state, defaults, tplList] = await Promise.all([
      api.getAppInfo(),
      api.db.getStatus(),
      api.watchlist.getAll(),
      api.indicators.list(),
      api.appState.getAll(),
      api.drawingDefaults.list(),
      api.templates.list(),
    ]);

    setAppInfo(info);
    setDbStatus(status);
    setWatchlist(wl);
    setIndicators(inds);
    setTemplates(tplList);

    const defaultsMap: Partial<Record<DrawableToolId, Record<string, unknown>>> = {};
    for (const def of defaults) {
      defaultsMap[def.toolType] = def.style;
    }
    setDrawingDefaults(defaultsMap);
    setDrawingsReloadToken((n) => n + 1);

    if (state.theme === 'dark' || state.theme === 'light') setTheme(state.theme);
    const resolvedSymbol =
      typeof state.activeSymbol === 'string' ? state.activeSymbol : 'XU100.IS';
    if (typeof state.activeSymbol === 'string') setSymbol(state.activeSymbol);
    if (typeof state.activeMarketLabel === 'string') setMarketLabel(state.activeMarketLabel);
    if (
      typeof state.activeTimeframe === 'string' &&
      TIMEFRAMES.includes(state.activeTimeframe as Timeframe)
    ) {
      setTimeframe(state.activeTimeframe as Timeframe);
    }
    if (state.chartType === 'candles' || state.chartType === 'line') {
      setChartType(state.chartType);
    }

    const savedLogMap: Record<string, boolean> = {};
    if (
      state.symbolLogScale &&
      typeof state.symbolLogScale === 'object' &&
      !Array.isArray(state.symbolLogScale)
    ) {
      for (const [k, v] of Object.entries(state.symbolLogScale as Record<string, unknown>)) {
        if (typeof v === 'boolean') {
          savedLogMap[k] = v;
        }
      }
    }
    setSymbolLogScale(savedLogMap);

    if (typeof savedLogMap[resolvedSymbol] === 'boolean') {
      setLogScale(savedLogMap[resolvedSymbol]);
    } else if (typeof state.logScale === 'boolean') {
      setLogScale(state.logScale);
    }
    if (typeof state.autoScale === 'boolean') setAutoScale(state.autoScale);
    if (typeof state.sidebarOpen === 'boolean') setSidebarOpen(state.sidebarOpen);
    if (state.sidebarTab === 'watchlist' || state.sidebarTab === 'object_tree') {
      setSidebarTab(state.sidebarTab);
    }
    if (typeof state.magnetEnabled === 'boolean') setMagnetEnabled(state.magnetEnabled);
    if (Array.isArray(state.favoriteTools)) {
      setFavorites(state.favoriteTools as DrawingToolId[]);
    }
    if (
      state.favoritesBarPosition &&
      typeof state.favoritesBarPosition === 'object' &&
      typeof (state.favoritesBarPosition as { x?: unknown }).x === 'number' &&
      typeof (state.favoritesBarPosition as { y?: unknown }).y === 'number'
    ) {
      setFavoritesBarPosition({
        x: Number((state.favoritesBarPosition as { x: number }).x),
        y: Number((state.favoritesBarPosition as { y: number }).y),
      });
    }
  }, []);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);

  useEffect(() => {
    void loadPersistedState()
      .catch(() => {
        // Browser fallback when Electron preload is absent
      })
      .finally(() => {
        setStateHydrated(true);
      });
  }, [loadPersistedState]);

  // Cache-first candle load + live subscription
  useEffect(() => {
    const api = window.tradingAPI;
    if (!api?.market || !stateHydrated) {
      return;
    }

    let cancelled = false;
    setLoadingCandles(true);
    setDataWarning(undefined);

    const activeWlItem = watchlist.items.find((i) => i.symbol === symbol);
    const marketType: MarketType | undefined = activeWlItem?.marketType;

    void (async () => {
      try {
        const cached = await api.market.getCachedCandles(symbol, timeframe);
        if (!cancelled && cached.length > 0) {
          setCandles(cached);
          setProvider('cache');
        }

        const result = await api.market.fetchCandles(symbol, timeframe, marketType);
        if (!cancelled) {
          setCandles(result.candles);
          setProvider(result.provider);
          setOffline(result.offline);
          setDataWarning(result.warning);
        }

        if (!cancelled) {
          await api.market.subscribeLive(symbol, timeframe, marketType);
        }
      } catch {
        if (!cancelled) {
          setOffline(true);
        }
      } finally {
        if (!cancelled) {
          setLoadingCandles(false);
        }
      }
    })();

    const removeLiveListener = api.market.onLiveCandle((update) => {
      if (update.symbol === symbol && update.timeframe === timeframe) {
        setCandles((prev) => mergeLiveCandle(prev, update.candle));
        setOffline(false);
      }
    });

    return () => {
      cancelled = true;
      removeLiveListener();
      void api.market.unsubscribeLive();
    };
  }, [symbol, timeframe, watchlist.items, stateHydrated, drawingsReloadToken]);

  // Watchlist quotes polling (initial + every 30s)
  useEffect(() => {
    const api = window.tradingAPI;
    if (!api?.market || !stateHydrated || watchlist.items.length === 0) {
      return;
    }

    let cancelled = false;
    const payload = watchlist.items.map((item) => ({
      symbol: item.symbol,
      marketType: item.marketType,
    }));

    const refreshQuotes = () => {
      api.market
        .getQuotes(payload)
        .then((nextQuotes) => {
          if (!cancelled && nextQuotes) {
            setQuotes((prev) => ({ ...prev, ...nextQuotes }));
          }
        })
        .catch(() => {
          // Keep existing quotes when offline
        });
    };

    refreshQuotes();
    const timer = setInterval(refreshQuotes, 30_000);

    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [watchlist.items, stateHydrated]);

  const persistState = (key: string, value: unknown) => {
    void window.tradingAPI?.appState.set(key, value);
  };

  const selectSymbol = (nextSymbol: string, nextMarketLabel: string) => {
    setSymbol(nextSymbol);
    setMarketLabel(nextMarketLabel);
    persistState('activeSymbol', nextSymbol);
    persistState('activeMarketLabel', nextMarketLabel);
    const nextLog =
      typeof symbolLogScale[nextSymbol] === 'boolean' ? symbolLogScale[nextSymbol] : false;
    setLogScale(nextLog);
    persistState('logScale', nextLog);
  };

  const handleToggleFavorite = (tool: DrawingToolId) => {
    setFavorites((prev) => {
      const next = prev.includes(tool) ? prev.filter((item) => item !== tool) : [...prev, tool];
      persistState('favoriteTools', next);
      return next;
    });
  };

  const handleAddSymbolToWatchlist = async (info: SymbolInfo) => {
    const api = window.tradingAPI;
    if (!api) return;

    const alreadyExists = watchlist.items.some(
      (i) => i.symbol.toUpperCase() === info.symbol.toUpperCase()
    );
    if (alreadyExists) return;

    const preferredGroupName: Record<MarketType, string> = {
      bist: 'BIST',
      crypto: 'Crypto',
      us: 'US',
      commodity: 'Commodities',
    };

    const targetGroup =
      (searchTargetGroupId
        ? watchlist.groups.find((g) => g.id === searchTargetGroupId)
        : undefined) ??
      watchlist.groups.find(
        (g) => g.name.toLowerCase() === preferredGroupName[info.marketType].toLowerCase()
      ) ??
      watchlist.groups[0];

    if (!targetGroup) return;

    await api.watchlist.addItem({
      groupId: targetGroup.id,
      symbol: info.symbol,
      displayName: info.displayName,
      marketType: info.marketType,
    });
    const updated = await api.watchlist.getAll();
    setWatchlist(updated);
  };

  const handleCreateWatchlistGroup = async (name: string) => {
    const api = window.tradingAPI;
    if (!api) return;
    await api.watchlist.createGroup(name);
    const updated = await api.watchlist.getAll();
    setWatchlist(updated);
  };

  const handleRenameWatchlistGroup = async (id: string, name: string) => {
    const api = window.tradingAPI;
    if (!api) return;
    await api.watchlist.renameGroup(id, name);
    const updated = await api.watchlist.getAll();
    setWatchlist(updated);
  };

  const handleDeleteWatchlistGroup = async (id: string) => {
    const api = window.tradingAPI;
    if (!api) return;
    await api.watchlist.deleteGroup(id);
    const updated = await api.watchlist.getAll();
    setWatchlist(updated);
  };

  const handleRemoveWatchlistItem = async (id: string) => {
    const api = window.tradingAPI;
    if (!api) return;
    await api.watchlist.removeItem(id);
    const updated = await api.watchlist.getAll();
    setWatchlist(updated);
  };

  const handleReorderWatchlist = useCallback(
    async (
      draggedItemId: string,
      targetGroupId: string,
      targetItemId?: string,
      position: 'before' | 'after' = 'before'
    ) => {
      const { nextItems, updates } = computeWatchlistReorder(
        watchlist.items,
        draggedItemId,
        targetGroupId,
        targetItemId,
        position
      );
      if (updates.length === 0) return;
      setWatchlist((prev) => ({ ...prev, items: nextItems }));
      await window.tradingAPI?.watchlist.reorderItems(updates);
    },
    [watchlist.items]
  );

  const handleFavoritesBarPositionChange = (pos: { x: number; y: number }) => {
    setFavoritesBarPosition(pos);
    persistState('favoritesBarPosition', pos);
  };

  const handleSwitchCurrency = (currency: 'TRY' | 'USD') => {
    if (!isTryDenominatedSymbol(symbol)) return;
    const nextSymbol = currency === 'USD' ? toUsdTrySymbol(symbol) : toTrySymbol(symbol);
    if (nextSymbol !== symbol) {
      selectSymbol(nextSymbol, 'BIST');
    }
  };

  const isCurrentInWatchlist = watchlist.items.some(
    (item) => item.symbol.toUpperCase() === symbol.toUpperCase()
  );

  const handleAddCurrentToWatchlist = async () => {
    const mType: MarketType = isTryDenominatedSymbol(symbol)
      ? 'bist'
      : marketLabel === 'CRYPTO'
        ? 'crypto'
        : marketLabel === 'COMMODITY'
          ? 'commodity'
          : 'us';

    await handleAddSymbolToWatchlist({
      symbol,
      displayName: formatSymbolDisplayName(symbol),
      name: formatSymbolDisplayName(symbol),
      exchange: marketLabel,
      marketType: mType,
      provider: mType === 'crypto' ? 'binance' : 'yahoo',
    });
  };

  const handleUpsertIndicator = async (indicator: IndicatorSettingRecord) => {
    setIndicators((prev) => {
      const exists = prev.some((i) => i.id === indicator.id);
      return exists
        ? prev.map((i) => (i.id === indicator.id ? indicator : i))
        : [...prev, indicator];
    });
    await window.tradingAPI?.indicators.upsert(indicator);
  };

  const handleDeleteIndicator = async (id: string) => {
    setIndicators((prev) => prev.filter((i) => i.id !== id));
    await window.tradingAPI?.indicators.delete(id);
  };

  // Load per-symbol drawings from SQLite
  useEffect(() => {
    const api = window.tradingAPI;
    if (!api || !stateHydrated) return;
    let cancelled = false;
    void api.drawings
      .listBySymbol(symbol)
      .then((list) => {
        if (!cancelled) {
          setDrawingHistory(createDrawingHistory(list));
          setSelectedDrawingId(null);
        }
      })
      .catch(() => {
        // Keep current state if query fails
      });
    return () => {
      cancelled = true;
    };
  }, [symbol, drawingsReloadToken, stateHydrated]);

  const handleCreateDrawing = useCallback((drawing: DrawingRecord) => {
    setDrawingHistory((prev) => pushDrawingHistory(prev, [...prev.present, drawing]));
    void window.tradingAPI?.drawings.upsert(drawing);
  }, []);

  const handleUpdateDrawing = useCallback(
    (updated: DrawingRecord, persistDefault = false) => {
      setDrawingHistory((prev) =>
        pushDrawingHistory(
          prev,
          prev.present.map((d) => (d.id === updated.id ? updated : d))
        )
      );
      void window.tradingAPI?.drawings.upsert(updated);
      if (persistDefault) {
        const sanitized = sanitizeDefaultStyleForSave(updated.toolType, updated.style);
        setDrawingDefaults((prev) => ({ ...prev, [updated.toolType]: sanitized }));
        void window.tradingAPI?.drawingDefaults.set(updated.toolType, sanitized);
      }
    },
    []
  );

  const handleDeleteDrawing = useCallback((id: string) => {
    setDrawingHistory((prev) => {
      if (!prev.present.some((d) => d.id === id)) return prev;
      return pushDrawingHistory(
        prev,
        prev.present.filter((d) => d.id !== id)
      );
    });
    setSelectedDrawingId((prev) => (prev === id ? null : prev));
    void window.tradingAPI?.drawings.delete(id);
  }, []);

  const handleRemoveAllDrawings = useCallback(() => {
    setDrawingHistory((prev) => {
      if (prev.present.length === 0) return prev;
      return pushDrawingHistory(prev, []);
    });
    setSelectedDrawingId(null);
    void window.tradingAPI?.drawings.deleteBySymbol(symbol);
  }, [symbol]);

  const handleUndo = useCallback(() => {
    setDrawingHistory((prev) => {
      const next = undoDrawingHistory(prev);
      if (next === prev) return prev;
      void window.tradingAPI?.drawings.bulkReplaceBySymbol(symbol, next.present);
      setSelectedDrawingId((sel) =>
        sel && next.present.some((d) => d.id === sel) ? sel : null
      );
      return next;
    });
  }, [symbol]);

  const handleRedo = useCallback(() => {
    setDrawingHistory((prev) => {
      const next = redoDrawingHistory(prev);
      if (next === prev) return prev;
      void window.tradingAPI?.drawings.bulkReplaceBySymbol(symbol, next.present);
      setSelectedDrawingId((sel) =>
        sel && next.present.some((d) => d.id === sel) ? sel : null
      );
      return next;
    });
  }, [symbol]);

  const handleToggleDrawingLock = useCallback(
    (id: string) => {
      const target = drawings.find((d) => d.id === id);
      if (!target) return;
      handleUpdateDrawing({ ...target, locked: !target.locked, updatedAt: Date.now() }, false);
    },
    [drawings, handleUpdateDrawing]
  );

  const handleToggleDrawingVisible = useCallback(
    (id: string) => {
      const target = drawings.find((d) => d.id === id);
      if (!target) return;
      handleUpdateDrawing({ ...target, visible: !target.visible, updatedAt: Date.now() }, false);
    },
    [drawings, handleUpdateDrawing]
  );

  const handleSaveTemplate = useCallback(
    async (toolType: DrawableToolId, name: string, style: Record<string, unknown>) => {
      const trimmed = name.trim();
      if (!trimmed) return;
      const sanitized = sanitizeDefaultStyleForSave(toolType, style);
      const existing = templates.find(
        (t) => t.toolType === toolType && t.name.trim().toLowerCase() === trimmed.toLowerCase()
      );
      const record: DrawingTemplateRecord = {
        id:
          existing?.id ??
          (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
            ? `tpl-${crypto.randomUUID().slice(0, 12)}`
            : `tpl-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`),
        toolType,
        name: trimmed,
        style: sanitized,
        createdAt: existing?.createdAt ?? Date.now(),
      };
      setTemplates((prev) =>
        existing
          ? prev.map((t) => (t.id === existing.id ? record : t))
          : [...prev, record]
      );
      await window.tradingAPI?.templates.save(record);
    },
    [templates]
  );

  const handleDeleteTemplate = useCallback(async (id: string) => {
    setTemplates((prev) => prev.filter((t) => t.id !== id));
    await window.tradingAPI?.templates.delete(id);
  }, []);

  const handleApplyTemplate = useCallback(
    (drawingId: string, template: DrawingTemplateRecord) => {
      const target = drawings.find((d) => d.id === drawingId);
      if (!target) return;
      const nextStyle = applyTemplateStyle(target, template.style);
      handleUpdateDrawing({ ...target, style: nextStyle, updatedAt: Date.now() }, true);
    },
    [drawings, handleUpdateDrawing]
  );

  const handleCloneDrawing = useCallback(
    (
      source: DrawingRecord,
      barIntervalSec: number,
      priceOffset: number,
      logPriceFactor?: number
    ) => {
      const sourcePane = getDrawingPane(source);
      const cloned = cloneDrawingRecord(source, drawings, barIntervalSec, priceOffset, {
        logScale: sourcePane === 'main' ? logScale : false,
        logPriceFactor: logPriceFactor ?? computeDefaultCloneLogFactor(candles),
        candles,
      });
      handleCreateDrawing(cloned);
      setSelectedDrawingId(cloned.id);
    },
    [candles, drawings, handleCreateDrawing, logScale]
  );

  // Global keyboard shortcuts: Ctrl+Z, Ctrl+Y / Ctrl+Shift+Z, Esc, Delete
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isEditingInput =
        target != null &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);

      if (e.key === 'Escape') {
        if (isEditingInput) {
          target.blur();
          return;
        }
        if (saveTemplateDrawingId) {
          setSaveTemplateDrawingId(null);
          return;
        }
        if (settingsDrawingId) {
          setSettingsDrawingId(null);
          return;
        }
        if (searchOpen) {
          setSearchOpen(false);
          setSearchTargetGroupId(null);
          return;
        }
        if (indicatorsOpen) {
          setIndicatorsOpen(false);
          return;
        }
        if (backupOpen) {
          setBackupOpen(false);
          return;
        }
        if (activeTool !== 'cursor') {
          setActiveTool('cursor');
        } else if (selectedDrawingId) {
          setSelectedDrawingId(null);
        }
        return;
      }

      if (isEditingInput) return;

      const mod = e.ctrlKey || e.metaKey;
      const lowerKey = e.key.toLowerCase();
      if (mod && !e.shiftKey && !e.altKey && lowerKey === 'c') {
        const selectedText = window.getSelection?.()?.toString();
        if (selectedText) {
          return;
        }
        if (selectedDrawingId) {
          const selected = drawings.find((d) => d.id === selectedDrawingId);
          if (selected) {
            e.preventDefault();
            clipboardDrawingRef.current = {
              ...selected,
              points: selected.points.map((p) => ({ ...p })),
              style: JSON.parse(JSON.stringify(selected.style)) as Record<string, unknown>,
            };
          }
        }
        return;
      }
      if (mod && !e.shiftKey && !e.altKey && lowerKey === 'v') {
        const copied = clipboardDrawingRef.current;
        if (!copied || copied.symbol !== symbol) {
          return;
        }
        e.preventDefault();
        const barIntervalSec = inferBarIntervalSeconds(candles, timeframe);
        const copiedPane = getDrawingPane(copied);
        const priceOffset =
          copiedPane === 'main'
            ? computeDefaultClonePriceOffset(copied, candles)
            : copiedPane === 'rsi'
              ? 3
              : Math.max(Math.abs(copied.points[0]?.price ?? 100) * 0.05, 1);
        const pastedSource: DrawingRecord =
          copied.toolType !== 'vertical_line' && copiedPane !== 'main'
            ? { ...copied, timeframe }
            : copied;
        const cloned = cloneDrawingRecord(pastedSource, drawings, barIntervalSec, priceOffset, {
          logScale: copiedPane === 'main' ? logScale : false,
          logPriceFactor: computeDefaultCloneLogFactor(candles),
          candles,
        });
        handleCreateDrawing(cloned);
        setSelectedDrawingId(cloned.id);
        clipboardDrawingRef.current = cloned;
        return;
      }
      if (mod && !e.shiftKey && lowerKey === 'z') {
        e.preventDefault();
        handleUndo();
        return;
      }
      if (mod && (lowerKey === 'y' || (e.shiftKey && lowerKey === 'z'))) {
        e.preventDefault();
        handleRedo();
        return;
      }
      if ((e.key === 'Delete' || e.key === 'Backspace') && selectedDrawingId) {
        e.preventDefault();
        handleDeleteDrawing(selectedDrawingId);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    activeTool,
    backupOpen,
    candles,
    drawings,
    handleCreateDrawing,
    handleDeleteDrawing,
    handleRedo,
    handleUndo,
    indicatorsOpen,
    logScale,
    saveTemplateDrawingId,
    searchOpen,
    selectedDrawingId,
    settingsDrawingId,
    symbol,
    timeframe,
  ]);

  const settingsDrawing = drawings.find((d) => d.id === settingsDrawingId) ?? null;
  const saveTemplateDrawing = drawings.find((d) => d.id === saveTemplateDrawingId) ?? null;
  const searchTargetGroupName = searchTargetGroupId
    ? watchlist.groups.find((g) => g.id === searchTargetGroupId)?.name
    : undefined;

  return (
    <div className="app-shell">
      <TopBar
        symbol={symbol}
        marketLabel={marketLabel}
        timeframe={timeframe}
        chartType={chartType}
        theme={theme}
        sidebarOpen={sidebarOpen}
        isCurrentInWatchlist={isCurrentInWatchlist}
        onOpenSymbolSearch={() => {
          setSearchTargetGroupId(null);
          setSearchOpen(true);
        }}
        onOpenIndicators={() => setIndicatorsOpen(true)}
        onSwitchCurrency={handleSwitchCurrency}
        onAddCurrentToWatchlist={() => void handleAddCurrentToWatchlist()}
        onTimeframeChange={(nextTf) => {
          setTimeframe(nextTf);
          persistState('activeTimeframe', nextTf);
          setSelectedDrawingId((sel) => {
            if (!sel) return null;
            const target = drawings.find((d) => d.id === sel);
            if (
              target &&
              target.toolType !== 'vertical_line' &&
              getDrawingPane(target) !== 'main' &&
              target.timeframe &&
              target.timeframe !== nextTf
            ) {
              return null;
            }
            return sel;
          });
        }}
        onChartTypeChange={(nextType) => {
          setChartType(nextType);
          persistState('chartType', nextType);
        }}
        onToggleTheme={() => {
          setTheme((prev) => {
            const next = prev === 'dark' ? 'light' : 'dark';
            persistState('theme', next);
            return next;
          });
        }}
        onOpenBackup={() => setBackupOpen(true)}
        onToggleSidebar={() => {
          setSidebarOpen((prev) => {
            const next = !prev;
            persistState('sidebarOpen', next);
            return next;
          });
        }}
      />

      <div className="workspace">
        <LeftToolbar
          activeTool={activeTool}
          magnetEnabled={magnetEnabled}
          lockAll={lockAll}
          hideAll={hideAll}
          favorites={favorites}
          drawingCount={drawings.length}
          onSelectTool={setActiveTool}
          onToggleFavorite={handleToggleFavorite}
          onToggleMagnet={() => {
            setMagnetEnabled((prev) => {
              const next = !prev;
              persistState('magnetEnabled', next);
              return next;
            });
          }}
          onToggleLockAll={() => setLockAll((prev) => !prev)}
          onToggleHideAll={() => setHideAll((prev) => !prev)}
          onRemoveAllDrawings={handleRemoveAllDrawings}
        />

        <ChartArea
          symbol={symbol}
          timeframe={timeframe}
          chartType={chartType}
          theme={theme}
          activeTool={activeTool}
          logScale={logScale}
          autoScale={autoScale}
          appInfo={appInfo}
          dbStatus={dbStatus}
          indicators={indicators}
          candles={candles}
          provider={provider}
          offline={offline}
          loadingCandles={loadingCandles}
          dataWarning={dataWarning}
          drawings={drawings}
          selectedDrawingId={selectedDrawingId}
          magnetEnabled={magnetEnabled}
          lockAll={lockAll}
          hideAll={hideAll}
          drawingDefaults={drawingDefaults}
          favorites={favorites}
          favoritesBarPosition={favoritesBarPosition}
          templates={templates}
          onToggleLog={() => {
            const next = !logScale;
            setLogScale(next);
            persistState('logScale', next);
            setSymbolLogScale((prev) => {
              const nextMap = { ...prev, [symbol]: next };
              persistState('symbolLogScale', nextMap);
              return nextMap;
            });
          }}
          onToggleAuto={() => {
            setAutoScale((prev) => {
              const next = !prev;
              persistState('autoScale', next);
              return next;
            });
          }}
          onSelectTool={setActiveTool}
          onFavoritesBarPositionChange={handleFavoritesBarPositionChange}
          onSelectDrawing={setSelectedDrawingId}
          onCreateDrawing={handleCreateDrawing}
          onUpdateDrawing={handleUpdateDrawing}
          onDeleteDrawing={handleDeleteDrawing}
          onCloneDrawing={handleCloneDrawing}
          onOpenDrawingSettings={(drawing) => setSettingsDrawingId(drawing.id)}
          onApplyTemplate={handleApplyTemplate}
          onRequestSaveTemplate={(drawing) => setSaveTemplateDrawingId(drawing.id)}
          onDeleteTemplate={handleDeleteTemplate}
          onToolComplete={() => setActiveTool('cursor')}
        />

        {sidebarOpen && (
          <RightSidebar
            activeTab={sidebarTab}
            selectedSymbol={symbol}
            timeframe={timeframe}
            watchlist={watchlist}
            quotes={quotes}
            drawings={drawings}
            selectedDrawingId={selectedDrawingId}
            lockAll={lockAll}
            hideAll={hideAll}
            onTabChange={(nextTab) => {
              setSidebarTab(nextTab);
              persistState('sidebarTab', nextTab);
            }}
            onSelectSymbol={selectSymbol}
            onOpenSymbolSearch={(targetGroupId) => {
              setSearchTargetGroupId(targetGroupId ?? null);
              setSearchOpen(true);
            }}
            onCreateGroup={handleCreateWatchlistGroup}
            onRenameGroup={handleRenameWatchlistGroup}
            onDeleteGroup={handleDeleteWatchlistGroup}
            onRemoveWatchlistItem={handleRemoveWatchlistItem}
            onReorderWatchlist={handleReorderWatchlist}
            onSelectDrawing={setSelectedDrawingId}
            onOpenDrawingSettings={(drawing) => setSettingsDrawingId(drawing.id)}
            onToggleDrawingLock={handleToggleDrawingLock}
            onToggleDrawingVisible={handleToggleDrawingVisible}
            onDeleteDrawing={handleDeleteDrawing}
            onToggleLockAll={() => setLockAll((prev) => !prev)}
            onToggleHideAll={() => setHideAll((prev) => !prev)}
            onRemoveAllDrawings={handleRemoveAllDrawings}
          />
        )}
      </div>

      <BackupModal
        open={backupOpen}
        onClose={() => setBackupOpen(false)}
        onImported={loadPersistedState}
      />

      <SymbolSearchModal
        open={searchOpen}
        watchlist={watchlist}
        targetGroupName={searchTargetGroupName}
        onClose={() => {
          setSearchOpen(false);
          setSearchTargetGroupId(null);
        }}
        onSelectSymbol={selectSymbol}
        onAddToWatchlist={handleAddSymbolToWatchlist}
      />

      <IndicatorsModal
        open={indicatorsOpen}
        indicators={indicators}
        onClose={() => setIndicatorsOpen(false)}
        onUpsert={handleUpsertIndicator}
        onDelete={handleDeleteIndicator}
      />

      <DrawingSettingsModal
        drawing={settingsDrawing}
        templates={templates}
        isUsd={isUsdTrySymbol(symbol)}
        onClose={() => setSettingsDrawingId(null)}
        onSave={handleUpdateDrawing}
        onSaveTemplate={handleSaveTemplate}
        onDeleteTemplate={handleDeleteTemplate}
      />

      <SaveTemplateModal
        open={saveTemplateDrawing !== null}
        toolType={saveTemplateDrawing?.toolType ?? null}
        existingNames={
          saveTemplateDrawing
            ? templates
                .filter((t) => t.toolType === saveTemplateDrawing.toolType)
                .map((t) => t.name)
            : []
        }
        onClose={() => setSaveTemplateDrawingId(null)}
        onSave={async (name) => {
          if (!saveTemplateDrawing) return;
          await handleSaveTemplate(
            saveTemplateDrawing.toolType,
            name,
            saveTemplateDrawing.style
          );
        }}
      />
    </div>
  );
}
