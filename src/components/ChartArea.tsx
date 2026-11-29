import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CandlestickSeries,
  ColorType,
  CrosshairMode,
  HistogramSeries,
  LineSeries,
  LineStyle,
  PriceScaleMode,
  createChart,
  type IChartApi,
  type IPaneApi,
  type IPriceLine,
  type ISeriesApi,
  type SeriesType,
  type Time,
  type UTCTimestamp,
} from 'lightweight-charts';
import { formatSymbolDisplayName, isUsdTrySymbol } from '../../shared/symbolUtils';
import {
  DRAWING_TOOLS,
  type AppInfo,
  type Candle,
  type ChartType,
  type DataProvider,
  type DbStatus,
  type DrawableToolId,
  type DrawingPaneId,
  type DrawingPoint,
  type DrawingRecord,
  type DrawingTemplateRecord,
  type DrawingToolId,
  type IndicatorSettingRecord,
  type ThemeMode,
  type Timeframe,
} from '../../shared/types';
import {
  createChartCoordConverter,
  inferBarIntervalSeconds,
  isDrawingRenderedInPane,
  snapToCandleOHLC,
  snapToIndicatorValue,
  type ChartCoordConverter,
} from '../engine/drawingCoords';
import {
  applyBodyDrag,
  applyHandleDrag,
  hitTestDrawings,
} from '../engine/drawingHitTest';
import { DrawingOverlayPrimitive } from '../engine/drawingPrimitive';
import {
  createInitialPositionPoints,
  getDefaultDrawingStyle,
  getDrawingPane,
  getRequiredPointCount,
  isSupportedDrawingTool,
  isToolAllowedInPane,
} from '../engine/drawingTypes';
import { calculateEMA, calculateOBV, calculateRSI } from '../engine/indicators';
import { formatChartCrosshairTime, formatChartTickMark } from '../engine/timeFormat';
import { DrawingContextMenu } from './DrawingContextMenu';
import { DrawingQuickBar } from './DrawingQuickBar';
import { FloatingFavoritesBar } from './FloatingFavoritesBar';

interface ChartAreaProps {
  symbol: string;
  timeframe: Timeframe;
  chartType: ChartType;
  theme: ThemeMode;
  activeTool: DrawingToolId;
  logScale: boolean;
  autoScale: boolean;
  appInfo: AppInfo | null;
  dbStatus: DbStatus | null;
  indicators: IndicatorSettingRecord[];
  candles: Candle[];
  provider: DataProvider | null;
  offline: boolean;
  loadingCandles: boolean;
  dataWarning?: string;
  drawings: DrawingRecord[];
  selectedDrawingId: string | null;
  magnetEnabled: boolean;
  lockAll: boolean;
  hideAll: boolean;
  drawingDefaults: Partial<Record<DrawableToolId, Record<string, unknown>>>;
  favorites: DrawingToolId[];
  favoritesBarPosition: { x: number; y: number };
  templates: DrawingTemplateRecord[];
  onToggleLog: () => void;
  onToggleAuto: () => void;
  onSelectTool: (tool: DrawingToolId) => void;
  onFavoritesBarPositionChange: (pos: { x: number; y: number }) => void;
  onSelectDrawing: (id: string | null) => void;
  onCreateDrawing: (drawing: DrawingRecord) => void;
  onUpdateDrawing: (drawing: DrawingRecord, persistDefault?: boolean) => void;
  onDeleteDrawing: (id: string) => void;
  onCloneDrawing: (
    drawing: DrawingRecord,
    barIntervalSec: number,
    priceOffset: number,
    logPriceFactor?: number
  ) => void;
  onOpenDrawingSettings: (drawing: DrawingRecord) => void;
  onApplyTemplate: (drawingId: string, template: DrawingTemplateRecord) => void;
  onRequestSaveTemplate: (drawing: DrawingRecord) => void;
  onDeleteTemplate: (id: string) => Promise<void>;
  onToolComplete: () => void;
}

interface InlineTextEditorState {
  x: number;
  y: number;
  point: DrawingPoint;
  pane: DrawingPaneId;
  timeframe?: Timeframe;
  existingId?: string;
  value: string;
}

interface DragSession {
  drawing: DrawingRecord;
  paneId: DrawingPaneId;
  mode: 'handle' | 'move';
  handleIndex?: number;
  startScreen: { x: number; y: number };
  originalPoints: DrawingPoint[];
  previewDrawing: DrawingRecord;
  moved: boolean;
}

interface ActivePaneContext {
  paneId: DrawingPaneId;
  series: ISeriesApi<SeriesType>;
  pane: IPaneApi<Time>;
  topViewport: number;
  topLocal: number;
  width: number;
  height: number;
}

const ALL_PANE_IDS: readonly DrawingPaneId[] = ['main', 'volume', 'rsi', 'obv'];

function makeDrawingId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `drw-${crypto.randomUUID().slice(0, 12)}`;
  }
  return `drw-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

interface HoveredSnapshot {
  candle?: Candle;
  emaValues: Record<string, number>;
  rsiValue?: number;
  rsiMaValue?: number;
  obvValue?: number;
  obvMaValue?: number;
}

function getPrecisionFormat(candles: Candle[], usdMode: boolean): {
  precision: number;
  minMove: number;
} {
  const sample = candles[candles.length - 1]?.close ?? 100;
  if (usdMode) {
    if (sample < 1) return { precision: 4, minMove: 0.0001 };
    if (sample < 100) return { precision: 3, minMove: 0.001 };
    return { precision: 2, minMove: 0.01 };
  }
  if (sample < 1) return { precision: 4, minMove: 0.0001 };
  if (sample < 20) return { precision: 3, minMove: 0.001 };
  return { precision: 2, minMove: 0.01 };
}

function fmtPrice(val: number, usdMode: boolean): string {
  if (usdMode) {
    if (val < 1) return `$${val.toFixed(4)}`;
    if (val < 100) return `$${val.toFixed(3)}`;
    return `$${val.toFixed(2)}`;
  }
  if (val >= 1000) return val.toLocaleString('en-US', { maximumFractionDigits: 2 });
  if (val >= 1) return val.toFixed(2);
  return val.toFixed(4);
}

function fmtVolume(vol: number): string {
  const sign = vol < 0 ? '-' : '';
  const abs = Math.abs(vol);
  if (abs >= 1_000_000_000_000) return `${sign}${(abs / 1_000_000_000_000).toFixed(2)}T`;
  if (abs >= 1_000_000_000) return `${sign}${(abs / 1_000_000_000).toFixed(2)}B`;
  if (abs >= 1_000_000) return `${sign}${(abs / 1_000_000).toFixed(2)}M`;
  if (abs >= 1_000) return `${sign}${(abs / 1_000).toFixed(1)}K`;
  return `${sign}${abs.toFixed(0)}`;
}

function getThemeColors(theme: ThemeMode) {
  if (theme === 'light') {
    return {
      background: '#ffffff',
      text: '#6a6d78',
      grid: 'rgba(224, 227, 235, 0.75)',
      border: '#e0e3eb',
      crosshair: '#9598a1',
      labelBg: '#2962ff',
    };
  }
  return {
    background: '#131722',
    text: '#787b86',
    grid: 'rgba(42, 46, 57, 0.55)',
    border: '#2a2e39',
    crosshair: '#787b86',
    labelBg: '#2962ff',
  };
}

export function ChartArea({
  symbol,
  timeframe,
  chartType,
  theme,
  activeTool,
  logScale,
  autoScale,
  appInfo,
  dbStatus,
  indicators,
  candles,
  provider,
  offline,
  loadingCandles,
  dataWarning,
  drawings,
  selectedDrawingId,
  magnetEnabled,
  lockAll,
  hideAll,
  drawingDefaults,
  favorites,
  favoritesBarPosition,
  templates,
  onToggleLog,
  onToggleAuto,
  onSelectTool,
  onFavoritesBarPositionChange,
  onSelectDrawing,
  onCreateDrawing,
  onUpdateDrawing,
  onDeleteDrawing,
  onCloneDrawing,
  onOpenDrawingSettings,
  onApplyTemplate,
  onRequestSaveTemplate,
  onDeleteTemplate,
  onToolComplete,
}: ChartAreaProps) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const mainSeriesRef = useRef<ISeriesApi<'Candlestick'> | ISeriesApi<'Line'> | null>(null);
  const volumeSeriesRef = useRef<ISeriesApi<'Histogram'> | null>(null);
  const emaSeriesMapRef = useRef<Map<string, ISeriesApi<'Line'>>>(new Map());
  const rsiSeriesRef = useRef<ISeriesApi<'Line'> | null>(null);
  const rsiMaSeriesRef = useRef<ISeriesApi<'Line'> | null>(null);
  const rsiPriceLinesRef = useRef<IPriceLine[]>([]);
  const obvSeriesRef = useRef<ISeriesApi<'Line'> | null>(null);
  const obvMaSeriesRef = useRef<ISeriesApi<'Line'> | null>(null);
  const primitivesRef = useRef<Partial<Record<DrawingPaneId, DrawingOverlayPrimitive>>>({});
  const volumeValuesByTimeRef = useRef<Map<number, number>>(new Map());
  const rsiValuesByTimeRef = useRef<Map<number, number>>(new Map());
  const obvValuesByTimeRef = useRef<Map<number, number>>(new Map());
  const activeVerticalPaneRef = useRef<DrawingPaneId>('main');

  const candlesByTimeRef = useRef<Map<number, Candle>>(new Map());
  const fittedContextRef = useRef<string>('');
  const [hovered, setHovered] = useState<HoveredSnapshot | null>(null);
  const [inlineText, setInlineText] = useState<InlineTextEditorState | null>(null);
  const inlineTextRef = useRef<InlineTextEditorState | null>(null);
  inlineTextRef.current = inlineText;
  const inlineTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const commitInlineTextRef = useRef<(cancel?: boolean) => void>(() => {});
  const [contextMenu, setContextMenu] = useState<{
    x: number;
    y: number;
    drawingId: string;
  } | null>(null);

  // Latest state refs for DOM pointer listeners (avoids stale closures & listener thrash)
  const symbolRef = useRef(symbol);
  const timeframeRef = useRef(timeframe);
  const themeRef = useRef(theme);
  const activeToolRef = useRef(activeTool);
  const candlesRef = useRef(candles);
  const drawingsRef = useRef(drawings);
  const selectedIdRef = useRef(selectedDrawingId);
  const magnetRef = useRef(magnetEnabled);
  const lockAllRef = useRef(lockAll);
  const hideAllRef = useRef(hideAll);
  const defaultsRef = useRef(drawingDefaults);

  symbolRef.current = symbol;
  timeframeRef.current = timeframe;
  themeRef.current = theme;
  activeToolRef.current = activeTool;
  candlesRef.current = candles;
  drawingsRef.current = drawings;
  selectedIdRef.current = selectedDrawingId;
  magnetRef.current = magnetEnabled;
  lockAllRef.current = lockAll;
  hideAllRef.current = hideAll;
  defaultsRef.current = drawingDefaults;

  const callbacksRef = useRef({
    onSelectDrawing,
    onCreateDrawing,
    onUpdateDrawing,
    onOpenDrawingSettings,
    onToolComplete,
  });
  callbacksRef.current = {
    onSelectDrawing,
    onCreateDrawing,
    onUpdateDrawing,
    onOpenDrawingSettings,
    onToolComplete,
  };

  const draftRef = useRef<{
    drawing: DrawingRecord;
    confirmedCount: number;
    paneId: DrawingPaneId;
  } | null>(null);
  const dragRef = useRef<DragSession | null>(null);
  const hoverStateRef = useRef<{
    hoveredId: string | null;
    hoveredHandle: number | null;
    hoveredPane: DrawingPaneId | null;
    magnetPoint: { x: number; y: number } | null;
    magnetPane: DrawingPaneId | null;
  }>({
    hoveredId: null,
    hoveredHandle: null,
    hoveredPane: null,
    magnetPoint: null,
    magnetPane: null,
  });

  const isUsd = isUsdTrySymbol(symbol);
  const isUsdRef = useRef(isUsd);
  isUsdRef.current = isUsd;

  const getSeriesForPane = useCallback((paneId: DrawingPaneId): ISeriesApi<SeriesType> | null => {
    switch (paneId) {
      case 'main':
        return mainSeriesRef.current;
      case 'volume':
        return volumeSeriesRef.current;
      case 'rsi':
        return rsiSeriesRef.current;
      case 'obv':
        return obvSeriesRef.current;
    }
  }, []);

  const ensurePrimitive = useCallback((paneId: DrawingPaneId): DrawingOverlayPrimitive => {
    let primitive = primitivesRef.current[paneId];
    if (!primitive) {
      primitive = new DrawingOverlayPrimitive();
      primitivesRef.current[paneId] = primitive;
    }
    return primitive;
  }, []);

  const detachPrimitive = useCallback(
    (paneId: DrawingPaneId, series: ISeriesApi<SeriesType> | null) => {
      const primitive = primitivesRef.current[paneId];
      if (primitive && series) {
        try {
          series.detachPrimitive(primitive);
        } catch {
          // Series might already be removed
        }
      }
    },
    []
  );

  const syncPrimitiveState = useCallback(
    (overrideDrawings?: DrawingRecord[]) => {
      const sourceDrawings = overrideDrawings ?? drawingsRef.current;
      const currentTf = timeframeRef.current;

      for (const paneId of ALL_PANE_IDS) {
        const primitive = primitivesRef.current[paneId];
        const series = getSeriesForPane(paneId);
        if (!primitive || !series) continue;

        const paneDrawings = sourceDrawings.filter((d) =>
          isDrawingRenderedInPane(d, paneId, currentTf)
        );
        const draft = draftRef.current;
        const draftForPane =
          draft && (draft.drawing.toolType === 'vertical_line' || draft.paneId === paneId)
            ? draft.drawing
            : null;
        const isHoveredPane = hoverStateRef.current.hoveredPane === paneId;
        const isMagnetPane = hoverStateRef.current.magnetPane === paneId;

        primitive.setState({
          paneId,
          verticalHandlePane: activeVerticalPaneRef.current,
          drawings: paneDrawings,
          draftDrawing: draftForPane,
          selectedId: selectedIdRef.current,
          hoveredId: isHoveredPane ? hoverStateRef.current.hoveredId : null,
          hoveredHandle: isHoveredPane ? hoverStateRef.current.hoveredHandle : null,
          magnetPoint: isMagnetPane ? hoverStateRef.current.magnetPoint : null,
          candles: candlesRef.current,
          timeframe: currentTf,
          hideAll: hideAllRef.current,
          lockAll: lockAllRef.current,
          theme: themeRef.current,
          isUsd: isUsdRef.current,
        });
      }
    },
    [getSeriesForPane]
  );
  const displaySymbol = formatSymbolDisplayName(symbol);
  const showSeconds = timeframe === '15m' || timeframe === '1h' || timeframe === '2h' || timeframe === '4h';

  const visibleEmas = useMemo(
    () =>
      indicators
        .filter((i) => i.indicatorType === 'ema' && i.visible)
        .sort((a, b) => Number(a.config.period ?? 0) - Number(b.config.period ?? 0)),
    [indicators]
  );

  const rsiSetting = useMemo(
    () => indicators.find((i) => i.indicatorType === 'rsi'),
    [indicators]
  );
  const obvSetting = useMemo(
    () => indicators.find((i) => i.indicatorType === 'obv'),
    [indicators]
  );
  const volumeSetting = useMemo(
    () => indicators.find((i) => i.indicatorType === 'volume'),
    [indicators]
  );

  // Latest computed values for default legend when cursor is outside chart
  const latestEmaValues = useMemo(() => {
    const out: Record<string, number> = {};
    for (const ema of visibleEmas) {
      const period = Number(ema.config.period ?? 20);
      const pts = calculateEMA(candles, period);
      if (pts.length > 0) {
        out[ema.id] = pts[pts.length - 1].value;
      }
    }
    return out;
  }, [candles, visibleEmas]);

  const latestRsiValues = useMemo(() => {
    if (!rsiSetting?.visible) return { rsi: undefined, ma: undefined };
    const period = Number(rsiSetting.config.period ?? 14);
    const maPeriod = Number(rsiSetting.config.maPeriod ?? 14);
    const maType = rsiSetting.config.maType === 'EMA' ? 'EMA' : 'SMA';
    const { rsi, ma } = calculateRSI(candles, period, maPeriod, maType);
    return {
      rsi: rsi.length > 0 ? rsi[rsi.length - 1].value : undefined,
      ma: ma.length > 0 ? ma[ma.length - 1].value : undefined,
    };
  }, [candles, rsiSetting]);

  const latestObvValues = useMemo(() => {
    if (!obvSetting?.visible) return { obv: undefined, ma: undefined };
    const maPeriod = Number(obvSetting.config.maPeriod ?? 20);
    const maType = obvSetting.config.maType === 'EMA' ? 'EMA' : 'SMA';
    const { obv, ma } = calculateOBV(candles, maPeriod, maType);
    return {
      obv: obv.length > 0 ? obv[obv.length - 1].value : undefined,
      ma: ma.length > 0 ? ma[ma.length - 1].value : undefined,
    };
  }, [candles, obvSetting]);

  // 1. Initialize chart once
  useEffect(() => {
    const container = hostRef.current;
    if (!container) return;

    const colors = getThemeColors(theme);
    const chart = createChart(container, {
      width: Math.max(container.clientWidth, 100),
      height: Math.max(container.clientHeight, 100),
      layout: {
        background: { type: ColorType.Solid, color: colors.background },
        textColor: colors.text,
        panes: {
          separatorColor: colors.border,
          separatorHoverColor: 'rgba(41, 98, 255, 0.5)',
          enableResize: true,
        },
      },
      grid: {
        vertLines: { color: colors.grid },
        horzLines: { color: colors.grid },
      },
      crosshair: {
        mode: CrosshairMode.Normal,
        vertLine: {
          color: colors.crosshair,
          width: 1,
          style: LineStyle.Dashed,
          labelBackgroundColor: colors.labelBg,
        },
        horzLine: {
          color: colors.crosshair,
          width: 1,
          style: LineStyle.Dashed,
          labelBackgroundColor: colors.labelBg,
        },
      },
      rightPriceScale: {
        borderColor: colors.border,
      },
      localization: {
        timeFormatter: (t: unknown) =>
          typeof t === 'number' ? formatChartCrosshairTime(t, timeframeRef.current) : String(t),
      },
      timeScale: {
        borderColor: colors.border,
        timeVisible: true,
        secondsVisible: false,
        tickMarkFormatter: (t: unknown, tickMarkType: number) =>
          typeof t === 'number' ? formatChartTickMark(t, tickMarkType, timeframeRef.current) : null,
      },
    });

    chartRef.current = chart;

    const handleCrosshairMove = (param: {
      time?: unknown;
      seriesData: Map<unknown, unknown>;
    }) => {
      if (param.time == null) {
        setHovered(null);
        return;
      }

      const timeNum = Number(param.time);
      const bar = candlesByTimeRef.current.get(timeNum);
      const emaValues: Record<string, number> = {};

      for (const [id, series] of emaSeriesMapRef.current.entries()) {
        const pt = param.seriesData.get(series) as { value?: number } | undefined;
        if (pt && typeof pt.value === 'number') {
          emaValues[id] = pt.value;
        }
      }

      const rsiPt = rsiSeriesRef.current
        ? (param.seriesData.get(rsiSeriesRef.current) as { value?: number } | undefined)
        : undefined;
      const rsiMaPt = rsiMaSeriesRef.current
        ? (param.seriesData.get(rsiMaSeriesRef.current) as { value?: number } | undefined)
        : undefined;
      const obvPt = obvSeriesRef.current
        ? (param.seriesData.get(obvSeriesRef.current) as { value?: number } | undefined)
        : undefined;
      const obvMaPt = obvMaSeriesRef.current
        ? (param.seriesData.get(obvMaSeriesRef.current) as { value?: number } | undefined)
        : undefined;

      setHovered({
        candle: bar,
        emaValues,
        rsiValue: rsiPt?.value,
        rsiMaValue: rsiMaPt?.value,
        obvValue: obvPt?.value,
        obvMaValue: obvMaPt?.value,
      });
    };

    chart.subscribeCrosshairMove(handleCrosshairMove);

    const observer = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry) return;
      const { width, height } = entry.contentRect;
      if (width > 0 && height > 0) {
        chart.resize(Math.floor(width), Math.floor(height));
      }
    });
    observer.observe(container);

    return () => {
      observer.disconnect();
      chart.unsubscribeCrosshairMove(handleCrosshairMove);
      detachPrimitive('main', mainSeriesRef.current);
      detachPrimitive('volume', volumeSeriesRef.current);
      detachPrimitive('rsi', rsiSeriesRef.current);
      detachPrimitive('obv', obvSeriesRef.current);
      emaSeriesMapRef.current.clear();
      mainSeriesRef.current = null;
      volumeSeriesRef.current = null;
      rsiSeriesRef.current = null;
      rsiMaSeriesRef.current = null;
      rsiPriceLinesRef.current = [];
      obvSeriesRef.current = null;
      obvMaSeriesRef.current = null;
      chart.remove();
      chartRef.current = null;
    };
  }, [detachPrimitive]);

  // 2. Apply theme and timeScale options without recreating chart
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;
    const colors = getThemeColors(theme);
    chart.applyOptions({
      layout: {
        background: { type: ColorType.Solid, color: colors.background },
        textColor: colors.text,
        panes: {
          separatorColor: colors.border,
        },
      },
      grid: {
        vertLines: { color: colors.grid },
        horzLines: { color: colors.grid },
      },
      crosshair: {
        vertLine: { color: colors.crosshair, labelBackgroundColor: colors.labelBg },
        horzLine: { color: colors.crosshair, labelBackgroundColor: colors.labelBg },
      },
      rightPriceScale: {
        borderColor: colors.border,
      },
      localization: {
        timeFormatter: (t: unknown) =>
          typeof t === 'number' ? formatChartCrosshairTime(t, timeframe) : String(t),
      },
      timeScale: {
        borderColor: colors.border,
        timeVisible: showSeconds,
        secondsVisible: false,
        tickMarkFormatter: (t: unknown, tickMarkType: number) =>
          typeof t === 'number' ? formatChartTickMark(t, tickMarkType, timeframe) : null,
      },
    });
  }, [theme, showSeconds, timeframe]);

  // 3. Apply Log / Auto price scale mode
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;
    chart.priceScale('right', 0).applyOptions({
      mode: logScale ? PriceScaleMode.Logarithmic : PriceScaleMode.Normal,
      autoScale,
    });
  }, [logScale, autoScale, chartType, isUsd]);

  // 4. Manage main series (Candles vs Line) & data
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;

    if (mainSeriesRef.current) {
      detachPrimitive('main', mainSeriesRef.current);
      chart.removeSeries(mainSeriesRef.current);
      mainSeriesRef.current = null;
    }

    const priceFormat = getPrecisionFormat(candles, isUsd);

    if (chartType === 'candles') {
      const series = chart.addSeries(
        CandlestickSeries,
        {
          upColor: '#089981',
          downColor: '#f23645',
          borderVisible: false,
          wickUpColor: '#089981',
          wickDownColor: '#f23645',
          priceFormat: {
            type: 'price',
            precision: priceFormat.precision,
            minMove: priceFormat.minMove,
          },
        },
        0
      );
      mainSeriesRef.current = series;
    } else {
      const series = chart.addSeries(
        LineSeries,
        {
          color: '#2962ff',
          lineWidth: 2,
          priceFormat: {
            type: 'price',
            precision: priceFormat.precision,
            minMove: priceFormat.minMove,
          },
        },
        0
      );
      mainSeriesRef.current = series;
    }

    mainSeriesRef.current.attachPrimitive(ensurePrimitive('main'));
    syncPrimitiveState();
  }, [chartType, detachPrimitive, ensurePrimitive, isUsd, syncPrimitiveState]);

  // 5. Populate candles, EMA, Volume overlay & RSI pane
  useEffect(() => {
    const chart = chartRef.current;
    const mainSeries = mainSeriesRef.current;
    if (!chart || !mainSeries) return;

    const timeMap = new Map<number, Candle>();
    for (const c of candles) {
      timeMap.set(c.time, c);
    }
    candlesByTimeRef.current = timeMap;

    const priceFormat = getPrecisionFormat(candles, isUsd);
    mainSeries.applyOptions({
      priceFormat: {
        type: 'price',
        precision: priceFormat.precision,
        minMove: priceFormat.minMove,
      },
    });

    if (chartType === 'candles') {
      (mainSeries as ISeriesApi<'Candlestick'>).setData(
        candles.map((c) => ({
          time: c.time as UTCTimestamp,
          open: c.open,
          high: c.high,
          low: c.low,
          close: c.close,
        }))
      );
    } else {
      (mainSeries as ISeriesApi<'Line'>).setData(
        candles.map((c) => ({
          time: c.time as UTCTimestamp,
          value: c.close,
        }))
      );
    }

    // Multiple EMAs on Pane 0
    const activeEmaIds = new Set(visibleEmas.map((e) => e.id));
    for (const [id, series] of emaSeriesMapRef.current.entries()) {
      if (!activeEmaIds.has(id)) {
        chart.removeSeries(series);
        emaSeriesMapRef.current.delete(id);
      }
    }

    for (const ema of visibleEmas) {
      const period = Number(ema.config.period ?? 20);
      const color = String(ema.config.color ?? '#2962ff');
      const rawWidth = Number(ema.config.lineWidth ?? 1.5);
      const lineWidth = (Math.min(4, Math.max(1, Math.round(rawWidth))) as 1 | 2 | 3 | 4);

      let series = emaSeriesMapRef.current.get(ema.id);
      if (!series) {
        series = chart.addSeries(
          LineSeries,
          {
            color,
            lineWidth,
            lastValueVisible: false,
            priceLineVisible: false,
            crosshairMarkerVisible: false,
          },
          0
        );
        emaSeriesMapRef.current.set(ema.id, series);
      } else {
        series.applyOptions({ color, lineWidth });
      }

      const emaPoints = calculateEMA(candles, period);
      series.setData(
        emaPoints.map((p) => ({
          time: p.time as UTCTimestamp,
          value: p.value,
        }))
      );
    }

    // Tear down hidden lower-pane indicators first (Lightweight Charts auto-cleans empty panes)
    if (!volumeSetting?.visible && volumeSeriesRef.current) {
      detachPrimitive('volume', volumeSeriesRef.current);
      chart.removeSeries(volumeSeriesRef.current);
      volumeSeriesRef.current = null;
      volumeValuesByTimeRef.current.clear();
    }

    if (!rsiSetting?.visible) {
      if (rsiMaSeriesRef.current) {
        chart.removeSeries(rsiMaSeriesRef.current);
        rsiMaSeriesRef.current = null;
      }
      if (rsiSeriesRef.current) {
        detachPrimitive('rsi', rsiSeriesRef.current);
        chart.removeSeries(rsiSeriesRef.current);
        rsiSeriesRef.current = null;
        rsiPriceLinesRef.current = [];
        rsiValuesByTimeRef.current.clear();
      }
    }

    if (!obvSetting?.visible) {
      if (obvMaSeriesRef.current) {
        chart.removeSeries(obvMaSeriesRef.current);
        obvMaSeriesRef.current = null;
      }
      if (obvSeriesRef.current) {
        detachPrimitive('obv', obvSeriesRef.current);
        chart.removeSeries(obvSeriesRef.current);
        obvSeriesRef.current = null;
        obvValuesByTimeRef.current.clear();
      }
    }

    // Volume in its own lower pane
    if (volumeSetting?.visible) {
      const upColor = String(volumeSetting.config.upColor ?? 'rgba(8, 153, 129, 0.45)');
      const downColor = String(volumeSetting.config.downColor ?? 'rgba(242, 54, 69, 0.45)');

      if (!volumeSeriesRef.current) {
        const volPane = chart.addPane();
        volPane.setStretchFactor(0.2);
        volumeSeriesRef.current = volPane.addSeries(HistogramSeries, {
          priceFormat: { type: 'volume' },
          lastValueVisible: true,
          priceLineVisible: false,
        });
        volPane.priceScale('right').applyOptions({
          scaleMargins: { top: 0.12, bottom: 0 },
        });
        volumeSeriesRef.current.attachPrimitive(ensurePrimitive('volume'));
      }

      const volMap = new Map<number, number>();
      for (const c of candles) {
        volMap.set(c.time, c.volume);
      }
      volumeValuesByTimeRef.current = volMap;

      volumeSeriesRef.current.setData(
        candles.map((c) => ({
          time: c.time as UTCTimestamp,
          value: c.volume,
          color: c.close >= c.open ? upColor : downColor,
        }))
      );
    }

    // RSI + Yellow RSI-based MA in its own lower pane
    if (rsiSetting?.visible) {
      const period = Number(rsiSetting.config.period ?? 14);
      const maPeriod = Number(rsiSetting.config.maPeriod ?? 14);
      const maType = rsiSetting.config.maType === 'EMA' ? 'EMA' : 'SMA';
      const rsiColor = String(rsiSetting.config.color ?? '#7e57c2');
      const maColor = String(rsiSetting.config.maColor ?? '#f5c542');
      const upperBand = Number(rsiSetting.config.upperBand ?? 70);
      const lowerBand = Number(rsiSetting.config.lowerBand ?? 30);
      const showMa = rsiSetting.config.showMa !== false;

      if (!rsiSeriesRef.current) {
        const rsiPane = chart.addPane();
        rsiPane.setStretchFactor(0.26);
        rsiSeriesRef.current = rsiPane.addSeries(LineSeries, {
          color: rsiColor,
          lineWidth: 2,
          priceLineVisible: false,
          lastValueVisible: true,
        });
        rsiSeriesRef.current.attachPrimitive(ensurePrimitive('rsi'));
      } else {
        rsiSeriesRef.current.applyOptions({ color: rsiColor });
      }

      // Refresh RSI reference bands (70 / 50 / 30)
      for (const pl of rsiPriceLinesRef.current) {
        rsiSeriesRef.current.removePriceLine(pl);
      }
      rsiPriceLinesRef.current = [
        rsiSeriesRef.current.createPriceLine({
          price: upperBand,
          color: 'rgba(120, 123, 134, 0.55)',
          lineWidth: 1,
          lineStyle: LineStyle.Dashed,
          axisLabelVisible: true,
          title: '',
        }),
        rsiSeriesRef.current.createPriceLine({
          price: 50,
          color: 'rgba(120, 123, 134, 0.3)',
          lineWidth: 1,
          lineStyle: LineStyle.Dotted,
          axisLabelVisible: false,
          title: '',
        }),
        rsiSeriesRef.current.createPriceLine({
          price: lowerBand,
          color: 'rgba(120, 123, 134, 0.55)',
          lineWidth: 1,
          lineStyle: LineStyle.Dashed,
          axisLabelVisible: true,
          title: '',
        }),
      ];

      const { rsi, ma } = calculateRSI(candles, period, maPeriod, maType);
      const rsiMap = new Map<number, number>();
      for (const p of rsi) {
        rsiMap.set(p.time, p.value);
      }
      rsiValuesByTimeRef.current = rsiMap;

      rsiSeriesRef.current.setData(
        rsi.map((p) => ({
          time: p.time as UTCTimestamp,
          value: p.value,
        }))
      );

      if (showMa) {
        if (!rsiMaSeriesRef.current) {
          rsiMaSeriesRef.current = rsiSeriesRef.current.getPane().addSeries(LineSeries, {
            color: maColor,
            lineWidth: 1,
            priceLineVisible: false,
            lastValueVisible: false,
            crosshairMarkerVisible: false,
          });
        } else {
          rsiMaSeriesRef.current.applyOptions({ color: maColor });
        }
        rsiMaSeriesRef.current.setData(
          ma.map((p) => ({
            time: p.time as UTCTimestamp,
            value: p.value,
          }))
        );
      } else if (rsiMaSeriesRef.current) {
        chart.removeSeries(rsiMaSeriesRef.current);
        rsiMaSeriesRef.current = null;
      }
    }

    // OBV + optional OBV-based MA in its own lower pane
    if (obvSetting?.visible) {
      const obvColor = String(obvSetting.config.color ?? '#26a69a');
      const rawWidth = Number(obvSetting.config.lineWidth ?? 2);
      const lineWidth = Math.min(4, Math.max(1, Math.round(rawWidth))) as 1 | 2 | 3 | 4;
      const showMa = obvSetting.config.showMa === true;
      const maPeriod = Number(obvSetting.config.maPeriod ?? 20);
      const maType = obvSetting.config.maType === 'EMA' ? 'EMA' : 'SMA';
      const maColor = String(obvSetting.config.maColor ?? '#f5c542');

      if (!obvSeriesRef.current) {
        const obvPane = chart.addPane();
        obvPane.setStretchFactor(0.24);
        obvSeriesRef.current = obvPane.addSeries(LineSeries, {
          color: obvColor,
          lineWidth,
          priceFormat: { type: 'volume' },
          priceLineVisible: false,
          lastValueVisible: true,
        });
        obvSeriesRef.current.attachPrimitive(ensurePrimitive('obv'));
      } else {
        obvSeriesRef.current.applyOptions({ color: obvColor, lineWidth });
      }

      const { obv, ma } = calculateOBV(candles, maPeriod, maType);
      const obvMap = new Map<number, number>();
      for (const p of obv) {
        obvMap.set(p.time, p.value);
      }
      obvValuesByTimeRef.current = obvMap;

      obvSeriesRef.current.setData(
        obv.map((p) => ({
          time: p.time as UTCTimestamp,
          value: p.value,
        }))
      );

      if (showMa) {
        if (!obvMaSeriesRef.current) {
          obvMaSeriesRef.current = obvSeriesRef.current.getPane().addSeries(LineSeries, {
            color: maColor,
            lineWidth: 1,
            priceFormat: { type: 'volume' },
            priceLineVisible: false,
            lastValueVisible: false,
            crosshairMarkerVisible: false,
          });
        } else {
          obvMaSeriesRef.current.applyOptions({ color: maColor });
        }
        obvMaSeriesRef.current.setData(
          ma.map((p) => ({
            time: p.time as UTCTimestamp,
            value: p.value,
          }))
        );
      } else if (obvMaSeriesRef.current) {
        chart.removeSeries(obvMaSeriesRef.current);
        obvMaSeriesRef.current = null;
      }
    }

    // Fit recent range on symbol/timeframe change without breaking zoom on live updates
    const contextKey = `${symbol}:${timeframe}`;
    if (candles.length > 0 && fittedContextRef.current !== contextKey) {
      fittedContextRef.current = contextKey;
      const visibleBars = 140;
      if (candles.length > visibleBars) {
        chart.timeScale().setVisibleLogicalRange({
          from: candles.length - visibleBars,
          to: candles.length + 5,
        });
      } else {
        chart.timeScale().fitContent();
      }
    }

    syncPrimitiveState();
  }, [candles, chartType, detachPrimitive, ensurePrimitive, isUsd, obvSetting, rsiSetting, symbol, syncPrimitiveState, timeframe, visibleEmas, volumeSetting]);

  // 6. Sync drawing overlay state when drawing props/theme change
  useEffect(() => {
    syncPrimitiveState();
  }, [
    drawings,
    selectedDrawingId,
    hideAll,
    lockAll,
    theme,
    candles,
    timeframe,
    isUsd,
    syncPrimitiveState,
  ]);

  // 7. Reset draft/inline editor/context menu on activeTool or symbol change
  useEffect(() => {
    draftRef.current = null;
    hoverStateRef.current.magnetPoint = null;
    hoverStateRef.current.magnetPane = null;
    setContextMenu(null);
    if (hostRef.current) {
      hostRef.current.style.cursor =
        activeTool !== 'cursor' && isSupportedDrawingTool(activeTool) ? 'crosshair' : '';
    }
    if (activeTool !== 'text') {
      setInlineText((prev) => (prev && !prev.existingId ? null : prev));
    }
    syncPrimitiveState();
  }, [activeTool, symbol, syncPrimitiveState]);

  // 8. Capture-phase pointer interaction controller for drawing & editing
  useEffect(() => {
    const container = hostRef.current;
    if (!container) return;

    const getPaneMetrics = (paneId: DrawingPaneId): ActivePaneContext | null => {
      const chart = chartRef.current;
      const series = getSeriesForPane(paneId);
      if (!chart || !series) return null;

      const width = chart.timeScale().width();
      if (width <= 0) return null;

      const pane = series.getPane();
      const containerRect = container.getBoundingClientRect();
      const paneEl = pane.getHTMLElement();

      if (paneEl) {
        const elRect = paneEl.getBoundingClientRect();
        const height = elRect.height > 0 ? elRect.height : pane.getHeight();
        if (height <= 0) return null;
        return {
          paneId,
          series,
          pane,
          topViewport: elRect.top,
          topLocal: elRect.top - containerRect.top,
          width,
          height,
        };
      }

      const panes = chart.panes();
      const targetIdx = pane.paneIndex();
      let offset = 0;
      for (let i = 0; i < panes.length; i++) {
        if (i < targetIdx) {
          offset += panes[i].getHeight();
        }
      }
      const height = pane.getHeight();
      if (height <= 0) return null;
      return {
        paneId,
        series,
        pane,
        topViewport: containerRect.top + offset,
        topLocal: offset,
        width,
        height,
      };
    };

    const resolvePaneAtClientPoint = (
      clientX: number,
      clientY: number
    ): (ActivePaneContext & { localX: number; localY: number }) | null => {
      const containerRect = container.getBoundingClientRect();
      const localX = clientX - containerRect.left;
      if (localX < 0) return null;

      for (const paneId of ALL_PANE_IDS) {
        const ctx = getPaneMetrics(paneId);
        if (!ctx) continue;
        if (localX > ctx.width) continue;
        if (clientY >= ctx.topViewport && clientY <= ctx.topViewport + ctx.height) {
          return {
            ...ctx,
            localX,
            localY: clientY - ctx.topViewport,
          };
        }
      }
      return null;
    };

    const getCoordsForPane = (paneCtx: ActivePaneContext): ChartCoordConverter | null => {
      const chart = chartRef.current;
      if (!chart) return null;
      return createChartCoordConverter(
        chart,
        paneCtx.series,
        candlesRef.current,
        timeframeRef.current,
        paneCtx.width,
        paneCtx.height
      );
    };

    const getValuesMapForPane = (paneId: DrawingPaneId): ReadonlyMap<number, number> | null => {
      switch (paneId) {
        case 'volume':
          return volumeValuesByTimeRef.current;
        case 'rsi':
          return rsiValuesByTimeRef.current;
        case 'obv':
          return obvValuesByTimeRef.current;
        default:
          return null;
      }
    };

    const resolvePoint = (paneCtx: ActivePaneContext, localX: number, localY: number) => {
      const coords = getCoordsForPane(paneCtx);
      if (!coords) return null;

      if (magnetRef.current) {
        const logical = coords.xToLogical(localX);
        if (logical !== null) {
          if (paneCtx.paneId === 'main') {
            const snap = snapToCandleOHLC(
              logical,
              localY,
              coords.candles,
              coords.priceToY,
              coords.logicalToX
            );
            if (snap.snapped && snap.time !== undefined && snap.price !== undefined) {
              return {
                coords,
                point: { time: snap.time, price: snap.price },
                magnetPoint:
                  snap.x !== undefined && snap.y !== undefined ? { x: snap.x, y: snap.y } : null,
              };
            }
          } else {
            const valuesMap = getValuesMapForPane(paneCtx.paneId);
            if (valuesMap) {
              const snap = snapToIndicatorValue(
                logical,
                localY,
                coords.candles,
                valuesMap,
                coords.priceToY,
                coords.logicalToX
              );
              if (snap.snapped && snap.time !== undefined && snap.price !== undefined) {
                return {
                  coords,
                  point: { time: snap.time, price: snap.price },
                  magnetPoint:
                    snap.x !== undefined && snap.y !== undefined ? { x: snap.x, y: snap.y } : null,
                };
              }
            }
          }
        }
      }

      const time = coords.xToTime(localX, true);
      const price = coords.yToPrice(localY);
      if (time === null || price === null) return null;
      return {
        coords,
        point: { time, price },
        magnetPoint: null,
      };
    };

    const handlePointerDown = (e: PointerEvent) => {
      if (e.button !== 0) return;
      if (inlineTextRef.current) {
        e.preventDefault();
        e.stopPropagation();
        commitInlineTextRef.current(false);
        return;
      }
      setContextMenu(null);

      const tool = activeToolRef.current;

      // If a multi-point draft is active, anchor subsequent clicks in the draft's pane
      if (draftRef.current && tool !== 'cursor') {
        const activeDraft = draftRef.current;
        const paneCtx = getPaneMetrics(activeDraft.paneId);
        if (!paneCtx) return;
        const containerRect = container.getBoundingClientRect();
        const localX = Math.max(0, Math.min(paneCtx.width, e.clientX - containerRect.left));
        const localY = Math.max(0, Math.min(paneCtx.height, e.clientY - paneCtx.topViewport));
        e.stopPropagation();

        const resolved = resolvePoint(paneCtx, localX, localY);
        if (!resolved) return;

        const { point } = resolved;
        if (tool === 'parallel_channel' && activeDraft.confirmedCount === 1) {
          const prev = activeDraft.drawing;
          draftRef.current = {
            paneId: activeDraft.paneId,
            drawing: {
              ...prev,
              points: [prev.points[0], point, { ...point }],
            },
            confirmedCount: 2,
          };
          syncPrimitiveState();
          return;
        }

        const draft = activeDraft.drawing;
        const finalizedPoints = draft.points.slice(0, -1).concat(point);
        const finalRecord: DrawingRecord = {
          ...draft,
          points: finalizedPoints,
          updatedAt: Date.now(),
        };
        draftRef.current = null;
        hoverStateRef.current.magnetPoint = null;
        hoverStateRef.current.magnetPane = null;
        callbacksRef.current.onCreateDrawing(finalRecord);
        callbacksRef.current.onSelectDrawing(finalRecord.id);
        callbacksRef.current.onToolComplete();
        return;
      }

      const paneHit = resolvePaneAtClientPoint(e.clientX, e.clientY);
      if (!paneHit) return;

      if (tool !== 'cursor') {
        if (!isSupportedDrawingTool(tool)) return;
        if (!isToolAllowedInPane(tool, paneHit.paneId)) return;
        e.stopPropagation();

        const resolved = resolvePoint(paneHit, paneHit.localX, paneHit.localY);
        if (!resolved) return;

        const { coords, point } = resolved;
        const drawingPane: DrawingPaneId = tool === 'vertical_line' ? 'main' : paneHit.paneId;
        const drawingTf =
          tool === 'vertical_line' || drawingPane === 'main' ? undefined : timeframeRef.current;

        if (tool === 'vertical_line') {
          activeVerticalPaneRef.current = paneHit.paneId;
        }

        if (tool === 'text') {
          e.preventDefault();
          const containerHeight = container.clientHeight;
          setInlineText({
            x: Math.max(8, Math.min(paneHit.width - 180, paneHit.localX)),
            y: Math.max(8, Math.min(containerHeight - 60, paneHit.topLocal + paneHit.localY)),
            point,
            pane: drawingPane,
            timeframe: drawingTf,
            value: '',
          });
          return;
        }

        const nextZ =
          drawingsRef.current.reduce((max, d) => Math.max(max, d.zIndex), 0) + 1;
        const now = Date.now();
        const style = getDefaultDrawingStyle(tool as DrawableToolId, defaultsRef.current);

        if (tool === 'long_position' || tool === 'short_position') {
          const topPrice = coords.yToPrice(0);
          const botPrice = coords.yToPrice(paneHit.height);
          const span =
            topPrice !== null && botPrice !== null ? Math.abs(topPrice - botPrice) : 0;
          const pts = createInitialPositionPoints(
            tool === 'long_position' ? 'long' : 'short',
            point,
            span,
            coords.barIntervalSec,
            drawingPane !== 'main'
          );
          const record: DrawingRecord = {
            id: makeDrawingId(),
            symbol: symbolRef.current,
            toolType: tool,
            pane: drawingPane,
            ...(drawingTf ? { timeframe: drawingTf } : {}),
            points: pts,
            style,
            locked: false,
            visible: true,
            zIndex: nextZ,
            createdAt: now,
            updatedAt: now,
          };
          callbacksRef.current.onCreateDrawing(record);
          callbacksRef.current.onSelectDrawing(record.id);
          callbacksRef.current.onToolComplete();
          return;
        }

        const required = getRequiredPointCount(tool as DrawableToolId);
        if (required === 1) {
          const record: DrawingRecord = {
            id: makeDrawingId(),
            symbol: symbolRef.current,
            toolType: tool as DrawableToolId,
            pane: drawingPane,
            ...(drawingTf ? { timeframe: drawingTf } : {}),
            points: [point],
            style,
            locked: false,
            visible: true,
            zIndex: nextZ,
            createdAt: now,
            updatedAt: now,
          };
          callbacksRef.current.onCreateDrawing(record);
          callbacksRef.current.onSelectDrawing(record.id);
          callbacksRef.current.onToolComplete();
          return;
        }

        // Multi-point tools: 2 clicks (trend_line, fib_retracement, rectangle, measure, frvp) or 3 clicks (parallel_channel)
        const draft: DrawingRecord = {
          id: makeDrawingId(),
          symbol: symbolRef.current,
          toolType: tool as DrawableToolId,
          pane: drawingPane,
          ...(drawingTf ? { timeframe: drawingTf } : {}),
          points: [point, { ...point }],
          style,
          locked: false,
          visible: true,
          zIndex: nextZ,
          createdAt: now,
          updatedAt: now,
        };
        draftRef.current = { drawing: draft, confirmedCount: 1, paneId: paneHit.paneId };
        syncPrimitiveState();
        return;
      }

      // Cursor mode: hit test drawings inside the targeted pane
      const coords = getCoordsForPane(paneHit);
      if (!coords) return;
      const paneDrawings = drawingsRef.current.filter((d) =>
        isDrawingRenderedInPane(d, paneHit.paneId, timeframeRef.current)
      );

      const hit = hitTestDrawings(
        paneHit.localX,
        paneHit.localY,
        paneDrawings,
        coords,
        selectedIdRef.current,
        hideAllRef.current
      );
      if (hit) {
        const target = drawingsRef.current.find((d) => d.id === hit.drawingId);
        if (target?.toolType === 'vertical_line') {
          activeVerticalPaneRef.current = paneHit.paneId;
        }
        callbacksRef.current.onSelectDrawing(hit.drawingId);
        if (target && !lockAllRef.current && !target.locked) {
          e.stopPropagation();
          dragRef.current = {
            drawing: target,
            paneId: paneHit.paneId,
            mode: hit.part,
            handleIndex: hit.handleIndex,
            startScreen: { x: paneHit.localX, y: paneHit.localY },
            originalPoints: target.points.map((p) => ({ ...p })),
            previewDrawing: target,
            moved: false,
          };
          chartRef.current?.applyOptions({ handleScroll: false, handleScale: false });
        }
      } else {
        callbacksRef.current.onSelectDrawing(null);
      }
    };

    const handlePointerMove = (e: PointerEvent) => {
      const containerRect = container.getBoundingClientRect();

      // Active drag session
      const drag = dragRef.current;
      if (drag) {
        const paneCtx = getPaneMetrics(drag.paneId);
        if (!paneCtx) return;
        const coords = getCoordsForPane(paneCtx);
        if (!coords) return;

        const localX = e.clientX - containerRect.left;
        const localY = e.clientY - paneCtx.topViewport;

        let nextPoints: DrawingPoint[];
        if (drag.mode === 'handle' && drag.handleIndex !== undefined) {
          const resolved = resolvePoint(paneCtx, localX, localY);
          if (!resolved) return;
          hoverStateRef.current.magnetPoint = resolved.magnetPoint;
          hoverStateRef.current.magnetPane = resolved.magnetPoint ? drag.paneId : null;
          nextPoints = applyHandleDrag(drag.drawing, drag.handleIndex, resolved.point, coords);
        } else {
          hoverStateRef.current.magnetPoint = null;
          hoverStateRef.current.magnetPane = null;
          nextPoints = applyBodyDrag(
            drag.originalPoints,
            drag.startScreen,
            { x: localX, y: localY },
            coords
          );
        }

        drag.previewDrawing = {
          ...drag.drawing,
          points: nextPoints,
          updatedAt: Date.now(),
        };
        drag.moved = true;

        const previewList = drawingsRef.current.map((d) =>
          d.id === drag.drawing.id ? drag.previewDrawing : d
        );
        syncPrimitiveState(previewList);
        return;
      }

      const tool = activeToolRef.current;

      // Active multi-point draft preview
      if (draftRef.current) {
        const activeDraft = draftRef.current;
        const paneCtx = getPaneMetrics(activeDraft.paneId);
        if (paneCtx) {
          const localX = Math.max(0, Math.min(paneCtx.width, e.clientX - containerRect.left));
          const localY = Math.max(0, Math.min(paneCtx.height, e.clientY - paneCtx.topViewport));
          const resolved = resolvePoint(paneCtx, localX, localY);
          if (resolved) {
            hoverStateRef.current.magnetPoint = resolved.magnetPoint;
            hoverStateRef.current.magnetPane = resolved.magnetPoint ? activeDraft.paneId : null;
            const prev = activeDraft.drawing;
            const nextPts = prev.points.slice(0, -1).concat(resolved.point);
            draftRef.current = {
              ...activeDraft,
              drawing: { ...prev, points: nextPts },
            };
            syncPrimitiveState();
          }
        }
        return;
      }

      const paneHit = resolvePaneAtClientPoint(e.clientX, e.clientY);
      if (!paneHit) {
        if (
          hoverStateRef.current.hoveredId !== null ||
          hoverStateRef.current.hoveredHandle !== null ||
          hoverStateRef.current.hoveredPane !== null ||
          hoverStateRef.current.magnetPoint !== null ||
          hoverStateRef.current.magnetPane !== null
        ) {
          hoverStateRef.current = {
            hoveredId: null,
            hoveredHandle: null,
            hoveredPane: null,
            magnetPoint: null,
            magnetPane: null,
          };
          syncPrimitiveState();
        }
        if (tool === 'cursor') {
          container.style.cursor = '';
        }
        return;
      }

      if (tool !== 'cursor') {
        const allowed = isToolAllowedInPane(tool, paneHit.paneId);
        container.style.cursor = !isSupportedDrawingTool(tool)
          ? ''
          : allowed
            ? 'crosshair'
            : 'not-allowed';

        if (allowed && magnetRef.current) {
          const resolved = resolvePoint(paneHit, paneHit.localX, paneHit.localY);
          hoverStateRef.current.magnetPoint = resolved?.magnetPoint ?? null;
          hoverStateRef.current.magnetPane = resolved?.magnetPoint ? paneHit.paneId : null;
          syncPrimitiveState();
        } else if (hoverStateRef.current.magnetPoint !== null || hoverStateRef.current.magnetPane !== null) {
          hoverStateRef.current.magnetPoint = null;
          hoverStateRef.current.magnetPane = null;
          syncPrimitiveState();
        }
        return;
      }

      // Cursor hover hit-testing
      const coords = getCoordsForPane(paneHit);
      if (!coords) return;
      const paneDrawings = drawingsRef.current.filter((d) =>
        isDrawingRenderedInPane(d, paneHit.paneId, timeframeRef.current)
      );
      const hit = hitTestDrawings(
        paneHit.localX,
        paneHit.localY,
        paneDrawings,
        coords,
        selectedIdRef.current,
        hideAllRef.current
      );
      const nextHovId = hit ? hit.drawingId : null;
      const nextHovHandle = hit && hit.part === 'handle' ? (hit.handleIndex ?? null) : null;
      const nextHovPane = hit ? paneHit.paneId : null;

      if (
        hoverStateRef.current.hoveredId !== nextHovId ||
        hoverStateRef.current.hoveredHandle !== nextHovHandle ||
        hoverStateRef.current.hoveredPane !== nextHovPane ||
        hoverStateRef.current.magnetPoint !== null ||
        hoverStateRef.current.magnetPane !== null
      ) {
        hoverStateRef.current = {
          hoveredId: nextHovId,
          hoveredHandle: nextHovHandle,
          hoveredPane: nextHovPane,
          magnetPoint: null,
          magnetPane: null,
        };
        syncPrimitiveState();
      }

      if (hit) {
        const target = drawingsRef.current.find((d) => d.id === hit.drawingId);
        const locked = lockAllRef.current || target?.locked;
        container.style.cursor = locked ? 'pointer' : hit.part === 'handle' ? 'grab' : 'move';
      } else {
        container.style.cursor = '';
      }
    };

    const finishDrag = () => {
      const drag = dragRef.current;
      if (!drag) return;
      dragRef.current = null;
      hoverStateRef.current.magnetPoint = null;
      hoverStateRef.current.magnetPane = null;
      chartRef.current?.applyOptions({ handleScroll: true, handleScale: true });
      if (drag.moved) {
        callbacksRef.current.onUpdateDrawing(drag.previewDrawing, false);
      } else {
        syncPrimitiveState();
      }
    };

    const handleDoubleClick = (e: MouseEvent) => {
      if (activeToolRef.current !== 'cursor') return;
      const paneHit = resolvePaneAtClientPoint(e.clientX, e.clientY);
      if (!paneHit) return;
      const coords = getCoordsForPane(paneHit);
      if (!coords) return;
      const paneDrawings = drawingsRef.current.filter((d) =>
        isDrawingRenderedInPane(d, paneHit.paneId, timeframeRef.current)
      );
      const hit = hitTestDrawings(
        paneHit.localX,
        paneHit.localY,
        paneDrawings,
        coords,
        selectedIdRef.current,
        hideAllRef.current
      );
      if (!hit) return;
      const target = drawingsRef.current.find((d) => d.id === hit.drawingId);
      if (!target) return;

      if (target.toolType === 'vertical_line') {
        activeVerticalPaneRef.current = paneHit.paneId;
      }
      callbacksRef.current.onSelectDrawing(target.id);
      callbacksRef.current.onOpenDrawingSettings(target);
    };

    const handleContextMenu = (e: MouseEvent) => {
      if (draftRef.current) {
        e.preventDefault();
        draftRef.current = null;
        hoverStateRef.current.magnetPoint = null;
        hoverStateRef.current.magnetPane = null;
        syncPrimitiveState();
        return;
      }
      if (activeToolRef.current !== 'cursor') return;
      const paneHit = resolvePaneAtClientPoint(e.clientX, e.clientY);
      if (!paneHit) {
        setContextMenu(null);
        return;
      }
      const coords = getCoordsForPane(paneHit);
      if (!coords) {
        setContextMenu(null);
        return;
      }
      const paneDrawings = drawingsRef.current.filter((d) =>
        isDrawingRenderedInPane(d, paneHit.paneId, timeframeRef.current)
      );
      const hit = hitTestDrawings(
        paneHit.localX,
        paneHit.localY,
        paneDrawings,
        coords,
        selectedIdRef.current,
        hideAllRef.current
      );
      if (hit) {
        e.preventDefault();
        e.stopPropagation();
        const target = drawingsRef.current.find((d) => d.id === hit.drawingId);
        if (target?.toolType === 'vertical_line') {
          activeVerticalPaneRef.current = paneHit.paneId;
        }
        callbacksRef.current.onSelectDrawing(hit.drawingId);
        setContextMenu({ x: e.clientX, y: e.clientY, drawingId: hit.drawingId });
      } else {
        setContextMenu(null);
      }
    };

    const handleKeyDownCapture = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && draftRef.current) {
        e.stopPropagation();
        draftRef.current = null;
        hoverStateRef.current.magnetPoint = null;
        hoverStateRef.current.magnetPane = null;
        syncPrimitiveState();
      }
    };

    container.addEventListener('pointerdown', handlePointerDown, true);
    container.addEventListener('dblclick', handleDoubleClick);
    container.addEventListener('contextmenu', handleContextMenu);
    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', finishDrag);
    window.addEventListener('pointercancel', finishDrag);
    window.addEventListener('keydown', handleKeyDownCapture, true);

    return () => {
      container.removeEventListener('pointerdown', handlePointerDown, true);
      container.removeEventListener('dblclick', handleDoubleClick);
      container.removeEventListener('contextmenu', handleContextMenu);
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', finishDrag);
      window.removeEventListener('pointercancel', finishDrag);
      window.removeEventListener('keydown', handleKeyDownCapture, true);
      chartRef.current?.applyOptions({ handleScroll: true, handleScale: true });
    };
  }, [getSeriesForPane, syncPrimitiveState]);

  const selectedDrawing = useMemo(() => {
    const found = drawings.find((d) => d.id === selectedDrawingId) ?? null;
    if (!found) return null;
    const pane = getDrawingPane(found);
    if (
      found.toolType !== 'vertical_line' &&
      pane !== 'main' &&
      found.timeframe &&
      found.timeframe !== timeframe
    ) {
      return null;
    }
    return found;
  }, [drawings, selectedDrawingId, timeframe]);

  const contextMenuDrawing = useMemo(
    () => (contextMenu ? drawings.find((d) => d.id === contextMenu.drawingId) ?? null : null),
    [contextMenu, drawings]
  );

  const handleCloneFromContextMenu = (drawing: DrawingRecord) => {
    const barSec = inferBarIntervalSeconds(candles, timeframe);
    let priceOffset = 0;
    let logPriceFactor: number | undefined;
    const chart = chartRef.current;
    const targetPane = getDrawingPane(drawing);
    const series = getSeriesForPane(targetPane);
    const container = hostRef.current;
    if (chart && series && container) {
      const paneHeight = series.getPane().getHeight() || container.clientHeight;
      const topPrice = series.coordinateToPrice(0);
      const botPrice = series.coordinateToPrice(paneHeight);
      if (topPrice !== null && botPrice !== null) {
        const topNum = Number(topPrice);
        const botNum = Number(botPrice);
        priceOffset = Math.abs(topNum - botNum) * 0.03;
        if (targetPane === 'main' && logScale && topNum > 0 && botNum > 0) {
          const ratio = Math.abs(Math.log(topNum / botNum));
          logPriceFactor = Math.exp(Math.min(Math.max(ratio * 0.03, 0.015), 0.18));
        }
      }
    }
    if (priceOffset <= 0) {
      priceOffset =
        targetPane === 'rsi'
          ? 3
          : Math.max(Math.abs(drawing.points[0]?.price ?? 1) * 0.015, 0.01);
    }
    onCloneDrawing(drawing, barSec, priceOffset, logPriceFactor);
  };

  useEffect(() => {
    if (!inlineText) return;
    const raf = requestAnimationFrame(() => {
      const el = inlineTextareaRef.current;
      if (el) {
        el.focus();
        const len = el.value.length;
        el.setSelectionRange(len, len);
      }
    });
    return () => cancelAnimationFrame(raf);
  }, [Boolean(inlineText), inlineText?.x, inlineText?.y, inlineText?.existingId]);

  const commitInlineText = (cancel = false) => {
    const current = inlineTextRef.current;
    if (!current) return;
    inlineTextRef.current = null;
    setInlineText(null);

    const trimmed = current.value.trim();
    if (!cancel && trimmed.length > 0) {
      if (current.existingId) {
        const existing = drawings.find((d) => d.id === current.existingId);
        if (existing) {
          onUpdateDrawing(
            {
              ...existing,
              style: { ...existing.style, text: current.value },
              updatedAt: Date.now(),
            },
            false
          );
        }
      } else {
        const now = Date.now();
        const nextZ = drawings.reduce((max, d) => Math.max(max, d.zIndex), 0) + 1;
        const baseStyle = getDefaultDrawingStyle('text', drawingDefaults);
        const record: DrawingRecord = {
          id: makeDrawingId(),
          symbol,
          toolType: 'text',
          pane: current.pane,
          ...(current.timeframe ? { timeframe: current.timeframe } : {}),
          points: [current.point],
          style: { ...baseStyle, text: current.value },
          locked: false,
          visible: true,
          zIndex: nextZ,
          createdAt: now,
          updatedAt: now,
        };
        onCreateDrawing(record);
        onSelectDrawing(record.id);
      }
    }
    if (!current.existingId) {
      onToolComplete();
    }
  };
  commitInlineTextRef.current = commitInlineText;

  const handleQuickUpdateStyle = (
    id: string,
    patch: Record<string, unknown>,
    persistDefault = true
  ) => {
    const target = drawings.find((d) => d.id === id);
    if (!target) return;
    onUpdateDrawing(
      {
        ...target,
        style: { ...target.style, ...patch },
        updatedAt: Date.now(),
      },
      persistDefault
    );
  };

  const handleQuickToggleLock = (id: string) => {
    const target = drawings.find((d) => d.id === id);
    if (!target) return;
    onUpdateDrawing({ ...target, locked: !target.locked, updatedAt: Date.now() }, false);
  };

  const handleQuickToggleVisible = (id: string) => {
    const target = drawings.find((d) => d.id === id);
    if (!target) return;
    onUpdateDrawing({ ...target, visible: !target.visible, updatedAt: Date.now() }, false);
  };

  const activeToolLabel =
    DRAWING_TOOLS.find((t) => t.id === activeTool)?.label ?? 'Crosshair / Select';

  const displayCandle = hovered?.candle ?? (candles.length > 0 ? candles[candles.length - 1] : null);
  const isUp = displayCandle ? displayCandle.close >= displayCandle.open : true;
  const displayRsi = hovered?.rsiValue ?? latestRsiValues.rsi;
  const displayRsiMa = hovered?.rsiMaValue ?? latestRsiValues.ma;
  const displayObv = hovered?.obvValue ?? latestObvValues.obv;
  const displayObvMa = hovered?.obvMaValue ?? latestObvValues.ma;

  return (
    <main className="chart-area">
      <div className="chart-legend">
        <div className="chart-legend-main">
          <span>{displaySymbol}</span>
          <span>·</span>
          <span>{timeframe}</span>
          <span>·</span>
          <span style={{ color: 'var(--tv-text-secondary)', fontWeight: 500 }}>
            {chartType === 'candles' ? 'Candles' : 'Line'}
          </span>
          {displayCandle && (
            <span
              style={{
                fontSize: 11,
                fontWeight: 500,
                color: isUp ? 'var(--tv-bull)' : 'var(--tv-bear)',
                marginLeft: 6,
              }}
            >
              O {fmtPrice(displayCandle.open, isUsd)} · H {fmtPrice(displayCandle.high, isUsd)} · L{' '}
              {fmtPrice(displayCandle.low, isUsd)} · C {fmtPrice(displayCandle.close, isUsd)}
              {volumeSetting?.visible ? ` · Vol ${fmtVolume(displayCandle.volume)}` : ''}
            </span>
          )}
          {offline && <span className="offline-pill">Offline (Cached)</span>}
        </div>

        <div className="chart-legend-sub">
          {visibleEmas.map((ema) => {
            const period = Number(ema.config.period ?? 20);
            const color = String(ema.config.color ?? '#2962ff');
            const val = hovered ? hovered.emaValues[ema.id] : latestEmaValues[ema.id];
            return (
              <span key={ema.id} style={{ color }}>
                EMA {period} {val != null ? fmtPrice(val, isUsd) : ''}
              </span>
            );
          })}
          {rsiSetting?.visible && (
            <span className="rsi-legend-badge">
              <span style={{ color: String(rsiSetting.config.color ?? '#7e57c2') }}>
                RSI ({String(rsiSetting.config.period ?? 14)}){' '}
                {displayRsi != null ? displayRsi.toFixed(2) : ''}
              </span>
              {rsiSetting.config.showMa !== false && (
                <span style={{ color: String(rsiSetting.config.maColor ?? '#f5c542') }}>
                  MA ({String(rsiSetting.config.maPeriod ?? 14)}){' '}
                  {displayRsiMa != null ? displayRsiMa.toFixed(2) : ''}
                </span>
              )}
            </span>
          )}
          {obvSetting?.visible && (
            <span className="rsi-legend-badge">
              <span style={{ color: String(obvSetting.config.color ?? '#26a69a') }}>
                OBV {displayObv != null ? fmtVolume(displayObv) : ''}
              </span>
              {obvSetting.config.showMa === true && (
                <span style={{ color: String(obvSetting.config.maColor ?? '#f5c542') }}>
                  MA ({String(obvSetting.config.maPeriod ?? 20)}){' '}
                  {displayObvMa != null ? fmtVolume(displayObvMa) : ''}
                </span>
              )}
            </span>
          )}
        </div>
      </div>

      <div className="chart-canvas-wrap">
        <div ref={hostRef} className="chart-canvas-host" />
        <FloatingFavoritesBar
          favorites={favorites}
          activeTool={activeTool}
          position={favoritesBarPosition}
          onSelectTool={onSelectTool}
          onPositionChange={onFavoritesBarPositionChange}
        />
        {selectedDrawing && !hideAll && (
          <DrawingQuickBar
            drawing={selectedDrawing}
            templates={templates}
            onUpdateStyle={handleQuickUpdateStyle}
            onOpenSettings={onOpenDrawingSettings}
            onApplyTemplate={onApplyTemplate}
            onRequestSaveTemplate={onRequestSaveTemplate}
            onDeleteTemplate={onDeleteTemplate}
            onToggleLock={handleQuickToggleLock}
            onToggleVisible={handleQuickToggleVisible}
            onDelete={onDeleteDrawing}
          />
        )}
        {contextMenu && contextMenuDrawing && (
          <DrawingContextMenu
            x={contextMenu.x}
            y={contextMenu.y}
            drawing={contextMenuDrawing}
            templates={templates}
            onClose={() => setContextMenu(null)}
            onOpenSettings={onOpenDrawingSettings}
            onApplyTemplate={onApplyTemplate}
            onRequestSaveTemplate={onRequestSaveTemplate}
            onDeleteTemplate={onDeleteTemplate}
            onClone={handleCloneFromContextMenu}
            onToggleLock={handleQuickToggleLock}
            onToggleVisible={handleQuickToggleVisible}
            onDelete={onDeleteDrawing}
          />
        )}
        {inlineText && (
          <div
            className="inline-text-editor-wrap"
            style={{ left: inlineText.x, top: inlineText.y }}
            onPointerDown={(e) => e.stopPropagation()}
          >
            <textarea
              ref={inlineTextareaRef}
              autoFocus
              className="inline-text-editor"
              placeholder="Enter note... (Enter to save, Esc to cancel)"
              value={inlineText.value}
              onChange={(e) =>
                setInlineText((prev) => (prev ? { ...prev, value: e.target.value } : null))
              }
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  e.preventDefault();
                  e.stopPropagation();
                  e.nativeEvent.stopImmediatePropagation();
                  commitInlineText(true);
                } else if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  e.stopPropagation();
                  e.nativeEvent.stopImmediatePropagation();
                  commitInlineText(false);
                }
              }}
              onBlur={() => commitInlineText(false)}
            />
            <div className="inline-text-editor-actions">
              <button
                type="button"
                className="inline-text-btn is-cancel"
                onMouseDown={(e) => e.preventDefault()}
                onPointerDown={(e) => e.stopPropagation()}
                onClick={() => commitInlineText(true)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="inline-text-btn is-save"
                onMouseDown={(e) => e.preventDefault()}
                onPointerDown={(e) => e.stopPropagation()}
                onClick={() => commitInlineText(false)}
              >
                Save
              </button>
            </div>
          </div>
        )}
        {loadingCandles ? (
          <div className="chart-loading-overlay is-loading" role="status" aria-live="polite">
            <div className="chart-loading-pill">
              <span className="chart-loading-spinner" />
              <span className="chart-loading-text">
                {displaySymbol} · {timeframe}
              </span>
            </div>
          </div>
        ) : candles.length === 0 ? (
          <div className="chart-loading-overlay is-empty">No market data</div>
        ) : null}
      </div>

      <div className="chart-bottom-bar">
        <span style={{ color: 'var(--tv-text-secondary)', fontSize: 11 }}>
          Tool: {activeToolLabel}
          {provider ? ` · Feed: ${provider.toUpperCase()} (${candles.length} bars)` : ''}
          {dataWarning ? ` · ${dataWarning}` : ''}
          {!appInfo && dbStatus ? ` · ${dbStatus.dbPath}` : ''}
        </span>
        <div className="scale-controls">
          <button
            className={`scale-btn ${logScale ? 'is-active' : ''}`}
            onClick={onToggleLog}
            title="Toggle Logarithmic Scale"
          >
            Log
          </button>
          <button
            className={`scale-btn ${autoScale ? 'is-active' : ''}`}
            onClick={onToggleAuto}
            title="Toggle Auto Scale"
          >
            Auto
          </button>
        </div>
      </div>
    </main>
  );
}
