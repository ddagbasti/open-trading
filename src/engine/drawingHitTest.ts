import type { DrawingPoint, DrawingRecord } from '../../shared/types';
import {
  isDrawingVisibleInTimeframe,
  logicalToTime,
  timeToLogical,
  type ChartCoordConverter,
} from './drawingCoords';
import { computeFibLevels, type FibLevelConfig } from './drawingTypes';
import { calculateVolumeProfile, selectRangeCandles } from './volumeProfile';

export interface ScreenPoint {
  x: number;
  y: number;
}

export interface HandlePoint {
  index: number;
  x: number;
  y: number;
}

export interface HitTestResult {
  drawingId: string;
  part: 'handle' | 'move';
  handleIndex?: number;
}

export function distanceToSegment(
  px: number,
  py: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number
): number {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-9) {
    return Math.hypot(px - x1, py - y1);
  }
  let t = ((px - x1) * dx + (py - y1) * dy) / lenSq;
  t = Math.max(0, Math.min(1, t));
  const projX = x1 + t * dx;
  const projY = y1 + t * dy;
  return Math.hypot(px - projX, py - projY);
}

export function distanceToExtendedLine(
  px: number,
  py: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  extendLeft: boolean,
  extendRight: boolean
): number {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-9) {
    return Math.hypot(px - x1, py - y1);
  }

  // Order points left-to-right so extendLeft/extendRight map unambiguously to -X / +X
  let ax = x1;
  let ay = y1;
  let bx = x2;
  let by = y2;
  if (ax > bx) {
    ax = x2;
    ay = y2;
    bx = x1;
    by = y1;
  }

  const adx = bx - ax;
  const ady = by - ay;
  let t = ((px - ax) * adx + (py - ay) * ady) / (adx * adx + ady * ady);
  if (!extendLeft && t < 0) t = 0;
  if (!extendRight && t > 1) t = 1;

  const projX = ax + t * adx;
  const projY = ay + t * ady;
  return Math.hypot(px - projX, py - projY);
}

export function clipLineToViewport(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  extendLeft: boolean,
  extendRight: boolean,
  width: number,
  height: number
): { x1: number; y1: number; x2: number; y2: number } {
  const pad = 20;
  if (Math.abs(x2 - x1) < 1e-6) {
    if (!extendLeft && !extendRight) {
      return { x1, y1, x2, y2 };
    }
    const minY = Math.min(y1, y2);
    const maxY = Math.max(y1, y2);
    return {
      x1,
      y1: extendLeft ? -pad : minY,
      x2,
      y2: extendRight ? height + pad : maxY,
    };
  }

  // Normalize left -> right
  let lx = x1;
  let ly = y1;
  let rx = x2;
  let ry = y2;
  if (lx > rx) {
    lx = x2;
    ly = y2;
    rx = x1;
    ry = y1;
  }

  const slope = (ry - ly) / (rx - lx);
  let outX1 = lx;
  let outY1 = ly;
  let outX2 = rx;
  let outY2 = ry;

  if (extendLeft && outX1 > -pad) {
    outY1 = ly + slope * (-pad - lx);
    outX1 = -pad;
  }
  if (extendRight && outX2 < width + pad) {
    outY2 = ry + slope * (width + pad - rx);
    outX2 = width + pad;
  }

  return { x1: outX1, y1: outY1, x2: outX2, y2: outY2 };
}

export interface ParallelChannelScreenGeometry {
  s0: ScreenPoint;
  s1: ScreenPoint;
  s2: ScreenPoint;
  o0: ScreenPoint;
  o1: ScreenPoint;
  m0: ScreenPoint;
  m1: ScreenPoint;
  dy: number;
}

export function getParallelChannelGeometry(
  p0: DrawingPoint,
  p1: DrawingPoint,
  p2: DrawingPoint,
  coords: ChartCoordConverter
): ParallelChannelScreenGeometry | null {
  const x0 = coords.timeToX(p0.time);
  const y0 = coords.priceToY(p0.price);
  const x1 = coords.timeToX(p1.time);
  const y1 = coords.priceToY(p1.price);
  const x2 = coords.timeToX(p2.time);
  const y2 = coords.priceToY(p2.price);

  if (x0 === null || y0 === null || x1 === null || y1 === null || x2 === null || y2 === null) {
    return null;
  }

  const yBaseAtX2 =
    Math.abs(x1 - x0) > 1e-6 ? y0 + ((y1 - y0) * (x2 - x0)) / (x1 - x0) : y0;
  const dy = y2 - yBaseAtX2;

  return {
    s0: { x: x0, y: y0 },
    s1: { x: x1, y: y1 },
    s2: { x: x2, y: y2 },
    o0: { x: x0, y: y0 + dy },
    o1: { x: x1, y: y1 + dy },
    m0: { x: x0, y: y0 + dy / 2 },
    m1: { x: x1, y: y1 + dy / 2 },
    dy,
  };
}

function pointToScreen(p: DrawingPoint, coords: ChartCoordConverter): ScreenPoint | null {
  const x = coords.timeToX(p.time);
  const y = coords.priceToY(p.price);
  if (x === null || y === null) return null;
  return { x, y };
}

function getTextBoundingBox(
  drawing: DrawingRecord,
  origin: ScreenPoint
): { left: number; top: number; right: number; bottom: number } {
  const rawText = String(drawing.style.text ?? 'Note');
  const lines = rawText.split('\n');
  const fontSize = Math.max(10, Number(drawing.style.fontSize ?? 13));
  const maxChars = lines.reduce((acc, l) => Math.max(acc, l.length), 1);
  const boxW = Math.max(44, maxChars * fontSize * 0.62 + 16);
  const boxH = Math.max(24, lines.length * fontSize * 1.35 + 12);
  return {
    left: origin.x,
    top: origin.y,
    right: origin.x + boxW,
    bottom: origin.y + boxH,
  };
}

function getVolumeProfileBounds(
  drawing: DrawingRecord,
  coords: ChartCoordConverter
) {
  const pts = drawing.points;
  const isFrvp = drawing.toolType === 'frvp';
  if ((isFrvp && pts.length < 2) || (!isFrvp && pts.length < 1)) {
    return null;
  }

  const rangeCandles = selectRangeCandles(
    coords.candles,
    pts[0].time,
    isFrvp ? pts[1].time : undefined
  );

  const x0 = coords.timeToX(pts[0].time);
  const x1 = isFrvp
    ? coords.timeToX(pts[1].time)
    : rangeCandles.length > 0
      ? coords.timeToX(rangeCandles[rangeCandles.length - 1].time)
      : coords.width;

  if (x0 === null || x1 === null) return null;

  let minPrice = Infinity;
  let maxPrice = -Infinity;
  for (const c of rangeCandles) {
    if (c.low < minPrice) minPrice = c.low;
    if (c.high > maxPrice) maxPrice = c.high;
  }

  if (!Number.isFinite(minPrice) || !Number.isFinite(maxPrice)) {
    const p = pts[0].price;
    const pad = Math.max(Math.abs(p) * 0.02, 0.01);
    minPrice = p - pad;
    maxPrice = p + pad;
  }

  const rawTop = coords.priceToY(maxPrice);
  const rawBot = coords.priceToY(minPrice);
  const yTop = rawTop !== null && rawBot !== null ? Math.min(rawTop, rawBot) : coords.height * 0.2;
  const yBot = rawTop !== null && rawBot !== null ? Math.max(rawTop, rawBot) : coords.height * 0.8;

  const xLeft = Math.min(x0, x1);
  const xRight = Math.max(x0, x1);
  const rangeW = Math.max(40, xRight - xLeft);
  const widthPct = Math.max(10, Math.min(100, Number(drawing.style.widthPercent ?? 30)));
  const histMaxW = Math.max(24, Math.min(rangeW * (widthPct / 100), coords.width * 0.45));

  return {
    x0,
    x1,
    xLeft,
    xRight,
    yTop,
    yBot,
    midY: (yTop + yBot) / 2,
    histMaxW,
    rangeCandles,
  };
}

export function getDrawingHandles(
  drawing: DrawingRecord,
  coords: ChartCoordConverter
): HandlePoint[] {
  if (!isDrawingVisibleInTimeframe(drawing, coords.candles, coords.barIntervalSec, coords.timeframe)) {
    return [];
  }
  const pts = drawing.points;
  switch (drawing.toolType) {
    case 'trend_line':
    case 'fib_retracement':
    case 'measure': {
      if (pts.length < 2) return [];
      const s0 = pointToScreen(pts[0], coords);
      const s1 = pointToScreen(pts[1], coords);
      if (!s0 || !s1) return [];
      return [
        { index: 0, x: s0.x, y: s0.y },
        { index: 1, x: s1.x, y: s1.y },
      ];
    }
    case 'horizontal_line': {
      if (pts.length < 1) return [];
      const y0 = coords.priceToY(pts[0].price);
      if (y0 === null) return [];
      const rawX = coords.timeToX(pts[0].time);
      const x =
        rawX !== null && rawX >= 24 && rawX <= coords.width - 24
          ? rawX
          : Math.max(40, Math.min(coords.width - 40, coords.width * 0.5));
      return [{ index: 0, x, y: y0 }];
    }
    case 'vertical_line': {
      if (pts.length < 1) return [];
      const x0 = coords.timeToX(pts[0].time);
      if (x0 === null) return [];
      return [{ index: 0, x: x0, y: coords.height * 0.5 }];
    }
    case 'text': {
      if (pts.length < 1) return [];
      const s0 = pointToScreen(pts[0], coords);
      if (!s0) return [];
      return [{ index: 0, x: s0.x, y: s0.y }];
    }
    case 'parallel_channel': {
      if (pts.length < 3) return [];
      const geom = getParallelChannelGeometry(pts[0], pts[1], pts[2], coords);
      if (!geom) return [];
      return [
        { index: 0, x: geom.s0.x, y: geom.s0.y },
        { index: 1, x: geom.s1.x, y: geom.s1.y },
        {
          index: 2,
          x: (geom.o0.x + geom.o1.x) / 2,
          y: (geom.o0.y + geom.o1.y) / 2,
        },
        {
          index: 3,
          x: (geom.s0.x + geom.s1.x) / 2,
          y: (geom.s0.y + geom.s1.y) / 2,
        },
      ];
    }
    case 'rectangle': {
      if (pts.length < 2) return [];
      const s0 = pointToScreen(pts[0], coords);
      const s1 = pointToScreen(pts[1], coords);
      if (!s0 || !s1) return [];
      return [
        { index: 0, x: s0.x, y: s0.y },
        { index: 1, x: s1.x, y: s0.y },
        { index: 2, x: s1.x, y: s1.y },
        { index: 3, x: s0.x, y: s1.y },
      ];
    }
    case 'long_position':
    case 'short_position': {
      if (pts.length < 3) return [];
      const xEntry = coords.timeToX(pts[0].time);
      const yEntry = coords.priceToY(pts[0].price);
      const xEnd = coords.timeToX(pts[1].time);
      const yTarget = coords.priceToY(pts[1].price);
      const yStop = coords.priceToY(pts[2].price);
      if (
        xEntry === null ||
        yEntry === null ||
        xEnd === null ||
        yTarget === null ||
        yStop === null
      ) {
        return [];
      }
      const midX = (xEntry + xEnd) / 2;
      return [
        { index: 0, x: xEntry, y: yEntry },
        { index: 1, x: midX, y: yTarget },
        { index: 2, x: midX, y: yStop },
        { index: 3, x: xEnd, y: yEntry },
      ];
    }
    case 'frvp': {
      const bounds = getVolumeProfileBounds(drawing, coords);
      if (!bounds) return [];
      return [
        { index: 0, x: bounds.x0, y: bounds.midY },
        { index: 1, x: bounds.x1, y: bounds.midY },
      ];
    }
    case 'avp': {
      const bounds = getVolumeProfileBounds(drawing, coords);
      if (!bounds) return [];
      return [{ index: 0, x: bounds.x0, y: bounds.midY }];
    }
  }
}

export function hitTestDrawing(
  px: number,
  py: number,
  drawing: DrawingRecord,
  coords: ChartCoordConverter,
  tolerancePx = 8,
  checkHandles = true
): HitTestResult | null {
  if (
    !drawing.visible ||
    !isDrawingVisibleInTimeframe(drawing, coords.candles, coords.barIntervalSec, coords.timeframe)
  ) {
    return null;
  }

  if (checkHandles) {
    const handles = getDrawingHandles(drawing, coords);
    const handleTol = tolerancePx + 2;
    for (const h of handles) {
      if (Math.hypot(px - h.x, py - h.y) <= handleTol) {
        return { drawingId: drawing.id, part: 'handle', handleIndex: h.index };
      }
    }
  }

  const pts = drawing.points;
  switch (drawing.toolType) {
    case 'trend_line': {
      if (pts.length < 2) return null;
      const s0 = pointToScreen(pts[0], coords);
      const s1 = pointToScreen(pts[1], coords);
      if (!s0 || !s1) return null;
      const extendLeft = drawing.style.extendLeft === true;
      const extendRight = drawing.style.extendRight === true;
      const d = distanceToExtendedLine(px, py, s0.x, s0.y, s1.x, s1.y, extendLeft, extendRight);
      return d <= tolerancePx ? { drawingId: drawing.id, part: 'move' } : null;
    }

    case 'horizontal_line': {
      if (pts.length < 1) return null;
      const y0 = coords.priceToY(pts[0].price);
      if (y0 === null) return null;
      return Math.abs(py - y0) <= tolerancePx ? { drawingId: drawing.id, part: 'move' } : null;
    }

    case 'vertical_line': {
      if (pts.length < 1) return null;
      const x0 = coords.timeToX(pts[0].time);
      if (x0 === null) return null;
      return Math.abs(px - x0) <= tolerancePx ? { drawingId: drawing.id, part: 'move' } : null;
    }

    case 'parallel_channel': {
      if (pts.length < 3) return null;
      const geom = getParallelChannelGeometry(pts[0], pts[1], pts[2], coords);
      if (!geom) return null;
      const extendLeft = drawing.style.extendLeft === true;
      const extendRight = drawing.style.extendRight === true;
      const showMid = drawing.style.showMiddleLine !== false;

      if (
        distanceToExtendedLine(
          px,
          py,
          geom.s0.x,
          geom.s0.y,
          geom.s1.x,
          geom.s1.y,
          extendLeft,
          extendRight
        ) <= tolerancePx ||
        distanceToExtendedLine(
          px,
          py,
          geom.o0.x,
          geom.o0.y,
          geom.o1.x,
          geom.o1.y,
          extendLeft,
          extendRight
        ) <= tolerancePx ||
        (showMid &&
          distanceToExtendedLine(
            px,
            py,
            geom.m0.x,
            geom.m0.y,
            geom.m1.x,
            geom.m1.y,
            extendLeft,
            extendRight
          ) <= tolerancePx)
      ) {
        return { drawingId: drawing.id, part: 'move' };
      }

      // Check interior fill between the two rails
      const minX = Math.min(geom.s0.x, geom.s1.x);
      const maxX = Math.max(geom.s0.x, geom.s1.x);
      const inXRange =
        (extendLeft || px >= minX - tolerancePx) && (extendRight || px <= maxX + tolerancePx);
      if (inXRange && Math.abs(geom.s1.x - geom.s0.x) > 1e-6) {
        const yRail1 =
          geom.s0.y + ((geom.s1.y - geom.s0.y) * (px - geom.s0.x)) / (geom.s1.x - geom.s0.x);
        const yRail2 = yRail1 + geom.dy;
        const yMin = Math.min(yRail1, yRail2);
        const yMax = Math.max(yRail1, yRail2);
        if (py >= yMin && py <= yMax) {
          return { drawingId: drawing.id, part: 'move' };
        }
      }
      return null;
    }

    case 'fib_retracement': {
      if (pts.length < 2) return null;
      const s0 = pointToScreen(pts[0], coords);
      const s1 = pointToScreen(pts[1], coords);
      if (!s0 || !s1) return null;

      if (distanceToSegment(px, py, s0.x, s0.y, s1.x, s1.y) <= tolerancePx) {
        return { drawingId: drawing.id, part: 'move' };
      }

      const extendRight = drawing.style.extendRight === true;
      const leftX = Math.min(s0.x, s1.x);
      const rightX = extendRight ? coords.width : Math.max(s0.x, s1.x);
      const levelsCfg = Array.isArray(drawing.style.levels)
        ? (drawing.style.levels as FibLevelConfig[])
        : [];
      const computed = computeFibLevels(pts[0], pts[1], levelsCfg);
      for (const lvl of computed) {
        if (!lvl.enabled) continue;
        const ly = coords.priceToY(lvl.price);
        if (ly === null) continue;
        if (distanceToSegment(px, py, leftX, ly, rightX, ly) <= tolerancePx) {
          return { drawingId: drawing.id, part: 'move' };
        }
      }
      return null;
    }

    case 'rectangle': {
      if (pts.length < 2) return null;
      const s0 = pointToScreen(pts[0], coords);
      const s1 = pointToScreen(pts[1], coords);
      if (!s0 || !s1) return null;
      const extendLeft = drawing.style.extendLeft === true;
      const extendRight = drawing.style.extendRight === true;
      const left = extendLeft ? 0 : Math.min(s0.x, s1.x);
      const right = extendRight ? coords.width : Math.max(s0.x, s1.x);
      const top = Math.min(s0.y, s1.y);
      const bottom = Math.max(s0.y, s1.y);

      if (
        px >= left - tolerancePx &&
        px <= right + tolerancePx &&
        py >= top - tolerancePx &&
        py <= bottom + tolerancePx
      ) {
        return { drawingId: drawing.id, part: 'move' };
      }
      return null;
    }

    case 'measure': {
      if (pts.length < 2) return null;
      const s0 = pointToScreen(pts[0], coords);
      const s1 = pointToScreen(pts[1], coords);
      if (!s0 || !s1) return null;
      const left = Math.min(s0.x, s1.x);
      const right = Math.max(s0.x, s1.x);
      const top = Math.min(s0.y, s1.y);
      const bottom = Math.max(s0.y, s1.y);
      if (
        px >= left - tolerancePx &&
        px <= right + tolerancePx &&
        py >= top - tolerancePx &&
        py <= bottom + tolerancePx
      ) {
        return { drawingId: drawing.id, part: 'move' };
      }
      return null;
    }

    case 'text': {
      if (pts.length < 1) return null;
      const s0 = pointToScreen(pts[0], coords);
      if (!s0) return null;
      const box = getTextBoundingBox(drawing, s0);
      if (
        px >= box.left - 4 &&
        px <= box.right + 4 &&
        py >= box.top - 4 &&
        py <= box.bottom + 4
      ) {
        return { drawingId: drawing.id, part: 'move' };
      }
      return null;
    }

    case 'long_position':
    case 'short_position': {
      if (pts.length < 3) return null;
      const xEntry = coords.timeToX(pts[0].time);
      const yEntry = coords.priceToY(pts[0].price);
      const xEnd = coords.timeToX(pts[1].time);
      const yTarget = coords.priceToY(pts[1].price);
      const yStop = coords.priceToY(pts[2].price);
      if (
        xEntry === null ||
        yEntry === null ||
        xEnd === null ||
        yTarget === null ||
        yStop === null
      ) {
        return null;
      }
      const left = Math.min(xEntry, xEnd);
      const right = Math.max(xEntry, xEnd, left + 24);
      const top = Math.min(yEntry, yTarget, yStop);
      const bottom = Math.max(yEntry, yTarget, yStop);

      if (
        px >= left - 4 &&
        px <= right + 4 &&
        py >= top - 4 &&
        py <= bottom + 4
      ) {
        return { drawingId: drawing.id, part: 'move' };
      }
      return null;
    }

    case 'frvp':
    case 'avp': {
      const bounds = getVolumeProfileBounds(drawing, coords);
      if (!bounds) return null;
      const isFrvp = drawing.toolType === 'frvp';
      const inVertBounds = py >= bounds.yTop - tolerancePx && py <= bounds.yBot + tolerancePx;

      // Vertical boundary line(s)
      if (inVertBounds && Math.abs(px - bounds.x0) <= tolerancePx) {
        return { drawingId: drawing.id, part: 'move' };
      }
      if (isFrvp && inVertBounds && Math.abs(px - bounds.x1) <= tolerancePx) {
        return { drawingId: drawing.id, part: 'move' };
      }

      // Top/bottom range borders for FRVP
      if (
        isFrvp &&
        px >= bounds.xLeft - tolerancePx &&
        px <= bounds.xRight + tolerancePx &&
        (Math.abs(py - bounds.yTop) <= tolerancePx || Math.abs(py - bounds.yBot) <= tolerancePx)
      ) {
        return { drawingId: drawing.id, part: 'move' };
      }

      // Histogram bar area
      const placement = drawing.style.placement === 'right' ? 'right' : 'left';
      const histLeft = placement === 'right' ? bounds.xRight - bounds.histMaxW : bounds.xLeft;
      const histRight = placement === 'right' ? bounds.xRight : bounds.xLeft + bounds.histMaxW;
      if (
        px >= histLeft - 4 &&
        px <= histRight + 4 &&
        py >= bounds.yTop - 4 &&
        py <= bounds.yBot + 4
      ) {
        return { drawingId: drawing.id, part: 'move' };
      }

      // POC / VAH / VAL horizontal lines
      if (bounds.rangeCandles.length > 0) {
        const profile = calculateVolumeProfile(bounds.rangeCandles, {
          rowSize: Number(drawing.style.rowSize ?? 24),
          valueAreaPercent: Number(drawing.style.valueAreaPercent ?? 70),
          computeDevelopingPoc: false,
        });
        if (profile) {
          const showPoc = drawing.style.showPoc !== false;
          const showVa = drawing.style.showValueAreaLines !== false;
          const pocRight = drawing.style.extendPocRight === true ? coords.width : bounds.xRight;
          const vaRight = drawing.style.extendVaRight === true ? coords.width : bounds.xRight;

          if (showPoc) {
            const yPoc = coords.priceToY(profile.pocPrice);
            if (
              yPoc !== null &&
              px >= bounds.xLeft - tolerancePx &&
              px <= pocRight + tolerancePx &&
              Math.abs(py - yPoc) <= tolerancePx
            ) {
              return { drawingId: drawing.id, part: 'move' };
            }
          }
          if (showVa) {
            const yVah = coords.priceToY(profile.vahPrice);
            const yVal = coords.priceToY(profile.valPrice);
            if (
              px >= bounds.xLeft - tolerancePx &&
              px <= vaRight + tolerancePx &&
              ((yVah !== null && Math.abs(py - yVah) <= tolerancePx) ||
                (yVal !== null && Math.abs(py - yVal) <= tolerancePx))
            ) {
              return { drawingId: drawing.id, part: 'move' };
            }
          }
        }
      }
      return null;
    }
  }
}

export function hitTestDrawings(
  px: number,
  py: number,
  drawings: DrawingRecord[],
  coords: ChartCoordConverter,
  selectedId: string | null,
  hideAll: boolean,
  tolerancePx = 8
): HitTestResult | null {
  if (hideAll || drawings.length === 0) {
    return null;
  }

  // Priority 1: handles of the currently selected drawing
  if (selectedId) {
    const selected = drawings.find((d) => d.id === selectedId);
    if (selected && selected.visible) {
      const handles = getDrawingHandles(selected, coords);
      const handleTol = tolerancePx + 2;
      for (const h of handles) {
        if (Math.hypot(px - h.x, py - h.y) <= handleTol) {
          return { drawingId: selected.id, part: 'handle', handleIndex: h.index };
        }
      }
    }
  }

  // Priority 2: top-most visible drawing by zIndex descending
  const sorted = [...drawings]
    .filter((d) => d.visible)
    .sort((a, b) => b.zIndex - a.zIndex || b.createdAt - a.createdAt);

  for (const drawing of sorted) {
    const hit = hitTestDrawing(px, py, drawing, coords, tolerancePx, true);
    if (hit) {
      return hit;
    }
  }

  return null;
}

export function applyHandleDrag(
  drawing: DrawingRecord,
  handleIndex: number,
  targetPoint: DrawingPoint,
  coords: ChartCoordConverter
): DrawingPoint[] {
  const pts = drawing.points.map((p) => ({ ...p }));

  if (drawing.toolType === 'rectangle' && pts.length >= 2) {
    const p0 = { ...pts[0] };
    const p1 = { ...pts[1] };
    switch (handleIndex) {
      case 0:
        return [targetPoint, p1];
      case 1:
        return [
          { time: p0.time, price: targetPoint.price },
          { time: targetPoint.time, price: p1.price },
        ];
      case 2:
        return [p0, targetPoint];
      case 3:
        return [
          { time: targetPoint.time, price: p0.price },
          { time: p1.time, price: targetPoint.price },
        ];
      default:
        return pts;
    }
  }

  if (
    (drawing.toolType === 'long_position' || drawing.toolType === 'short_position') &&
    pts.length >= 3
  ) {
    const isLong = drawing.toolType === 'long_position';
    const entry = pts[0];
    const target = pts[1];
    const stop = pts[2];
    const eps = Math.max(Math.abs(entry.price) * 0.0005, 1e-6);

    switch (handleIndex) {
      case 0: {
        // Entry left handle: adjust entry time & clamp entry price strictly between stop and target
        const minP = isLong ? stop.price + eps : target.price + eps;
        const maxP = isLong ? target.price - eps : stop.price - eps;
        const clampedPrice =
          minP <= maxP ? Math.max(minP, Math.min(maxP, targetPoint.price)) : entry.price;
        const maxTime = target.time - Math.max(coords.barIntervalSec, 60);
        const clampedTime = Math.min(targetPoint.time, maxTime);
        return [{ time: clampedTime, price: clampedPrice }, target, stop];
      }
      case 1: {
        // Target handle
        const nextPrice = isLong
          ? Math.max(entry.price + eps, targetPoint.price)
          : Math.min(entry.price - eps, targetPoint.price);
        return [entry, { time: target.time, price: nextPrice }, stop];
      }
      case 2: {
        // Stop handle
        const nextPrice = isLong
          ? Math.min(entry.price - eps, targetPoint.price)
          : Math.max(entry.price + eps, targetPoint.price);
        return [entry, target, { time: stop.time, price: nextPrice }];
      }
      case 3: {
        // Right edge handle
        const minTime = entry.time + Math.max(coords.barIntervalSec, 60);
        const clampedTime = Math.max(minTime, targetPoint.time);
        return [
          entry,
          { time: clampedTime, price: target.price },
          { time: clampedTime, price: stop.price },
        ];
      }
      default:
        return pts;
    }
  }

  if (drawing.toolType === 'parallel_channel' && pts.length >= 3) {
    if (handleIndex === 2 || handleIndex === 3) {
      const geom = getParallelChannelGeometry(pts[0], pts[1], pts[2], coords);
      const tx = coords.timeToX(targetPoint.time);
      const ty = coords.priceToY(targetPoint.price);
      if (!geom || tx === null || ty === null) {
        return pts;
      }

      const yBaseAtX =
        Math.abs(geom.s1.x - geom.s0.x) > 1e-6
          ? geom.s0.y + ((geom.s1.y - geom.s0.y) * (tx - geom.s0.x)) / (geom.s1.x - geom.s0.x)
          : geom.s0.y;

      if (handleIndex === 2) {
        const dyNew = ty - yBaseAtX;
        const midX = (geom.s0.x + geom.s1.x) / 2;
        const midBaseY = (geom.s0.y + geom.s1.y) / 2;
        const midTime = coords.xToTime(midX, false) ?? Math.round((pts[0].time + pts[1].time) / 2);
        const newP2Price = coords.yToPrice(midBaseY + dyNew);
        if (newP2Price === null || !Number.isFinite(newP2Price)) {
          return pts;
        }
        return [pts[0], pts[1], { time: midTime, price: newP2Price }];
      }

      const deltaY = ty - yBaseAtX;
      const newP0Price = coords.yToPrice(geom.s0.y + deltaY);
      const newP1Price = coords.yToPrice(geom.s1.y + deltaY);
      if (
        newP0Price === null ||
        newP1Price === null ||
        !Number.isFinite(newP0Price) ||
        !Number.isFinite(newP1Price)
      ) {
        return pts;
      }
      return [
        { time: pts[0].time, price: newP0Price },
        { time: pts[1].time, price: newP1Price },
        pts[2],
      ];
    }
  }

  if (handleIndex >= 0 && handleIndex < pts.length) {
    pts[handleIndex] = targetPoint;
  }
  return pts;
}

export function applyBodyDrag(
  originalPoints: DrawingPoint[],
  startScreen: ScreenPoint,
  currentScreen: ScreenPoint,
  coords: ChartCoordConverter
): DrawingPoint[] {
  const dx = currentScreen.x - startScreen.x;
  const dy = currentScreen.y - startScreen.y;

  const startLogical = coords.xToLogical(startScreen.x);
  const curLogical = coords.xToLogical(currentScreen.x);
  const dLogical =
    startLogical !== null && curLogical !== null ? Math.round(curLogical - startLogical) : null;

  return originalPoints.map((pt) => {
    const ox = coords.timeToX(pt.time);
    const oy = coords.priceToY(pt.price);
    if (ox === null || oy === null) {
      return { ...pt };
    }

    let nextTime: number | null = null;
    if (dLogical !== null) {
      const origLogical = timeToLogical(pt.time, coords.candles, coords.barIntervalSec);
      if (origLogical !== null) {
        nextTime = logicalToTime(origLogical + dLogical, coords.candles, coords.barIntervalSec);
      }
    }
    if (nextTime === null) {
      nextTime = coords.xToTime(ox + dx, true);
    }

    const nextPrice = coords.yToPrice(oy + dy);
    return {
      time: nextTime ?? pt.time,
      price: nextPrice ?? pt.price,
    };
  });
}
