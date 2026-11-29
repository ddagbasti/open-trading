import type { Candle, DrawingPoint, DrawingRecord } from '../../shared/types';
import { logicalToTime, timeToLogical } from './drawingCoords';
import { sanitizeDefaultStyleForSave, type FibLevelConfig } from './drawingTypes';

/**
 * Converts a CSS hex/rgb/rgba color string into a lowercase `#rrggbb` hex string
 * suitable for `<input type="color">`.
 */
export function toHexColor(cssColor: unknown, fallback: string): string {
  if (typeof cssColor !== 'string') return fallback;
  const trimmed = cssColor.trim().toLowerCase();

  if (/^#[0-9a-f]{6}$/.test(trimmed)) {
    return trimmed;
  }
  if (/^#[0-9a-f]{3}$/.test(trimmed)) {
    const r = trimmed[1];
    const g = trimmed[2];
    const b = trimmed[3];
    return `#${r}${r}${g}${g}${b}${b}`;
  }

  const rgbMatch = trimmed.match(
    /^rgba?\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})(?:\s*,\s*[\d.]+)?\s*\)$/
  );
  if (rgbMatch) {
    const toHexByte = (n: number) => Math.max(0, Math.min(255, n)).toString(16).padStart(2, '0');
    const r = toHexByte(Number(rgbMatch[1]));
    const g = toHexByte(Number(rgbMatch[2]));
    const b = toHexByte(Number(rgbMatch[3]));
    return `#${r}${g}${b}`;
  }

  return fallback;
}

function makeClonedId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `drw-${crypto.randomUUID().slice(0, 12)}`;
  }
  return `drw-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

function deepCloneStyle(toolType: DrawingRecord['toolType'], style: Record<string, unknown>): Record<string, unknown> {
  const copy: Record<string, unknown> = { ...style };
  if (toolType === 'fib_retracement' && Array.isArray(style.levels)) {
    copy.levels = (style.levels as FibLevelConfig[]).map((lvl) => ({ ...lvl }));
  }
  return copy;
}

export interface CloneDrawingOptions {
  logScale?: boolean;
  logPriceFactor?: number;
  candles?: Candle[];
}

/**
 * Creates a visibly offset clone of an existing drawing record with a fresh ID and highest z-index.
 * Preserves exact screen-space slope and height in both Linear and Logarithmic price scales,
 * and shifts along logical bar indices when candle data is provided.
 */
export function cloneDrawingRecord(
  source: DrawingRecord,
  existingDrawings: DrawingRecord[],
  barIntervalSec: number,
  priceOffset: number,
  options?: CloneDrawingOptions
): DrawingRecord {
  const now = Date.now();
  const maxZ = existingDrawings.reduce((max, d) => Math.max(max, d.zIndex), 0);

  const isVerticalOnly =
    source.toolType === 'vertical_line' || source.toolType === 'avp' || source.toolType === 'frvp';
  const shiftBars = isVerticalOnly ? 3 : 2;
  const barShift = Math.max(barIntervalSec, 60) * shiftBars;
  const pShift =
    priceOffset !== 0 && Number.isFinite(priceOffset)
      ? priceOffset
      : Math.max(Math.abs(source.points[0]?.price ?? 1) * 0.01, 0.01);

  const targetPane = source.pane ?? 'main';
  const useLog = options?.logScale === true && targetPane === 'main';
  const logFactor =
    options?.logPriceFactor && Number.isFinite(options.logPriceFactor) && options.logPriceFactor > 0
      ? options.logPriceFactor
      : 1.06;
  const candles = options?.candles;

  const shiftTime = (time: number): number => {
    if (candles && candles.length > 0) {
      const logical = timeToLogical(time, candles, barIntervalSec);
      if (logical !== null) {
        const shifted = logicalToTime(logical + shiftBars, candles, barIntervalSec);
        if (shifted !== null) {
          return shifted;
        }
      }
    }
    return time + barShift;
  };

  const shiftPrice = (price: number): number => {
    if (useLog && price > 0) {
      return price * logFactor;
    }
    if (targetPane === 'obv') {
      return price + pShift;
    }
    return price > 0 ? Math.max(price * 0.0001, price + pShift) : price + pShift;
  };

  const nextPoints: DrawingPoint[] = source.points.map((pt) => {
    if (source.toolType === 'horizontal_line') {
      return {
        time: pt.time,
        price: shiftPrice(pt.price),
      };
    }
    if (isVerticalOnly) {
      return {
        time: shiftTime(pt.time),
        price: pt.price,
      };
    }
    return {
      time: shiftTime(pt.time),
      price: shiftPrice(pt.price),
    };
  });

  return {
    ...source,
    id: makeClonedId(),
    points: nextPoints,
    style: deepCloneStyle(source.toolType, source.style),
    locked: false,
    visible: true,
    zIndex: maxZ + 1,
    createdAt: now,
    updatedAt: now,
  };
}

/**
 * Applies a saved template's style onto an existing drawing while preserving instance-specific
 * text/labels (`horizontal_line.label`, `text.text`) and deep-cloning Fibonacci levels.
 */
export function applyTemplateStyle(
  drawing: DrawingRecord,
  templateStyle: Record<string, unknown>
): Record<string, unknown> {
  const sanitized = sanitizeDefaultStyleForSave(drawing.toolType, templateStyle);
  const nextStyle: Record<string, unknown> = {
    ...drawing.style,
    ...sanitized,
  };

  if (drawing.toolType === 'fib_retracement' && Array.isArray(sanitized.levels)) {
    nextStyle.levels = (sanitized.levels as FibLevelConfig[]).map((lvl) => ({ ...lvl }));
  }

  if (drawing.toolType === 'horizontal_line' && drawing.style.label !== undefined) {
    nextStyle.label = drawing.style.label;
  }
  if (drawing.toolType === 'text' && drawing.style.text !== undefined) {
    nextStyle.text = drawing.style.text;
  }

  return nextStyle;
}
