import type { Timeframe } from '../../shared/types';

export const TRT_OFFSET_SEC = 3 * 3600;

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

function isIntradayTimeframe(timeframe: Timeframe): boolean {
  return timeframe === '15m' || timeframe === '1h' || timeframe === '2h' || timeframe === '4h';
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

/**
 * Formats crosshair tooltip timestamp.
 * - Intraday (`15m`, `1h`, `2h`, `4h`): TRT (`UTC+3`)
 * - Higher (`1D`, `1W`, `1M`): canonical calendar date (`UTC`, e.g., `01 Nov '26`, `Mon 23 Nov '26`)
 */
export function formatChartCrosshairTime(unixSec: number, timeframe: Timeframe): string {
  if (!Number.isFinite(unixSec)) return '';
  if (isIntradayTimeframe(timeframe)) {
    const d = new Date((unixSec + TRT_OFFSET_SEC) * 1000);
    const dd = pad2(d.getUTCDate());
    const mon = MONTHS[d.getUTCMonth()];
    const yy = String(d.getUTCFullYear()).slice(-2);
    const hh = pad2(d.getUTCHours());
    const mm = pad2(d.getUTCMinutes());
    return `${dd} ${mon} '${yy}  ${hh}:${mm}`;
  }

  const d = new Date(unixSec * 1000);
  const dd = pad2(d.getUTCDate());
  const mon = MONTHS[d.getUTCMonth()];
  const yy = String(d.getUTCFullYear()).slice(-2);
  if (timeframe === '1M') {
    return `${dd} ${mon} '${yy}`;
  }
  const dayName = DAYS[d.getUTCDay()];
  return `${dayName} ${dd} ${mon} '${yy}`;
}

/**
 * Formats bottom time axis tick marks in TRT (`UTC+3`) for intraday charts
 * and canonical calendar dates for `1D` / `1W` / `1M`.
 */
export function formatChartTickMark(
  unixSec: number,
  tickMarkType: number,
  timeframe: Timeframe
): string {
  if (!Number.isFinite(unixSec)) return '';
  const shiftedSec = isIntradayTimeframe(timeframe) ? unixSec + TRT_OFFSET_SEC : unixSec;
  const d = new Date(shiftedSec * 1000);

  switch (tickMarkType) {
    case 0: // Year
      return String(d.getUTCFullYear());
    case 1: // Month
      return MONTHS[d.getUTCMonth()];
    case 2: // DayOfMonth
      return String(d.getUTCDate());
    case 3: // Time
      return `${pad2(d.getUTCHours())}:${pad2(d.getUTCMinutes())}`;
    case 4: // TimeWithSeconds
      return `${pad2(d.getUTCHours())}:${pad2(d.getUTCMinutes())}:${pad2(d.getUTCSeconds())}`;
    default:
      return `${pad2(d.getUTCDate())} ${MONTHS[d.getUTCMonth()]}`;
  }
}

/**
 * Formats Vertical Line axis pill text (TRT for intraday, canonical calendar date for `1D`/`1W`/`1M`).
 */
export function formatVerticalLineAxisTime(unixSec: number, timeframe: Timeframe): string {
  if (!Number.isFinite(unixSec)) return '';
  if (isIntradayTimeframe(timeframe)) {
    const d = new Date((unixSec + TRT_OFFSET_SEC) * 1000);
    const dd = pad2(d.getUTCDate());
    const mon = MONTHS[d.getUTCMonth()];
    const hh = pad2(d.getUTCHours());
    const mm = pad2(d.getUTCMinutes());
    return `${dd} ${mon} ${hh}:${mm}`;
  }
  const d = new Date(unixSec * 1000);
  const dd = pad2(d.getUTCDate());
  const mon = MONTHS[d.getUTCMonth()];
  const yy = String(d.getUTCFullYear()).slice(-2);
  return `${dd} ${mon} '${yy}`;
}
