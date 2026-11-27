import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { TradingDatabase } from '../electron/db/database';
import type { DrawingRecord, DrawingTemplateRecord, WatchlistItem } from '../shared/types';
import {
  applyTemplateStyle,
  cloneDrawingRecord,
  toHexColor,
} from '../src/engine/drawingActions';
import { DEFAULT_FIB_LEVELS, getDefaultDrawingStyle } from '../src/engine/drawingTypes';
import { computeWatchlistReorder } from '../src/engine/watchlistUtils';

const BASE_TIME = 1704067200;
const tempDirs: string[] = [];

function createTempDbPath(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tradingdd-p7-'));
  tempDirs.push(dir);
  return path.join(dir, 'phase7-test.db');
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

function makeDrawing(
  id: string,
  toolType: DrawingRecord['toolType'],
  points: DrawingRecord['points'],
  style: Record<string, unknown> = {},
  overrides: Partial<DrawingRecord> = {}
): DrawingRecord {
  return {
    id,
    symbol: 'XU100.IS',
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

describe('Phase 7 — Color Conversion, Clone & Template Application (T7.1–T7.3)', () => {
  it('converts hex, shorthand hex, rgb, and rgba strings to #rrggbb with fallback', () => {
    expect(toHexColor('#2962FF', '#000000')).toBe('#2962ff');
    expect(toHexColor('#abc', '#000000')).toBe('#aabbcc');
    expect(toHexColor('rgb(8, 153, 129)', '#000000')).toBe('#089981');
    expect(toHexColor('rgba(30, 34, 45, 0.85)', '#000000')).toBe('#1e222d');
    expect(toHexColor('not-a-color', '#2962ff')).toBe('#2962ff');
    expect(toHexColor(undefined, '#787b86')).toBe('#787b86');
  });

  it('clones drawings with distinct ID, incremented zIndex, unlocked/visible state, and tool-appropriate offset', () => {
    const hLine = makeDrawing(
      'h-1',
      'horizontal_line',
      [{ time: BASE_TIME, price: 100 }],
      { label: 'Support' },
      { locked: true, visible: false, zIndex: 4 }
    );
    const clonedH = cloneDrawingRecord(hLine, [hLine], 3600, 5);
    expect(clonedH.id).not.toBe(hLine.id);
    expect(clonedH.locked).toBe(false);
    expect(clonedH.visible).toBe(true);
    expect(clonedH.zIndex).toBe(5);
    expect(clonedH.points[0].time).toBe(BASE_TIME);
    expect(clonedH.points[0].price).toBe(105);

    const vLine = makeDrawing('v-1', 'vertical_line', [{ time: BASE_TIME, price: 100 }]);
    const clonedV = cloneDrawingRecord(vLine, [hLine, vLine], 3600, 5);
    expect(clonedV.points[0].time).toBe(BASE_TIME + 3600 * 3);
    expect(clonedV.points[0].price).toBe(100);

    const fib = makeDrawing('f-1', 'fib_retracement', [
      { time: BASE_TIME, price: 120 },
      { time: BASE_TIME + 7200, price: 100 },
    ]);
    const clonedFib = cloneDrawingRecord(fib, [fib], 3600, 4);
    expect(clonedFib.points[0].time).toBe(BASE_TIME + 7200);
    expect(clonedFib.points[0].price).toBe(124);
    // Mutating cloned fib levels must not mutate source fib levels
    (clonedFib.style.levels as typeof DEFAULT_FIB_LEVELS)[0].enabled = false;
    expect((fib.style.levels as typeof DEFAULT_FIB_LEVELS)[0].enabled).toBe(true);
  });

  it('applies saved template style while preserving instance-specific label and text', () => {
    const hLine = makeDrawing('h-1', 'horizontal_line', [{ time: BASE_TIME, price: 250 }], {
      color: '#2962ff',
      lineWidth: 1,
      label: 'Weekly High',
    });
    const nextHStyle = applyTemplateStyle(hLine, {
      color: '#f23645',
      lineWidth: 3,
      lineStyle: 'dashed',
      label: 'Should Be Ignored',
    });
    expect(nextHStyle.color).toBe('#f23645');
    expect(nextHStyle.lineWidth).toBe(3);
    expect(nextHStyle.lineStyle).toBe('dashed');
    expect(nextHStyle.label).toBe('Weekly High');

    const note = makeDrawing('t-1', 'text', [{ time: BASE_TIME, price: 250 }], {
      text: 'Entry Trigger',
      color: '#ffffff',
      fontSize: 13,
    });
    const nextNoteStyle = applyTemplateStyle(note, {
      color: '#f5c542',
      fontSize: 16,
      bold: true,
      text: 'Template Text',
    });
    expect(nextNoteStyle.color).toBe('#f5c542');
    expect(nextNoteStyle.fontSize).toBe(16);
    expect(nextNoteStyle.bold).toBe(true);
    expect(nextNoteStyle.text).toBe('Entry Trigger');
  });
});

describe('Phase 7 — Watchlist Drag & Drop Reorder (T7.5)', () => {
  const sampleItems: WatchlistItem[] = [
    { id: 'i1', groupId: 'g1', symbol: 'XU100.IS', displayName: 'XU100', marketType: 'bist', sortOrder: 0 },
    { id: 'i2', groupId: 'g1', symbol: 'THYAO.IS', displayName: 'THYAO', marketType: 'bist', sortOrder: 1 },
    { id: 'i3', groupId: 'g1', symbol: 'AKBNK.IS', displayName: 'AKBNK', marketType: 'bist', sortOrder: 2 },
    { id: 'i4', groupId: 'g2', symbol: 'BTCUSDT', displayName: 'BTCUSDT', marketType: 'crypto', sortOrder: 0 },
  ];

  it('reorders items within the same group before and after target rows', () => {
    const moveUp = computeWatchlistReorder(sampleItems, 'i3', 'g1', 'i1', 'before');
    const g1Up = moveUp.nextItems
      .filter((i) => i.groupId === 'g1')
      .sort((a, b) => a.sortOrder - b.sortOrder);
    expect(g1Up.map((i) => i.id)).toEqual(['i3', 'i1', 'i2']);
    expect(g1Up.map((i) => i.sortOrder)).toEqual([0, 1, 2]);
    expect(moveUp.updates).toHaveLength(3);

    const moveDown = computeWatchlistReorder(sampleItems, 'i1', 'g1', 'i2', 'after');
    const g1Down = moveDown.nextItems
      .filter((i) => i.groupId === 'g1')
      .sort((a, b) => a.sortOrder - b.sortOrder);
    expect(g1Down.map((i) => i.id)).toEqual(['i2', 'i1', 'i3']);
  });

  it('moves items across groups and into empty groups with sequential sortOrder', () => {
    const cross = computeWatchlistReorder(sampleItems, 'i2', 'g2', 'i4', 'after');
    const g1 = cross.nextItems.filter((i) => i.groupId === 'g1').sort((a, b) => a.sortOrder - b.sortOrder);
    const g2 = cross.nextItems.filter((i) => i.groupId === 'g2').sort((a, b) => a.sortOrder - b.sortOrder);
    expect(g1.map((i) => i.id)).toEqual(['i1', 'i3']);
    expect(g1.map((i) => i.sortOrder)).toEqual([0, 1]);
    expect(g2.map((i) => i.id)).toEqual(['i4', 'i2']);
    expect(g2.map((i) => i.sortOrder)).toEqual([0, 1]);

    // Move into empty group g3 (no targetItemId)
    const intoEmpty = computeWatchlistReorder(sampleItems, 'i4', 'g3');
    expect(intoEmpty.nextItems.filter((i) => i.groupId === 'g3').map((i) => i.id)).toEqual(['i4']);
    expect(intoEmpty.nextItems.filter((i) => i.groupId === 'g2')).toHaveLength(0);

    // No-op when missing or dropped onto itself
    expect(computeWatchlistReorder(sampleItems, 'missing', 'g1').updates).toHaveLength(0);
    expect(computeWatchlistReorder(sampleItems, 'i1', 'g1', 'i1', 'before').updates).toHaveLength(0);
  });
});

describe('Phase 7 — SQLite Persistence for Templates, Defaults, Watchlist & Floating Bar (T7.1–T7.6)', () => {
  it('persists templates, tool defaults, watchlist drag-reorder, and favoritesBarPosition across reopen', async () => {
    const dbPath = createTempDbPath();
    const db1 = new TradingDatabase(dbPath);
    await db1.init();

    // Seeded favoritesBarPosition
    expect(db1.getAppState('favoritesBarPosition')).toEqual({ x: 14, y: 64 });
    db1.setAppState('favoritesBarPosition', { x: 180, y: 92 });

    // Drawing defaults
    db1.setDrawingDefault('frvp', { rowSize: 36, extendPocRight: true, showDevelopingPoc: true });

    // Templates save + overwrite by id
    const tpl: DrawingTemplateRecord = {
      id: 'tpl-frvp-1',
      toolType: 'frvp',
      name: 'Swing Profile',
      style: { rowSize: 40, valueAreaPercent: 75, extendPocRight: true },
      createdAt: 5000,
    };
    db1.saveTemplate(tpl);
    db1.saveTemplate({ ...tpl, style: { rowSize: 48, valueAreaPercent: 70, extendPocRight: true } });

    // Watchlist group + cross-group reorder
    const customGrp = db1.createWatchlistGroup('Watch');
    const wlBefore = db1.getWatchlist();
    const thyao = wlBefore.items.find((i) => i.symbol === 'THYAO.IS')!;
    const { updates } = computeWatchlistReorder(wlBefore.items, thyao.id, customGrp.id);
    db1.reorderWatchlistItems(updates);
    db1.close();

    const db2 = new TradingDatabase(dbPath);
    await db2.init();

    expect(db2.getAppState('favoritesBarPosition')).toEqual({ x: 180, y: 92 });
    const frvpDef = db2.listDrawingDefaults().find((d) => d.toolType === 'frvp');
    expect(frvpDef?.style.rowSize).toBe(36);
    expect(frvpDef?.style.showDevelopingPoc).toBe(true);

    const templates = db2.listTemplates('frvp');
    expect(templates).toHaveLength(1);
    expect(templates[0].name).toBe('Swing Profile');
    expect(templates[0].style.rowSize).toBe(48);

    const wlAfter = db2.getWatchlist();
    const moved = wlAfter.items.find((i) => i.symbol === 'THYAO.IS');
    expect(moved?.groupId).toBe(customGrp.id);
    expect(moved?.sortOrder).toBe(0);

    db2.close();
  });
});
