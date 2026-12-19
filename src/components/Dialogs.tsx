import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { ROOT_ID, normalizeTags, type BookmarkNode } from '../types';
import type { IconName } from './Icon';
import { trapTabIndex } from '../lib/a11y';
import {
  normalizeUrlInput,
  stripTrackingParams,
  type TreeIndex,
  type UrlSuggestions,
} from '../lib/tree';
import { Icon } from './Icon';

const FOCUSABLE_SELECTOR =
  'button:not([disabled]), input:not([disabled]), [href], select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

interface ModalProps {
  title: string;
  subtitle?: string;
  onClose: () => void;
  children: ReactNode;
  wide?: boolean;
}

export function Modal({ title, subtitle, onClose, children, wide = false }: ModalProps) {
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const panel = panelRef.current;
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    // Child effects focus their own first field. Only take focus when nothing
    // inside the dialog has it yet.
    if (panel && !(document.activeElement instanceof Node && panel.contains(document.activeElement))) {
      const first = panel.querySelector<HTMLElement>(FOCUSABLE_SELECTOR);
      (first ?? panel).focus?.({ preventScroll: true });
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        closeRef.current();
      }
      if (event.key === 'Tab' && panelRef.current) {
        const focusable = Array.from(panelRef.current.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR));
        if (focusable.length === 0) {
          event.preventDefault();
          return;
        }
        const activeIndex = focusable.indexOf(document.activeElement as HTMLElement);
        const next = trapTabIndex(activeIndex, focusable.length, event.shiftKey);
        const natural = activeIndex < 0 ? null : activeIndex + (event.shiftKey ? -1 : 1);
        if (activeIndex < 0 || natural !== next) {
          event.preventDefault();
          focusable[next]?.focus();
        }
      }
    };
    document.addEventListener('keydown', handleKeyDown, true);
    return () => {
      document.removeEventListener('keydown', handleKeyDown, true);
      previous?.focus?.({ preventScroll: true });
    };
  }, []);

  return (
    <div
      className="modal-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        ref={panelRef}
        className={`modal${wide ? ' modal-wide' : ''}`}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        tabIndex={-1}
      >
        <div className="modal-head">
          <div>
            <h2 className="modal-title">{title}</h2>
            {subtitle && <p className="modal-subtitle">{subtitle}</p>}
          </div>
          <button type="button" className="icon-btn" aria-label="Close dialog" onClick={onClose}>
            <Icon name="close" size={18} />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

export interface BookmarkFormValues {
  title: string;
  url: string;
  note?: string;
  tags?: string[];
  folderId?: string;
}

interface BookmarkDialogProps {
  mode: 'add' | 'edit';
  initial?: BookmarkNode;
  folderName?: string;
  /** Folder that will hold a new bookmark. Used to compare with folder suggestions. */
  folderId?: string;
  /** Domain-based tag and folder suggestions. */
  getSuggestions?: (url: string) => UrlSuggestions;
  onSubmit: (values: BookmarkFormValues) => void;
  onClose: () => void;
}

export function BookmarkDialog({
  mode,
  initial,
  folderName,
  folderId,
  getSuggestions,
  onSubmit,
  onClose,
}: BookmarkDialogProps) {
  const [title, setTitle] = useState(initial?.title ?? '');
  const [url, setUrl] = useState(initial?.url ?? '');
  const [note, setNote] = useState(initial?.note ?? '');
  const [tags, setTags] = useState((initial?.tags ?? []).join(', '));
  const [useSuggestedFolder, setUseSuggestedFolder] = useState(false);
  const [error, setError] = useState('');
  const urlRef = useRef<HTMLInputElement>(null);
  const titleRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const target = mode === 'edit' ? titleRef.current : urlRef.current;
    target?.focus();
    if (mode === 'edit') target?.select();
  }, [mode]);

  const suggestions = getSuggestions && url.trim() ? getSuggestions(url.trim()) : null;
  const currentTags = normalizeTags(tags);
  const trackingFree = stripTrackingParams(url.trim());
  const canCleanTracking = trackingFree !== url.trim();

  const toggleSuggestedTag = (tag: string) => {
    const next = currentTags.includes(tag)
      ? currentTags.filter((value) => value !== tag)
      : [...currentTags, tag];
    setTags(next.join(', '));
  };

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    const normalized = normalizeUrlInput(url);
    if (!normalized) {
      setError('Enter a valid web address, for example example.com or https://example.com');
      urlRef.current?.focus();
      return;
    }
    if (mode === 'add' && !url.trim()) {
      setError('A web address is required.');
      return;
    }
    if (mode === 'edit' && !title.trim() && !url.trim()) {
      setError('Add a title or a web address.');
      return;
    }
    const nextTags = normalizeTags(tags);
    onSubmit({
      title: title.trim() || normalized,
      url: normalized,
      note: note.trim() || undefined,
      tags: nextTags.length > 0 ? nextTags : undefined,
      folderId:
        mode === 'add' && useSuggestedFolder && suggestions?.folderId
          ? suggestions.folderId
          : undefined,
    });
  };

  const suggestedFolder =
    mode === 'add' && suggestions?.folderId && suggestions.folderId !== folderId
      ? suggestions.folderId
      : null;

  return (
    <Modal
      title={mode === 'add' ? 'Add bookmark' : 'Edit bookmark'}
      subtitle={folderName ? `Saved in ${folderName}` : undefined}
      onClose={onClose}
    >
      <form className="form" onSubmit={handleSubmit} noValidate>
        <label className="field">
          <span className="field-label">Title</span>
          <input
            ref={titleRef}
            className="input"
            type="text"
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            placeholder="A short, useful name"
            autoComplete="off"
            spellCheck={false}
          />
        </label>
        <label className="field">
          <span className="field-label">
            Web address <span className="field-required">required</span>
          </span>
          <input
            ref={urlRef}
            className={`input${error ? ' has-error' : ''}`}
            type="text"
            inputMode="url"
            value={url}
            onChange={(event) => {
              setUrl(event.target.value);
              if (error) setError('');
            }}
            placeholder="https://example.com"
            autoComplete="off"
            spellCheck={false}
            aria-invalid={Boolean(error)}
            aria-describedby={error ? 'bookmark-url-error' : undefined}
          />
          {canCleanTracking && (
            <button
              type="button"
              className="link-btn"
              onClick={() => {
                setUrl(trackingFree);
                if (error) setError('');
              }}
            >
              <Icon name="wand" size={13} />
              Remove tracking parts from this link
            </button>
          )}
        </label>
        {suggestions &&
          (suggestions.tags.length > 0 || suggestedFolder) && (
            <div className="suggest-box" aria-label="Suggestions from the same site">
              {suggestions.tags.length > 0 && (
                <div className="suggest-row">
                  <span className="field-hint">Tags used for this site:</span>
                  <span className="tag-chips">
                    {suggestions.tags.map((tag) => (
                      <button
                        key={tag}
                        type="button"
                        className={`suggest-chip${currentTags.includes(tag) ? ' is-on' : ''}`}
                        aria-pressed={currentTags.includes(tag)}
                        onClick={() => toggleSuggestedTag(tag)}
                      >
                        <Icon name="plus" size={11} />
                        {tag}
                      </button>
                    ))}
                  </span>
                </div>
              )}
              {suggestedFolder && suggestions.folderLabel && (
                <label className="checkbox-row">
                  <input
                    type="checkbox"
                    checked={useSuggestedFolder}
                    onChange={(event) => setUseSuggestedFolder(event.target.checked)}
                  />
                  <span>
                    Save in “{suggestions.folderLabel}” instead
                    <span className="field-hint"> Other bookmarks from this site are there.</span>
                  </span>
                </label>
              )}
            </div>
          )}
        <label className="field">
          <span className="field-label">Tags</span>
          <input
            className="input"
            type="text"
            value={tags}
            onChange={(event) => setTags(event.target.value)}
            placeholder="work, reading, ideas"
            autoComplete="off"
            spellCheck={false}
          />
          <span className="field-hint">Comma or space separated.</span>
        </label>
        <label className="field">
          <span className="field-label">Note</span>
          <textarea
            className="input textarea"
            value={note}
            onChange={(event) => setNote(event.target.value)}
            placeholder="Why you saved this"
            rows={3}
          />
        </label>
        {error ? (
          <p className="form-error" id="bookmark-url-error" role="alert">
            <Icon name="alert" size={15} />
            {error}
          </p>
        ) : (
          <p className="field-hint">A missing https:// is added for you.</p>
        )}
        <div className="modal-actions">
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn btn-primary">
            {mode === 'add' ? 'Add bookmark' : 'Save changes'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

interface FolderDialogProps {
  mode: 'add' | 'edit';
  initialTitle?: string;
  parentName?: string;
  onSubmit: (title: string) => void;
  onClose: () => void;
}

export function FolderDialog({ mode, initialTitle = '', parentName, onSubmit, onClose }: FolderDialogProps) {
  const [title, setTitle] = useState(initialTitle);
  const [error, setError] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    inputRef.current?.focus();
    inputRef.current?.select();
  }, []);

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    const trimmed = title.trim();
    if (!trimmed) {
      setError('Enter a folder name.');
      inputRef.current?.focus();
      return;
    }
    onSubmit(trimmed);
  };

  return (
    <Modal
      title={mode === 'add' ? 'New folder' : 'Rename folder'}
      subtitle={parentName ? `Inside ${parentName}` : undefined}
      onClose={onClose}
    >
      <form className="form" onSubmit={handleSubmit} noValidate>
        <label className="field">
          <span className="field-label">Folder name</span>
          <input
            ref={inputRef}
            className={`input${error ? ' has-error' : ''}`}
            type="text"
            value={title}
            onChange={(event) => {
              setTitle(event.target.value);
              if (error) setError('');
            }}
            placeholder="e.g. Design inspiration"
            autoComplete="off"
            aria-invalid={Boolean(error)}
          />
        </label>
        {error && (
          <p className="form-error" role="alert">
            <Icon name="alert" size={15} />
            {error}
          </p>
        )}
        <div className="modal-actions">
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn btn-primary">
            {mode === 'add' ? 'Create folder' : 'Save name'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

interface TagDialogProps {
  tag: string;
  count: number;
  onSubmit: (nextTag: string) => void;
  onClose: () => void;
}

/** Renames a tag. A new name that already exists merges the two tags. */
export function TagDialog({ tag, count, onSubmit, onClose }: TagDialogProps) {
  const [value, setValue] = useState(tag);
  const [error, setError] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    inputRef.current?.focus();
    inputRef.current?.select();
  }, []);

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    const next = normalizeTags(value)[0];
    if (!next) {
      setError('Enter a tag name. Use letters, numbers, - and _.');
      inputRef.current?.focus();
      return;
    }
    onSubmit(next);
  };

  return (
    <Modal
      title="Rename tag"
      subtitle={`${count} ${count === 1 ? 'bookmark uses' : 'bookmarks use'} “${tag}”.`}
      onClose={onClose}
    >
      <form className="form" onSubmit={handleSubmit} noValidate>
        <label className="field">
          <span className="field-label">New tag name</span>
          <input
            ref={inputRef}
            className={`input${error ? ' has-error' : ''}`}
            type="text"
            value={value}
            onChange={(event) => {
              setValue(event.target.value);
              if (error) setError('');
            }}
            placeholder="e.g. reading"
            autoComplete="off"
            spellCheck={false}
            aria-invalid={Boolean(error)}
          />
          <span className="field-hint">If the name already exists, the two tags merge.</span>
        </label>
        {error && (
          <p className="form-error" role="alert">
            <Icon name="alert" size={15} />
            {error}
          </p>
        )}
        <div className="modal-actions">
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn btn-primary">
            Rename tag
          </button>
        </div>
      </form>
    </Modal>
  );
}

interface PasteUrlsDialogProps {
  folderName?: string;
  onSubmit: (urls: string[]) => void;
  onClose: () => void;
}

/** Adds several bookmarks at once from pasted links, one per line. */
export function PasteUrlsDialog({ folderName, onSubmit, onClose }: PasteUrlsDialogProps) {
  const [text, setText] = useState('');
  const inputRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  const parsed = useMemo(() => {
    const seen = new Set<string>();
    const urls: string[] = [];
    let skipped = 0;
    for (const line of text.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      const normalized = normalizeUrlInput(trimmed);
      if (!normalized) {
        skipped += 1;
        continue;
      }
      if (seen.has(normalized)) continue;
      seen.add(normalized);
      urls.push(normalized);
    }
    return { urls, skipped };
  }, [text]);

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (parsed.urls.length === 0) return;
    onSubmit(parsed.urls);
  };

  return (
    <Modal
      title="Paste links"
      subtitle={folderName ? `Adds them to ${folderName}, one bookmark per link.` : undefined}
      onClose={onClose}
    >
      <form className="form" onSubmit={handleSubmit} noValidate>
        <label className="field">
          <span className="field-label">Links, one per line</span>
          <textarea
            ref={inputRef}
            className="input textarea paste-area"
            value={text}
            onChange={(event) => setText(event.target.value)}
            placeholder={'https://example.com\nhttps://another.example/page'}
            rows={7}
            spellCheck={false}
          />
          <span className="field-hint">
            {parsed.urls.length > 0
              ? `${parsed.urls.length} ${parsed.urls.length === 1 ? 'link is' : 'links are'} ready.`
              : 'Paste links here. A missing https:// is added for you.'}
            {parsed.skipped > 0
              ? ` ${parsed.skipped} ${parsed.skipped === 1 ? 'line was' : 'lines were'} skipped.`
              : ''}
          </span>
        </label>
        <div className="modal-actions">
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn btn-primary" disabled={parsed.urls.length === 0}>
            {parsed.urls.length === 0
              ? 'Add bookmarks'
              : `Add ${parsed.urls.length} ${parsed.urls.length === 1 ? 'bookmark' : 'bookmarks'}`}
          </button>
        </div>
      </form>
    </Modal>
  );
}

interface ConfirmDialogProps {
  title: string;
  message: string;
  confirmLabel: string;
  danger?: boolean;
  onConfirm: () => void;
  onClose: () => void;
}

export function ConfirmDialog({
  title,
  message,
  confirmLabel,
  danger = false,
  onConfirm,
  onClose,
}: ConfirmDialogProps) {
  const cancelRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    cancelRef.current?.focus();
  }, []);

  return (
    <Modal title={title} onClose={onClose}>
      <div className="form">
        <p className="confirm-message">{message}</p>
        <div className="modal-actions">
          <button ref={cancelRef} type="button" className="btn btn-ghost" onClick={onClose}>
            Cancel
          </button>
          <button
            type="button"
            className={`btn ${danger ? 'btn-danger-soft' : 'btn-primary'}`}
            onClick={() => {
              onConfirm();
              onClose();
            }}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </Modal>
  );
}

interface ShortcutRow {
  keys: string[];
  label: string;
}

const SHORTCUT_GROUPS: { title: string; rows: ShortcutRow[]; icon: IconName }[] = [
  {
    title: 'Move and open',
    icon: 'keyboard',
    rows: [
      { keys: ['↑', '↓'], label: 'Move the active row' },
      { keys: ['Enter'], label: 'Open the active bookmark' },
      { keys: ['Ctrl', 'K'], label: 'Quick open: search and open from anywhere' },
      { keys: ['/'], label: 'Focus the search box' },
      { keys: ['Esc'], label: 'Clear the active row or close a menu' },
    ],
  },
  {
    title: 'Select and edit',
    icon: 'edit',
    rows: [
      { keys: ['Space'], label: 'Select or deselect the active row' },
      { keys: ['Shift', '↑ / ↓'], label: 'Extend the selection with the arrow keys' },
      { keys: ['F2'], label: 'Rename the active bookmark in place' },
      { keys: ['Delete'], label: 'Delete the active row or the selection' },
      { keys: ['Double-click title'], label: 'Rename a bookmark in place' },
      { keys: ['Double-click link'], label: 'Change the web address in place' },
      { keys: ['Ctrl', 'Z'], label: 'Undo' },
      { keys: ['Ctrl', 'Shift', 'Z'], label: 'Redo' },
      { keys: ['?'], label: 'Show this shortcut list' },
    ],
  },
];

export function ShortcutsDialog({ onClose }: { onClose: () => void }) {
  return (
    <Modal
      title="Keyboard shortcuts"
      subtitle="Harbor works with the keyboard. These keys save the most time."
      onClose={onClose}
      wide
    >
      <div className="shortcut-groups">
        {SHORTCUT_GROUPS.map((group) => (
          <section key={group.title} className="shortcut-group" aria-label={group.title}>
            <h3 className="shortcut-group-title">
              <Icon name={group.icon} size={15} />
              {group.title}
            </h3>
            <dl className="shortcut-list">
              {group.rows.map((row) => (
                <div key={row.label} className="shortcut-row">
                  <dt className="shortcut-keys">
                    {row.keys.map((key) => (
                      <kbd key={key} className="shortcut-kbd">
                        {key}
                      </kbd>
                    ))}
                  </dt>
                  <dd className="shortcut-label">{row.label}</dd>
                </div>
              ))}
            </dl>
          </section>
        ))}
      </div>
      <div className="modal-actions">
        <button type="button" className="btn btn-primary" onClick={onClose}>
          Close
        </button>
      </div>
    </Modal>
  );
}

interface MoveDialogProps {
  ids: string[];
  index: TreeIndex;
  onMove: (targetFolderId: string) => void;
  onClose: () => void;
}

export function MoveDialog({ ids, index, onMove, onClose }: MoveDialogProps) {
  const [query, setQuery] = useState('');
  const normalizedQuery = query.trim().toLowerCase();

  const canMoveTo = (folderId: string): boolean => {
    for (const id of ids) {
      if (id === ROOT_ID || id === folderId) return false;
      const node = index.byId.get(id);
      if (!node) return false;
      if (node.type === 'folder') {
        // Target is inside the folder being moved.
        let cursor: string | null | undefined = folderId;
        while (cursor) {
          if (cursor === id) return false;
          cursor = index.parent.get(cursor) ?? null;
        }
      }
    }
    return true;
  };

  const options = index.folders.filter(({ folder }) => {
    const name = folder.id === ROOT_ID ? 'All bookmarks' : folder.title;
    return !normalizedQuery || name.toLowerCase().includes(normalizedQuery);
  });

  const firstValid = options.find(({ folder }) => canMoveTo(folder.id))?.folder.id;

  useEffect(() => {
    if (firstValid) {
      const element = document.querySelector<HTMLElement>(
        `[data-move-folder="${CSS.escape(firstValid)}"]`,
      );
      element?.focus();
    }
  }, [firstValid]);

  return (
    <Modal
      title={`Move ${ids.length === 1 ? '1 item' : `${ids.length} items`}`}
      subtitle="Choose a destination folder. Drag and drop works too."
      onClose={onClose}
      wide
    >
      <div className="move-dialog">
        <div className="search-field move-search">
          <span className="search-icon">
            <Icon name="search" size={16} />
          </span>
          <input
            className="search-input"
            type="text"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Filter folders"
            aria-label="Filter destination folders"
            autoComplete="off"
            spellCheck={false}
          />
          {query && (
            <button
              type="button"
              className="search-clear"
              aria-label="Clear folder filter"
              onClick={() => setQuery('')}
            >
              <Icon name="close" size={14} />
            </button>
          )}
        </div>

        <div className="move-options" role="listbox" aria-label="Destination folders">
          {options.length === 0 && <p className="move-empty">No folders match “{query.trim()}”.</p>}
          {options.map(({ folder, depth }) => {
            const allowed = canMoveTo(folder.id);
            const name = folder.id === ROOT_ID ? 'All bookmarks' : folder.title;
            const count = index.counts.get(folder.id) ?? 0;
            return (
              <button
                key={folder.id}
                type="button"
                role="option"
                aria-selected={false}
                disabled={!allowed}
                data-move-folder={folder.id}
                className="move-option"
                style={{ paddingLeft: 12 + Math.min(depth, 8) * 16 }}
                title={allowed ? `Move to ${name}` : 'Cannot move a folder into itself or its subfolder'}
                onClick={() => {
                  if (allowed) onMove(folder.id);
                }}
              >
                <Icon name={folder.id === ROOT_ID ? 'layers' : 'folder'} size={17} />
                <span className="move-option-name">{name}</span>
                {!allowed && <span className="move-option-note">Not allowed</span>}
                <span className="move-option-count">{count.toLocaleString('en-US')}</span>
              </button>
            );
          })}
        </div>

        <div className="modal-actions">
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            Cancel
          </button>
        </div>
      </div>
    </Modal>
  );
}
