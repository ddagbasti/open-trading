import { getBaseSymbol } from '../../../shared/symbolUtils';
import type { MarketType } from '../../../shared/types';

const CRYPTO_QUOTE_RE = /^([A-Z0-9]{2,12})(USDT|BUSD|USDC|FDUSD)$/;

export function detectMarketType(symbol: string): MarketType {
  const baseUpper = getBaseSymbol(symbol).trim().toUpperCase();
  if (baseUpper.endsWith('.IS')) {
    return 'bist';
  }
  if (baseUpper.includes('=F') || baseUpper.includes('=X') || baseUpper === 'XAUUSD') {
    return 'commodity';
  }
  if (CRYPTO_QUOTE_RE.test(baseUpper)) {
    return 'crypto';
  }
  return 'us';
}

export function routeProvider(symbol: string, marketType?: MarketType): 'binance' | 'yahoo' {
  const resolvedType = marketType ?? detectMarketType(symbol);
  return resolvedType === 'crypto' ? 'binance' : 'yahoo';
}

export function toYahooCryptoSymbol(symbol: string): string {
  const upper = getBaseSymbol(symbol).trim().toUpperCase();
  const match = CRYPTO_QUOTE_RE.exec(upper);
  if (match) {
    return `${match[1]}-USD`;
  }
  return upper;
}

export function getMarketBadgeLabel(symbol: string, marketType?: MarketType): string {
  const resolved = marketType ?? detectMarketType(symbol);
  switch (resolved) {
    case 'bist':
      return 'BIST';
    case 'crypto':
      return 'CRYPTO';
    case 'commodity':
      return 'COMMODITY';
    case 'us':
    default:
      return 'US';
  }
}
