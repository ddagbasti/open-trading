import { useEffect, useMemo, useState } from 'react';
import {
  Bookmark,
  Eye,
  EyeOff,
  Lock,
  Plus,
  Settings2,
  SlidersHorizontal,
  Trash2,
  Unlock,
} from 'lucide-react';
import {
  DRAWING_TOOLS,
  type DrawingRecord,
  type DrawingTemplateRecord,
} from '../../shared/types';
import { toHexColor } from '../engine/drawingActions';
import {
  computePositionMetrics,
  DEFAULT_FIB_LEVELS,
  type FibLevelConfig,
  type LineStyleType,
} from '../engine/drawingTypes';

interface DrawingQuickBarProps {
  drawing: DrawingRecord;
  templates: DrawingTemplateRecord[];
  onUpdateStyle: (id: string, patch: Record<string, unknown>, persistDefault?: boolean) => void;
  onOpenSettings: (drawing: DrawingRecord) => void;
  onApplyTemplate: (drawingId: string, template: DrawingTemplateRecord) => void;
  onRequestSaveTemplate: (drawing: DrawingRecord) => void;
  onDeleteTemplate: (id: string) => Promise<void>;
  onToggleLock: (id: string) => void;
  onToggleVisible: (id: string) => void;
  onDelete: (id: string) => void;
}

export function DrawingQuickBar({
  drawing,
  templates,
  onUpdateStyle,
  onOpenSettings,
  onApplyTemplate,
  onRequestSaveTemplate,
  onDeleteTemplate,
  onToggleLock,
  onToggleVisible,
  onDelete,
}: DrawingQuickBarProps) {
  const [fibMenuOpen, setFibMenuOpen] = useState(false);
  const [tplMenuOpen, setTplMenuOpen] = useState(false);

  useEffect(() => {
    setFibMenuOpen(false);
    setTplMenuOpen(false);
  }, [drawing.id]);

  const toolTemplates = useMemo(
    () => templates.filter((t) => t.toolType === drawing.toolType),
    [drawing.toolType, templates]
  );

  const toolLabel =
    DRAWING_TOOLS.find((t) => t.id === drawing.toolType)?.shortLabel ?? drawing.toolType;

  const tool = drawing.toolType;
  const hasStrokeControls =
    tool === 'trend_line' ||
    tool === 'horizontal_line' ||
    tool === 'vertical_line' ||
    tool === 'parallel_channel' ||
    tool === 'rectangle';

  const currentColor = toHexColor(drawing.style.color, '#2962ff');
  const currentWidth = Number(drawing.style.lineWidth ?? 1.5);
  const currentLineStyle = String(drawing.style.lineStyle ?? 'solid') as LineStyleType;

  const fibLevels: FibLevelConfig[] = Array.isArray(drawing.style.levels)
    ? (drawing.style.levels as FibLevelConfig[])
    : DEFAULT_FIB_LEVELS.map((l) => ({ ...l }));

  const posMetrics =
    (tool === 'long_position' || tool === 'short_position') && drawing.points.length >= 3
      ? computePositionMetrics(
          tool === 'long_position' ? 'long' : 'short',
          drawing.points[0].price,
          drawing.points[1].price,
          drawing.points[2].price,
          Number(drawing.style.accountSize ?? 10000),
          Number(drawing.style.riskPercent ?? 1)
        )
      : null;

  return (
    <div
      className="drawing-quick-bar"
      onPointerDown={(e) => e.stopPropagation()}
      onMouseDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
    >
      <span className="quick-bar-title">{toolLabel}</span>
      <div className="quick-bar-divider" />

      {hasStrokeControls && (
        <>
          <input
            type="color"
            className="ind-color-input"
            style={{ width: 22, height: 22 }}
            value={currentColor}
            title="Stroke Color"
            onChange={(e) => {
              const color = e.target.value;
              const patch: Record<string, unknown> = { color };
              if (tool === 'parallel_channel' || tool === 'rectangle') {
                patch.fillColor = color;
              }
              onUpdateStyle(drawing.id, patch, true);
            }}
          />

          <div className="quick-bar-group">
            {[1, 2, 3].map((w) => (
              <button
                key={w}
                type="button"
                className={`quick-bar-btn ${Math.round(currentWidth) === w ? 'is-active' : ''}`}
                onClick={() => onUpdateStyle(drawing.id, { lineWidth: w }, true)}
                title={`Line Width ${w}px`}
              >
                {w}px
              </button>
            ))}
          </div>

          <select
            className="ind-select"
            style={{ height: 22, fontSize: 11 }}
            value={currentLineStyle}
            onChange={(e) => onUpdateStyle(drawing.id, { lineStyle: e.target.value }, true)}
            title="Line Style"
          >
            <option value="solid">Solid</option>
            <option value="dashed">Dashed</option>
            <option value="dotted">Dotted</option>
          </select>
        </>
      )}

      {(tool === 'trend_line' || tool === 'parallel_channel' || tool === 'rectangle') && (
        <div className="quick-bar-group">
          <button
            type="button"
            className={`quick-bar-btn ${drawing.style.extendLeft === true ? 'is-active' : ''}`}
            onClick={() =>
              onUpdateStyle(drawing.id, { extendLeft: drawing.style.extendLeft !== true }, true)
            }
            title="Extend Left"
          >
            Ext L
          </button>
          <button
            type="button"
            className={`quick-bar-btn ${drawing.style.extendRight === true ? 'is-active' : ''}`}
            onClick={() =>
              onUpdateStyle(drawing.id, { extendRight: drawing.style.extendRight !== true }, true)
            }
            title="Extend Right"
          >
            Ext R
          </button>
        </div>
      )}

      {tool === 'parallel_channel' && (
        <button
          type="button"
          className={`quick-bar-btn ${drawing.style.showMiddleLine !== false ? 'is-active' : ''}`}
          onClick={() =>
            onUpdateStyle(
              drawing.id,
              { showMiddleLine: drawing.style.showMiddleLine === false },
              true
            )
          }
          title="Toggle Middle Line"
        >
          Mid
        </button>
      )}

      {tool === 'horizontal_line' && (
        <input
          type="text"
          className="quick-bar-input"
          style={{ width: 120 }}
          placeholder="Label..."
          value={String(drawing.style.label ?? '')}
          onChange={(e) => onUpdateStyle(drawing.id, { label: e.target.value }, false)}
          title="Horizontal Line Label"
        />
      )}

      {tool === 'rectangle' && (
        <label className="quick-bar-field" title="Fill Opacity %">
          <span>Fill</span>
          <input
            type="number"
            min={0}
            max={80}
            step={5}
            className="quick-bar-input"
            style={{ width: 46 }}
            value={Math.round(Number(drawing.style.fillOpacity ?? 0.18) * 100)}
            onChange={(e) => {
              const pct = Math.max(0, Math.min(80, Number(e.target.value) || 0));
              onUpdateStyle(drawing.id, { fillOpacity: pct / 100 }, true);
            }}
          />
          <span>%</span>
        </label>
      )}

      {tool === 'text' && (
        <>
          <input
            type="color"
            className="ind-color-input"
            style={{ width: 22, height: 22 }}
            value={toHexColor(drawing.style.color, '#d1d4dc')}
            title="Text Color"
            onChange={(e) => onUpdateStyle(drawing.id, { color: e.target.value }, true)}
          />
          <input
            type="text"
            className="quick-bar-input"
            style={{ width: 140 }}
            value={String(drawing.style.text ?? '')}
            onChange={(e) => onUpdateStyle(drawing.id, { text: e.target.value }, false)}
            title="Note Text"
          />
          <select
            className="ind-select"
            style={{ height: 22, fontSize: 11 }}
            value={Number(drawing.style.fontSize ?? 13)}
            onChange={(e) =>
              onUpdateStyle(drawing.id, { fontSize: Number(e.target.value) }, true)
            }
            title="Font Size"
          >
            <option value={11}>11px</option>
            <option value={13}>13px</option>
            <option value={16}>16px</option>
            <option value={20}>20px</option>
          </select>
        </>
      )}

      {tool === 'fib_retracement' && (
        <div className="quick-bar-group" style={{ position: 'relative' }}>
          <button
            type="button"
            className={`quick-bar-btn ${drawing.style.extendRight === true ? 'is-active' : ''}`}
            onClick={() =>
              onUpdateStyle(drawing.id, { extendRight: drawing.style.extendRight !== true }, true)
            }
            title="Extend Levels Right"
          >
            Ext R
          </button>
          <button
            type="button"
            className={`quick-bar-btn ${fibMenuOpen ? 'is-active' : ''}`}
            onClick={() => {
              setFibMenuOpen((prev) => !prev);
              setTplMenuOpen(false);
            }}
            title="Customize Fibonacci Levels"
          >
            <SlidersHorizontal size={12} />
            <span>Levels</span>
          </button>

          {fibMenuOpen && (
            <div className="fib-levels-popover">
              <div className="fib-levels-header">
                <span>Fibonacci Levels</span>
                <button
                  type="button"
                  className="mini-action-btn"
                  onClick={() => {
                    const next = [...fibLevels, { level: 0.886, color: '#2962ff', enabled: true }];
                    onUpdateStyle(drawing.id, { levels: next }, true);
                  }}
                >
                  <Plus size={11} /> Add
                </button>
              </div>
              <div className="fib-levels-list">
                {fibLevels.map((lvl, idx) => (
                  <div key={idx} className="fib-level-row">
                    <input
                      type="checkbox"
                      checked={lvl.enabled}
                      onChange={(e) => {
                        const next = fibLevels.map((item, i) =>
                          i === idx ? { ...item, enabled: e.target.checked } : item
                        );
                        onUpdateStyle(drawing.id, { levels: next }, true);
                      }}
                    />
                    <input
                      type="number"
                      step="0.001"
                      className="quick-bar-input"
                      style={{ width: 66 }}
                      value={lvl.level}
                      onChange={(e) => {
                        const val = parseFloat(e.target.value);
                        if (Number.isNaN(val)) return;
                        const next = fibLevels.map((item, i) =>
                          i === idx ? { ...item, level: val } : item
                        );
                        onUpdateStyle(drawing.id, { levels: next }, true);
                      }}
                    />
                    <input
                      type="color"
                      className="ind-color-input"
                      style={{ width: 22, height: 22 }}
                      value={toHexColor(lvl.color, '#787b86')}
                      onChange={(e) => {
                        const next = fibLevels.map((item, i) =>
                          i === idx ? { ...item, color: e.target.value } : item
                        );
                        onUpdateStyle(drawing.id, { levels: next }, true);
                      }}
                    />
                    <button
                      type="button"
                      className="quick-bar-btn"
                      title="Remove Level"
                      onClick={() => {
                        if (fibLevels.length <= 1) return;
                        const next = fibLevels.filter((_, i) => i !== idx);
                        onUpdateStyle(drawing.id, { levels: next }, true);
                      }}
                    >
                      <Trash2 size={11} />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {(tool === 'frvp' || tool === 'avp') && (
        <div className="quick-bar-group">
          <label className="quick-bar-field" title="Number of Profile Rows">
            <span>Rows</span>
            <input
              type="number"
              min={5}
              max={200}
              step={4}
              className="quick-bar-input"
              style={{ width: 52 }}
              value={Number(drawing.style.rowSize ?? 24)}
              onChange={(e) => {
                const val = Math.max(5, Math.min(200, Math.round(Number(e.target.value) || 24)));
                onUpdateStyle(drawing.id, { rowSize: val }, true);
              }}
            />
          </label>
          <label className="quick-bar-field" title="Value Area %">
            <span>VA %</span>
            <input
              type="number"
              min={10}
              max={99}
              step={5}
              className="quick-bar-input"
              style={{ width: 48 }}
              value={Number(drawing.style.valueAreaPercent ?? 70)}
              onChange={(e) => {
                const val = Math.max(10, Math.min(99, Number(e.target.value) || 70));
                onUpdateStyle(drawing.id, { valueAreaPercent: val }, true);
              }}
            />
          </label>
          <input
            type="color"
            className="ind-color-input"
            style={{ width: 22, height: 22 }}
            value={toHexColor(drawing.style.upColor, '#2962ff')}
            title="Up Volume Color"
            onChange={(e) => onUpdateStyle(drawing.id, { upColor: e.target.value }, true)}
          />
          <input
            type="color"
            className="ind-color-input"
            style={{ width: 22, height: 22 }}
            value={toHexColor(drawing.style.downColor, '#f5c542')}
            title="Down Volume Color"
            onChange={(e) => onUpdateStyle(drawing.id, { downColor: e.target.value }, true)}
          />
          <input
            type="color"
            className="ind-color-input"
            style={{ width: 22, height: 22 }}
            value={toHexColor(drawing.style.pocColor, '#f23645')}
            title="POC Color"
            onChange={(e) => onUpdateStyle(drawing.id, { pocColor: e.target.value }, true)}
          />
          <button
            type="button"
            className={`quick-bar-btn ${drawing.style.showPoc !== false ? 'is-active' : ''}`}
            onClick={() =>
              onUpdateStyle(drawing.id, { showPoc: drawing.style.showPoc === false }, true)
            }
            title="Show POC Line"
          >
            POC
          </button>
          <button
            type="button"
            className={`quick-bar-btn ${
              drawing.style.showValueAreaLines !== false ? 'is-active' : ''
            }`}
            onClick={() =>
              onUpdateStyle(
                drawing.id,
                { showValueAreaLines: drawing.style.showValueAreaLines === false },
                true
              )
            }
            title="Show VAH / VAL Lines"
          >
            VA
          </button>
          <button
            type="button"
            className={`quick-bar-btn ${drawing.style.extendPocRight === true ? 'is-active' : ''}`}
            onClick={() =>
              onUpdateStyle(
                drawing.id,
                { extendPocRight: drawing.style.extendPocRight !== true },
                true
              )
            }
            title="Extend POC Right"
          >
            Ext POC
          </button>
          <button
            type="button"
            className={`quick-bar-btn ${drawing.style.extendVaRight === true ? 'is-active' : ''}`}
            onClick={() =>
              onUpdateStyle(
                drawing.id,
                { extendVaRight: drawing.style.extendVaRight !== true },
                true
              )
            }
            title="Extend Value Area Right"
          >
            Ext VA
          </button>
          <button
            type="button"
            className={`quick-bar-btn ${
              drawing.style.showDevelopingPoc === true ? 'is-active' : ''
            }`}
            onClick={() =>
              onUpdateStyle(
                drawing.id,
                { showDevelopingPoc: drawing.style.showDevelopingPoc !== true },
                true
              )
            }
            title="Show Developing POC"
          >
            Dev POC
          </button>
        </div>
      )}

      {(tool === 'long_position' || tool === 'short_position') && (
        <div className="quick-bar-group">
          <label className="quick-bar-field">
            <span>Acct $</span>
            <input
              type="number"
              min={1}
              step={100}
              className="quick-bar-input"
              style={{ width: 72 }}
              value={Number(drawing.style.accountSize ?? 10000)}
              onChange={(e) => {
                const val = Math.max(0, Number(e.target.value) || 0);
                onUpdateStyle(drawing.id, { accountSize: val }, true);
              }}
            />
          </label>
          <label className="quick-bar-field">
            <span>Risk %</span>
            <input
              type="number"
              min={0.1}
              max={100}
              step={0.25}
              className="quick-bar-input"
              style={{ width: 52 }}
              value={Number(drawing.style.riskPercent ?? 1)}
              onChange={(e) => {
                const val = Math.max(0, Math.min(100, Number(e.target.value) || 0));
                onUpdateStyle(drawing.id, { riskPercent: val }, true);
              }}
            />
          </label>
          {posMetrics && (
            <span className="quick-bar-stat">
              Qty {posMetrics.qty >= 1 ? posMetrics.qty.toFixed(2) : posMetrics.qty.toFixed(4)} ·
              R:R {posMetrics.rrRatio.toFixed(2)}
            </span>
          )}
        </div>
      )}

      <div className="quick-bar-divider" />

      <div style={{ position: 'relative' }}>
        <button
          type="button"
          className={`quick-bar-btn ${tplMenuOpen ? 'is-active' : ''}`}
          onClick={() => {
            setTplMenuOpen((prev) => !prev);
            setFibMenuOpen(false);
          }}
          title="Drawing Templates"
        >
          <Bookmark size={12} />
          <span>Templates</span>
        </button>

        {tplMenuOpen && (
          <div className="fib-levels-popover" style={{ left: 'auto', right: 0, width: 200 }}>
            <button
              type="button"
              className="templates-popover-item"
              onClick={() => {
                setTplMenuOpen(false);
                onRequestSaveTemplate(drawing);
              }}
            >
              Save as Template...
            </button>
            <div className="context-menu-divider" />
            {toolTemplates.length === 0 ? (
              <div className="templates-empty">No saved templates</div>
            ) : (
              <div className="templates-popover-list">
                {toolTemplates.map((tpl) => (
                  <div key={tpl.id} className="templates-popover-row">
                    <button
                      type="button"
                      className="templates-popover-item"
                      style={{ flex: 1 }}
                      onClick={() => {
                        onApplyTemplate(drawing.id, tpl);
                        setTplMenuOpen(false);
                      }}
                    >
                      {tpl.name}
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
                      <Trash2 size={11} />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      <button
        type="button"
        className="quick-bar-btn"
        onClick={() => onOpenSettings(drawing)}
        title="Drawing Settings (Double-click)"
      >
        <Settings2 size={13} />
      </button>

      <button
        type="button"
        className={`quick-bar-btn ${drawing.locked ? 'is-active' : ''}`}
        onClick={() => onToggleLock(drawing.id)}
        title={drawing.locked ? 'Unlock Drawing' : 'Lock Drawing'}
      >
        {drawing.locked ? <Lock size={13} /> : <Unlock size={13} />}
      </button>
      <button
        type="button"
        className={`quick-bar-btn ${!drawing.visible ? 'is-active' : ''}`}
        onClick={() => onToggleVisible(drawing.id)}
        title={drawing.visible ? 'Hide Drawing' : 'Show Drawing'}
      >
        {drawing.visible ? <Eye size={13} /> : <EyeOff size={13} />}
      </button>
      <button
        type="button"
        className="quick-bar-btn"
        onClick={() => onDelete(drawing.id)}
        title="Delete Drawing (Del)"
      >
        <Trash2 size={13} />
      </button>
    </div>
  );
}
