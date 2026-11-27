import type { Candle, Quote } from '../../../shared/types';

const MAX_INITIAL_FX_LEAD_SECONDS = 7 * 24 * 60 * 60;

function sortAscending(candles: Candle[]): Candle[] {
  return candles.slice().sort((a, b) => a.time - b.time);
}

/**
 * Divides TRY-denominated base candles by time-aligned USD/TRY (`TRY=X`) candles.
 */
export function convertCandlesToUsd(baseCandles: Candle[], fxCandles: Candle[]): Candle[] {
  if (baseCandles.length === 0 || fxCandles.length === 0) {
    return [];
  }

  const baseSorted = sortAscending(baseCandles);
  const fxSorted = sortAscending(fxCandles).filter(
    (c) => c.open > 0 && c.high > 0 && c.low > 0 && c.close > 0
  );

  if (fxSorted.length === 0) {
    return [];
  }

  const converted: Candle[] = [];
  let fxIdx = 0;

  for (const bar of baseSorted) {
    while (fxIdx + 1 < fxSorted.length && fxSorted[fxIdx + 1].time <= bar.time) {
      fxIdx += 1;
    }

    let fx = fxSorted[fxIdx];
    if (bar.time < fx.time) {
      if (fx.time - bar.time <= MAX_INITIAL_FX_LEAD_SECONDS) {
        fx = fxSorted[0];
      } else {
        continue;
      }
    }

    const open = bar.open / fx.open;
    const close = bar.close / fx.close;
    const rawHigh = bar.high / fx.high;
    const rawLow = bar.low / fx.low;

    const high = Math.max(open, close, rawHigh, rawLow);
    const low = Math.min(open, close, rawHigh, rawLow);

    if (
      Number.isFinite(open) &&
      Number.isFinite(high) &&
      Number.isFinite(low) &&
      Number.isFinite(close)
    ) {
      converted.push({
        time: bar.time,
        open,
        high,
        low,
        close,
        volume: bar.volume,
      });
    }
  }

  return converted;
}

export function convertQuoteToUsd(
  baseQuote: Quote,
  fxQuote: Quote,
  targetSymbol: string
): Quote {
  const fxPrice = fxQuote.price > 0 ? fxQuote.price : 1;
  const usdPrice = baseQuote.price / fxPrice;

  const basePrevClose = baseQuote.price - baseQuote.change;
  const fxPrevClose = fxQuote.price - fxQuote.change;
  const usdPrevClose = fxPrevClose > 0 ? basePrevClose / fxPrevClose : usdPrice;

  const change = usdPrice - usdPrevClose;
  const changePercent = usdPrevClose !== 0 ? (change / usdPrevClose) * 100 : 0;

  return {
    symbol: targetSymbol,
    price: usdPrice,
    change,
    changePercent,
    timestamp: Math.max(baseQuote.timestamp, fxQuote.timestamp),
    provider: 'yahoo',
  };
}
