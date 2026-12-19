import { useEffect, useMemo, useRef, useState } from 'react';
import { ROOT_ID, type BookmarkNode } from '../types';
import { menuIndexAfterKey } from '../lib/a11y';
import { bookmarksForQuery, pathLabel, type TreeIndex } from '../lib/tree';
import { Modal } from './Dialogs';
import { Favicon } from './BookmarkRow';
import { Icon } from './Icon';

interface QuickOpenProps {
  index: TreeIndex;
  onOpen: (bookmark: BookmarkNode) => void;
  onClose: () => void;
}

/** A small search box that opens any bookmark from anywhere in the app. */
export function QuickOpen({ index, onOpen, onClose }: QuickOpenProps) {
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  const results = useMemo(() => {
    if (query.trim()) return bookmarksForQuery(index, query).slice(0, 30);
    return index.allBookmarks
      .filter((bookmark) => bookmark.addDate !== null)
      .sort((a, b) => (b.addDate ?? 0) - (a.addDate ?? 0))
      .slice(0, 8);
  }, [index, query]);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  useEffect(() => {
    setActive(0);
  }, [query]);

  useEffect(() => {
    const element = listRef.current?.querySelector<HTMLElement>(`[data-quick-index="${active}"]`);
    element?.scrollIntoView({ block: 'nearest' });
  }, [active]);

  const move = (key: string) => {
    const next = menuIndexAfterKey(active, results.length, key);
    if (next !== null) setActive(next);
  };

  return (
    <Modal title="Quick open" subtitle="Type to find a bookmark. Enter opens it." onClose={onClose}>
      <div className="quick-open">
        <div className="search-field quick-search">
          <span className="search-icon">
            <Icon name="search" size={17} />
          </span>
          <input
            ref={inputRef}
            className="search-input"
            type="text"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
                event.preventDefault();
                move(event.key);
              } else if (event.key === 'Enter') {
                event.preventDefault();
                const bookmark = results[active];
                if (bookmark) onOpen(bookmark);
              }
            }}
            placeholder="Search title, link, tag, note or folder"
            aria-label="Quick open search"
            role="combobox"
            aria-expanded="true"
            aria-controls="quick-open-results"
            aria-activedescendant={results[active] ? `quick-open-${results[active].id}` : undefined}
            autoComplete="off"
            spellCheck={false}
          />
          {query && (
            <button
              type="button"
              className="search-clear"
              aria-label="Clear quick open search"
              onClick={() => setQuery('')}
            >
              <Icon name="close" size={14} />
            </button>
          )}
        </div>

        <div
          ref={listRef}
          id="quick-open-results"
          className="quick-results"
          role="listbox"
          aria-label="Quick open results"
        >
          {results.length === 0 && (
            <p className="quick-empty">
              No bookmarks match “{query.trim()}”. Try a word from the title, a tag or a folder.
            </p>
          )}
          {results.map((bookmark, position) => (
            <button
              key={bookmark.id}
              id={`quick-open-${bookmark.id}`}
              data-quick-index={position}
              type="button"
              role="option"
              aria-selected={position === active}
              className={`quick-item${position === active ? ' is-active' : ''}`}
              onMouseEnter={() => setActive(position)}
              onClick={() => onOpen(bookmark)}
            >
              <Favicon url={bookmark.url} title={bookmark.title} size="sm" />
              <span className="quick-item-main">
                <span className="quick-item-title">{bookmark.title}</span>
                <span className="quick-item-url">{bookmark.url}</span>
              </span>
              <span className="quick-item-path">
                <Icon name="folder" size={12} />
                {pathLabel(index, index.parent.get(bookmark.id) ?? ROOT_ID)}
              </span>
            </button>
          ))}
        </div>

        <p className="quick-foot">
          <kbd className="shortcut-kbd">↑</kbd>
          <kbd className="shortcut-kbd">↓</kbd> move
          <span className="quick-foot-sep">·</span>
          <kbd className="shortcut-kbd">Enter</kbd> open
          <span className="quick-foot-sep">·</span>
          <kbd className="shortcut-kbd">Esc</kbd> close
        </p>
      </div>
    </Modal>
  );
}
