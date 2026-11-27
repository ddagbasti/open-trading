import {
  Eye,
  EyeOff,
  Lock,
  Magnet,
  Star,
  Trash2,
  Unlock,
} from 'lucide-react';
import { DRAWING_TOOLS, type DrawingToolId } from '../../shared/types';
import { DrawingToolIcon } from './icons/DrawingToolIcons';

interface LeftToolbarProps {
  activeTool: DrawingToolId;
  magnetEnabled: boolean;
  lockAll: boolean;
  hideAll: boolean;
  favorites: DrawingToolId[];
  drawingCount: number;
  onSelectTool: (tool: DrawingToolId) => void;
  onToggleFavorite: (tool: DrawingToolId) => void;
  onToggleMagnet: () => void;
  onToggleLockAll: () => void;
  onToggleHideAll: () => void;
  onRemoveAllDrawings: () => void;
}

export function LeftToolbar({
  activeTool,
  magnetEnabled,
  lockAll,
  hideAll,
  favorites,
  drawingCount,
  onSelectTool,
  onToggleFavorite,
  onToggleMagnet,
  onToggleLockAll,
  onToggleHideAll,
  onRemoveAllDrawings,
}: LeftToolbarProps) {
  return (
    <aside className="left-toolbar" aria-label="Drawing Tools">
      <div className="tool-stack">
        {DRAWING_TOOLS.map((tool, index) => {
          const isFav = favorites.includes(tool.id);
          const showSep = index === 1 || index === 5 || index === 6 || index === 8 || index === 9 || index === 11;

          return (
            <div key={tool.id}>
              {showSep && <div className="tool-separator" />}
              <div className="tool-item-wrap">
                <button
                  className={`tool-btn ${activeTool === tool.id ? 'is-active' : ''}`}
                  onClick={() => onSelectTool(tool.id)}
                  title={tool.label}
                >
                  <DrawingToolIcon tool={tool.id} size={22} />
                </button>
                {tool.id !== 'cursor' && (
                  <button
                    className={`tool-star-btn ${isFav ? 'is-fav' : ''}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      onToggleFavorite(tool.id);
                    }}
                    title={isFav ? 'Remove from Favorites' : 'Add to Favorites'}
                  >
                    <Star size={9} fill={isFav ? 'currentColor' : 'none'} />
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>

      <div className="tool-stack">
        <div className="tool-separator" />
        <button
          className={`tool-btn ${magnetEnabled ? 'is-active' : ''}`}
          onClick={onToggleMagnet}
          title="Weak / Strong Magnet"
        >
          <Magnet size={16} />
        </button>
        <button
          className={`tool-btn ${lockAll ? 'is-active' : ''}`}
          onClick={onToggleLockAll}
          title={lockAll ? 'Unlock All Drawings' : 'Lock All Drawings'}
        >
          {lockAll ? <Lock size={16} /> : <Unlock size={16} />}
        </button>
        <button
          className={`tool-btn ${hideAll ? 'is-active' : ''}`}
          onClick={onToggleHideAll}
          title={hideAll ? 'Show All Drawings' : 'Hide All Drawings'}
        >
          {hideAll ? <EyeOff size={16} /> : <Eye size={16} />}
        </button>
        <button
          className="tool-btn"
          title="Remove All Drawings"
          disabled={drawingCount === 0}
          onClick={onRemoveAllDrawings}
          style={{ opacity: drawingCount === 0 ? 0.4 : 1 }}
        >
          <Trash2 size={16} />
        </button>
      </div>
    </aside>
  );
}
