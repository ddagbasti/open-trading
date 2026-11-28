import type { Candle } from '../../shared/types';

export interface TimeValuePoint {
  time: number;
  value: number;
}

export function calculateEMA(candles: Candle[], period: number): TimeValuePoint[] {
  const cleanPeriod = Math.floor(period);
  if (cleanPeriod < 1 || candles.length < cleanPeriod) {
    return [];
  }

  let sum = 0;
  for (let i = 0; i < cleanPeriod; i += 1) {
    sum += candles[i].close;
  }

  let ema = sum / cleanPeriod;
  const k = 2 / (cleanPeriod + 1);
  const result: TimeValuePoint[] = [{ time: candles[cleanPeriod - 1].time, value: ema }];

  for (let i = cleanPeriod; i < candles.length; i += 1) {
    ema = (candles[i].close - ema) * k + ema;
    result.push({ time: candles[i].time, value: ema });
  }

  return result;
}

export function calculateSMAFromValues(
  points: TimeValuePoint[],
  period: number
): TimeValuePoint[] {
  const cleanPeriod = Math.floor(period);
  if (cleanPeriod < 1 || points.length < cleanPeriod) {
    return [];
  }

  let windowSum = 0;
  for (let i = 0; i < cleanPeriod; i += 1) {
    windowSum += points[i].value;
  }

  const result: TimeValuePoint[] = [
    { time: points[cleanPeriod - 1].time, value: windowSum / cleanPeriod },
  ];

  for (let i = cleanPeriod; i < points.length; i += 1) {
    windowSum += points[i].value - points[i - cleanPeriod].value;
    result.push({ time: points[i].time, value: windowSum / cleanPeriod });
  }

  return result;
}

export function calculateEMAFromValues(
  points: TimeValuePoint[],
  period: number
): TimeValuePoint[] {
  const cleanPeriod = Math.floor(period);
  if (cleanPeriod < 1 || points.length < cleanPeriod) {
    return [];
  }

  let sum = 0;
  for (let i = 0; i < cleanPeriod; i += 1) {
    sum += points[i].value;
  }

  let ema = sum / cleanPeriod;
  const k = 2 / (cleanPeriod + 1);
  const result: TimeValuePoint[] = [{ time: points[cleanPeriod - 1].time, value: ema }];

  for (let i = cleanPeriod; i < points.length; i += 1) {
    ema = (points[i].value - ema) * k + ema;
    result.push({ time: points[i].time, value: ema });
  }

  return result;
}

function computeRsiValue(avgGain: number, avgLoss: number): number {
  if (avgLoss === 0 && avgGain === 0) return 50;
  if (avgLoss === 0) return 100;
  if (avgGain === 0) return 0;
  const rs = avgGain / avgLoss;
  return 100 - 100 / (1 + rs);
}

/**
 * Calculates Wilder's RSI (matching TradingView `ta.rsi`) and optional RSI-based MA.
 */
export function calculateRSI(
  candles: Candle[],
  period = 14,
  maPeriod = 14,
  maType: 'SMA' | 'EMA' = 'SMA'
): { rsi: TimeValuePoint[]; ma: TimeValuePoint[] } {
  const cleanPeriod = Math.floor(period);
  if (cleanPeriod < 1 || candles.length <= cleanPeriod) {
    return { rsi: [], ma: [] };
  }

  let gainSum = 0;
  let lossSum = 0;

  for (let i = 1; i <= cleanPeriod; i += 1) {
    const diff = candles[i].close - candles[i - 1].close;
    if (diff > 0) {
      gainSum += diff;
    } else if (diff < 0) {
      lossSum += Math.abs(diff);
    }
  }

  let avgGain = gainSum / cleanPeriod;
  let avgLoss = lossSum / cleanPeriod;

  const rsi: TimeValuePoint[] = [
    {
      time: candles[cleanPeriod].time,
      value: computeRsiValue(avgGain, avgLoss),
    },
  ];

  for (let i = cleanPeriod + 1; i < candles.length; i += 1) {
    const diff = candles[i].close - candles[i - 1].close;
    const gain = diff > 0 ? diff : 0;
    const loss = diff < 0 ? Math.abs(diff) : 0;

    avgGain = (avgGain * (cleanPeriod - 1) + gain) / cleanPeriod;
    avgLoss = (avgLoss * (cleanPeriod - 1) + loss) / cleanPeriod;

    rsi.push({
      time: candles[i].time,
      value: computeRsiValue(avgGain, avgLoss),
    });
  }

  const ma =
    maPeriod >= 1
      ? maType === 'EMA'
        ? calculateEMAFromValues(rsi, maPeriod)
        : calculateSMAFromValues(rsi, maPeriod)
      : [];

  return { rsi, ma };
}

/**
 * Calculates On-Balance Volume (OBV, matching TradingView `ta.obv`) and optional OBV-based MA.
 */
export function calculateOBV(
  candles: Candle[],
  maPeriod = 20,
  maType: 'SMA' | 'EMA' = 'SMA'
): { obv: TimeValuePoint[]; ma: TimeValuePoint[] } {
  if (candles.length === 0) {
    return { obv: [], ma: [] };
  }

  let runningObv = 0;
  const obv: TimeValuePoint[] = [{ time: candles[0].time, value: 0 }];

  for (let i = 1; i < candles.length; i += 1) {
    const vol = Number.isFinite(candles[i].volume) && candles[i].volume > 0 ? candles[i].volume : 0;
    const prevClose = candles[i - 1].close;
    const close = candles[i].close;
    if (close > prevClose) {
      runningObv += vol;
    } else if (close < prevClose) {
      runningObv -= vol;
    }
    obv.push({ time: candles[i].time, value: runningObv });
  }

  const ma =
    maPeriod >= 1
      ? maType === 'EMA'
        ? calculateEMAFromValues(obv, maPeriod)
        : calculateSMAFromValues(obv, maPeriod)
      : [];

  return { obv, ma };
}
