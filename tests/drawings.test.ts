import { describe, expect, it } from 'vitest';
import type { Candle, DrawingRecord } from '../shared/types';
import {
  countBarsBetween,
  inferBarIntervalSeconds,
  isDrawingRenderedInPane,
  isDrawingVisibleInTimeframe,
  logicalToTime,
  snapToCandleOHLC,
  snapToIndicatorValue,
  timeToLogical,
  type ChartCoordConverter,
} from '../src/engine/drawingCoords';
import { cloneDrawingRecord } from '../src/engine/drawingActions';
import {
  createDrawingHistory,
  pushDrawingHistory,
  redoDrawingHistory,
  undoDrawingHistory,
} from '../src/engine/drawingHistory';
import {
  applyBodyDrag,
  applyHandleDrag,
  clipLineToViewport,
  distanceToExtendedLine,
  distanceToSegment,
  hitTestDrawings,
} from '../src/engine/drawingHitTest';
import {
  computeFibLevels,
  computePositionMetrics,
  createInitialPositionPoints,
  DEFAULT_FIB_LEVELS,
  formatDuration,
  formatPaneValue,
  getDefaultDrawingStyle,
  isToolAllowedInPane,
  sanitizeDefaultStyleForSave,
} from '../src/engine/drawingTypes';

const BASE_TIME = 1704067200; // 2024-01-01 00:00:00 UTC

function makeCandles(count = 20, stepSec = 3600): Candle[] {
  return Array.from({ length: count }, (_, i) => {
    const base = 100 + i * 2;
    return {
      time: BASE_TIME + i * stepSec,
      open: base,
      high: base + 4,
      low: base - 3,
      close: base + 1,
      volume: 1000 + i * 50,
    };
  });
}

function makeMockCoords(candles: Candle[], stepSec = 3600): ChartCoordConverter {
  // Linear mapping: logical 0..19 -> x 100..480 (20px/bar), price 80..180 -> y 400..0 (4px/unit)
  const pxPerBar = 20;
  const xOrigin = 100;
  const yOrigin = 400;
  const priceOrigin = 80;
  const pxPerPrice = 4;

  const logicalToX = (logical: number): number | null =>
    Number.isFinite(logical) ? xOrigin + logical * pxPerBar : null;

  const xToLogical = (x: number): number | null =>
    Number.isFinite(x) ? (x - xOrigin) / pxPerBar : null;

  const timeToX = (time: number): number | null => {
    const l = timeToLogical(time, candles, stepSec);
    return l !== null ? logicalToX(l) : null;
  };

  const xToTime = (x: number, snapToBar = false): number | null => {
    const l = xToLogical(x);
    if (l === null) return null;
    return logicalToTime(snapToBar ? Math.round(l) : l, candles, stepSec);
  };

  const priceToY = (price: number): number | null =>
    Number.isFinite(price) ? yOrigin - (price - priceOrigin) * pxPerPrice : null;

  const yToPrice = (y: number): number | null =>
    Number.isFinite(y) ? priceOrigin + (yOrigin - y) / pxPerPrice : null;

  return {
    timeToX,
    xToTime,
    priceToY,
    yToPrice,
    logicalToX,
    xToLogical,
    width: 800,
    height: 500,
    barIntervalSec: stepSec,
    candles,
  };
}

function makeDrawing(
  id: string,
  toolType: DrawingRecord['toolType'],
  points: DrawingRecord['points'],
  style: Record<string, unknown> = {},
  overrides: Partial<DrawingRecord> = {}
): DrawingRecord {
  return {
    id,
    symbol: 'BTCUSDT',
    toolType,
    points,
    style: { ...getDefaultDrawingStyle(toolType), ...style },
    locked: false,
    visible: true,
    zIndex: 1,
    createdAt: 1000,
    updatedAt: 1000,
    ...overrides,
  };
}

describe('Phase 5 — Coordinate Interpolation & Magnet (T5.1 / T5.2)', () => {
  it('interpolates and extrapolates time <-> logical across timeframes', () => {
    const candles = makeCandles(10, 3600);
    const interval = inferBarIntervalSeconds(candles, '1h');
    expect(interval).toBe(3600);

    // Exact bar match
    expect(timeToLogical(candles[3].time, candles, interval)).toBe(3);
    expect(logicalToTime(3, candles, interval)).toBe(candles[3].time);

    // Mid-bar timestamp (e.g., from a 15m drawing viewed on 1h chart)
    const midTime = candles[2].time + 900; // +15m = 0.25 of 1h bar
    expect(timeToLogical(midTime, candles, interval)).toBeCloseTo(2.25, 6);
    expect(logicalToTime(2.25, candles, interval)).toBe(midTime);

    // Left & right extrapolation outside loaded candles
    expect(timeToLogical(candles[0].time - 7200, candles, interval)).toBeCloseTo(-2, 6);
    expect(timeToLogical(candles[9].time + 3600 * 5, candles, interval)).toBeCloseTo(14, 6);
    expect(logicalToTime(-2, candles, interval)).toBe(candles[0].time - 7200);
    expect(logicalToTime(14, candles, interval)).toBe(candles[9].time + 3600 * 5);

    expect(countBarsBetween(candles[1].time, candles[6].time, candles, interval)).toBe(5);
  });

  it('snaps to nearest OHLC price when within pixel threshold and ignores when outside', () => {
    const candles = makeCandles(10, 3600);
    const coords = makeMockCoords(candles, 3600);
    const targetCandle = candles[4]; // open=108, high=112, low=105, close=109
    const highY = coords.priceToY(targetCandle.high)!;

    // Cursor near candle 4's high (within 32px)
    const snapped = snapToCandleOHLC(
      4.1,
      highY + 5,
      candles,
      coords.priceToY,
      coords.logicalToX,
      32
    );
    expect(snapped.snapped).toBe(true);
    expect(snapped.ohlcField).toBe('high');
    expect(snapped.price).toBe(targetCandle.high);
    expect(snapped.time).toBe(targetCandle.time);

    // Cursor far away vertically -> does not snap
    const missed = snapToCandleOHLC(
      4.0,
      highY - 80,
      candles,
      coords.priceToY,
      coords.logicalToX,
      32
    );
    expect(missed.snapped).toBe(false);

    // Cursor out of candle bounds -> does not snap
    expect(
      snapToCandleOHLC(-2, highY, candles, coords.priceToY, coords.logicalToX, 32).snapped
    ).toBe(false);
  });
});

describe('Phase 5 — Geometry, Hit-Testing & Dragging (T5.1 / T5.2 / T5.4 / T5.5 / T5.6)', () => {
  it('computes segment, extended line distances, and viewport clipping accurately', () => {
    expect(distanceToSegment(5, 3, 0, 0, 10, 0)).toBeCloseTo(3, 6);
    expect(distanceToSegment(15, 0, 0, 0, 10, 0)).toBeCloseTo(5, 6);

    // Extended right reaches x=15 on y=0
    expect(distanceToExtendedLine(15, 0, 0, 0, 10, 0, false, true)).toBeCloseTo(0, 6);
    expect(distanceToExtendedLine(-5, 0, 0, 0, 10, 0, false, true)).toBeCloseTo(5, 6);
    // Extended left reaches x=-5 on y=0
    expect(distanceToExtendedLine(-5, 0, 0, 0, 10, 0, true, false)).toBeCloseTo(0, 6);

    const clipped = clipLineToViewport(100, 200, 200, 100, true, true, 800, 500);
    expect(clipped.x1).toBe(-20);
    expect(clipped.x2).toBe(820);
    expect(clipped.y1).toBeCloseTo(320, 6);
    expect(clipped.y2).toBeCloseTo(-520, 6);
  });

  it('hit-tests all 10 Phase 5 tools and prioritizes selected drawing handles', () => {
    const candles = makeCandles(20, 3600);
    const coords = makeMockCoords(candles, 3600);

    const trend = makeDrawing(
      'd-trend',
      'trend_line',
      [
        { time: candles[2].time, price: 100 },
        { time: candles[6].time, price: 120 },
      ],
      { extendRight: true }
    );
    const hLine = makeDrawing('d-hline', 'horizontal_line', [
      { time: candles[3].time, price: 140 },
    ]);
    const vLine = makeDrawing('d-vline', 'vertical_line', [
      { time: candles[12].time, price: 110 },
    ]);
    const channel = makeDrawing('d-chan', 'parallel_channel', [
      { time: candles[1].time, price: 90 },
      { time: candles[5].time, price: 90 },
      { time: candles[3].time, price: 105 },
    ]);
    const fib = makeDrawing('d-fib', 'fib_retracement', [
      { time: candles[7].time, price: 150 },
      { time: candles[10].time, price: 100 },
    ]);
    const rect = makeDrawing('d-rect', 'rectangle', [
      { time: candles[13].time, price: 130 },
      { time: candles[16].time, price: 110 },
    ]);
    const measure = makeDrawing('d-meas', 'measure', [
      { time: candles[0].time, price: 160 },
      { time: candles[2].time, price: 170 },
    ]);
    const text = makeDrawing(
      'd-text',
      'text',
      [{ time: candles[14].time, price: 155 }],
      { text: 'Resistance' }
    );
    const longPos = makeDrawing('d-long', 'long_position', [
      { time: candles[8].time, price: 120 },
      { time: candles[11].time, price: 136 },
      { time: candles[11].time, price: 112 },
    ]);

    const all = [trend, hLine, vLine, channel, fib, rect, measure, text, longPos];

    // Trend line extended right hit at bar 8, price 130
    const trendHitX = coords.timeToX(candles[8].time)!;
    const trendHitY = coords.priceToY(130)!;
    expect(hitTestDrawings(trendHitX, trendHitY, [trend], coords, null, false)?.drawingId).toBe(
      'd-trend'
    );

    // Horizontal line hit anywhere horizontally at price 140
    expect(
      hitTestDrawings(550, coords.priceToY(140)!, all, coords, null, false)?.drawingId
    ).toBe('d-hline');

    // Vertical line hit anywhere vertically at bar 12
    expect(
      hitTestDrawings(coords.timeToX(candles[12].time)!, 40, all, coords, null, false)?.drawingId
    ).toBe('d-vline');

    // Parallel channel interior hit at bar 3, price 98
    expect(
      hitTestDrawings(
        coords.timeToX(candles[3].time)!,
        coords.priceToY(98)!,
        [channel],
        coords,
        null,
        false
      )?.drawingId
    ).toBe('d-chan');

    // Fib 0.5 level at price 125 between bar 7 and 10
    expect(
      hitTestDrawings(
        coords.timeToX(candles[8].time)!,
        coords.priceToY(125)!,
        [fib],
        coords,
        null,
        false
      )?.drawingId
    ).toBe('d-fib');

    // Rectangle corner handle 2 (bottom-right: bar 16, price 110) when selected
    const rectCornerHit = hitTestDrawings(
      coords.timeToX(candles[16].time)!,
      coords.priceToY(110)!,
      all,
      coords,
      'd-rect',
      false
    );
    expect(rectCornerHit).toEqual({ drawingId: 'd-rect', part: 'handle', handleIndex: 2 });

    // Measure hit inside box
    expect(
      hitTestDrawings(
        coords.timeToX(candles[1].time)!,
        coords.priceToY(165)!,
        all,
        coords,
        null,
        false
      )?.drawingId
    ).toBe('d-meas');

    // Text hit inside bounding box
    expect(
      hitTestDrawings(
        coords.timeToX(candles[14].time)! + 15,
        coords.priceToY(155)! + 10,
        all,
        coords,
        null,
        false
      )?.drawingId
    ).toBe('d-text');

    // Long position target handle (mid-X between bar 8 & 11, price 136)
    const midLongX = (coords.timeToX(candles[8].time)! + coords.timeToX(candles[11].time)!) / 2;
    const longTargetHit = hitTestDrawings(
      midLongX,
      coords.priceToY(136)!,
      [longPos],
      coords,
      'd-long',
      false
    );
    expect(longTargetHit).toEqual({ drawingId: 'd-long', part: 'handle', handleIndex: 1 });

    // hideAll suppresses all hits
    expect(
      hitTestDrawings(550, coords.priceToY(140)!, all, coords, null, true)
    ).toBeNull();
  });

  it('applies handle drags (rectangle corners, long/short position clamping) and body drags', () => {
    const candles = makeCandles(20, 3600);
    const coords = makeMockCoords(candles, 3600);

    const rect = makeDrawing('r1', 'rectangle', [
      { time: candles[2].time, price: 120 },
      { time: candles[6].time, price: 100 },
    ]);
    // Drag top-right corner (handle 1) to bar 8, price 135
    const nextRectPts = applyHandleDrag(
      rect,
      1,
      { time: candles[8].time, price: 135 },
      coords
    );
    expect(nextRectPts[0]).toEqual({ time: candles[2].time, price: 135 });
    expect(nextRectPts[1]).toEqual({ time: candles[8].time, price: 100 });

    const longPos = makeDrawing('lp1', 'long_position', [
      { time: candles[4].time, price: 120 },
      { time: candles[10].time, price: 140 },
      { time: candles[10].time, price: 110 },
    ]);
    // Dragging Target below Entry should clamp strictly above Entry
    const clampedTarget = applyHandleDrag(
      longPos,
      1,
      { time: candles[10].time, price: 90 },
      coords
    );
    expect(clampedTarget[1].price).toBeGreaterThan(120);

    // Dragging Stop above Entry should clamp strictly below Entry
    const clampedStop = applyHandleDrag(
      longPos,
      2,
      { time: candles[10].time, price: 150 },
      coords
    );
    expect(clampedStop[2].price).toBeLessThan(120);

    // Body drag shifts all points uniformly by screen delta (+2 bars = +40px, +10 price = -40px)
    const movedPts = applyBodyDrag(
      rect.points,
      { x: 100, y: 200 },
      { x: 140, y: 160 },
      coords
    );
    expect(movedPts[0].time).toBe(candles[4].time);
    expect(movedPts[0].price).toBeCloseTo(130, 6);
    expect(movedPts[1].time).toBe(candles[8].time);
    expect(movedPts[1].price).toBeCloseTo(110, 6);
  });
});

describe('Phase 5 — Fibonacci, Position Metrics, Defaults & Undo/Redo (T5.3 / T5.5 / T5.6)', () => {
  it('computes Fibonacci levels and Long/Short Position R:R & Qty accurately', () => {
    const fib = computeFibLevels(
      { time: 1000, price: 200 },
      { time: 2000, price: 100 },
      [...DEFAULT_FIB_LEVELS]
    );
    const level0 = fib.find((l) => l.level === 0)!;
    const level50 = fib.find((l) => l.level === 0.5)!;
    const level618 = fib.find((l) => l.level === 0.618)!;
    const level1 = fib.find((l) => l.level === 1)!;

    expect(level0.price).toBeCloseTo(100, 6);
    expect(level50.price).toBeCloseTo(150, 6);
    expect(level618.price).toBeCloseTo(161.8, 6);
    expect(level1.price).toBeCloseTo(200, 6);

    // Long: Entry 100, Target 130 (+30%), Stop 90 (-10%) -> R:R = 3.0
    // Account 10,000, Risk 1% ($100), riskPerUnit = 10 -> Qty = 10, Est Profit = $300
    const longM = computePositionMetrics('long', 100, 130, 90, 10000, 1);
    expect(longM.rrRatio).toBeCloseTo(3, 6);
    expect(longM.riskAmount).toBeCloseTo(100, 6);
    expect(longM.qty).toBeCloseTo(10, 6);
    expect(longM.estimatedProfit).toBeCloseTo(300, 6);
    expect(longM.rewardPercentMove).toBeCloseTo(30, 6);
    expect(longM.riskPercentMove).toBeCloseTo(10, 6);

    // Short: Entry 200, Target 160, Stop 220 -> risk=20, reward=40, R:R=2.0
    // Account 20,000, Risk 2% ($400) -> Qty = 20, Est Profit = $800
    const shortM = computePositionMetrics('short', 200, 160, 220, 20000, 2);
    expect(shortM.rrRatio).toBeCloseTo(2, 6);
    expect(shortM.qty).toBeCloseTo(20, 6);
    expect(shortM.estimatedProfit).toBeCloseTo(800, 6);

    // Initial position points keep positive stop/target for log scale safety
    const initLong = createInitialPositionPoints('long', { time: BASE_TIME, price: 10 }, 500, 3600);
    expect(initLong[2].price).toBeGreaterThan(0);

    expect(formatDuration(3600 * 3 + 900)).toBe('3h 15m');
    expect(formatDuration(86400 * 5)).toBe('5d');

    // Default style sanitizer strips instance-only label/text
    const sanitizedH = sanitizeDefaultStyleForSave('horizontal_line', {
      color: '#ff0000',
      label: 'Weekly Resistance',
    });
    expect(sanitizedH.label).toBeUndefined();
    expect(sanitizedH.color).toBe('#ff0000');
  });

  it('maintains immutable Undo/Redo history stack (Ctrl+Z / Ctrl+Y)', () => {
    const d1 = makeDrawing('d1', 'horizontal_line', [{ time: BASE_TIME, price: 100 }]);
    const d2 = makeDrawing('d2', 'vertical_line', [{ time: BASE_TIME, price: 100 }]);

    let history = createDrawingHistory([], 50);
    history = pushDrawingHistory(history, [d1]);
    history = pushDrawingHistory(history, [d1, d2]);
    expect(history.present).toHaveLength(2);

    // Undo once -> [d1]
    history = undoDrawingHistory(history);
    expect(history.present.map((d) => d.id)).toEqual(['d1']);
    expect(history.future).toHaveLength(1);

    // Redo -> [d1, d2]
    history = redoDrawingHistory(history);
    expect(history.present.map((d) => d.id)).toEqual(['d1', 'd2']);

    // Undo back to empty, then push clears future branch
    history = undoDrawingHistory(undoDrawingHistory(history));
    expect(history.present).toHaveLength(0);
    history = pushDrawingHistory(history, [d2]);
    expect(history.future).toHaveLength(0);
    expect(history.present.map((d) => d.id)).toEqual(['d2']);
  });
});

describe('Indicator Pane Drawings — Permissions, Scoping, Magnet & Formatting', () => {
  it('blocks FRVP/AVP on indicator panes while allowing all other tools including Long/Short', () => {
    const indicatorPanes = ['volume', 'rsi', 'obv'] as const;
    const allowedTools = [
      'trend_line',
      'horizontal_line',
      'vertical_line',
      'parallel_channel',
      'fib_retracement',
      'rectangle',
      'long_position',
      'short_position',
      'measure',
      'text',
    ] as const;

    for (const pane of indicatorPanes) {
      expect(isToolAllowedInPane('frvp', pane)).toBe(false);
      expect(isToolAllowedInPane('avp', pane)).toBe(false);
      for (const tool of allowedTools) {
        expect(isToolAllowedInPane(tool, pane)).toBe(true);
      }
    }

    expect(isToolAllowedInPane('frvp', 'main')).toBe(true);
    expect(isToolAllowedInPane('avp', 'main')).toBe(true);
    expect(isToolAllowedInPane('cursor', 'main')).toBe(false);
  });

  it('scopes indicator drawings to their pane and timeframe while vertical_line spans all panes & timeframes', () => {
    const candles = makeCandles(10, 3600);

    const vLine = makeDrawing('v1', 'vertical_line', [{ time: candles[3].time, price: 100 }], {}, {
      pane: 'main',
    });
    const rsiTrend1h = makeDrawing(
      'r1',
      'trend_line',
      [
        { time: candles[1].time, price: 30 },
        { time: candles[5].time, price: 70 },
      ],
      {},
      { pane: 'rsi', timeframe: '1h' }
    );
    const obvHLine1D = makeDrawing(
      'o1',
      'horizontal_line',
      [{ time: candles[2].time, price: -25000 }],
      {},
      { pane: 'obv', timeframe: '1D' }
    );
    const mainTrend = makeDrawing('m1', 'trend_line', [
      { time: candles[1].time, price: 100 },
      { time: candles[5].time, price: 110 },
    ]);

    // Vertical line renders on all panes and all timeframes
    for (const pane of ['main', 'volume', 'rsi', 'obv'] as const) {
      expect(isDrawingRenderedInPane(vLine, pane, '15m')).toBe(true);
      expect(isDrawingRenderedInPane(vLine, pane, '1D')).toBe(true);
    }
    expect(isDrawingVisibleInTimeframe(vLine, candles, 3600, '1W')).toBe(true);

    // RSI trend line (1h) only renders on rsi pane when active timeframe is 1h
    expect(isDrawingRenderedInPane(rsiTrend1h, 'rsi', '1h')).toBe(true);
    expect(isDrawingRenderedInPane(rsiTrend1h, 'rsi', '1D')).toBe(false);
    expect(isDrawingRenderedInPane(rsiTrend1h, 'obv', '1h')).toBe(false);
    expect(isDrawingRenderedInPane(rsiTrend1h, 'main', '1h')).toBe(false);
    expect(isDrawingVisibleInTimeframe(rsiTrend1h, candles, 3600, '1h')).toBe(true);
    expect(isDrawingVisibleInTimeframe(rsiTrend1h, candles, 3600, '4h')).toBe(false);

    // OBV line (1D) renders on obv pane on 1D only
    expect(isDrawingRenderedInPane(obvHLine1D, 'obv', '1D')).toBe(true);
    expect(isDrawingRenderedInPane(obvHLine1D, 'obv', '1h')).toBe(false);

    // Main drawing renders on main across timeframes
    expect(isDrawingRenderedInPane(mainTrend, 'main', '15m')).toBe(true);
    expect(isDrawingRenderedInPane(mainTrend, 'main', '1W')).toBe(true);
    expect(isDrawingRenderedInPane(mainTrend, 'volume', '1D')).toBe(false);
  });

  it('snaps magnet to indicator series values within pixel threshold', () => {
    const candles = makeCandles(10, 3600);
    // Use priceToY as indicator value-to-Y mapping (value 80..180 -> y 400..0)
    const coords = makeMockCoords(candles, 3600);
    const valuesByTime = new Map<number, number>([
      [candles[4].time, 135],
      [candles[5].time, 150],
    ]);

    const targetY = coords.priceToY(135)!;
    const hit = snapToIndicatorValue(
      4.15,
      targetY + 8,
      candles,
      valuesByTime,
      coords.priceToY,
      coords.logicalToX,
      32
    );
    expect(hit.snapped).toBe(true);
    expect(hit.time).toBe(candles[4].time);
    expect(hit.price).toBe(135);

    const missFar = snapToIndicatorValue(
      4.0,
      targetY - 60,
      candles,
      valuesByTime,
      coords.priceToY,
      coords.logicalToX,
      32
    );
    expect(missFar.snapped).toBe(false);

    const missNoValue = snapToIndicatorValue(
      2.0,
      targetY,
      candles,
      valuesByTime,
      coords.priceToY,
      coords.logicalToX,
      32
    );
    expect(missNoValue.snapped).toBe(false);
  });

  it('formats pane values appropriately and clones indicator drawings without log scaling', () => {
    expect(formatPaneValue(64.237, 'rsi', false)).toBe('64.24');
    expect(formatPaneValue(1_450_000, 'volume', false)).toBe('1.45M');
    expect(formatPaneValue(-32_500, 'obv', false)).toBe('-32.5K');
    expect(formatPaneValue(125.5, 'main', true)).toBe('$125.50');

    const candles = makeCandles(15, 3600);
    const obvTrend = makeDrawing(
      'obv-clone-src',
      'trend_line',
      [
        { time: candles[2].time, price: -500 },
        { time: candles[5].time, price: 200 },
      ],
      {},
      { pane: 'obv', timeframe: '1h' }
    );
    // Even if main chart has logScale: true, OBV clone uses linear offset and preserves negative values
    const cloned = cloneDrawingRecord(obvTrend, [obvTrend], 3600, 100, {
      logScale: true,
      logPriceFactor: 1.5,
      candles,
    });
    expect(cloned.pane).toBe('obv');
    expect(cloned.timeframe).toBe('1h');
    expect(cloned.points[0].price).toBeCloseTo(-400, 6);
    expect(cloned.points[1].price).toBeCloseTo(300, 6);

    // OBV initial position allows negative stop/target
    const obvPosPts = createInitialPositionPoints('long', { time: BASE_TIME, price: 50 }, 500, 3600, true);
    expect(obvPosPts[2].price).toBeCloseTo(0, 6);
  });
});
