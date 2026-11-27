import { useEffect, useRef, useState } from 'react';
import { GripVertical } from 'lucide-react';
import { DRAWING_TOOLS, type DrawingToolId } from '../../shared/types';
import { DrawingToolIcon } from './icons/DrawingToolIcons';

interface FloatingFavoritesBarProps {
  favorites: DrawingToolId[];
  activeTool: DrawingToolId;
  position: { x: number; y: number };
  onSelectTool: (tool: DrawingToolId) => void;
  onPositionChange: (pos: { x: number; y: number }) => void;
}

const MARGIN = 8;

export function FloatingFavoritesBar({
  favorites,
  activeTool,
  position,
  onSelectTool,
  onPositionChange,
}: FloatingFavoritesBarProps) {
  const barRef = useRef<HTMLDivElement | null>(null);
  const [localPos, setLocalPos] = useState(position);
  const draggingRef = useRef(false);

  const favTools = favorites
    .filter((id) => id !== 'cursor')
    .map((id) => DRAWING_TOOLS.find((t) => t.id === id))
    .filter((t): t is NonNullable<typeof t> => t !== undefined);

  const clampPosition = (pos: { x: number; y: number }) => {
    const bar = barRef.current;
    const parent = bar?.parentElement;
    if (!bar || !parent) return pos;
    const maxX = Math.max(MARGIN, parent.clientWidth - bar.offsetWidth - MARGIN);
    const maxY = Math.max(MARGIN, parent.clientHeight - bar.offsetHeight - MARGIN);
    return {
      x: Math.round(Math.max(MARGIN, Math.min(maxX, pos.x))),
      y: Math.round(Math.max(MARGIN, Math.min(maxY, pos.y))),
    };
  };

  useEffect(() => {
    if (!draggingRef.current) {
      setLocalPos(clampPosition(position));
    }
  }, [position.x, position.y, favTools.length]);

  useEffect(() => {
    const bar = barRef.current;
    const parent = bar?.parentElement;
    if (!bar || !parent) return;

    const observer = new ResizeObserver(() => {
      if (!draggingRef.current) {
        setLocalPos((prev) => clampPosition(prev));
      }
    });
    observer.observe(parent);
    return () => observer.disconnect();
  }, [favTools.length]);

  if (favTools.length === 0) {
    return null;
  }

  const handleGripPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();

    const startMouseX = e.clientX;
    const startMouseY = e.clientY;
    const startX = localPos.x;
    const startY = localPos.y;
    let latestPos = localPos;
    draggingRef.current = true;

    const handleMove = (moveEvt: PointerEvent) => {
      const dx = moveEvt.clientX - startMouseX;
      const dy = moveEvt.clientY - startMouseY;
      latestPos = clampPosition({ x: startX + dx, y: startY + dy });
      setLocalPos(latestPos);
    };

    const handleUp = () => {
      draggingRef.current = false;
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', handleUp);
      window.removeEventListener('pointercancel', handleUp);
      onPositionChange(latestPos);
    };

    window.addEventListener('pointermove', handleMove);
    window.addEventListener('pointerup', handleUp);
    window.addEventListener('pointercancel', handleUp);
  };

  return (
    <div
      ref={barRef}
      className="floating-favorites-bar"
      style={{ left: localPos.x, top: localPos.y }}
      onPointerDown={(e) => e.stopPropagation()}
      onMouseDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
      onContextMenu={(e) => e.stopPropagation()}
    >
      <div
        className="floating-fav-grip"
        onPointerDown={handleGripPointerDown}
        title="Drag Favorites Toolbar"
      >
        <GripVertical size={13} />
      </div>
      {favTools.map((tool) => (
        <button
          key={tool.id}
          type="button"
          className={`floating-fav-btn ${activeTool === tool.id ? 'is-active' : ''}`}
          onClick={() => onSelectTool(tool.id)}
          title={tool.label}
        >
          <DrawingToolIcon tool={tool.id} size={18} />
        </button>
      ))}
    </div>
  );
}
