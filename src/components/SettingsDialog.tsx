import { useState } from 'react';
import { Modal } from './Dialogs';
import { Icon } from './Icon';
import type { AppSettings } from '../types';

interface Props {
  settings: AppSettings;
  onSave: (next: AppSettings) => void;
  onClose: () => void;
  onClearSaved?: () => void;
}

export function SettingsDialog({ settings, onSave, onClose, onClearSaved }: Props) {
  const [draft, setDraft] = useState<AppSettings>(settings);

  const toggleRule = (rule: 'url' | 'title' | 'domain') => {
    setDraft((prev) => {
      const has = prev.duplicateRules.includes(rule);
      const next = has
        ? prev.duplicateRules.filter((r) => r !== rule)
        : [...prev.duplicateRules, rule];
      if (next.length === 0) return prev;
      return { ...prev, duplicateRules: next };
    });
  };

  return (
    <Modal title="Settings" subtitle="Preferences for this tab." onClose={onClose} wide>
      <div className="form">
        <fieldset className="field">
          <legend className="field-label">Duplicate detection rules</legend>
          <p className="field-hint">A bookmark is a duplicate when it matches all chosen rules.</p>
          {(['url', 'title', 'domain'] as const).map((rule) => (
            <label key={rule} className="checkbox-row">
              <input
                type="checkbox"
                checked={draft.duplicateRules.includes(rule)}
                onChange={() => toggleRule(rule)}
              />
              <span>
                {rule === 'url' && 'Same web address'}
                {rule === 'title' && 'Same title'}
                {rule === 'domain' && 'Same domain'}
              </span>
            </label>
          ))}
        </fieldset>

        <label className="field">
          <span className="field-label">Default sort</span>
          <select
            className="input"
            value={draft.defaultSort}
            onChange={(event) => setDraft({ ...draft, defaultSort: event.target.value as AppSettings['defaultSort'] })}
          >
            <option value="manual">Manual (import order)</option>
            <option value="title-asc">Title A–Z</option>
            <option value="title-desc">Title Z–A</option>
            <option value="date-newest">Date newest first</option>
            <option value="date-oldest">Date oldest first</option>
            <option value="domain-asc">Domain A–Z</option>
          </select>
        </label>

        <label className="checkbox-row">
          <input
            type="checkbox"
            checked={draft.confirmDelete}
            onChange={(event) => setDraft({ ...draft, confirmDelete: event.target.checked })}
          />
          <span>Confirm before deleting</span>
        </label>

        <label className="checkbox-row">
          <input
            type="checkbox"
            checked={draft.openLinksInNewTab}
            onChange={(event) => setDraft({ ...draft, openLinksInNewTab: event.target.checked })}
          />
          <span>Open links in a new tab</span>
        </label>

        {onClearSaved && (
          <fieldset className="field">
            <legend className="field-label">Saved copy in this browser</legend>
            <p className="field-hint">
              Harbor keeps your bookmarks and settings here so you can pick up where you left
              off. Nothing is sent to a server.
            </p>
            <button type="button" className="btn btn-soft btn-compact" onClick={onClearSaved}>
              <Icon name="trash" size={14} />
              Delete saved copy
            </button>
          </fieldset>
        )}
        <div className="modal-actions">
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            Cancel
          </button>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => {
              onSave(draft);
              onClose();
            }}
          >
            <Icon name="check" size={15} />
            Save settings
          </button>
        </div>
      </div>
    </Modal>
  );
}