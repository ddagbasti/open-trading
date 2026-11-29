import type {
  DrawableToolId,
  DrawingPaneId,
  DrawingPoint,
  DrawingRecord,
  DrawingToolId,
} from '../../shared/types';

export type LineStyleType = 'solid' | 'dashed' | 'dotted';

export interface FibLevelConfig {
  level: number;
  color: string;
  enabled: boolean;
}

export const DEFAULT_FIB_LEVELS: readonly FibLevelConfig[] = [
  { level: 0, color: '#787b86', enabled: true },
  { level: 0.236, color: '#f23645', enabled: true },
  { level: 0.382, color: '#ff9800', enabled: true },
  { level: 0.5, color: '#4caf50', enabled: true },
  { level: 0.618, color: '#089981', enabled: true },
  { level: 0.786, color: '#00bcd4', enabled: true },
  { level: 1, color: '#787b86', enabled: true },
  { level: 1.272, color: '#2962ff', enabled: false },
  { level: 1.618, color: '#2962ff', enabled: true },
  { level: 2.618, color: '#9c27b0', enabled: false },
] as const;

export interface TrendLineStyle {
  color: string;
  lineWidth: number;
  lineStyle: LineStyleType;
  extendLeft: boolean;
  extendRight: boolean;
}

export interface HorizontalLineStyle {
  color: string;
  lineWidth: number;
  lineStyle: LineStyleType;
  label: string;
}

export interface VerticalLineStyle {
  color: string;
  lineWidth: number;
  lineStyle: LineStyleType;
}

export interface ParallelChannelStyle {
  color: string;
  lineWidth: number;
  lineStyle: LineStyleType;
  fillColor: string;
  fillOpacity: number;
  extendLeft: boolean;
  extendRight: boolean;
  showMiddleLine: boolean;
}

export interface FibRetracementStyle {
  lineWidth: number;
  extendRight: boolean;
  showLabels: boolean;
  fillOpacity: number;
  levels: FibLevelConfig[];
}

export interface RectangleStyle {
  color: string;
  lineWidth: number;
  lineStyle: LineStyleType;
  fillColor: string;
  fillOpacity: number;
  extendLeft: boolean;
  extendRight: boolean;
}

export interface MeasureStyle {
  upColor: string;
  downColor: string;
  fillOpacity: number;
}

export interface TextStyle {
  text: string;
  color: string;
  fontSize: number;
  bold: boolean;
  backgroundColor: string;
  borderColor: string;
}

export interface PositionStyle {
  accountSize: number;
  riskPercent: number;
  profitColor: string;
  stopColor: string;
  lineColor: string;
  fillOpacity: number;
}

export interface VolumeProfileStyle {
  rowSize: number;
  valueAreaPercent: number;
  widthPercent: number;
  placement: 'left' | 'right';
  upColor: string;
  downColor: string;
  vaOpacity: number;
  nonVaOpacity: number;
  showPoc: boolean;
  pocColor: string;
  pocWidth: number;
  showValueAreaLines: boolean;
  vahColor: string;
  valColor: string;
  extendPocRight: boolean;
  extendVaRight: boolean;
  showDevelopingPoc: boolean;
  developingPocColor: string;
  showRangeBox: boolean;
}

const DEFAULT_VOLUME_PROFILE_STYLE: VolumeProfileStyle = {
  rowSize: 24,
  valueAreaPercent: 70,
  widthPercent: 30,
  placement: 'left',
  upColor: '#2962ff',
  downColor: '#f5c542',
  vaOpacity: 0.72,
  nonVaOpacity: 0.24,
  showPoc: true,
  pocColor: '#f23645',
  pocWidth: 2,
  showValueAreaLines: true,
  vahColor: '#2962ff',
  valColor: '#2962ff',
  extendPocRight: false,
  extendVaRight: false,
  showDevelopingPoc: false,
  developingPocColor: '#ff9800',
  showRangeBox: true,
};

const BUILTIN_DEFAULT_STYLES: Record<DrawableToolId, Record<string, unknown>> = {
  trend_line: {
    color: '#2962ff',
    lineWidth: 2,
    lineStyle: 'solid',
    extendLeft: false,
    extendRight: false,
  },
  horizontal_line: {
    color: '#2962ff',
    lineWidth: 1.5,
    lineStyle: 'solid',
    label: '',
  },
  vertical_line: {
    color: '#2962ff',
    lineWidth: 1.5,
    lineStyle: 'dashed',
  },
  parallel_channel: {
    color: '#2962ff',
    lineWidth: 1.5,
    lineStyle: 'solid',
    fillColor: '#2962ff',
    fillOpacity: 0.14,
    extendLeft: false,
    extendRight: false,
    showMiddleLine: true,
  },
  fib_retracement: {
    lineWidth: 1,
    extendRight: false,
    showLabels: true,
    fillOpacity: 0.1,
    levels: DEFAULT_FIB_LEVELS.map((lvl) => ({ ...lvl })),
  },
  rectangle: {
    color: '#2962ff',
    lineWidth: 1.5,
    lineStyle: 'solid',
    fillColor: '#2962ff',
    fillOpacity: 0.18,
    extendLeft: false,
    extendRight: false,
  },
  measure: {
    upColor: '#2962ff',
    downColor: '#f23645',
    fillOpacity: 0.16,
  },
  text: {
    text: 'Note',
    color: '#d1d4dc',
    fontSize: 13,
    bold: false,
    backgroundColor: 'rgba(30, 34, 45, 0.85)',
    borderColor: '#363a45',
  },
  long_position: {
    accountSize: 10000,
    riskPercent: 1,
    profitColor: '#089981',
    stopColor: '#f23645',
    lineColor: '#787b86',
    fillOpacity: 0.22,
  },
  short_position: {
    accountSize: 10000,
    riskPercent: 1,
    profitColor: '#089981',
    stopColor: '#f23645',
    lineColor: '#787b86',
    fillOpacity: 0.22,
  },
  frvp: { ...DEFAULT_VOLUME_PROFILE_STYLE },
  avp: { ...DEFAULT_VOLUME_PROFILE_STYLE },
};

const SUPPORTED_DRAWING_TOOLS = new Set<DrawingToolId>([
  'trend_line',
  'horizontal_line',
  'vertical_line',
  'parallel_channel',
  'fib_retracement',
  'frvp',
  'avp',
  'rectangle',
  'measure',
  'text',
  'long_position',
  'short_position',
]);

export function isSupportedDrawingTool(tool: DrawingToolId): boolean {
  return SUPPORTED_DRAWING_TOOLS.has(tool);
}

export function getDrawingPane(drawing: Pick<DrawingRecord, 'pane'>): DrawingPaneId {
  return drawing.pane ?? 'main';
}

export function isToolAllowedInPane(tool: DrawingToolId, pane: DrawingPaneId): boolean {
  if (!isSupportedDrawingTool(tool)) {
    return false;
  }
  if (pane !== 'main' && (tool === 'frvp' || tool === 'avp')) {
    return false;
  }
  return true;
}

export function isPhase5SupportedTool(tool: DrawingToolId): boolean {
  return isSupportedDrawingTool(tool);
}

export function getRequiredPointCount(tool: DrawableToolId): number {
  switch (tool) {
    case 'horizontal_line':
    case 'vertical_line':
    case 'text':
    case 'long_position':
    case 'short_position':
    case 'avp':
      return 1;
    case 'trend_line':
    case 'fib_retracement':
    case 'rectangle':
    case 'measure':
    case 'frvp':
      return 2;
    case 'parallel_channel':
      return 3;
  }
}

function cloneFibLevels(raw: unknown): FibLevelConfig[] {
  if (!Array.isArray(raw) || raw.length === 0) {
    return DEFAULT_FIB_LEVELS.map((l) => ({ ...l }));
  }
  const valid: FibLevelConfig[] = [];
  for (const item of raw) {
    if (
      item &&
      typeof item === 'object' &&
      typeof (item as FibLevelConfig).level === 'number' &&
      Number.isFinite((item as FibLevelConfig).level)
    ) {
      valid.push({
        level: (item as FibLevelConfig).level,
        color:
          typeof (item as FibLevelConfig).color === 'string'
            ? (item as FibLevelConfig).color
            : '#787b86',
        enabled: (item as FibLevelConfig).enabled !== false,
      });
    }
  }
  return valid.length > 0 ? valid : DEFAULT_FIB_LEVELS.map((l) => ({ ...l }));
}

export function getDefaultDrawingStyle(
  toolType: DrawableToolId,
  persistedDefaults?: Partial<Record<DrawableToolId, Record<string, unknown>>>
): Record<string, unknown> {
  const builtin = BUILTIN_DEFAULT_STYLES[toolType] ?? {};
  const persisted = persistedDefaults?.[toolType];
  const merged: Record<string, unknown> = {
    ...builtin,
    ...(persisted ?? {}),
  };

  if (toolType === 'fib_retracement') {
    merged.levels = cloneFibLevels(persisted?.levels ?? builtin.levels);
  }
  // Instance-specific label/text should start clean for new drawings
  if (toolType === 'horizontal_line') {
    merged.label = '';
  }
  if (toolType === 'text') {
    merged.text = typeof builtin.text === 'string' ? builtin.text : 'Note';
  }

  return merged;
}

export function sanitizeDefaultStyleForSave(
  toolType: DrawableToolId,
  style: Record<string, unknown>
): Record<string, unknown> {
  const copy: Record<string, unknown> = { ...style };
  if (toolType === 'horizontal_line') {
    delete copy.label;
  }
  if (toolType === 'text') {
    delete copy.text;
  }
  if (toolType === 'fib_retracement') {
    copy.levels = cloneFibLevels(style.levels);
  }
  return copy;
}

export interface ComputedFibLevel {
  level: number;
  price: number;
  color: string;
  enabled: boolean;
}

export function computeFibLevels(
  p0: DrawingPoint,
  p1: DrawingPoint,
  levels: FibLevelConfig[]
): ComputedFibLevel[] {
  return levels.map((cfg) => ({
    level: cfg.level,
    price: p1.price + (p0.price - p1.price) * cfg.level,
    color: cfg.color,
    enabled: cfg.enabled,
  }));
}

export interface PositionMetrics {
  side: 'long' | 'short';
  entry: number;
  target: number;
  stop: number;
  riskPerUnit: number;
  rewardPerUnit: number;
  riskPercentMove: number;
  rewardPercentMove: number;
  rrRatio: number;
  riskAmount: number;
  qty: number;
  estimatedProfit: number;
  estimatedLoss: number;
}

export function computePositionMetrics(
  side: 'long' | 'short',
  entry: number,
  target: number,
  stop: number,
  accountSize: number,
  riskPercent: number
): PositionMetrics {
  const riskPerUnit =
    side === 'long' ? Math.max(0, entry - stop) : Math.max(0, stop - entry);
  const rewardPerUnit =
    side === 'long' ? Math.max(0, target - entry) : Math.max(0, entry - target);
  const riskPercentMove = entry !== 0 ? (riskPerUnit / Math.abs(entry)) * 100 : 0;
  const rewardPercentMove = entry !== 0 ? (rewardPerUnit / Math.abs(entry)) * 100 : 0;
  const rrRatio = riskPerUnit > 0 ? rewardPerUnit / riskPerUnit : 0;
  const safeAccount = Number.isFinite(accountSize) ? Math.max(0, accountSize) : 0;
  const safeRiskPct = Number.isFinite(riskPercent) ? Math.max(0, riskPercent) : 0;
  const riskAmount = (safeAccount * safeRiskPct) / 100;
  const qty = riskPerUnit > 0 ? riskAmount / riskPerUnit : 0;
  const estimatedProfit = qty * rewardPerUnit;
  const estimatedLoss = riskAmount;

  return {
    side,
    entry,
    target,
    stop,
    riskPerUnit,
    rewardPerUnit,
    riskPercentMove,
    rewardPercentMove,
    rrRatio,
    riskAmount,
    qty,
    estimatedProfit,
    estimatedLoss,
  };
}

export function createInitialPositionPoints(
  side: 'long' | 'short',
  entryPoint: DrawingPoint,
  visiblePriceSpan: number,
  barIntervalSec: number,
  allowNegative = false
): DrawingPoint[] {
  const entry = entryPoint.price;
  const riskDist =
    visiblePriceSpan > 0
      ? visiblePriceSpan * 0.1
      : Math.max(Math.abs(entry) * 0.02, 0.01);
  const rewardDist = riskDist * 2;
  const endTime = Math.round(entryPoint.time + Math.max(barIntervalSec, 60) * 18);
  const minPositive = !allowNegative && entry > 0 ? entry * 0.0001 : -Infinity;

  if (side === 'long') {
    const stop = Math.max(entry - riskDist, minPositive);
    const target = entry + rewardDist;
    return [entryPoint, { time: endTime, price: target }, { time: endTime, price: stop }];
  }

  const target = Math.max(entry - rewardDist, minPositive);
  const stop = entry + riskDist;
  return [entryPoint, { time: endTime, price: target }, { time: endTime, price: stop }];
}

export function formatDuration(seconds: number): string {
  const abs = Math.max(0, Math.round(seconds));
  if (abs < 60) return `${abs}s`;
  const mins = Math.floor(abs / 60);
  if (mins < 60) return `${mins}m`;
  const hours = Math.floor(mins / 60);
  const remMins = mins % 60;
  if (hours < 24) {
    return remMins > 0 ? `${hours}h ${remMins}m` : `${hours}h`;
  }
  const days = Math.floor(hours / 24);
  const remHours = hours % 24;
  if (days < 30) {
    return remHours > 0 ? `${days}d ${remHours}h` : `${days}d`;
  }
  const months = Math.floor(days / 30);
  const remDays = days % 30;
  return remDays > 0 ? `${months}mo ${remDays}d` : `${months}mo`;
}

export function formatCompactVolume(val: number): string {
  if (!Number.isFinite(val)) return '—';
  const sign = val < 0 ? '-' : '';
  const abs = Math.abs(val);
  if (abs >= 1_000_000_000_000) return `${sign}${(abs / 1_000_000_000_000).toFixed(2)}T`;
  if (abs >= 1_000_000_000) return `${sign}${(abs / 1_000_000_000).toFixed(2)}B`;
  if (abs >= 1_000_000) return `${sign}${(abs / 1_000_000).toFixed(2)}M`;
  if (abs >= 1_000) return `${sign}${(abs / 1_000).toFixed(1)}K`;
  return `${sign}${abs.toFixed(0)}`;
}

export function formatPaneValue(
  value: number,
  pane: DrawingPaneId,
  isUsd: boolean
): string {
  if (!Number.isFinite(value)) return '—';
  if (pane === 'main') {
    return formatDrawingPrice(value, isUsd);
  }
  if (pane === 'rsi') {
    return value.toFixed(2);
  }
  return formatCompactVolume(value);
}

export function formatDrawingPrice(price: number, isUsd: boolean): string {
  if (!Number.isFinite(price)) return '—';
  const abs = Math.abs(price);
  if (isUsd) {
    if (abs < 1) return `$${price.toFixed(4)}`;
    if (abs < 100) return `$${price.toFixed(3)}`;
    return `$${price.toFixed(2)}`;
  }
  if (abs >= 1000) {
    return price.toLocaleString('en-US', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });
  }
  if (abs >= 1) return price.toFixed(2);
  return price.toFixed(4);
}
