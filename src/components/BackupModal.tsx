import { useEffect, useState } from 'react';
import { Database, Download, Upload, X } from 'lucide-react';
import type { DbStatus } from '../../shared/types';

interface BackupModalProps {
  open: boolean;
  onClose: () => void;
  onImported: () => Promise<void>;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function BackupModal({ open, onClose, onImported }: BackupModalProps) {
  const [status, setStatus] = useState<DbStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ kind: 'success' | 'error'; text: string } | null>(
    null
  );

  useEffect(() => {
    if (!open) {
      return;
    }
    setFeedback(null);
    window.tradingAPI?.db
      .getStatus()
      .then(setStatus)
      .catch(() => setStatus(null));
  }, [open]);

  if (!open) {
    return null;
  }

  const handleExport = async () => {
    if (!window.tradingAPI) return;
    setBusy(true);
    setFeedback(null);
    try {
      const res = await window.tradingAPI.db.exportBackup();
      if (res.canceled) {
        return;
      }
      if (res.ok) {
        setFeedback({ kind: 'success', text: `Backup saved to ${res.filePath}` });
      } else {
        setFeedback({ kind: 'error', text: res.error || 'Backup export failed' });
      }
    } finally {
      setBusy(false);
    }
  };

  const handleImport = async () => {
    if (!window.tradingAPI) return;
    setBusy(true);
    setFeedback(null);
    try {
      const res = await window.tradingAPI.db.importBackup();
      if (res.canceled) {
        return;
      }
      if (res.ok) {
        await onImported();
        const updatedStatus = await window.tradingAPI.db.getStatus();
        setStatus(updatedStatus);
        setFeedback({
          kind: 'success',
          text: `Database restored from ${res.filePath}`,
        });
      } else {
        setFeedback({ kind: 'error', text: res.error || 'Backup import failed' });
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div className="modal-title">
            <Database size={16} />
            <span>Local SQLite Backup</span>
          </div>
          <button className="tv-btn icon-only" onClick={onClose} title="Close">
            <X size={16} />
          </button>
        </div>

        <div className="modal-body">
          <p className="modal-desc">
            All drawings, templates, watchlist groups, indicators, and cached market candles are
            stored locally in your SQLite database file.
          </p>

          <div className="db-info-box">
            <div className="db-info-row">
              <span className="db-info-label">Database File</span>
              <span className="db-info-value" title={status?.dbPath ?? ''}>
                {status ? status.dbPath : 'Browser preview (SQLite unavailable)'}
              </span>
            </div>
            <div className="db-info-row">
              <span className="db-info-label">Size</span>
              <span className="db-info-value">
                {status ? formatBytes(status.sizeBytes) : '—'}
              </span>
            </div>
          </div>

          <div className="modal-actions-grid">
            <button
              className="primary-btn"
              onClick={handleExport}
              disabled={busy || !window.tradingAPI}
            >
              <Download size={15} />
              <span>Export Backup (.db)</span>
            </button>
            <button
              className="secondary-btn"
              onClick={handleImport}
              disabled={busy || !window.tradingAPI}
            >
              <Upload size={15} />
              <span>Import Backup (.db)</span>
            </button>
          </div>

          {feedback && (
            <div className={`modal-feedback ${feedback.kind}`}>{feedback.text}</div>
          )}
        </div>
      </div>
    </div>
  );
}
