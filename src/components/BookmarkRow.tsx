import { useEffect, useRef, useState, type CSSProperties, type DragEvent, type MouseEvent } from 'react';
import type { BookmarkNode } from '../types';
import { formatFullDate, formatSavedDate, hostnameForUrl, queryTokens } from '../lib/tree';
import { Icon } from './Icon';

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Wraps every query token in a <mark> without changing the rest of the text. */
export function Highlight({ text, query }: { text: string; query: string }) {
  const tokens = queryTokens(query);
  if (tokens.length === 0) return <>{text}</>;
  const uniqueTokens = [...new Set(tokens)].sort((a, b) => b.length - a.length);
  const pattern = new RegExp(`(${uniqueTokens.map(escapeRegExp).join('|')})`, 'gi');
  const tokenSet = new Set(uniqueTokens);
  const parts = text.split(pattern);
  return (
    <>
      {parts.map((part, index) =>
        part && tokenSet.has(part.toLowerCase()) ? (
          <mark key={index} className="search-mark">
            {part}
          </mark>
        ) : (
          <span key={index}>{part}</span>
        ),
      )}
    </>
  );
}

function hashString(value: string): number {
  let hash = 0;
  for (let i = 0; i < value.length; i += 1) hash = (hash * 31 + value.charCodeAt(i)) | 0;
  return Math.abs(hash);
}

export function Favicon({
  url,
  title,
  size = 'md',
}: {
  url: string;
  title: string;
  size?: 'md' | 'sm';
}) {
  const host = hostnameForUrl(url);
  const letter = (host.match(/[a-z0-9]/i)?.[0] ?? title.match(/[a-z0-9]/i)?.[0] ?? '•').toUpperCase();
  const hue = hashString(host || title) % 360;
  return (
    <span
      className={`favicon favicon-${size}`}
      style={{ '--fav-h': hue } as CSSProperties}
      aria-hidden="true"
    >
      {letter}
    </span>
  );
}

export type InlineField = 'title' | 'url' | 'tags' | 'note';

/** A one-line editor used inside a bookmark row. Enter or blur saves, Esc cancels. */
function InlineInput({
  initial,
  label,
  className,
  onSave,
  onCancel,
}: {
  initial: string;
  label: string;
  className?: string;
  onSave: (value: string) => boolean;
  onCancel: () => void;
}) {
  const [draft, setDraft] = useState(initial);
  const ref = useRef<HTMLInputElement>(null);
  const settledRef = useRef(false);

  useEffect(() => {
    ref.current?.focus();
    ref.current?.select();
  }, []);

  const settle = (save: boolean) => {
    if (settledRef.current) return;
    if (save) {
      if (onSave(draft)) settledRef.current = true;
      return;
    }
    settledRef.current = true;
    onCancel();
  };

  return (
    <input
      ref={ref}
      className={`inline-input${className ? ` ${className}` : ''}`}
      type="text"
      value={draft}
      aria-label={label}
      autoComplete="off"
      spellCheck={false}
      onChange={(event) => setDraft(event.target.value)}
      onClick={(event) => event.stopPropagation()}
      onDoubleClick={(event) => event.stopPropagation()}
      onKeyDown={(event) => {
        event.stopPropagation();
        if (event.key === 'Enter') {
          event.preventDefault();
          settle(true);
        } else if (event.key === 'Escape') {
          event.preventDefault();
          settle(false);
        }
      }}
      onBlur={() => settle(true)}
    />
  );
}

interface BookmarkRowProps {
  bookmark: BookmarkNode;
  folderPath?: string;
  duplicateCount?: number;
  selected: boolean;
  /** True for the row that the arrow keys act on. */
  active?: boolean;
  query?: string;
  selectIndex: number;
  editingField?: InlineField | null;
  dropPosition?: 'before' | 'after' | null;
  onSelect: (
    event: MouseEvent,
    bookmarkId: string,
    selectIndex: number,
    fromCheckbox?: boolean,
  ) => void;
  onEdit: (bookmark: BookmarkNode) => void;
  onDragStart: (event: DragEvent, bookmarkId: string) => void;
  onDragEnd: () => void;
  onDragOver?: (event: DragEvent, bookmark: BookmarkNode) => void;
  onDragLeave?: (bookmarkId: string) => void;
  onDrop?: (event: DragEvent, bookmark: BookmarkNode) => void;
  onContextMenu?: (event: MouseEvent, bookmark: BookmarkNode) => void;
  onEditField?: (bookmark: BookmarkNode, field: InlineField) => void;
  /** Returns false when the value is not valid, so the editor stays open. */
  onInlineSave?: (bookmark: BookmarkNode, field: InlineField, value: string) => boolean;
  onInlineCancel?: () => void;
}

export function BookmarkRow({
  bookmark,
  folderPath,
  duplicateCount = 0,
  selected,
  active = false,
  query = '',
  selectIndex,
  editingField = null,
  dropPosition = null,
  onSelect,
  onEdit,
  onDragStart,
  onDragEnd,
  onDragOver,
  onDragLeave,
  onDrop,
  onContextMenu,
  onEditField,
  onInlineSave,
  onInlineCancel,
}: BookmarkRowProps) {
  const handleDragStart = (event: DragEvent) => {
    event.dataTransfer.effectAllowed = 'move';
    onDragStart(event, bookmark.id);
  };

  const startInline = (event: MouseEvent, field: InlineField) => {
    if (!onEditField) return;
    event.stopPropagation();
    onEditField(bookmark, field);
  };

  const saveInline = (field: InlineField, value: string): boolean => onInlineSave?.(bookmark, field, value) ?? false;

  const savedDate = bookmark.addDate !== null ? new Date(bookmark.addDate * 1000) : null;
  const dateTime =
    savedDate && !Number.isNaN(savedDate.getTime()) ? savedDate.toISOString() : undefined;
  const hasTags = Boolean(bookmark.tags && bookmark.tags.length > 0);
  const showMeta = hasTags || Boolean(bookmark.note) || editingField === 'tags' || editingField === 'note';

  const className = [
    'bm-row',
    selected ? 'is-selected' : '',
    active ? 'is-active' : '',
    editingField ? 'is-editing' : '',
    dropPosition ? `is-drop-${dropPosition}` : '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <div
      className={className}
      role="option"
      aria-selected={selected}
      data-bookmark-id={bookmark.id}
      onClick={(event) => onSelect(event, bookmark.id, selectIndex, false)}
      onDoubleClick={() => onEdit(bookmark)}
      draggable={!editingField}
      onDragStart={handleDragStart}
      onDragEnd={onDragEnd}
      onDragOver={(event) => onDragOver?.(event, bookmark)}
      onDragLeave={(event) => {
        const next = event.relatedTarget;
        if (!(next instanceof Node) || !event.currentTarget.contains(next)) {
          onDragLeave?.(bookmark.id);
        }
      }}
      onDrop={(event) => onDrop?.(event, bookmark)}
      onContextMenu={(event) => {
        event.preventDefault();
        onContextMenu?.(event, bookmark);
      }}
    >
      <button
        type="button"
        className={`row-check${selected ? ' is-checked' : ''}`}
        aria-label={selected ? `Deselect ${bookmark.title}` : `Select ${bookmark.title}`}
        aria-pressed={selected}
        onClick={(event) => {
          event.stopPropagation();
          onSelect(event, bookmark.id, selectIndex, true);
        }}
      >
        {selected && <Icon name="check" size={12} />}
      </button>

      <Favicon url={bookmark.url} title={bookmark.title} />

      <div className="row-main">
        <div className="row-title-line">
          {editingField === 'title' ? (
            <InlineInput
              initial={bookmark.title}
              label={`Edit title for ${bookmark.title}`}
              className="inline-title"
              onSave={(value) => saveInline('title', value)}
              onCancel={() => onInlineCancel?.()}
            />
          ) : (
            <span
              className="row-title"
              title={`${bookmark.title} — double-click to rename`}
              onDoubleClick={(event) => startInline(event, 'title')}
            >
              <Highlight text={bookmark.title} query={query} />
            </span>
          )}
          {duplicateCount > 1 && (
            <span
              className="dup-badge"
              title={`Appears ${duplicateCount} times under your duplicate rules`}
            >
              <Icon name="duplicate" size={11} />
              Duplicate ×{duplicateCount}
            </span>
          )}
        </div>
        {editingField === 'url' ? (
          <InlineInput
            initial={bookmark.url}
            label={`Edit web address for ${bookmark.title}`}
            className="inline-url"
            onSave={(value) => saveInline('url', value)}
            onCancel={() => onInlineCancel?.()}
          />
        ) : (
          <div
            className="row-url"
            title={`${bookmark.url} — double-click to change`}
            onDoubleClick={(event) => startInline(event, 'url')}
          >
            <Highlight text={bookmark.url} query={query} />
          </div>
        )}
        {showMeta && (
          <div className="row-meta">
            {editingField === 'tags' ? (
              <InlineInput
                initial={(bookmark.tags ?? []).join(', ')}
                label={`Edit tags for ${bookmark.title}`}
                className="inline-tags"
                onSave={(value) => saveInline('tags', value)}
                onCancel={() => onInlineCancel?.()}
              />
            ) : hasTags ? (
              <span className="tag-chips">
                {bookmark.tags!.map((tag) => (
                  <button
                    key={tag}
                    type="button"
                    className="tag-chip"
                    title={`Edit tags for ${bookmark.title}`}
                    onClick={(event) => startInline(event, 'tags')}
                  >
                    {tag}
                  </button>
                ))}
              </span>
            ) : null}
            {editingField === 'note' ? (
              <InlineInput
                initial={bookmark.note ?? ''}
                label={`Edit note for ${bookmark.title}`}
                className="inline-note"
                onSave={(value) => saveInline('note', value)}
                onCancel={() => onInlineCancel?.()}
              />
            ) : bookmark.note ? (
              <button
                type="button"
                className="note-indicator"
                title={`${bookmark.note} — click to edit the note`}
                onClick={(event) => startInline(event, 'note')}
              >
                <Icon name="edit" size={11} />
                <span className="note-text">{bookmark.note}</span>
              </button>
            ) : null}
          </div>
        )}
        {folderPath !== undefined && (
          <div className="row-path" title={folderPath}>
            <Icon name="folder" size={12} />
            <span className="row-path-text">
              <Highlight text={folderPath} query={query} />
            </span>
          </div>
        )}
      </div>

      <time
        className="row-date"
        dateTime={dateTime}
        title={formatFullDate(bookmark.addDate)}
      >
        {formatSavedDate(bookmark.addDate)}
      </time>

      <div className="row-actions">
        <button
          type="button"
          className="row-edit"
          aria-label={`Edit tags for ${bookmark.title}`}
          title="Edit tags"
          onClick={(event) => startInline(event, 'tags')}
        >
          <Icon name="tag" size={15} />
        </button>
        <button
          type="button"
          className="row-edit"
          aria-label={`Edit note for ${bookmark.title}`}
          title="Edit note"
          onClick={(event) => startInline(event, 'note')}
        >
          <Icon name="fileText" size={15} />
        </button>
        <button
          type="button"
          className="row-edit"
          aria-label={`Edit ${bookmark.title}`}
          title="Edit bookmark"
          onClick={(event) => {
            event.stopPropagation();
            onEdit(bookmark);
          }}
        >
          <Icon name="edit" size={16} />
        </button>
      </div>
    </div>
  );
}
