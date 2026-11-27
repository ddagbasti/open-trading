import type { DrawingRecord } from '../../shared/types';

export interface DrawingHistoryState {
  past: DrawingRecord[][];
  present: DrawingRecord[];
  future: DrawingRecord[][];
  maxSize: number;
}

function cloneDrawing(d: DrawingRecord): DrawingRecord {
  return {
    ...d,
    points: d.points.map((p) => ({ ...p })),
    style: JSON.parse(JSON.stringify(d.style)) as Record<string, unknown>,
  };
}

export function cloneDrawings(list: DrawingRecord[]): DrawingRecord[] {
  return list.map(cloneDrawing);
}

export function createDrawingHistory(
  initial: DrawingRecord[] = [],
  maxSize = 100
): DrawingHistoryState {
  return {
    past: [],
    present: cloneDrawings(initial),
    future: [],
    maxSize: Math.max(1, maxSize),
  };
}

export function pushDrawingHistory(
  state: DrawingHistoryState,
  nextPresent: DrawingRecord[]
): DrawingHistoryState {
  const nextPast = [...state.past, cloneDrawings(state.present)];
  if (nextPast.length > state.maxSize) {
    nextPast.splice(0, nextPast.length - state.maxSize);
  }
  return {
    past: nextPast,
    present: cloneDrawings(nextPresent),
    future: [],
    maxSize: state.maxSize,
  };
}

export function undoDrawingHistory(state: DrawingHistoryState): DrawingHistoryState {
  if (state.past.length === 0) {
    return state;
  }
  const previous = state.past[state.past.length - 1];
  const nextPast = state.past.slice(0, state.past.length - 1);
  return {
    past: nextPast,
    present: cloneDrawings(previous),
    future: [cloneDrawings(state.present), ...state.future],
    maxSize: state.maxSize,
  };
}

export function redoDrawingHistory(state: DrawingHistoryState): DrawingHistoryState {
  if (state.future.length === 0) {
    return state;
  }
  const [nextPresent, ...nextFuture] = state.future;
  const nextPast = [...state.past, cloneDrawings(state.present)];
  if (nextPast.length > state.maxSize) {
    nextPast.splice(0, nextPast.length - state.maxSize);
  }
  return {
    past: nextPast,
    present: cloneDrawings(nextPresent),
    future: nextFuture,
    maxSize: state.maxSize,
  };
}

export function canUndo(state: DrawingHistoryState): boolean {
  return state.past.length > 0;
}

export function canRedo(state: DrawingHistoryState): boolean {
  return state.future.length > 0;
}
