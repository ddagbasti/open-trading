import { describe, expect, it } from 'vitest';
import type { Candle, DrawingRecord } from '../shared/types';
import {
  logicalToTime,
  timeToLogical,
  type ChartCoordConverter,
} from '../src/engine/drawingCoords';
import {
  applyBodyDrag,
  applyHandleDrag,
  getDrawingHandles,
  hitTestDrawings,
} from '../src/engine/drawingHitTest';
import {
  getDefaultDrawingStyle,
  getRequiredPointCount,
  isSupportedDrawingTool,
} from '../src/engine/drawingTypes';
import {
  calculateVolumeProfile,
  selectRangeCandles,
} from '../src/engine/volumeProfile';

const BASE_TIME = 1704067200; // 2024-01-01 00:00:00 UTC

function makeMockCoords(candles: Candle[], stepSec = 3600): ChartCoordConverter {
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

describe('Phase 6 — Volume Profile Engine (T6.1)', () => {
  it('selects candles for FRVP (bounded, order-independent) and AVP (open-ended)', () => {
    const candles: Candle[] = Array.from({ length: 10 }, (_, i) => ({
      time: BASE_TIME + i * 3600,
      open: 100,
      high: 110,
      low: 90,
      close: 105,
      volume: 100,
    }));

    expect(selectRangeCandles([], BASE_TIME)).toEqual([]);

    const frvpNormal = selectRangeCandles(candles, candles[2].time, candles[5].time);
    const frvpReversed = selectRangeCandles(candles, candles[5].time, candles[2].time);
    expect(frvpNormal).toHaveLength(4);
    expect(frvpReversed).toHaveLength(4);
    expect(frvpNormal[0].time).toBe(candles[2].time);
    expect(frvpNormal[3].time).toBe(candles[5].time);

    const avp = selectRangeCandles(candles, candles[6].time);
    expect(avp).toHaveLength(4);
    expect(avp[0].time).toBe(candles[6].time);
    expect(avp[3].time).toBe(candles[9].time);
  });

  it('conserves Up/Down/Total volume, identifies POC, and computes 70% Value Area', () => {
    // Range: 100..120 across 10 rows -> 2.0 price units per row
    // Heavy volume clustered around 108..112 (rows 4 and 5)
    const candles: Candle[] = [
      // Up bar spanning 100..120 (low vol 100 -> 10 per row)
      { time: BASE_TIME, open: 101, high: 120, low: 100, close: 119, volume: 100 },
      // Up bar concentrated in 108..112 (vol 800 -> 400 per row 4 & 5)
      { time: BASE_TIME + 3600, open: 108.2, high: 112, low: 108, close: 111.8, volume: 800 },
      // Down bar concentrated in 108..110 (vol 400 -> row 4 gets +400 downVol)
      { time: BASE_TIME + 7200, open: 109.8, high: 110, low: 108, close: 108.2, volume: 400 },
    ];

    const profile = calculateVolumeProfile(candles, {
      rowSize: 10,
      valueAreaPercent: 70,
      computeDevelopingPoc: true,
    })!;

    expect(profile).not.toBeNull();
    expect(profile.rows).toHaveLength(10);
    expect(profile.totalVolume).toBeCloseTo(1300, 6);

    const sumUp = profile.rows.reduce((s, r) => s + r.upVolume, 0);
    const sumDown = profile.rows.reduce((s, r) => s + r.downVolume, 0);
    expect(sumUp).toBeCloseTo(900, 6);
    expect(sumDown).toBeCloseTo(400, 6);
    expect(sumUp + sumDown).toBeCloseTo(profile.totalVolume, 6);

    // Row 4 covers 108..110 -> 10 (bar0) + 400 (bar1) + 400 (bar2) = 810
    expect(profile.pocIndex).toBe(4);
    expect(profile.pocPrice).toBeCloseTo(109, 6);

    // Row 4 (810) + Row 5 (410) = 1220 >= 70% of 1300 (910) -> VA is rows 4..5
    expect(profile.valIndex).toBe(4);
    expect(profile.vahIndex).toBe(5);
    expect(profile.valPrice).toBeCloseTo(108, 6);
    expect(profile.vahPrice).toBeCloseTo(112, 6);

    const vaVol = profile.rows
      .filter((r) => r.inValueArea)
      .reduce((s, r) => s + r.totalVolume, 0);
    expect(vaVol).toBeGreaterThanOrEqual(profile.totalVolume * 0.7);
  });

  it('tracks Developing POC shifting across bars and handles zero-volume / flat edge cases', () => {
    const candles: Candle[] = [
      // Bar 0: high vol at 100..104
      { time: BASE_TIME, open: 100, high: 104, low: 100, close: 103, volume: 500 },
      // Bar 1: small vol at 116..120 -> POC still around 102
      { time: BASE_TIME + 3600, open: 116, high: 120, low: 116, close: 119, volume: 100 },
      // Bar 2: huge vol at 116..120 -> Developing POC shifts up to ~118
      { time: BASE_TIME + 7200, open: 116, high: 120, low: 116, close: 117, volume: 2000 },
    ];

    const res = calculateVolumeProfile(candles, {
      rowSize: 10,
      valueAreaPercent: 70,
      computeDevelopingPoc: true,
    })!;

    expect(res.developingPoc).toHaveLength(3);
    expect(res.developingPoc[0].price).toBeLessThan(106);
    expect(res.developingPoc[2].price).toBeGreaterThan(114);

    // Empty candles -> null
    expect(calculateVolumeProfile([])).toBeNull();

    // Flat candle with zero volume -> finite values, no NaN
    const flat = calculateVolumeProfile([
      { time: BASE_TIME, open: 50, high: 50, low: 50, close: 50, volume: 0 },
    ])!;
    expect(flat).not.toBeNull();
    expect(Number.isFinite(flat.pocPrice)).toBe(true);
    expect(flat.totalVolume).toBe(0);
  });
});

describe('Phase 6 — FRVP & AVP Integration, Hit-Testing & Dragging (T6.2 / T6.3)', () => {
  it('supports FRVP (2 pts) and AVP (1 pt) tool definitions, hit-testing, handle & body drag', () => {
    expect(isSupportedDrawingTool('frvp')).toBe(true);
    expect(isSupportedDrawingTool('avp')).toBe(true);
    expect(getRequiredPointCount('frvp')).toBe(2);
    expect(getRequiredPointCount('avp')).toBe(1);

    const candles: Candle[] = Array.from({ length: 12 }, (_, i) => ({
      time: BASE_TIME + i * 3600,
      open: 100 + i,
      high: 120,
      low: 85,
      close: 102 + i,
      volume: 1000 + i * 100,
    }));
    const coords = makeMockCoords(candles, 3600);

    const frvp: DrawingRecord = {
      id: 'frvp-1',
      symbol: 'BTCUSDT',
      toolType: 'frvp',
      points: [
        { time: candles[2].time, price: 110 },
        { time: candles[8].time, price: 110 },
      ],
      style: getDefaultDrawingStyle('frvp'),
      locked: false,
      visible: true,
      zIndex: 1,
      createdAt: 1000,
      updatedAt: 1000,
    };

    const avp: DrawingRecord = {
      id: 'avp-1',
      symbol: 'BTCUSDT',
      toolType: 'avp',
      points: [{ time: candles[4].time, price: 108 }],
      style: getDefaultDrawingStyle('avp'),
      locked: false,
      visible: true,
      zIndex: 2,
      createdAt: 1000,
      updatedAt: 1000,
    };

    // Handles
    const frvpHandles = getDrawingHandles(frvp, coords);
    expect(frvpHandles).toHaveLength(2);
    const avpHandles = getDrawingHandles(avp, coords);
    expect(avpHandles).toHaveLength(1);

    // Hit-test FRVP left boundary
    expect(
      hitTestDrawings(
        coords.timeToX(candles[2].time)!,
        coords.priceToY(108)!,
        [frvp],
        coords,
        null,
        false
      )?.drawingId
    ).toBe('frvp-1');

    // Hit-test FRVP right handle when selected
    expect(
      hitTestDrawings(
        frvpHandles[1].x,
        frvpHandles[1].y,
        [frvp],
        coords,
        'frvp-1',
        false
      )
    ).toEqual({ drawingId: 'frvp-1', part: 'handle', handleIndex: 1 });

    // Hit-test AVP vertical anchor line
    expect(
      hitTestDrawings(
        coords.timeToX(candles[4].time)!,
        coords.priceToY(105)!,
        [avp],
        coords,
        null,
        false
      )?.drawingId
    ).toBe('avp-1');

    // Non-blocking interior check: far right empty space inside AVP (bar 10, away from histogram/POC/VA)
    expect(
      hitTestDrawings(
        coords.timeToX(candles[10].time)!,
        coords.priceToY(119)!,
        [avp],
        coords,
        null,
        false
      )
    ).toBeNull();

    // Drag FRVP right handle to bar 10
    const resizedFrvp = applyHandleDrag(
      frvp,
      1,
      { time: candles[10].time, price: 112 },
      coords
    );
    expect(resizedFrvp[0].time).toBe(candles[2].time);
    expect(resizedFrvp[1].time).toBe(candles[10].time);

    // Body drag AVP +2 bars (+40px)
    const movedAvp = applyBodyDrag(
      avp.points,
      { x: 100, y: 200 },
      { x: 140, y: 200 },
      coords
    );
    expect(movedAvp[0].time).toBe(candles[6].time);
  });
});
