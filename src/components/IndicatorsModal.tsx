import { Eye, EyeOff, Plus, Trash2, X } from 'lucide-react';
import type { IndicatorSettingRecord } from '../../shared/types';

interface IndicatorsModalProps {
  open: boolean;
  indicators: IndicatorSettingRecord[];
  onClose: () => void;
  onUpsert: (indicator: IndicatorSettingRecord) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
}

const EMA_PALETTE = ['#2962ff', '#ff9800', '#e91e63', '#9c27b0', '#00bcd4', '#4caf50'];

const DEFAULT_OBV_INDICATOR: IndicatorSettingRecord = {
  id: 'obv-default',
  indicatorType: 'obv',
  config: {
    color: '#26a69a',
    lineWidth: 2,
    showMa: false,
    maPeriod: 20,
    maType: 'SMA',
    maColor: '#f5c542',
  },
  visible: false,
};

export function IndicatorsModal({
  open,
  indicators,
  onClose,
  onUpsert,
  onDelete,
}: IndicatorsModalProps) {
  if (!open) {
    return null;
  }

  const emas = indicators
    .filter((i) => i.indicatorType === 'ema')
    .sort((a, b) => Number(a.config.period ?? 0) - Number(b.config.period ?? 0));
  const rsi = indicators.find((i) => i.indicatorType === 'rsi');
  const obv = indicators.find((i) => i.indicatorType === 'obv') ?? DEFAULT_OBV_INDICATOR;
  const volume = indicators.find((i) => i.indicatorType === 'volume');

  const handleAddEma = () => {
    const nextColor = EMA_PALETTE[emas.length % EMA_PALETTE.length];
    const id = `ema-${Date.now()}`;
    void onUpsert({
      id,
      indicatorType: 'ema',
      config: { period: 100, color: nextColor, lineWidth: 1.5 },
      visible: true,
    });
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card modal-card-wide" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div className="modal-title">
            <span>Indicators</span>
          </div>
          <button className="tv-btn icon-only" onClick={onClose} title="Close">
            <X size={16} />
          </button>
        </div>

        <div className="modal-body indicators-modal-body">
          {/* EMA Section */}
          <div className="indicator-section">
            <div className="indicator-section-header">
              <span>Exponential Moving Averages (EMA)</span>
              <button className="mini-action-btn" onClick={handleAddEma}>
                <Plus size={12} style={{ marginRight: 3, verticalAlign: 'middle' }} />
                Add EMA
              </button>
            </div>
            <div className="indicator-rows">
              {emas.map((ema) => {
                const period = Number(ema.config.period ?? 20);
                const color = String(ema.config.color ?? '#2962ff');
                const lineWidth = Number(ema.config.lineWidth ?? 1.5);
                return (
                  <div key={ema.id} className="indicator-row">
                    <button
                      className="tv-btn icon-only"
                      onClick={() => void onUpsert({ ...ema, visible: !ema.visible })}
                      title={ema.visible ? 'Hide' : 'Show'}
                    >
                      {ema.visible ? <Eye size={14} /> : <EyeOff size={14} />}
                    </button>
                    <span className="indicator-row-label">EMA</span>
                    <input
                      type="number"
                      min={1}
                      max={500}
                      className="ind-number-input"
                      value={period}
                      onChange={(e) => {
                        const val = Math.max(1, Math.min(500, Number(e.target.value) || 1));
                        void onUpsert({
                          ...ema,
                          config: { ...ema.config, period: val },
                        });
                      }}
                    />
                    <input
                      type="color"
                      className="ind-color-input"
                      value={color}
                      onChange={(e) =>
                        void onUpsert({
                          ...ema,
                          config: { ...ema.config, color: e.target.value },
                        })
                      }
                      title="Line Color"
                    />
                    <select
                      className="ind-select"
                      value={Math.round(lineWidth)}
                      onChange={(e) =>
                        void onUpsert({
                          ...ema,
                          config: { ...ema.config, lineWidth: Number(e.target.value) },
                        })
                      }
                      title="Line Width"
                    >
                      <option value={1}>1px</option>
                      <option value={2}>2px</option>
                      <option value={3}>3px</option>
                    </select>
                    <button
                      className="tv-btn icon-only"
                      onClick={() => void onDelete(ema.id)}
                      title="Remove EMA"
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                );
              })}
            </div>
          </div>

          {/* RSI Section */}
          {rsi && (
            <div className="indicator-section">
              <div className="indicator-section-header">
                <span>Relative Strength Index (RSI)</span>
                <button
                  className="tv-btn"
                  onClick={() => void onUpsert({ ...rsi, visible: !rsi.visible })}
                >
                  {rsi.visible ? <Eye size={14} /> : <EyeOff size={14} />}
                  <span>{rsi.visible ? 'Visible' : 'Hidden'}</span>
                </button>
              </div>
              <div className="rsi-grid">
                <label className="ind-field">
                  <span>RSI Period</span>
                  <input
                    type="number"
                    min={2}
                    max={100}
                    className="ind-number-input"
                    value={Number(rsi.config.period ?? 14)}
                    onChange={(e) =>
                      void onUpsert({
                        ...rsi,
                        config: {
                          ...rsi.config,
                          period: Math.max(2, Math.min(100, Number(e.target.value) || 14)),
                        },
                      })
                    }
                  />
                </label>
                <label className="ind-field">
                  <span>RSI Color</span>
                  <input
                    type="color"
                    className="ind-color-input"
                    value={String(rsi.config.color ?? '#7e57c2')}
                    onChange={(e) =>
                      void onUpsert({
                        ...rsi,
                        config: { ...rsi.config, color: e.target.value },
                      })
                    }
                  />
                </label>
                <label className="ind-field">
                  <span>Upper / Lower</span>
                  <div style={{ display: 'flex', gap: 4 }}>
                    <input
                      type="number"
                      min={50}
                      max={95}
                      className="ind-number-input"
                      value={Number(rsi.config.upperBand ?? 70)}
                      onChange={(e) =>
                        void onUpsert({
                          ...rsi,
                          config: { ...rsi.config, upperBand: Number(e.target.value) || 70 },
                        })
                      }
                    />
                    <input
                      type="number"
                      min={5}
                      max={50}
                      className="ind-number-input"
                      value={Number(rsi.config.lowerBand ?? 30)}
                      onChange={(e) =>
                        void onUpsert({
                          ...rsi,
                          config: { ...rsi.config, lowerBand: Number(e.target.value) || 30 },
                        })
                      }
                    />
                  </div>
                </label>
                <label className="ind-field">
                  <span>RSI-based MA</span>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    <input
                      type="checkbox"
                      checked={rsi.config.showMa !== false}
                      onChange={(e) =>
                        void onUpsert({
                          ...rsi,
                          config: { ...rsi.config, showMa: e.target.checked },
                        })
                      }
                    />
                    <select
                      className="ind-select"
                      value={String(rsi.config.maType ?? 'SMA')}
                      onChange={(e) =>
                        void onUpsert({
                          ...rsi,
                          config: { ...rsi.config, maType: e.target.value },
                        })
                      }
                    >
                      <option value="SMA">SMA</option>
                      <option value="EMA">EMA</option>
                    </select>
                    <input
                      type="number"
                      min={1}
                      max={100}
                      className="ind-number-input"
                      value={Number(rsi.config.maPeriod ?? 14)}
                      onChange={(e) =>
                        void onUpsert({
                          ...rsi,
                          config: {
                            ...rsi.config,
                            maPeriod: Math.max(1, Math.min(100, Number(e.target.value) || 14)),
                          },
                        })
                      }
                    />
                    <input
                      type="color"
                      className="ind-color-input"
                      value={String(rsi.config.maColor ?? '#f5c542')}
                      onChange={(e) =>
                        void onUpsert({
                          ...rsi,
                          config: { ...rsi.config, maColor: e.target.value },
                        })
                      }
                    />
                  </div>
                </label>
              </div>
            </div>
          )}

          {/* OBV Section */}
          <div className="indicator-section">
            <div className="indicator-section-header">
              <span>On-Balance Volume (OBV)</span>
              <button
                className="tv-btn"
                onClick={() => void onUpsert({ ...obv, visible: !obv.visible })}
              >
                {obv.visible ? <Eye size={14} /> : <EyeOff size={14} />}
                <span>{obv.visible ? 'Visible' : 'Hidden'}</span>
              </button>
            </div>
            <div className="rsi-grid">
              <label className="ind-field">
                <span>OBV Color</span>
                <input
                  type="color"
                  className="ind-color-input"
                  value={String(obv.config.color ?? '#26a69a')}
                  onChange={(e) =>
                    void onUpsert({
                      ...obv,
                      config: { ...obv.config, color: e.target.value },
                    })
                  }
                />
              </label>
              <label className="ind-field">
                <span>Line Width</span>
                <select
                  className="ind-select"
                  value={Math.round(Number(obv.config.lineWidth ?? 2))}
                  onChange={(e) =>
                    void onUpsert({
                      ...obv,
                      config: { ...obv.config, lineWidth: Number(e.target.value) },
                    })
                  }
                >
                  <option value={1}>1px</option>
                  <option value={2}>2px</option>
                  <option value={3}>3px</option>
                </select>
              </label>
              <label className="ind-field" style={{ gridColumn: '1 / -1' }}>
                <span>OBV-based MA</span>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <input
                    type="checkbox"
                    checked={obv.config.showMa === true}
                    onChange={(e) =>
                      void onUpsert({
                        ...obv,
                        config: { ...obv.config, showMa: e.target.checked },
                      })
                    }
                  />
                  <select
                    className="ind-select"
                    value={String(obv.config.maType ?? 'SMA')}
                    onChange={(e) =>
                      void onUpsert({
                        ...obv,
                        config: { ...obv.config, maType: e.target.value },
                      })
                    }
                  >
                    <option value="SMA">SMA</option>
                    <option value="EMA">EMA</option>
                  </select>
                  <input
                    type="number"
                    min={1}
                    max={200}
                    className="ind-number-input"
                    value={Number(obv.config.maPeriod ?? 20)}
                    onChange={(e) =>
                      void onUpsert({
                        ...obv,
                        config: {
                          ...obv.config,
                          maPeriod: Math.max(1, Math.min(200, Number(e.target.value) || 20)),
                        },
                      })
                    }
                  />
                  <input
                    type="color"
                    className="ind-color-input"
                    value={String(obv.config.maColor ?? '#f5c542')}
                    onChange={(e) =>
                      void onUpsert({
                        ...obv,
                        config: { ...obv.config, maColor: e.target.value },
                      })
                    }
                  />
                </div>
              </label>
            </div>
          </div>

          {/* Volume Section */}
          {volume && (
            <div className="indicator-section">
              <div className="indicator-section-header">
                <span>Volume (Overlay)</span>
                <button
                  className="tv-btn"
                  onClick={() => void onUpsert({ ...volume, visible: !volume.visible })}
                >
                  {volume.visible ? <Eye size={14} /> : <EyeOff size={14} />}
                  <span>{volume.visible ? 'Visible' : 'Hidden'}</span>
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
