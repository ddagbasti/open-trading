import type { Candle } from '../../shared/types';

export interface VolumeProfileRow {
  index: number;
  priceLow: number;
  priceHigh: number;
  priceMid: number;
  upVolume: number;
  downVolume: number;
  totalVolume: number;
  inValueArea: boolean;
}

export interface DevelopingPocPoint {
  time: number;
  price: number;
}

export interface VolumeProfileOptions {
  rowSize?: number;
  valueAreaPercent?: number;
  computeDevelopingPoc?: boolean;
}

export interface VolumeProfileResult {
  startTime: number;
  endTime: number;
  barCount: number;
  minPrice: number;
  maxPrice: number;
  rowSize: number;
  totalVolume: number;
  maxRowVolume: number;
  pocIndex: number;
  pocPrice: number;
  vahIndex: number;
  valIndex: number;
  vahPrice: number;
  valPrice: number;
  rows: VolumeProfileRow[];
  developingPoc: DevelopingPocPoint[];
}

export function selectRangeCandles(
  candles: Candle[],
  startTime: number,
  endTime?: number
): Candle[] {
  if (candles.length === 0) return [];
  const tStart = endTime !== undefined ? Math.min(startTime, endTime) : startTime;
  let startIdx = 0;
  if (tStart > candles[0].time) {
    for (let i = 0; i < candles.length; i++) {
      if (candles[i].time <= tStart) {
        startIdx = i;
      } else {
        break;
      }
    }
  }

  if (endTime !== undefined) {
    const tEnd = Math.max(startTime, endTime);
    return candles.slice(startIdx).filter((c) => c.time <= tEnd);
  }
  return candles.slice(startIdx);
}

function findPocIndex(rows: readonly VolumeProfileRow[]): number {
  const n = rows.length;
  const center = (n - 1) / 2;
  let bestIdx = 0;
  let bestVol = -1;
  let bestCenterDist = Infinity;

  for (let i = 0; i < n; i++) {
    const v = rows[i].totalVolume;
    const dist = Math.abs(i - center);
    if (v > bestVol || (v === bestVol && dist < bestCenterDist)) {
      bestVol = v;
      bestIdx = i;
      bestCenterDist = dist;
    }
  }
  return bestIdx;
}

export function calculateVolumeProfile(
  candles: Candle[],
  options: VolumeProfileOptions = {}
): VolumeProfileResult | null {
  if (candles.length === 0) {
    return null;
  }

  const rowSize = Math.max(5, Math.min(200, Math.round(options.rowSize ?? 24)));
  const valueAreaPercent = Math.max(
    10,
    Math.min(99, Number(options.valueAreaPercent ?? 70))
  );
  const computeDevelopingPoc = options.computeDevelopingPoc === true;

  let minPrice = Infinity;
  let maxPrice = -Infinity;
  for (const c of candles) {
    if (c.low < minPrice) minPrice = c.low;
    if (c.high > maxPrice) maxPrice = c.high;
  }

  if (!Number.isFinite(minPrice) || !Number.isFinite(maxPrice)) {
    return null;
  }

  if (maxPrice <= minPrice) {
    const eps = Math.max(Math.abs(minPrice) * 0.001, 0.0001);
    minPrice -= eps;
    maxPrice += eps;
  }

  const step = (maxPrice - minPrice) / rowSize;
  const rows: VolumeProfileRow[] = Array.from({ length: rowSize }, (_, i) => {
    const priceLow = minPrice + i * step;
    const priceHigh = minPrice + (i + 1) * step;
    return {
      index: i,
      priceLow,
      priceHigh,
      priceMid: (priceLow + priceHigh) / 2,
      upVolume: 0,
      downVolume: 0,
      totalVolume: 0,
      inValueArea: false,
    };
  });

  const developingPoc: DevelopingPocPoint[] = [];

  for (const c of candles) {
    const vol = Number.isFinite(c.volume) && c.volume > 0 ? c.volume : 0;
    const isUp = c.close >= c.open;
    const lowIdx = Math.max(0, Math.min(rowSize - 1, Math.floor((c.low - minPrice) / step)));
    const highIdx = Math.max(0, Math.min(rowSize - 1, Math.floor((c.high - minPrice) / step)));
    const barRange = c.high - c.low;

    if (barRange <= 0 || lowIdx === highIdx) {
      if (isUp) rows[lowIdx].upVolume += vol;
      else rows[lowIdx].downVolume += vol;
      rows[lowIdx].totalVolume += vol;
    } else {
      for (let i = lowIdx; i <= highIdx; i++) {
        const overlap = Math.max(
          0,
          Math.min(rows[i].priceHigh, c.high) - Math.max(rows[i].priceLow, c.low)
        );
        const share = vol * (overlap / barRange);
        if (isUp) rows[i].upVolume += share;
        else rows[i].downVolume += share;
        rows[i].totalVolume += share;
      }
    }

    if (computeDevelopingPoc) {
      const runningPoc = findPocIndex(rows);
      developingPoc.push({
        time: c.time,
        price: rows[runningPoc].priceMid,
      });
    }
  }

  let totalVolume = 0;
  let maxRowVolume = 0;
  for (const row of rows) {
    totalVolume += row.totalVolume;
    if (row.totalVolume > maxRowVolume) {
      maxRowVolume = row.totalVolume;
    }
  }

  const pocIndex = findPocIndex(rows);

  // Value Area expansion using TradingView 2-row lookahead, stepping 1 row per iteration
  const targetVol = totalVolume * (valueAreaPercent / 100);
  let valIndex = pocIndex;
  let vahIndex = pocIndex;
  let acc = rows[pocIndex].totalVolume;

  while (totalVolume > 0 && acc < targetVol && (valIndex > 0 || vahIndex < rowSize - 1)) {
    const canUp = vahIndex < rowSize - 1;
    const canDown = valIndex > 0;
    const upSum =
      (canUp ? rows[vahIndex + 1].totalVolume : 0) +
      (vahIndex + 2 < rowSize ? rows[vahIndex + 2].totalVolume : 0);
    const downSum =
      (canDown ? rows[valIndex - 1].totalVolume : 0) +
      (valIndex - 2 >= 0 ? rows[valIndex - 2].totalVolume : 0);

    const expandUp =
      canUp &&
      (!canDown ||
        upSum > downSum ||
        (upSum === downSum && vahIndex - pocIndex <= pocIndex - valIndex));

    if (expandUp) {
      vahIndex += 1;
      acc += rows[vahIndex].totalVolume;
    } else if (canDown) {
      valIndex -= 1;
      acc += rows[valIndex].totalVolume;
    }
  }

  for (let i = valIndex; i <= vahIndex; i++) {
    rows[i].inValueArea = true;
  }

  return {
    startTime: candles[0].time,
    endTime: candles[candles.length - 1].time,
    barCount: candles.length,
    minPrice,
    maxPrice,
    rowSize,
    totalVolume,
    maxRowVolume,
    pocIndex,
    pocPrice: rows[pocIndex].priceMid,
    vahIndex,
    valIndex,
    vahPrice: rows[vahIndex].priceHigh,
    valPrice: rows[valIndex].priceLow,
    rows,
    developingPoc,
  };
}
