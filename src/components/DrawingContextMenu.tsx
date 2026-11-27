import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bookmark,
  ChevronRight,
  Copy,
  Eye,
  EyeOff,
  Lock,
  Settings2,
  Trash2,
  Unlock,
} from 'lucide-react';
import type { DrawingRecord, DrawingTemplateRecord } from '../../shared/types';

interface DrawingContextMenuProps {
  x: number;
  y: number;
  drawing: DrawingRecord;
  templates: DrawingTemplateRecord[];
  onClose: () => void;
  onOpenSettings: (drawing: DrawingRecord) => void;
  onApplyTemplate: (drawingId: string, template: DrawingTemplateRecord) => void;
  onRequestSaveTemplate: (drawing: DrawingRecord) => void;
  onDeleteTemplate: (id: string) => Promise<void>;
  onClone: (drawing: DrawingRecord) => void;
  onToggleLock: (id: string) => void;
  onToggleVisible: (id: string) => void;
  onDelete: (id: string) => void;
}

export function DrawingContextMenu({
  x,
  y,
  drawing,
  templates,
  onClose,
  onOpenSettings,
  onApplyTemplate,
  onRequestSaveTemplate,
  onDeleteTemplate,
  onClone,
  onToggleLock,
  onToggleVisible,
  onDelete,
}: DrawingContextMenuProps) {
  const menuRef = useRef<HTMLDivElement | null>(null);
  const [tplSubOpen, setTplSubOpen] = useState(false);

  const toolTemplates = useMemo(
    () => templates.filter((t) => t.toolType === drawing.toolType),
    [drawing.toolType, templates]
  );

  useEffect(() => {
    const handleOutside = (e: Event) => {
      if (menuRef.current && e.target instanceof Node && menuRef.current.contains(e.target)) {
        return;
      }
      onClose();
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    const handleWindowEvent = () => onClose();

    window.addEventListener('pointerdown', handleOutside, true);
    window.addEventListener('mousedown', handleOutside, true);
    window.addEventListener('keydown', handleKey, true);
    window.addEventListener('resize', handleWindowEvent);
    window.addEventListener('blur', handleWindowEvent);

    return () => {
      window.removeEventListener('pointerdown', handleOutside, true);
      window.removeEventListener('mousedown', handleOutside, true);
      window.removeEventListener('keydown', handleKey, true);
      window.removeEventListener('resize', handleWindowEvent);
      window.removeEventListener('blur', handleWindowEvent);
    };
  }, [onClose]);

  const menuW = 210;
  const menuH = 240;
  const clampedX = Math.max(8, Math.min(window.innerWidth - menuW - 8, x));
  const clampedY = Math.max(8, Math.min(window.innerHeight - menuH - 8, y));
  const flipSubLeft = clampedX + menuW + 190 > window.innerWidth;

  return (
    <div
      ref={menuRef}
      className="context-menu"
      style={{ left: clampedX, top: clampedY }}
      onPointerDown={(e) => e.stopPropagation()}
      onMouseDown={(e) => e.stopPropagation()}
      onContextMenu={(e) => {
        e.preventDefault();
        e.stopPropagation();
      }}
    >
      <button
        type="button"
        className="context-menu-item"
        onClick={() => {
          onOpenSettings(drawing);
          onClose();
        }}
      >
        <Settings2 size={14} />
        <span>Settings...</span>
      </button>

      <div
        className="context-menu-subwrap"
        onMouseEnter={() => setTplSubOpen(true)}
        onMouseLeave={() => setTplSubOpen(false)}
      >
        <button
          type="button"
          className="context-menu-item"
          onClick={() => setTplSubOpen((prev) => !prev)}
        >
          <Bookmark size={14} />
          <span style={{ flex: 1 }}>Templates</span>
          <ChevronRight size={13} />
        </button>

        {tplSubOpen && (
          <div
            className={`context-menu context-menu-submenu ${flipSubLeft ? 'is-left' : ''}`}
          >
            <button
              type="button"
              className="context-menu-item"
              onClick={() => {
                onRequestSaveTemplate(drawing);
                onClose();
              }}
            >
              <span>Save as Template...</span>
            </button>
            <div className="context-menu-divider" />
            {toolTemplates.length === 0 ? (
              <div className="templates-empty">No saved templates</div>
            ) : (
              toolTemplates.map((tpl) => (
                <div key={tpl.id} className="context-menu-tpl-row">
                  <button
                    type="button"
                    className="context-menu-item"
                    style={{ flex: 1 }}
                    onClick={() => {
                      onApplyTemplate(drawing.id, tpl);
                      onClose();
                    }}
                  >
                    <span className="context-menu-tpl-name">{tpl.name}</span>
                  </button>
                  <button
                    type="button"
                    className="object-tree-btn"
                    title="Delete Template"
                    onClick={(e) => {
                      e.stopPropagation();
                      void onDeleteTemplate(tpl.id);
                    }}
                  >
                    <Trash2 size={12} />
                  </button>
                </div>
              ))
            )}
          </div>
        )}
      </div>

      <div className="context-menu-divider" />

      <button
        type="button"
        className="context-menu-item"
        onClick={() => {
          onClone(drawing);
          onClose();
        }}
      >
        <Copy size={14} />
        <span>Clone</span>
      </button>

      <button
        type="button"
        className="context-menu-item"
        onClick={() => {
          onToggleLock(drawing.id);
          onClose();
        }}
      >
        {drawing.locked ? <Unlock size={14} /> : <Lock size={14} />}
        <span>{drawing.locked ? 'Unlock' : 'Lock'}</span>
      </button>

      <button
        type="button"
        className="context-menu-item"
        onClick={() => {
          onToggleVisible(drawing.id);
          onClose();
        }}
      >
        {drawing.visible ? <EyeOff size={14} /> : <Eye size={14} />}
        <span>{drawing.visible ? 'Hide' : 'Show'}</span>
      </button>

      <div className="context-menu-divider" />

      <button
        type="button"
        className="context-menu-item is-danger"
        onClick={() => {
          onDelete(drawing.id);
          onClose();
        }}
      >
        <Trash2 size={14} />
        <span>Delete</span>
      </button>
    </div>
  );
}
