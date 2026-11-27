export const USDTRY_SUFFIX = '/USDTRY';
export const FX_USDTRY_SYMBOL = 'TRY=X';

export function isUsdTrySymbol(symbol: string): boolean {
  return symbol.trim().toUpperCase().endsWith(USDTRY_SUFFIX);
}

export function getBaseSymbol(symbol: string): string {
  const trimmed = symbol.trim();
  if (isUsdTrySymbol(trimmed)) {
    return trimmed.slice(0, trimmed.length - USDTRY_SUFFIX.length);
  }
  return trimmed;
}

export function isTryDenominatedSymbol(symbol: string): boolean {
  return getBaseSymbol(symbol).toUpperCase().endsWith('.IS');
}

export function toUsdTrySymbol(symbol: string): string {
  const base = getBaseSymbol(symbol);
  if (base.toUpperCase().endsWith('.IS')) {
    return `${base}${USDTRY_SUFFIX}`;
  }
  return symbol;
}

export function toTrySymbol(symbol: string): string {
  return getBaseSymbol(symbol);
}

export function formatSymbolDisplayName(symbol: string): string {
  const trimmed = symbol.trim();
  if (isUsdTrySymbol(trimmed)) {
    const base = getBaseSymbol(trimmed).replace(/\.IS$/i, '');
    return `${base}${USDTRY_SUFFIX}`;
  }
  return trimmed.replace(/\.IS$/i, '');
}

export function parseSearchQuery(query: string): { baseQuery: string; wantsUsd: boolean } {
  const trimmed = query.trim();
  const match = /^(.+?)\/(?:USDTRY|USD)$/i.exec(trimmed);
  if (match) {
    return { baseQuery: match[1].trim(), wantsUsd: true };
  }
  return { baseQuery: trimmed, wantsUsd: false };
}
