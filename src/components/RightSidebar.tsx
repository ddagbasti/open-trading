import { useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  Eye,
  EyeOff,
  FolderPlus,
  Layers,
  List,
  Lock,
  Pencil,
  Plus,
  Settings2,
  Trash2,
  Unlock,
  X,
} from 'lucide-react';
import { isUsdTrySymbol } from '../../shared/symbolUtils';
import {
  DRAWING_TOOLS,
  type DrawingPaneId,
  type DrawingRecord,
  type MarketType,
  type Quote,
  type Timeframe,
  type WatchlistData,
} from '../../shared/types';
import { getDrawingPane } from '../engine/drawingTypes';
import { DrawingToolIcon } from './icons/DrawingToolIcons';

export type SidebarTab = 'watchlist' | 'object_tree';

const PANE_LABEL_MAP: Record<DrawingPaneId, string> = {
  main: 'Main',
  volume: 'VOL',
  rsi: 'RSI',
  obv: 'OBV',
};

interface RightSidebarProps {
  activeTab: SidebarTab;
  selectedSymbol: string;
  timeframe: Timeframe;
  watchlist: WatchlistData;
  quotes: Record<string, Quote>;
  drawings: DrawingRecord[];
  selectedDrawingId: string | null;
  lockAll: boolean;
  hideAll: boolean;
  onTabChange: (tab: SidebarTab) => void;
  onSelectSymbol: (symbol: string, marketLabel: string) => void;
  onOpenSymbolSearch: (targetGroupId?: string) => void;
  onCreateGroup: (name: string) => Promise<void>;
  onRenameGroup: (id: string, name: string) => Promise<void>;
  onDeleteGroup: (id: string) => Promise<void>;
  onRemoveWatchlistItem: (id: string) => Promise<void>;
  onReorderWatchlist: (
    draggedItemId: string,
    targetGroupId: string,
    targetItemId?: string,
    position?: 'before' | 'after'
  ) => Promise<void>;
  onSelectDrawing: (id: string) => void;
  onOpenDrawingSettings: (drawing: DrawingRecord) => void;
  onToggleDrawingLock: (id: string) => void;
  onToggleDrawingVisible: (id: string) => void;
  onDeleteDrawing: (id: string) => void;
  onToggleLockAll: () => void;
  onToggleHideAll: () => void;
  onRemoveAllDrawings: () => void;
}

const MARKET_BADGE_MAP: Record<MarketType, string> = {
  bist: 'BIST',
  crypto: 'CRYPTO',
  us: 'US',
  commodity: 'COMMODITY',
};

function formatPrice(price: number, symbol: string): string {
  if (isUsdTrySymbol(symbol)) {
    return price >= 100 ? `$${price.toFixed(2)}` : `$${price.toFixed(3)}`;
  }
  if (price >= 1000) return price.toLocaleString('en-US', { maximumFractionDigits: 2 });
  if (price >= 1) return price.toFixed(2);
  return price.toFixed(4);
}

export function RightSidebar({
  activeTab,
  selectedSymbol,
  timeframe,
  watchlist,
  quotes,
  drawings,
  selectedDrawingId,
  lockAll,
  hideAll,
  onTabChange,
  onSelectSymbol,
  onOpenSymbolSearch,
  onCreateGroup,
  onRenameGroup,
  onDeleteGroup,
  onRemoveWatchlistItem,
  onReorderWatchlist,
  onSelectDrawing,
  onOpenDrawingSettings,
  onToggleDrawingLock,
  onToggleDrawingVisible,
  onDeleteDrawing,
  onToggleLockAll,
  onToggleHideAll,
  onRemoveAllDrawings,
}: RightSidebarProps) {
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({});
  const [creatingGroup, setCreatingGroup] = useState(false);
  const [newGroupName, setNewGroupName] = useState('');
  const [renamingGroupId, setRenamingGroupId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [confirmDeleteGroupId, setConfirmDeleteGroupId] = useState<string | null>(null);

  const [draggedItemId, setDraggedItemId] = useState<string | null>(null);
  const [dropTarget, setDropTarget] = useState<{
    groupId: string;
    itemId?: string;
    position: 'before' | 'after' | 'into';
  } | null>(null);

  const handleCreateGroupSubmit = async () => {
    const trimmed = newGroupName.trim();
    if (!trimmed) return;
    await onCreateGroup(trimmed);
    setNewGroupName('');
    setCreatingGroup(false);
  };

  const handleRenameSubmit = async (groupId: string) => {
    const trimmed = renameValue.trim();
    if (trimmed) {
      await onRenameGroup(groupId, trimmed);
    }
    setRenamingGroupId(null);
    setRenameValue('');
  };

  const resetDrag = () => {
    setDraggedItemId(null);
    setDropTarget(null);
  };

  const sortedGroups = [...watchlist.groups].sort((a, b) => a.sortOrder - b.sortOrder);

  return (
    <aside className="right-sidebar" aria-label="Watchlist and Object Tree">
      <div className="sidebar-tabs">
        <button
          className={`sidebar-tab ${activeTab === 'watchlist' ? 'is-active' : ''}`}
          onClick={() => onTabChange('watchlist')}
        >
          <List size={14} />
          <span>Watchlist</span>
        </button>
        <button
          className={`sidebar-tab ${activeTab === 'object_tree' ? 'is-active' : ''}`}
          onClick={() => onTabChange('object_tree')}
        >
          <Layers size={14} />
          <span>Object Tree</span>
        </button>
      </div>

      <div className="sidebar-content">
        {activeTab === 'watchlist' ? (
          <div>
            <div className="watchlist-toolbar">
              <button
                type="button"
                className="mini-action-btn"
                onClick={() => onOpenSymbolSearch()}
                title="Add Symbol to Watchlist"
              >
                <Plus size={12} style={{ marginRight: 3, verticalAlign: 'middle' }} />
                Symbol
              </button>
              <button
                type="button"
                className="mini-action-btn"
                onClick={() => {
                  setCreatingGroup((prev) => !prev);
                  setNewGroupName('');
                }}
                title="Create Watchlist Group"
              >
                <FolderPlus size={12} style={{ marginRight: 3, verticalAlign: 'middle' }} />
                Group
              </button>
            </div>

            {creatingGroup && (
              <div className="watchlist-inline-form">
                <input
                  autoFocus
                  type="text"
                  className="quick-bar-input"
                  style={{ flex: 1 }}
                  placeholder="Group name..."
                  value={newGroupName}
                  onChange={(e) => setNewGroupName(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      void handleCreateGroupSubmit();
                    } else if (e.key === 'Escape') {
                      e.preventDefault();
                      setCreatingGroup(false);
                    }
                  }}
                />
                <button
                  type="button"
                  className="mini-action-btn"
                  disabled={!newGroupName.trim()}
                  onClick={() => void handleCreateGroupSubmit()}
                >
                  Add
                </button>
                <button
                  type="button"
                  className="object-tree-btn"
                  onClick={() => setCreatingGroup(false)}
                  title="Cancel"
                >
                  <X size={12} />
                </button>
              </div>
            )}

            <div className="watchlist-header">
              <span>Symbol</span>
              <span style={{ textAlign: 'right' }}>Last</span>
              <span style={{ textAlign: 'right' }}>Chg %</span>
            </div>

            {sortedGroups.map((group) => {
              const items = watchlist.items
                .filter((item) => item.groupId === group.id)
                .sort((a, b) => a.sortOrder - b.sortOrder);
              const isCollapsed = collapsedGroups[group.id] === true;
              const isGroupDropTarget =
                dropTarget?.groupId === group.id && dropTarget.position === 'into';
              const canDeleteGroup = sortedGroups.length > 1;

              return (
                <div key={group.id}>
                  <div
                    className={`watchlist-group-header ${isGroupDropTarget ? 'is-drop-target' : ''}`}
                    onDragOver={(e) => {
                      if (!draggedItemId) return;
                      e.preventDefault();
                      e.dataTransfer.dropEffect = 'move';
                      setDropTarget({ groupId: group.id, position: 'into' });
                    }}
                    onDragLeave={() => {
                      if (dropTarget?.groupId === group.id && dropTarget.position === 'into') {
                        setDropTarget(null);
                      }
                    }}
                    onDrop={(e) => {
                      e.preventDefault();
                      const id = draggedItemId || e.dataTransfer.getData('text/plain');
                      if (id) {
                        void onReorderWatchlist(id, group.id);
                      }
                      resetDrag();
                    }}
                  >
                    <button
                      type="button"
                      className="watchlist-group-toggle"
                      onClick={() =>
                        setCollapsedGroups((prev) => ({
                          ...prev,
                          [group.id]: !prev[group.id],
                        }))
                      }
                    >
                      {isCollapsed ? <ChevronRight size={13} /> : <ChevronDown size={13} />}
                    </button>

                    {renamingGroupId === group.id ? (
                      <input
                        autoFocus
                        type="text"
                        className="quick-bar-input"
                        style={{ flex: 1, height: 20, fontSize: 11 }}
                        value={renameValue}
                        onChange={(e) => setRenameValue(e.target.value)}
                        onBlur={() => void handleRenameSubmit(group.id)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            void handleRenameSubmit(group.id);
                          } else if (e.key === 'Escape') {
                            e.preventDefault();
                            setRenamingGroupId(null);
                          }
                        }}
                      />
                    ) : (
                      <span
                        className="watchlist-group-title-text"
                        onDoubleClick={() => {
                          setRenamingGroupId(group.id);
                          setRenameValue(group.name);
                        }}
                      >
                        {group.name}
                        <span className="watchlist-group-count"> ({items.length})</span>
                      </span>
                    )}

                    <div className="watchlist-group-actions">
                      <button
                        type="button"
                        className="object-tree-btn"
                        title={`Add Symbol to ${group.name}`}
                        onClick={() => onOpenSymbolSearch(group.id)}
                      >
                        <Plus size={12} />
                      </button>
                      <button
                        type="button"
                        className="object-tree-btn"
                        title="Rename Group"
                        onClick={() => {
                          setRenamingGroupId(group.id);
                          setRenameValue(group.name);
                        }}
                      >
                        <Pencil size={11} />
                      </button>
                      {canDeleteGroup &&
                        (confirmDeleteGroupId === group.id ? (
                          <button
                            type="button"
                            className="watchlist-confirm-del"
                            onClick={() => {
                              setConfirmDeleteGroupId(null);
                              void onDeleteGroup(group.id);
                            }}
                            title="Confirm Delete Group"
                          >
                            Confirm
                          </button>
                        ) : (
                          <button
                            type="button"
                            className="object-tree-btn"
                            title="Delete Group"
                            onClick={() => {
                              if (items.length === 0) {
                                void onDeleteGroup(group.id);
                              } else {
                                setConfirmDeleteGroupId(group.id);
                              }
                            }}
                          >
                            <Trash2 size={11} />
                          </button>
                        ))}
                    </div>
                  </div>

                  {!isCollapsed &&
                    (items.length === 0 ? (
                      <div
                        className={`watchlist-empty-drop ${isGroupDropTarget ? 'is-drop-target' : ''}`}
                        onDragOver={(e) => {
                          if (!draggedItemId) return;
                          e.preventDefault();
                          setDropTarget({ groupId: group.id, position: 'into' });
                        }}
                        onDrop={(e) => {
                          e.preventDefault();
                          const id = draggedItemId || e.dataTransfer.getData('text/plain');
                          if (id) {
                            void onReorderWatchlist(id, group.id);
                          }
                          resetDrag();
                        }}
                      >
                        Drop symbols here or click +
                      </div>
                    ) : (
                      items.map((item) => {
                        const q = quotes[item.symbol];
                        const chgClass = q
                          ? q.changePercent > 0
                            ? 'is-up'
                            : q.changePercent < 0
                              ? 'is-down'
                              : ''
                          : '';
                        const isDragging = draggedItemId === item.id;
                        const isDropBefore =
                          dropTarget?.itemId === item.id && dropTarget.position === 'before';
                        const isDropAfter =
                          dropTarget?.itemId === item.id && dropTarget.position === 'after';

                        return (
                          <div
                            key={item.id}
                            role="button"
                            tabIndex={0}
                            draggable
                            className={`watchlist-row ${
                              selectedSymbol === item.symbol ? 'is-active' : ''
                            } ${isDragging ? 'is-dragging' : ''} ${
                              isDropBefore ? 'drop-before' : ''
                            } ${isDropAfter ? 'drop-after' : ''}`}
                            onClick={() =>
                              onSelectSymbol(
                                item.symbol,
                                MARKET_BADGE_MAP[item.marketType] ?? 'MARKET'
                              )
                            }
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault();
                                onSelectSymbol(
                                  item.symbol,
                                  MARKET_BADGE_MAP[item.marketType] ?? 'MARKET'
                                );
                              }
                            }}
                            onDragStart={(e) => {
                              setDraggedItemId(item.id);
                              e.dataTransfer.effectAllowed = 'move';
                              e.dataTransfer.setData('text/plain', item.id);
                            }}
                            onDragOver={(e) => {
                              if (!draggedItemId || draggedItemId === item.id) return;
                              e.preventDefault();
                              e.dataTransfer.dropEffect = 'move';
                              const rect = e.currentTarget.getBoundingClientRect();
                              const pos =
                                e.clientY - rect.top < rect.height / 2 ? 'before' : 'after';
                              setDropTarget({
                                groupId: group.id,
                                itemId: item.id,
                                position: pos,
                              });
                            }}
                            onDrop={(e) => {
                              e.preventDefault();
                              e.stopPropagation();
                              const id = draggedItemId || e.dataTransfer.getData('text/plain');
                              if (id && id !== item.id) {
                                const pos =
                                  dropTarget?.itemId === item.id &&
                                  dropTarget.position === 'after'
                                    ? 'after'
                                    : 'before';
                                void onReorderWatchlist(id, group.id, item.id, pos);
                              }
                              resetDrag();
                            }}
                            onDragEnd={resetDrag}
                            title={item.symbol}
                          >
                            <span className="watchlist-sym">{item.displayName}</span>
                            <span className="watchlist-num">
                              {q ? formatPrice(q.price, item.symbol) : '—'}
                            </span>
                            <span className={`watchlist-num ${chgClass}`}>
                              {q
                                ? `${q.changePercent >= 0 ? '+' : ''}${q.changePercent.toFixed(2)}%`
                                : '—'}
                            </span>
                            <button
                              type="button"
                              className="watchlist-remove-btn"
                              title={`Remove ${item.displayName}`}
                              onClick={(e) => {
                                e.stopPropagation();
                                void onRemoveWatchlistItem(item.id);
                              }}
                            >
                              <X size={11} />
                            </button>
                          </div>
                        );
                      })
                    ))}
                </div>
              );
            })}
          </div>
        ) : (
          <div>
            <div className="object-tree-toolbar">
              <span className="object-tree-count">Drawings ({drawings.length})</span>
              <div className="object-tree-actions">
                <button
                  type="button"
                  className={`object-tree-btn ${lockAll ? 'is-active' : ''}`}
                  onClick={onToggleLockAll}
                  title={lockAll ? 'Unlock All Drawings' : 'Lock All Drawings'}
                >
                  {lockAll ? <Lock size={12} /> : <Unlock size={12} />}
                </button>
                <button
                  type="button"
                  className={`object-tree-btn ${hideAll ? 'is-active' : ''}`}
                  onClick={onToggleHideAll}
                  title={hideAll ? 'Show All Drawings' : 'Hide All Drawings'}
                >
                  {hideAll ? <EyeOff size={12} /> : <Eye size={12} />}
                </button>
                <button
                  type="button"
                  className="object-tree-btn"
                  disabled={drawings.length === 0}
                  onClick={onRemoveAllDrawings}
                  title="Remove All Drawings"
                  style={{ opacity: drawings.length === 0 ? 0.4 : 1 }}
                >
                  <Trash2 size={12} />
                </button>
              </div>
            </div>

            {drawings.length === 0 ? (
              <div className="empty-state">
                No drawings on <strong>{selectedSymbol}</strong> yet.
              </div>
            ) : (
              <div className="object-tree-list">
                {[...drawings].reverse().map((drawing) => {
                  const meta = DRAWING_TOOLS.find((t) => t.id === drawing.toolType);
                  const pane = getDrawingPane(drawing);
                  const isIndicatorPane =
                    drawing.toolType !== 'vertical_line' && pane !== 'main';
                  const isOtherTimeframe =
                    isIndicatorPane &&
                    Boolean(drawing.timeframe) &&
                    drawing.timeframe !== timeframe;
                  const paneBadge = isIndicatorPane
                    ? drawing.timeframe
                      ? `${PANE_LABEL_MAP[pane]} · ${drawing.timeframe}`
                      : PANE_LABEL_MAP[pane]
                    : '';
                  const subText =
                    drawing.toolType === 'horizontal_line' && drawing.style.label
                      ? String(drawing.style.label)
                      : drawing.toolType === 'text' && drawing.style.text
                        ? String(drawing.style.text)
                        : '';
                  return (
                    <div
                      key={drawing.id}
                      className={`object-tree-row ${
                        selectedDrawingId === drawing.id ? 'is-active' : ''
                      } ${!drawing.visible ? 'is-hidden' : ''} ${
                        isOtherTimeframe ? 'is-other-tf' : ''
                      }`}
                      title={
                        isOtherTimeframe
                          ? `Drawn on ${drawing.timeframe} timeframe (${PANE_LABEL_MAP[pane]})`
                          : undefined
                      }
                      onClick={() => onSelectDrawing(drawing.id)}
                      onDoubleClick={() => onOpenDrawingSettings(drawing)}
                    >
                      <span className="object-tree-icon">
                        <DrawingToolIcon tool={drawing.toolType} size={16} />
                      </span>
                      <div className="object-tree-info">
                        <div className="object-tree-title-line">
                          <span className="object-tree-name">{meta?.label ?? drawing.toolType}</span>
                          {paneBadge && (
                            <span
                              className={`object-tree-pane-badge ${
                                isOtherTimeframe ? 'is-other-tf' : ''
                              }`}
                            >
                              {paneBadge}
                            </span>
                          )}
                        </div>
                        {subText && <span className="object-tree-sub">{subText}</span>}
                      </div>
                      <div
                        className="object-tree-actions"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <button
                          type="button"
                          className="object-tree-btn"
                          onClick={() => onOpenDrawingSettings(drawing)}
                          title="Settings"
                        >
                          <Settings2 size={12} />
                        </button>
                        <button
                          type="button"
                          className="object-tree-btn"
                          onClick={() => onToggleDrawingLock(drawing.id)}
                          title={drawing.locked ? 'Unlock' : 'Lock'}
                        >
                          {drawing.locked ? <Lock size={12} /> : <Unlock size={12} />}
                        </button>
                        <button
                          type="button"
                          className="object-tree-btn"
                          onClick={() => onToggleDrawingVisible(drawing.id)}
                          title={drawing.visible ? 'Hide' : 'Show'}
                        >
                          {drawing.visible ? <Eye size={12} /> : <EyeOff size={12} />}
                        </button>
                        <button
                          type="button"
                          className="object-tree-btn"
                          onClick={() => onDeleteDrawing(drawing.id)}
                          title="Delete"
                        >
                          <Trash2 size={12} />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>
    </aside>
  );
}
