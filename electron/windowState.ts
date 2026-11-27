import type { WindowBoundsState } from '../shared/types';

export const DEFAULT_WINDOW_WIDTH = 1440;
export const DEFAULT_WINDOW_HEIGHT = 900;
export const MIN_WINDOW_WIDTH = 1024;
export const MIN_WINDOW_HEIGHT = 640;

export interface DisplayWorkArea {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * Validates and normalizes persisted window bounds from SQLite `app_state`.
 */
export function parseWindowBounds(raw: unknown): WindowBoundsState | null {
  if (!raw || typeof raw !== 'object') {
    return null;
  }
  const obj = raw as Record<string, unknown>;
  if (
    typeof obj.width !== 'number' ||
    !Number.isFinite(obj.width) ||
    typeof obj.height !== 'number' ||
    !Number.isFinite(obj.height)
  ) {
    return null;
  }

  const hasValidPos =
    typeof obj.x === 'number' &&
    Number.isFinite(obj.x) &&
    typeof obj.y === 'number' &&
    Number.isFinite(obj.y);

  return {
    ...(hasValidPos ? { x: obj.x as number, y: obj.y as number } : {}),
    width: obj.width,
    height: obj.height,
    isMaximized: obj.isMaximized === true,
  };
}

function clampDimensionToDisplay(
  value: number,
  minValue: number,
  displaySize: number
): number {
  const effectiveMin = displaySize < minValue ? displaySize : minValue;
  return Math.min(Math.max(effectiveMin, value), displaySize);
}

/**
 * Resolves saved window bounds against currently connected displays.
 * If saved coordinates fall off-screen (e.g. disconnected monitor), `x`/`y` are omitted
 * so Electron centers the window on the primary display.
 */
export function resolveRestoredWindowBounds(
  saved: unknown,
  workAreas: readonly DisplayWorkArea[]
): WindowBoundsState {
  const defaults: WindowBoundsState = {
    width: DEFAULT_WINDOW_WIDTH,
    height: DEFAULT_WINDOW_HEIGHT,
    isMaximized: false,
  };

  const parsed = parseWindowBounds(saved);
  if (!parsed) {
    if (workAreas.length > 0) {
      const primary = workAreas[0];
      return {
        width: clampDimensionToDisplay(defaults.width, MIN_WINDOW_WIDTH, primary.width),
        height: clampDimensionToDisplay(defaults.height, MIN_WINDOW_HEIGHT, primary.height),
        isMaximized: false,
      };
    }
    return defaults;
  }

  let width = Math.max(MIN_WINDOW_WIDTH, Math.round(parsed.width));
  let height = Math.max(MIN_WINDOW_HEIGHT, Math.round(parsed.height));
  let x = parsed.x !== undefined ? Math.round(parsed.x) : undefined;
  let y = parsed.y !== undefined ? Math.round(parsed.y) : undefined;

  if (workAreas.length > 0) {
    let matchedArea: DisplayWorkArea | undefined;
    if (x !== undefined && y !== undefined) {
      const targetX = x;
      const targetY = y;
      matchedArea = workAreas.find((area) => {
        const overlapWidth =
          Math.min(targetX + width, area.x + area.width) - Math.max(targetX, area.x);
        const overlapHeight =
          Math.min(targetY + height, area.y + area.height) - Math.max(targetY, area.y);
        const titlebarVisible = targetY >= area.y - 20 && targetY < area.y + area.height - 40;
        return overlapWidth >= 120 && overlapHeight >= 80 && titlebarVisible;
      });
    }

    if (matchedArea) {
      width = clampDimensionToDisplay(width, MIN_WINDOW_WIDTH, matchedArea.width);
      height = clampDimensionToDisplay(height, MIN_WINDOW_HEIGHT, matchedArea.height);
    } else {
      x = undefined;
      y = undefined;
      const primary = workAreas[0];
      width = clampDimensionToDisplay(width, MIN_WINDOW_WIDTH, primary.width);
      height = clampDimensionToDisplay(height, MIN_WINDOW_HEIGHT, primary.height);
    }
  }

  return {
    ...(x !== undefined && y !== undefined ? { x, y } : {}),
    width,
    height,
    isMaximized: parsed.isMaximized,
  };
}

/**
 * Captures the window's normal (unmaximized) bounds alongside its maximized flag.
 */
export function captureWindowBounds(win: {
  getNormalBounds: () => { x: number; y: number; width: number; height: number };
  isMaximized: () => boolean;
}): WindowBoundsState {
  const b = win.getNormalBounds();
  return {
    x: Math.round(b.x),
    y: Math.round(b.y),
    width: Math.max(MIN_WINDOW_WIDTH, Math.round(b.width)),
    height: Math.max(MIN_WINDOW_HEIGHT, Math.round(b.height)),
    isMaximized: win.isMaximized(),
  };
}
