import { useEffect, useMemo, useState } from 'react';
import { ChevronDown, Plus, RotateCcw, SlidersHorizontal, Trash2, X } from 'lucide-react';
import {
  DRAWING_TOOLS,
  type DrawableToolId,
  type DrawingPaneId,
  type DrawingPoint,
  type DrawingRecord,
  type DrawingTemplateRecord,
} from '../../shared/types';
import { applyTemplateStyle, toHexColor } from '../engine/drawingActions';
import {
  computePositionMetrics,
  DEFAULT_FIB_LEVELS,
  formatPaneValue,
  getDefaultDrawingStyle,
  getDrawingPane,
  type FibLevelConfig,
  type LineStyleType,
} from '../engine/drawingTypes';

const PANE_TITLE_LABELS: Record<DrawingPaneId, string> = {
  main: 'Main',
  volume: 'Volume',
  rsi: 'RSI',
  obv: 'OBV',
};

interface DrawingSettingsModalProps {
  drawing: DrawingRecord | null;
  templates: DrawingTemplateRecord[];
  isUsd: boolean;
  onClose: () => void;
  onSave: (updated: DrawingRecord, persistDefault: boolean) => void;
  onSaveTemplate: (
    toolType: DrawableToolId,
    name: string,
    style: Record<string, unknown>
  ) => Promise<void>;
  onDeleteTemplate: (id: string) => Promise<void>;
}

function cloneStyleForDraft(
  toolType: DrawableToolId,
  style: Record<string, unknown>
): Record<string, unknown> {
  const base = getDefaultDrawingStyle(toolType);
  const merged: Record<string, unknown> = { ...base, ...style };
  if (toolType === 'fib_retracement') {
    const rawLevels = Array.isArray(style.levels) ? style.levels : base.levels;
    merged.levels = Array.isArray(rawLevels)
      ? (rawLevels as FibLevelConfig[]).map((l) => ({ ...l }))
      : DEFAULT_FIB_LEVELS.map((l) => ({ ...l }));
  }
  return merged;
}

export function DrawingSettingsModal({
  drawing,
  templates,
  isUsd,
  onClose,
  onSave,
  onSaveTemplate,
  onDeleteTemplate,
}: DrawingSettingsModalProps) {
  const [draftStyle, setDraftStyle] = useState<Record<string, unknown>>({});
  const [draftPoints, setDraftPoints] = useState<DrawingPoint[]>([]);
  const [templatesMenuOpen, setTemplatesMenuOpen] = useState(false);
  const [saveTplMode, setSaveTplMode] = useState(false);
  const [tplName, setTplName] = useState('');

  useEffect(() => {
    if (!drawing) return;
    setDraftStyle(cloneStyleForDraft(drawing.toolType, drawing.style));
    setDraftPoints(drawing.points.map((p) => ({ ...p })));
    setTemplatesMenuOpen(false);
    setSaveTplMode(false);
    setTplName('');
  }, [drawing?.id]);

  useEffect(() => {
    if (!drawing) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        if (templatesMenuOpen) {
          setTemplatesMenuOpen(false);
          setSaveTplMode(false);
        } else {
          onClose();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [drawing, onClose, templatesMenuOpen]);

  const toolTemplates = useMemo(
    () => (drawing ? templates.filter((t) => t.toolType === drawing.toolType) : []),
    [drawing, templates]
  );

  if (!drawing) {
    return null;
  }

  const tool = drawing.toolType;
  const pane = getDrawingPane(drawing);
  const toolLabel = DRAWING_TOOLS.find((t) => t.id === tool)?.label ?? tool;
  const paneSuffix =
    tool !== 'vertical_line' && pane !== 'main'
      ? ` (${PANE_TITLE_LABELS[pane]}${drawing.timeframe ? ` · ${drawing.timeframe}` : ''})`
      : '';

  const patchStyle = (patch: Record<string, unknown>) => {
    setDraftStyle((prev) => ({ ...prev, ...patch }));
  };

  const updatePointPrice = (index: number, raw: string) => {
    const num = parseFloat(raw);
    if (!Number.isFinite(num)) return;
    setDraftPoints((prev) =>
      prev.map((pt, i) => (i === index ? { ...pt, price: num } : pt))
    );
  };

  const handleApplyDefault = () => {
    const def = getDefaultDrawingStyle(tool);
    if (tool === 'horizontal_line' && draftStyle.label !== undefined) {
      def.label = draftStyle.label;
    }
    if (tool === 'text' && draftStyle.text !== undefined) {
      def.text = draftStyle.text;
    }
    setDraftStyle(def);
    setTemplatesMenuOpen(false);
  };

  const handleApplyTemplate = (tpl: DrawingTemplateRecord) => {
    const fakeDrawing: DrawingRecord = { ...drawing, style: draftStyle };
    setDraftStyle(applyTemplateStyle(fakeDrawing, tpl.style));
    setTemplatesMenuOpen(false);
  };

  const handleSaveInlineTemplate = async () => {
    const trimmed = tplName.trim();
    if (!trimmed) return;
    await onSaveTemplate(tool, trimmed, draftStyle);
    setTplName('');
    setSaveTplMode(false);
  };

  const handleConfirm = () => {
    const updated: DrawingRecord = {
      ...drawing,
      style: draftStyle,
      points: draftPoints,
      updatedAt: Date.now(),
    };
    onSave(updated, true);
    onClose();
  };

  const fibLevels: FibLevelConfig[] = Array.isArray(draftStyle.levels)
    ? (draftStyle.levels as FibLevelConfig[])
    : DEFAULT_FIB_LEVELS.map((l) => ({ ...l }));

  const posMetrics =
    (tool === 'long_position' || tool === 'short_position') && draftPoints.length >= 3
      ? computePositionMetrics(
          tool === 'long_position' ? 'long' : 'short',
          draftPoints[0].price,
          draftPoints[1].price,
          draftPoints[2].price,
          Number(draftStyle.accountSize ?? 10000),
          Number(draftStyle.riskPercent ?? 1)
        )
      : null;

  const renderStrokeControls = (includeFill = false, maxOpacity = 80) => (
    <div className="settings-section">
      <div className="settings-section-title">Line &amp; Border</div>
      <div className="settings-grid">
        <label className="ind-field">
          <span>{includeFill ? 'Border Color' : 'Color'}</span>
          <input
            type="color"
            className="ind-color-input"
            value={toHexColor(draftStyle.color, '#2962ff')}
            onChange={(e) => patchStyle({ color: e.target.value })}
          />
        </label>
        <label className="ind-field">
          <span>Line Width</span>
          <select
            className="ind-select"
            value={Math.min(4, Math.max(1, Math.round(Number(draftStyle.lineWidth ?? 1.5))))}
            onChange={(e) => patchStyle({ lineWidth: Number(e.target.value) })}
          >
            <option value={1}>1px</option>
            <option value={2}>2px</option>
            <option value={3}>3px</option>
            <option value={4}>4px</option>
          </select>
        </label>
        <label className="ind-field">
          <span>Line Style</span>
          <select
            className="ind-select"
            value={String(draftStyle.lineStyle ?? 'solid') as LineStyleType}
            onChange={(e) => patchStyle({ lineStyle: e.target.value })}
          >
            <option value="solid">Solid</option>
            <option value="dashed">Dashed</option>
            <option value="dotted">Dotted</option>
          </select>
        </label>
        {includeFill && (
          <>
            <label className="ind-field">
              <span>Fill Color</span>
              <input
                type="color"
                className="ind-color-input"
                value={toHexColor(draftStyle.fillColor ?? draftStyle.color, '#2962ff')}
                onChange={(e) => patchStyle({ fillColor: e.target.value })}
              />
            </label>
            <label className="ind-field">
              <span>Fill Opacity (%)</span>
              <input
                type="number"
                min={0}
                max={maxOpacity}
                step={5}
                className="ind-number-input"
                style={{ width: '100%' }}
                value={Math.round(Number(draftStyle.fillOpacity ?? 0.16) * 100)}
                onChange={(e) => {
                  const pct = Math.max(0, Math.min(maxOpacity, Number(e.target.value) || 0));
                  patchStyle({ fillOpacity: pct / 100 });
                }}
              />
            </label>
          </>
        )}
      </div>
    </div>
  );

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card modal-card-wide" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div className="modal-title">
            <SlidersHorizontal size={16} />
            <span>
              {toolLabel} Settings{paneSuffix}
            </span>
          </div>
          <button type="button" className="tv-btn icon-only" onClick={onClose} title="Close">
            <X size={16} />
          </button>
        </div>

        <div className="modal-body settings-modal-body">
          {tool === 'trend_line' && (
            <>
              {renderStrokeControls(false)}
              <div className="settings-section">
                <div className="settings-section-title">Extensions</div>
                <div className="settings-row">
                  <label className="settings-checkbox">
                    <input
                      type="checkbox"
                      checked={draftStyle.extendLeft === true}
                      onChange={(e) => patchStyle({ extendLeft: e.target.checked })}
                    />
                    <span>Extend Left</span>
                  </label>
                  <label className="settings-checkbox">
                    <input
                      type="checkbox"
                      checked={draftStyle.extendRight === true}
                      onChange={(e) => patchStyle({ extendRight: e.target.checked })}
                    />
                    <span>Extend Right</span>
                  </label>
                </div>
              </div>
            </>
          )}

          {tool === 'horizontal_line' && (
            <>
              {renderStrokeControls(false)}
              <div className="settings-section">
                <div className="settings-section-title">Text &amp; Coordinates</div>
                <div className="settings-grid">
                  <label className="ind-field">
                    <span>Label</span>
                    <input
                      type="text"
                      className="quick-bar-input"
                      style={{ height: 28, fontSize: 12 }}
                      placeholder="e.g. Weekly Resistance"
                      value={String(draftStyle.label ?? '')}
                      onChange={(e) => patchStyle({ label: e.target.value })}
                    />
                  </label>
                  <label className="ind-field">
                    <span>{pane === 'main' ? 'Price Level' : 'Value Level'}</span>
                    <input
                      type="number"
                      step="any"
                      className="ind-number-input"
                      style={{ width: '100%', height: 28 }}
                      value={draftPoints[0]?.price ?? 0}
                      onChange={(e) => updatePointPrice(0, e.target.value)}
                    />
                  </label>
                </div>
              </div>
            </>
          )}

          {tool === 'vertical_line' && renderStrokeControls(false)}

          {tool === 'parallel_channel' && (
            <>
              {renderStrokeControls(true, 80)}
              <div className="settings-section">
                <div className="settings-section-title">Channel Options</div>
                <div className="settings-row">
                  <label className="settings-checkbox">
                    <input
                      type="checkbox"
                      checked={draftStyle.showMiddleLine !== false}
                      onChange={(e) => patchStyle({ showMiddleLine: e.target.checked })}
                    />
                    <span>Show Middle Line</span>
                  </label>
                  <label className="settings-checkbox">
                    <input
                      type="checkbox"
                      checked={draftStyle.extendLeft === true}
                      onChange={(e) => patchStyle({ extendLeft: e.target.checked })}
                    />
                    <span>Extend Left</span>
                  </label>
                  <label className="settings-checkbox">
                    <input
                      type="checkbox"
                      checked={draftStyle.extendRight === true}
                      onChange={(e) => patchStyle({ extendRight: e.target.checked })}
                    />
                    <span>Extend Right</span>
                  </label>
                </div>
              </div>
            </>
          )}

          {tool === 'rectangle' && (
            <>
              {renderStrokeControls(true, 80)}
              <div className="settings-section">
                <div className="settings-section-title">Extensions</div>
                <div className="settings-row">
                  <label className="settings-checkbox">
                    <input
                      type="checkbox"
                      checked={draftStyle.extendLeft === true}
                      onChange={(e) => patchStyle({ extendLeft: e.target.checked })}
                    />
                    <span>Extend Left</span>
                  </label>
                  <label className="settings-checkbox">
                    <input
                      type="checkbox"
                      checked={draftStyle.extendRight === true}
                      onChange={(e) => patchStyle({ extendRight: e.target.checked })}
                    />
                    <span>Extend Right</span>
                  </label>
                </div>
              </div>
            </>
          )}

          {tool === 'measure' && (
            <div className="settings-section">
              <div className="settings-section-title">Measurement Colors</div>
              <div className="settings-grid">
                <label className="ind-field">
                  <span>Up Color</span>
                  <input
                    type="color"
                    className="ind-color-input"
                    value={toHexColor(draftStyle.upColor, '#2962ff')}
                    onChange={(e) => patchStyle({ upColor: e.target.value })}
                  />
                </label>
                <label className="ind-field">
                  <span>Down Color</span>
                  <input
                    type="color"
                    className="ind-color-input"
                    value={toHexColor(draftStyle.downColor, '#f23645')}
                    onChange={(e) => patchStyle({ downColor: e.target.value })}
                  />
                </label>
                <label className="ind-field">
                  <span>Fill Opacity (%)</span>
                  <input
                    type="number"
                    min={0}
                    max={80}
                    step={5}
                    className="ind-number-input"
                    style={{ width: '100%' }}
                    value={Math.round(Number(draftStyle.fillOpacity ?? 0.16) * 100)}
                    onChange={(e) => {
                      const pct = Math.max(0, Math.min(80, Number(e.target.value) || 0));
                      patchStyle({ fillOpacity: pct / 100 });
                    }}
                  />
                </label>
              </div>
            </div>
          )}

          {tool === 'text' && (
            <>
              <div className="settings-section">
                <div className="settings-section-title">Note Content</div>
                <textarea
                  className="settings-textarea"
                  rows={3}
                  value={String(draftStyle.text ?? '')}
                  onChange={(e) => patchStyle({ text: e.target.value })}
                  placeholder="Enter technical note..."
                />
              </div>
              <div className="settings-section">
                <div className="settings-section-title">Typography &amp; Box</div>
                <div className="settings-grid">
                  <label className="ind-field">
                    <span>Text Color</span>
                    <input
                      type="color"
                      className="ind-color-input"
                      value={toHexColor(draftStyle.color, '#d1d4dc')}
                      onChange={(e) => patchStyle({ color: e.target.value })}
                    />
                  </label>
                  <label className="ind-field">
                    <span>Font Size</span>
                    <input
                      type="number"
                      min={10}
                      max={32}
                      className="ind-number-input"
                      style={{ width: '100%' }}
                      value={Number(draftStyle.fontSize ?? 13)}
                      onChange={(e) =>
                        patchStyle({
                          fontSize: Math.max(10, Math.min(32, Number(e.target.value) || 13)),
                        })
                      }
                    />
                  </label>
                  <label className="ind-field">
                    <span>Background</span>
                    <input
                      type="color"
                      className="ind-color-input"
                      value={toHexColor(draftStyle.backgroundColor, '#1e222d')}
                      onChange={(e) => patchStyle({ backgroundColor: e.target.value })}
                    />
                  </label>
                  <label className="ind-field">
                    <span>Border Color</span>
                    <input
                      type="color"
                      className="ind-color-input"
                      value={toHexColor(draftStyle.borderColor, '#363a45')}
                      onChange={(e) => patchStyle({ borderColor: e.target.value })}
                    />
                  </label>
                </div>
                <div className="settings-row">
                  <label className="settings-checkbox">
                    <input
                      type="checkbox"
                      checked={draftStyle.bold === true}
                      onChange={(e) => patchStyle({ bold: e.target.checked })}
                    />
                    <span>Bold Text</span>
                  </label>
                </div>
              </div>
            </>
          )}

          {tool === 'fib_retracement' && (
            <>
              <div className="settings-section">
                <div className="settings-section-title">General</div>
                <div className="settings-grid">
                  <label className="ind-field">
                    <span>Line Width</span>
                    <select
                      className="ind-select"
                      value={Math.min(4, Math.max(1, Math.round(Number(draftStyle.lineWidth ?? 1))))}
                      onChange={(e) => patchStyle({ lineWidth: Number(e.target.value) })}
                    >
                      <option value={1}>1px</option>
                      <option value={2}>2px</option>
                      <option value={3}>3px</option>
                      <option value={4}>4px</option>
                    </select>
                  </label>
                  <label className="ind-field">
                    <span>Band Opacity (%)</span>
                    <input
                      type="number"
                      min={0}
                      max={50}
                      step={5}
                      className="ind-number-input"
                      style={{ width: '100%' }}
                      value={Math.round(Number(draftStyle.fillOpacity ?? 0.1) * 100)}
                      onChange={(e) => {
                        const pct = Math.max(0, Math.min(50, Number(e.target.value) || 0));
                        patchStyle({ fillOpacity: pct / 100 });
                      }}
                    />
                  </label>
                </div>
                <div className="settings-row">
                  <label className="settings-checkbox">
                    <input
                      type="checkbox"
                      checked={draftStyle.extendRight === true}
                      onChange={(e) => patchStyle({ extendRight: e.target.checked })}
                    />
                    <span>Extend Lines Right</span>
                  </label>
                  <label className="settings-checkbox">
                    <input
                      type="checkbox"
                      checked={draftStyle.showLabels !== false}
                      onChange={(e) => patchStyle({ showLabels: e.target.checked })}
                    />
                    <span>Show Price Labels</span>
                  </label>
                </div>
              </div>

              <div className="settings-section">
                <div className="indicator-section-header">
                  <span>Fibonacci Levels</span>
                  <div style={{ display: 'flex', gap: 6 }}>
                    <button
                      type="button"
                      className="mini-action-btn"
                      onClick={() =>
                        patchStyle({ levels: DEFAULT_FIB_LEVELS.map((l) => ({ ...l })) })
                      }
                      title="Reset to Standard Levels"
                    >
                      <RotateCcw size={11} style={{ marginRight: 3, verticalAlign: 'middle' }} />
                      Reset
                    </button>
                    <button
                      type="button"
                      className="mini-action-btn"
                      onClick={() =>
                        patchStyle({
                          levels: [...fibLevels, { level: 0.886, color: '#2962ff', enabled: true }],
                        })
                      }
                    >
                      <Plus size={11} style={{ marginRight: 3, verticalAlign: 'middle' }} />
                      Add Level
                    </button>
                  </div>
                </div>
                <div className="settings-fib-list">
                  {fibLevels.map((lvl, idx) => (
                    <div key={idx} className="fib-level-row">
                      <input
                        type="checkbox"
                        checked={lvl.enabled}
                        onChange={(e) => {
                          const next = fibLevels.map((item, i) =>
                            i === idx ? { ...item, enabled: e.target.checked } : item
                          );
                          patchStyle({ levels: next });
                        }}
                      />
                      <input
                        type="number"
                        step="0.001"
                        className="ind-number-input"
                        style={{ flex: 1 }}
                        value={lvl.level}
                        onChange={(e) => {
                          const val = parseFloat(e.target.value);
                          if (Number.isNaN(val)) return;
                          const next = fibLevels.map((item, i) =>
                            i === idx ? { ...item, level: val } : item
                          );
                          patchStyle({ levels: next });
                        }}
                      />
                      <input
                        type="color"
                        className="ind-color-input"
                        value={toHexColor(lvl.color, '#787b86')}
                        onChange={(e) => {
                          const next = fibLevels.map((item, i) =>
                            i === idx ? { ...item, color: e.target.value } : item
                          );
                          patchStyle({ levels: next });
                        }}
                      />
                      <button
                        type="button"
                        className="tv-btn icon-only"
                        title="Remove Level"
                        disabled={fibLevels.length <= 1}
                        onClick={() => {
                          if (fibLevels.length <= 1) return;
                          patchStyle({ levels: fibLevels.filter((_, i) => i !== idx) });
                        }}
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            </>
          )}

          {(tool === 'long_position' || tool === 'short_position') && (
            <>
              <div className="settings-section">
                <div className="settings-section-title">Risk Management</div>
                <div className="settings-grid">
                  <label className="ind-field">
                    <span>Account Size ($)</span>
                    <input
                      type="number"
                      min={1}
                      step={100}
                      className="ind-number-input"
                      style={{ width: '100%' }}
                      value={Number(draftStyle.accountSize ?? 10000)}
                      onChange={(e) =>
                        patchStyle({ accountSize: Math.max(0, Number(e.target.value) || 0) })
                      }
                    />
                  </label>
                  <label className="ind-field">
                    <span>Risk (%)</span>
                    <input
                      type="number"
                      min={0.1}
                      max={100}
                      step={0.25}
                      className="ind-number-input"
                      style={{ width: '100%' }}
                      value={Number(draftStyle.riskPercent ?? 1)}
                      onChange={(e) =>
                        patchStyle({
                          riskPercent: Math.max(0, Math.min(100, Number(e.target.value) || 0)),
                        })
                      }
                    />
                  </label>
                </div>
              </div>

              {draftPoints.length >= 3 && (
                <div className="settings-section">
                  <div className="settings-section-title">Price Levels</div>
                  <div className="settings-grid" style={{ gridTemplateColumns: '1fr 1fr 1fr' }}>
                    <label className="ind-field">
                      <span>Entry</span>
                      <input
                        type="number"
                        step="any"
                        className="ind-number-input"
                        style={{ width: '100%' }}
                        value={draftPoints[0].price}
                        onChange={(e) => updatePointPrice(0, e.target.value)}
                      />
                    </label>
                    <label className="ind-field">
                      <span>Target</span>
                      <input
                        type="number"
                        step="any"
                        className="ind-number-input"
                        style={{ width: '100%' }}
                        value={draftPoints[1].price}
                        onChange={(e) => updatePointPrice(1, e.target.value)}
                      />
                    </label>
                    <label className="ind-field">
                      <span>Stop Loss</span>
                      <input
                        type="number"
                        step="any"
                        className="ind-number-input"
                        style={{ width: '100%' }}
                        value={draftPoints[2].price}
                        onChange={(e) => updatePointPrice(2, e.target.value)}
                      />
                    </label>
                  </div>
                  {posMetrics && (
                    <div className="db-info-box" style={{ marginTop: 4 }}>
                      <div className="db-info-row">
                        <span className="db-info-label">R:R Ratio</span>
                        <strong>{posMetrics.rrRatio.toFixed(2)}</strong>
                      </div>
                      <div className="db-info-row">
                        <span className="db-info-label">Position Size (Qty)</span>
                        <strong>
                          {posMetrics.qty >= 1
                            ? posMetrics.qty.toFixed(2)
                            : posMetrics.qty.toFixed(4)}
                        </strong>
                      </div>
                      <div className="db-info-row">
                        <span className="db-info-label">Est. Profit / Loss</span>
                        <span>
                          <strong style={{ color: 'var(--tv-bull)' }}>
                            +{formatPaneValue(posMetrics.estimatedProfit, pane, isUsd)}
                          </strong>
                          {' / '}
                          <strong style={{ color: 'var(--tv-bear)' }}>
                            -{formatPaneValue(posMetrics.estimatedLoss, pane, isUsd)}
                          </strong>
                        </span>
                      </div>
                    </div>
                  )}
                </div>
              )}

              <div className="settings-section">
                <div className="settings-section-title">Appearance</div>
                <div className="settings-grid">
                  <label className="ind-field">
                    <span>Profit Color</span>
                    <input
                      type="color"
                      className="ind-color-input"
                      value={toHexColor(draftStyle.profitColor, '#089981')}
                      onChange={(e) => patchStyle({ profitColor: e.target.value })}
                    />
                  </label>
                  <label className="ind-field">
                    <span>Stop Color</span>
                    <input
                      type="color"
                      className="ind-color-input"
                      value={toHexColor(draftStyle.stopColor, '#f23645')}
                      onChange={(e) => patchStyle({ stopColor: e.target.value })}
                    />
                  </label>
                  <label className="ind-field">
                    <span>Entry Line Color</span>
                    <input
                      type="color"
                      className="ind-color-input"
                      value={toHexColor(draftStyle.lineColor, '#787b86')}
                      onChange={(e) => patchStyle({ lineColor: e.target.value })}
                    />
                  </label>
                  <label className="ind-field">
                    <span>Fill Opacity (%)</span>
                    <input
                      type="number"
                      min={0}
                      max={80}
                      step={5}
                      className="ind-number-input"
                      style={{ width: '100%' }}
                      value={Math.round(Number(draftStyle.fillOpacity ?? 0.22) * 100)}
                      onChange={(e) => {
                        const pct = Math.max(0, Math.min(80, Number(e.target.value) || 0));
                        patchStyle({ fillOpacity: pct / 100 });
                      }}
                    />
                  </label>
                </div>
              </div>
            </>
          )}

          {(tool === 'frvp' || tool === 'avp') && (
            <>
              <div className="settings-section">
                <div className="settings-section-title">Inputs</div>
                <div className="settings-grid">
                  <label className="ind-field">
                    <span>Number of Rows</span>
                    <input
                      type="number"
                      min={5}
                      max={200}
                      step={4}
                      className="ind-number-input"
                      style={{ width: '100%' }}
                      value={Number(draftStyle.rowSize ?? 24)}
                      onChange={(e) =>
                        patchStyle({
                          rowSize: Math.max(5, Math.min(200, Math.round(Number(e.target.value) || 24))),
                        })
                      }
                    />
                  </label>
                  <label className="ind-field">
                    <span>Value Area (%)</span>
                    <input
                      type="number"
                      min={10}
                      max={99}
                      step={5}
                      className="ind-number-input"
                      style={{ width: '100%' }}
                      value={Number(draftStyle.valueAreaPercent ?? 70)}
                      onChange={(e) =>
                        patchStyle({
                          valueAreaPercent: Math.max(
                            10,
                            Math.min(99, Number(e.target.value) || 70)
                          ),
                        })
                      }
                    />
                  </label>
                  <label className="ind-field">
                    <span>Profile Width (%)</span>
                    <input
                      type="number"
                      min={10}
                      max={100}
                      step={5}
                      className="ind-number-input"
                      style={{ width: '100%' }}
                      value={Number(draftStyle.widthPercent ?? 30)}
                      onChange={(e) =>
                        patchStyle({
                          widthPercent: Math.max(10, Math.min(100, Number(e.target.value) || 30)),
                        })
                      }
                    />
                  </label>
                  <label className="ind-field">
                    <span>Placement</span>
                    <select
                      className="ind-select"
                      value={draftStyle.placement === 'right' ? 'right' : 'left'}
                      onChange={(e) => patchStyle({ placement: e.target.value })}
                    >
                      <option value="left">Left</option>
                      <option value="right">Right</option>
                    </select>
                  </label>
                </div>
              </div>

              <div className="settings-section">
                <div className="settings-section-title">Volume Bars</div>
                <div className="settings-grid">
                  <label className="ind-field">
                    <span>Up Volume Color</span>
                    <input
                      type="color"
                      className="ind-color-input"
                      value={toHexColor(draftStyle.upColor, '#2962ff')}
                      onChange={(e) => patchStyle({ upColor: e.target.value })}
                    />
                  </label>
                  <label className="ind-field">
                    <span>Down Volume Color</span>
                    <input
                      type="color"
                      className="ind-color-input"
                      value={toHexColor(draftStyle.downColor, '#f5c542')}
                      onChange={(e) => patchStyle({ downColor: e.target.value })}
                    />
                  </label>
                  <label className="ind-field">
                    <span>Value Area Opacity (%)</span>
                    <input
                      type="number"
                      min={10}
                      max={100}
                      step={5}
                      className="ind-number-input"
                      style={{ width: '100%' }}
                      value={Math.round(Number(draftStyle.vaOpacity ?? 0.72) * 100)}
                      onChange={(e) => {
                        const pct = Math.max(10, Math.min(100, Number(e.target.value) || 72));
                        patchStyle({ vaOpacity: pct / 100 });
                      }}
                    />
                  </label>
                  <label className="ind-field">
                    <span>Non-VA Opacity (%)</span>
                    <input
                      type="number"
                      min={5}
                      max={100}
                      step={5}
                      className="ind-number-input"
                      style={{ width: '100%' }}
                      value={Math.round(Number(draftStyle.nonVaOpacity ?? 0.24) * 100)}
                      onChange={(e) => {
                        const pct = Math.max(5, Math.min(100, Number(e.target.value) || 24));
                        patchStyle({ nonVaOpacity: pct / 100 });
                      }}
                    />
                  </label>
                </div>
                {tool === 'frvp' && (
                  <div className="settings-row">
                    <label className="settings-checkbox">
                      <input
                        type="checkbox"
                        checked={draftStyle.showRangeBox !== false}
                        onChange={(e) => patchStyle({ showRangeBox: e.target.checked })}
                      />
                      <span>Show Range Box</span>
                    </label>
                  </div>
                )}
              </div>

              <div className="settings-section">
                <div className="settings-section-title">Lines &amp; Extensions</div>
                <div className="settings-vp-row">
                  <label className="settings-checkbox">
                    <input
                      type="checkbox"
                      checked={draftStyle.showPoc !== false}
                      onChange={(e) => patchStyle({ showPoc: e.target.checked })}
                    />
                    <span>POC</span>
                  </label>
                  <input
                    type="color"
                    className="ind-color-input"
                    value={toHexColor(draftStyle.pocColor, '#f23645')}
                    onChange={(e) => patchStyle({ pocColor: e.target.value })}
                    title="POC Color"
                  />
                  <select
                    className="ind-select"
                    value={Math.min(4, Math.max(1, Math.round(Number(draftStyle.pocWidth ?? 2))))}
                    onChange={(e) => patchStyle({ pocWidth: Number(e.target.value) })}
                    title="POC Line Width"
                  >
                    <option value={1}>1px</option>
                    <option value={2}>2px</option>
                    <option value={3}>3px</option>
                    <option value={4}>4px</option>
                  </select>
                  <label className="settings-checkbox">
                    <input
                      type="checkbox"
                      checked={draftStyle.extendPocRight === true}
                      onChange={(e) => patchStyle({ extendPocRight: e.target.checked })}
                    />
                    <span>Extend Right</span>
                  </label>
                </div>

                <div className="settings-vp-row">
                  <label className="settings-checkbox">
                    <input
                      type="checkbox"
                      checked={draftStyle.showValueAreaLines !== false}
                      onChange={(e) => patchStyle({ showValueAreaLines: e.target.checked })}
                    />
                    <span>VAH / VAL</span>
                  </label>
                  <input
                    type="color"
                    className="ind-color-input"
                    value={toHexColor(draftStyle.vahColor, '#2962ff')}
                    onChange={(e) => patchStyle({ vahColor: e.target.value })}
                    title="VAH Color"
                  />
                  <input
                    type="color"
                    className="ind-color-input"
                    value={toHexColor(draftStyle.valColor, '#2962ff')}
                    onChange={(e) => patchStyle({ valColor: e.target.value })}
                    title="VAL Color"
                  />
                  <label className="settings-checkbox">
                    <input
                      type="checkbox"
                      checked={draftStyle.extendVaRight === true}
                      onChange={(e) => patchStyle({ extendVaRight: e.target.checked })}
                    />
                    <span>Extend Right</span>
                  </label>
                </div>

                <div className="settings-vp-row">
                  <label className="settings-checkbox">
                    <input
                      type="checkbox"
                      checked={draftStyle.showDevelopingPoc === true}
                      onChange={(e) => patchStyle({ showDevelopingPoc: e.target.checked })}
                    />
                    <span>Developing POC</span>
                  </label>
                  <input
                    type="color"
                    className="ind-color-input"
                    value={toHexColor(draftStyle.developingPocColor, '#ff9800')}
                    onChange={(e) => patchStyle({ developingPocColor: e.target.value })}
                    title="Developing POC Color"
                  />
                </div>
              </div>
            </>
          )}
        </div>

        <div className="modal-footer">
          <div style={{ position: 'relative' }}>
            <button
              type="button"
              className="secondary-btn"
              onClick={() => {
                setTemplatesMenuOpen((prev) => !prev);
                setSaveTplMode(false);
              }}
            >
              <span>Templates</span>
              <ChevronDown size={14} />
            </button>

            {templatesMenuOpen && (
              <div className="templates-popover">
                {saveTplMode ? (
                  <div className="templates-save-inline">
                    <input
                      autoFocus
                      type="text"
                      className="quick-bar-input"
                      style={{ flex: 1, height: 26 }}
                      placeholder="Template name..."
                      value={tplName}
                      onChange={(e) => setTplName(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          void handleSaveInlineTemplate();
                        } else if (e.key === 'Escape') {
                          e.preventDefault();
                          e.stopPropagation();
                          setSaveTplMode(false);
                        }
                      }}
                    />
                    <button
                      type="button"
                      className="mini-action-btn"
                      disabled={!tplName.trim()}
                      onClick={() => void handleSaveInlineTemplate()}
                    >
                      Save
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    className="templates-popover-item"
                    onClick={() => setSaveTplMode(true)}
                  >
                    Save As...
                  </button>
                )}

                <button
                  type="button"
                  className="templates-popover-item"
                  onClick={handleApplyDefault}
                >
                  Apply Default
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
                          onClick={() => handleApplyTemplate(tpl)}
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
                          <Trash2 size={12} />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>

          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" className="secondary-btn" onClick={onClose}>
              Cancel
            </button>
            <button type="button" className="primary-btn" onClick={handleConfirm}>
              OK
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
