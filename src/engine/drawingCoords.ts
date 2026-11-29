import type { IChartApi, ISeriesApi, Logical, SeriesType } from 'lightweight-charts';
import type { Candle, DrawingPaneId, DrawingRecord, Timeframe } from '../../shared/types';

export const TIMEFRAME_SECONDS: Record<Timeframe, number> = {
  '15m': 900,
  '1h': 3600,
  '2h': 7200,
  '4h': 14400,
  '1D': 86400,
  '1W': 604800,
  '1M': 2592000,
};

export function inferBarIntervalSeconds(candles: Candle[], timeframe: Timeframe): number {
  const fallback = TIMEFRAME_SECONDS[timeframe];
  if (candles.length < 2) {
    return fallback;
  }

  const start = Math.max(1, candles.length - 30);
  const diffs: number[] = [];
  for (let i = start; i < candles.length; i++) {
    const diff = candles[i].time - candles[i - 1].time;
    if (diff > 0) {
      diffs.push(diff);
    }
  }
  if (diffs.length === 0) {
    return fallback;
  }
  diffs.sort((a, b) => a - b);
  const median = diffs[Math.floor(diffs.length / 2)];
  return median > 0 ? median : fallback;
}

export function timeToLogical(
  time: number,
  candles: Candle[],
  barIntervalSec: number
): number | null {
  const n = candles.length;
  if (n === 0) {
    return null;
  }
  const safeInterval = barIntervalSec > 0 ? barIntervalSec : 86400;

  if (n === 1) {
    return (time - candles[0].time) / safeInterval;
  }
  if (time <= candles[0].time) {
    return (time - candles[0].time) / safeInterval;
  }
  if (time >= candles[n - 1].time) {
    return n - 1 + (time - candles[n - 1].time) / safeInterval;
  }

  // Binary search for lo such that candles[lo].time <= time <= candles[lo + 1].time
  let lo = 0;
  let hi = n - 2;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const tMid = candles[mid].time;
    const tNext = candles[mid + 1].time;
    if (time < tMid) {
      hi = mid - 1;
    } else if (time > tNext) {
      lo = mid + 1;
    } else {
      if (tMid === time) return mid;
      if (tNext === time) return mid + 1;
      const span = tNext - tMid;
      return span > 0 ? mid + (time - tMid) / span : mid;
    }
  }
  return lo;
}

export function logicalToTime(
  logical: number,
  candles: Candle[],
  barIntervalSec: number
): number | null {
  const n = candles.length;
  if (n === 0 || !Number.isFinite(logical)) {
    return null;
  }
  const safeInterval = barIntervalSec > 0 ? barIntervalSec : 86400;

  if (n === 1) {
    return Math.round(candles[0].time + logical * safeInterval);
  }
  if (logical <= 0) {
    return Math.round(candles[0].time + logical * safeInterval);
  }
  if (logical >= n - 1) {
    return Math.round(candles[n - 1].time + (logical - (n - 1)) * safeInterval);
  }

  const lo = Math.floor(logical);
  const frac = logical - lo;
  const t0 = candles[lo].time;
  const t1 = candles[lo + 1].time;
  return Math.round(t0 + frac * (t1 - t0));
}

export function countBarsBetween(
  t1: number,
  t2: number,
  candles: Candle[],
  barIntervalSec: number
): number {
  const l1 = timeToLogical(t1, candles, barIntervalSec);
  const l2 = timeToLogical(t2, candles, barIntervalSec);
  if (l1 !== null && l2 !== null) {
    return Math.abs(Math.round(l2 - l1));
  }
  const safeInterval = barIntervalSec > 0 ? barIntervalSec : 86400;
  return Math.abs(Math.round((t2 - t1) / safeInterval));
}

export type OhlcField = 'open' | 'high' | 'low' | 'close';

export interface MagnetSnapResult {
  snapped: boolean;
  time?: number;
  price?: number;
  x?: number;
  y?: number;
  ohlcField?: OhlcField;
}

export function snapToCandleOHLC(
  cursorLogical: number,
  cursorY: number,
  candles: Candle[],
  priceToY: (price: number) => number | null,
  logicalToX: (logical: number) => number | null,
  thresholdPx = 32
): MagnetSnapResult {
  if (!Number.isFinite(cursorLogical) || !Number.isFinite(cursorY) || candles.length === 0) {
    return { snapped: false };
  }

  const idx = Math.round(cursorLogical);
  if (idx < 0 || idx >= candles.length) {
    return { snapped: false };
  }

  const candle = candles[idx];
  const candidates: Array<{ field: OhlcField; price: number }> = [
    { field: 'high', price: candle.high },
    { field: 'low', price: candle.low },
    { field: 'open', price: candle.open },
    { field: 'close', price: candle.close },
  ];

  let bestField: OhlcField | null = null;
  let bestPrice = 0;
  let bestY = 0;
  let bestDist = Infinity;

  for (const c of candidates) {
    const y = priceToY(c.price);
    if (y === null || !Number.isFinite(y)) continue;
    const dist = Math.abs(y - cursorY);
    if (dist < bestDist) {
      bestDist = dist;
      bestField = c.field;
      bestPrice = c.price;
      bestY = y;
    }
  }

  if (bestField === null || bestDist > thresholdPx) {
    return { snapped: false };
  }

  const x = logicalToX(idx);
  return {
    snapped: true,
    time: candle.time,
    price: bestPrice,
    x: x !== null && Number.isFinite(x) ? x : undefined,
    y: bestY,
    ohlcField: bestField,
  };
}

export function snapToIndicatorValue(
  cursorLogical: number,
  cursorY: number,
  candles: Candle[],
  valuesByTime: ReadonlyMap<number, number>,
  valueToY: (value: number) => number | null,
  logicalToX: (logical: number) => number | null,
  thresholdPx = 32
): MagnetSnapResult {
  if (!Number.isFinite(cursorLogical) || !Number.isFinite(cursorY) || candles.length === 0) {
    return { snapped: false };
  }

  const idx = Math.round(cursorLogical);
  if (idx < 0 || idx >= candles.length) {
    return { snapped: false };
  }

  const candle = candles[idx];
  const val = valuesByTime.get(candle.time);
  if (val === undefined || !Number.isFinite(val)) {
    return { snapped: false };
  }

  const y = valueToY(val);
  if (y === null || !Number.isFinite(y) || Math.abs(y - cursorY) > thresholdPx) {
    return { snapped: false };
  }

  const x = logicalToX(idx);
  return {
    snapped: true,
    time: candle.time,
    price: val,
    x: x !== null && Number.isFinite(x) ? x : undefined,
    y,
  };
}

export interface ChartCoordConverter {
  timeToX: (time: number) => number | null;
  xToTime: (x: number, snapToBar?: boolean) => number | null;
  priceToY: (price: number) => number | null;
  yToPrice: (y: number) => number | null;
  logicalToX: (logical: number) => number | null;
  xToLogical: (x: number) => number | null;
  width: number;
  height: number;
  barIntervalSec: number;
  candles: Candle[];
  timeframe?: Timeframe;
}

/**
 * Converts a (possibly fractional) logical bar index to an X pixel coordinate.
 * Lightweight Charts v5's `timeScale.logicalToCoordinate()` returns `0` when passed
 * a non-integer logical index, so fractional indices are linearly interpolated
 * between `Math.floor(logical)` and `Math.floor(logical) + 1`.
 */
export function interpolateLogicalToX(
  timeScale: { logicalToCoordinate: (logical: Logical) => number | null },
  logical: number
): number | null {
  if (!Number.isFinite(logical)) {
    return null;
  }
  if (Number.isInteger(logical)) {
    const coord = timeScale.logicalToCoordinate(logical as Logical);
    return coord !== null && Number.isFinite(coord) ? Number(coord) : null;
  }
  const lo = Math.floor(logical);
  const hi = lo + 1;
  const frac = logical - lo;
  const xLo = timeScale.logicalToCoordinate(lo as Logical);
  const xHi = timeScale.logicalToCoordinate(hi as Logical);
  if (xLo === null || xHi === null || !Number.isFinite(xLo) || !Number.isFinite(xHi)) {
    return null;
  }
  return Number(xLo) + frac * (Number(xHi) - Number(xLo));
}

/**
 * Determines whether a drawing should be rendered/interactive in the current timeframe:
 * - Vertical lines (`vertical_line`) remain visible across all timeframes and panes.
 * - Indicator-pane drawings (`volume`, `rsi`, `obv`) are visible only in the timeframe they were drawn in.
 * - Volume Profile tools (`frvp`, `avp`) are hidden when their earliest anchor
 *   timestamp precedes the oldest loaded candle in the active timeframe, or when `frvp` spans < 1 bar.
 * - All other main-chart drawing tools remain visible across all timeframes.
 */
export function isDrawingVisibleInTimeframe(
  drawing: DrawingRecord,
  candles: Candle[],
  barIntervalSec: number,
  activeTimeframe?: Timeframe
): boolean {
  if (candles.length === 0) {
    return false;
  }
  if (drawing.toolType === 'vertical_line') {
    return true;
  }
  const pane = drawing.pane ?? 'main';
  if (pane !== 'main') {
    return !activeTimeframe || !drawing.timeframe || drawing.timeframe === activeTimeframe;
  }
  if (drawing.toolType !== 'frvp' && drawing.toolType !== 'avp') {
    return true;
  }
  if (drawing.points.length === 0) {
    return false;
  }

  let earliestTime = Infinity;
  for (const p of drawing.points) {
    if (p.time < earliestTime) {
      earliestTime = p.time;
    }
  }
  if (earliestTime < candles[0].time) {
    return false;
  }

  if (drawing.toolType === 'frvp' && drawing.points.length >= 2) {
    const l0 = timeToLogical(drawing.points[0].time, candles, barIntervalSec);
    const l1 = timeToLogical(drawing.points[1].time, candles, barIntervalSec);
    if (l0 === null || l1 === null || Math.abs(l1 - l0) < 1) {
      return false;
    }
  }

  return true;
}

/**
 * Determines whether a drawing belongs to `pane` (with `vertical_line` rendered across all panes)
 * and matches `activeTimeframe` for indicator-pane drawings.
 */
export function isDrawingRenderedInPane(
  drawing: DrawingRecord,
  pane: DrawingPaneId,
  activeTimeframe?: Timeframe
): boolean {
  if (drawing.toolType === 'vertical_line') {
    return true;
  }
  const drawingPane = drawing.pane ?? 'main';
  if (drawingPane !== pane) {
    return false;
  }
  if (pane !== 'main' && activeTimeframe && drawing.timeframe && drawing.timeframe !== activeTimeframe) {
    return false;
  }
  return true;
}

export function createChartCoordConverter(
  chart: IChartApi,
  series: ISeriesApi<SeriesType>,
  candles: Candle[],
  timeframe: Timeframe,
  width: number,
  height: number
): ChartCoordConverter {
  const barIntervalSec = inferBarIntervalSeconds(candles, timeframe);
  const timeScale = chart.timeScale();

  const logicalToX = (logical: number): number | null =>
    interpolateLogicalToX(timeScale, logical);

  const xToLogical = (x: number): number | null => {
    const logical = timeScale.coordinateToLogical(x);
    return logical !== null && Number.isFinite(logical) ? Number(logical) : null;
  };

  const timeToX = (time: number): number | null => {
    const logical = timeToLogical(time, candles, barIntervalSec);
    if (logical === null) return null;
    return logicalToX(logical);
  };

  const xToTime = (x: number, snapToBar = false): number | null => {
    const logical = xToLogical(x);
    if (logical === null) return null;
    const targetLogical = snapToBar ? Math.round(logical) : logical;
    return logicalToTime(targetLogical, candles, barIntervalSec);
  };

  const priceToY = (price: number): number | null => {
    const coord = series.priceToCoordinate(price);
    return coord !== null && Number.isFinite(coord) ? Number(coord) : null;
  };

  const yToPrice = (y: number): number | null => {
    const price = series.coordinateToPrice(y);
    return price !== null && Number.isFinite(price) ? Number(price) : null;
  };

  return {
    timeToX,
    xToTime,
    priceToY,
    yToPrice,
    logicalToX,
    xToLogical,
    width,
    height,
    barIntervalSec,
    candles,
    timeframe,
  };
}
