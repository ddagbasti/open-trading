import { useEffect, useState, type FormEvent } from 'react';
import { BookmarkPlus, X } from 'lucide-react';
import { DRAWING_TOOLS, type DrawableToolId } from '../../shared/types';

interface SaveTemplateModalProps {
  open: boolean;
  toolType: DrawableToolId | null;
  existingNames: string[];
  onClose: () => void;
  onSave: (name: string) => Promise<void>;
}

export function SaveTemplateModal({
  open,
  toolType,
  existingNames,
  onClose,
  onSave,
}: SaveTemplateModalProps) {
  const [name, setName] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open) {
      setName('');
      setSaving(false);
    }
  }, [open, toolType]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [open, onClose]);

  if (!open || !toolType) {
    return null;
  }

  const toolLabel = DRAWING_TOOLS.find((t) => t.id === toolType)?.label ?? toolType;
  const trimmed = name.trim();
  const willOverwrite =
    trimmed.length > 0 &&
    existingNames.some((existing) => existing.trim().toLowerCase() === trimmed.toLowerCase());

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!trimmed || saving) return;
    setSaving(true);
    try {
      await onSave(trimmed);
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal-card"
        style={{ maxWidth: 400 }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <div className="modal-title">
            <BookmarkPlus size={16} />
            <span>Save Drawing Template</span>
          </div>
          <button type="button" className="tv-btn icon-only" onClick={onClose} title="Close">
            <X size={16} />
          </button>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)}>
          <div className="modal-body">
            <p className="modal-desc">
              Save current style settings for <strong>{toolLabel}</strong> as a reusable template.
            </p>
            <label className="ind-field">
              <span>Template Name</span>
              <input
                autoFocus
                type="text"
                className="quick-bar-input"
                style={{ height: 32, fontSize: 12, padding: '0 10px' }}
                placeholder={`e.g. ${toolLabel} Default`}
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </label>
            {willOverwrite && (
              <div className="modal-feedback error" style={{ padding: '6px 9px' }}>
                A template named &ldquo;{trimmed}&rdquo; already exists and will be overwritten.
              </div>
            )}
          </div>

          <div className="modal-footer" style={{ justifyContent: 'flex-end' }}>
            <button type="button" className="secondary-btn" onClick={onClose}>
              Cancel
            </button>
            <button
              type="submit"
              className="primary-btn"
              disabled={!trimmed || saving}
            >
              {saving ? 'Saving...' : 'Save Template'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
