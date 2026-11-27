import type { WatchlistItem } from '../../shared/types';

export interface WatchlistReorderResult {
  nextItems: WatchlistItem[];
  updates: Array<{ id: string; groupId: string; sortOrder: number }>;
}

/**
 * Computes the updated watchlist item array and minimal persistence updates when dragging an item
 * within a group or across watchlist groups.
 */
export function computeWatchlistReorder(
  items: WatchlistItem[],
  draggedItemId: string,
  targetGroupId: string,
  targetItemId?: string,
  position: 'before' | 'after' = 'before'
): WatchlistReorderResult {
  const dragged = items.find((item) => item.id === draggedItemId);
  if (!dragged || (targetItemId !== undefined && draggedItemId === targetItemId)) {
    return { nextItems: items, updates: [] };
  }

  const sourceGroupId = dragged.groupId;
  const byGroup = new Map<string, WatchlistItem[]>();

  for (const item of items) {
    const list = byGroup.get(item.groupId) ?? [];
    list.push({ ...item });
    byGroup.set(item.groupId, list);
  }

  for (const list of byGroup.values()) {
    list.sort((a, b) => a.sortOrder - b.sortOrder);
  }

  const sourceList = byGroup.get(sourceGroupId) ?? [];
  const nextSourceList = sourceList.filter((item) => item.id !== draggedItemId);
  byGroup.set(sourceGroupId, nextSourceList);

  const targetList = byGroup.get(targetGroupId) ?? [];
  const movedItem: WatchlistItem = { ...dragged, groupId: targetGroupId };

  if (targetItemId !== undefined) {
    const targetIdx = targetList.findIndex((item) => item.id === targetItemId);
    if (targetIdx !== -1) {
      const insertAt = position === 'after' ? targetIdx + 1 : targetIdx;
      targetList.splice(insertAt, 0, movedItem);
    } else {
      targetList.push(movedItem);
    }
  } else {
    targetList.push(movedItem);
  }
  byGroup.set(targetGroupId, targetList);

  const affectedGroups = new Set<string>([sourceGroupId, targetGroupId]);
  const updates: Array<{ id: string; groupId: string; sortOrder: number }> = [];

  for (const groupId of affectedGroups) {
    const list = byGroup.get(groupId) ?? [];
    list.forEach((item, index) => {
      item.sortOrder = index;
      updates.push({ id: item.id, groupId, sortOrder: index });
    });
  }

  const nextItems: WatchlistItem[] = [];
  for (const list of byGroup.values()) {
    nextItems.push(...list);
  }

  return { nextItems, updates };
}
