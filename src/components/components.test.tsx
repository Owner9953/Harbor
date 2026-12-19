import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import type { BookmarkNode, FolderNode } from '../types';
import { buildIndex } from '../lib/tree';
import { parseBookmarksHtml } from '../lib/netscape';
import { BookmarkRow, Highlight } from './BookmarkRow';
import { Sidebar } from './Sidebar';
import { ContextMenu } from './ContextMenu';
import { ConfirmDialog, ShortcutsDialog, TagDialog, PasteUrlsDialog, BookmarkDialog } from './Dialogs';

const noop = () => {};

const bookmark: BookmarkNode = {
  id: 'b1',
  type: 'bookmark',
  title: 'React docs',
  url: 'https://react.dev/',
  addDate: 1718756794,
  tags: ['frontend', 'reading'],
  note: 'Read before the next release',
};

function renderRow(overrides: Partial<Parameters<typeof BookmarkRow>[0]> = {}) {
  return renderToStaticMarkup(
    <BookmarkRow
      bookmark={bookmark}
      selected={false}
      selectIndex={0}
      onSelect={noop}
      onEdit={noop}
      onDragStart={noop}
      onDragEnd={noop}
      onEditField={noop}
      onInlineSave={() => true}
      {...overrides}
    />,
  );
}

describe('BookmarkRow markup', () => {
  it('shows tags and the note as buttons with clear labels', () => {
    const html = renderRow();
    expect(html).toContain('aria-label="Select React docs"');
    expect(html).toContain('aria-label="Edit tags for React docs"');
    expect(html).toContain('aria-label="Edit note for React docs"');
    expect(html).toContain('aria-label="Edit React docs"');
    expect(html).toContain('class="tag-chip"');
    expect(html).toContain('frontend');
    expect(html).toContain('Read before the next release');
    expect(html).toContain('title="https://react.dev/ — double-click to change"');
  });

  it('marks selected, active and drop states', () => {
    const html = renderRow({ selected: true, active: true, dropPosition: 'before' });
    expect(html).toContain('is-selected');
    expect(html).toContain('aria-selected="true"');
    expect(html).toContain('is-active');
    expect(html).toContain('is-drop-before');
  });

  it('switches a field to a one-line editor when editing', () => {
    const title = renderRow({ editingField: 'title' });
    expect(title).toContain('aria-label="Edit title for React docs"');
    expect(title).toContain('value="React docs"');
    expect(title).toContain('draggable="false"');

    const tags = renderRow({ editingField: 'tags' });
    expect(tags).toContain('aria-label="Edit tags for React docs"');
    expect(tags).toContain('value="frontend, reading"');

    const note = renderRow({ editingField: 'note' });
    expect(note).toContain('value="Read before the next release"');
  });

  it('hides the meta line when there are no tags or notes', () => {
    const plain: BookmarkNode = { id: 'b2', type: 'bookmark', title: 'Plain', url: 'https://x.example/', addDate: null };
    const html = renderRow({ bookmark: plain });
    expect(html).not.toContain('row-meta');
    expect(html).toContain('No date');
  });
});

describe('Highlight', () => {
  it('wraps each query word, ignoring case, and leaves text plain without a query', () => {
    expect(renderToStaticMarkup(<Highlight text="React Guide" query="react" />)).toBe(
      '<span></span><mark class="search-mark">React</mark><span> Guide</span>',
    );
    expect(renderToStaticMarkup(<Highlight text="React Guide" query="   " />)).toBe('React Guide');
  });
});

describe('Dialogs markup', () => {
  it('gives dialogs a labelled modal role and a keyboard shortcut list', () => {
    const shortcuts = renderToStaticMarkup(<ShortcutsDialog onClose={noop} />);
    expect(shortcuts).toContain('role="dialog"');
    expect(shortcuts).toContain('aria-modal="true"');
    expect(shortcuts).toContain('aria-label="Keyboard shortcuts"');
    expect(shortcuts).toContain('Ctrl');
    expect(shortcuts).toContain('F2');
    expect(shortcuts).toContain('Quick open');
  });

  it('renders the tag rename, confirm and paste dialogs', () => {
    const tag = renderToStaticMarkup(<TagDialog tag="frontend" count={2} onSubmit={noop} onClose={noop} />);
    expect(tag).toContain('Rename tag');
    expect(tag).toContain('2 bookmarks use');
    expect(tag).toContain('value="frontend"');

    const confirm = renderToStaticMarkup(
      <ConfirmDialog title="Delete bookmarks?" message="Delete 2 items?" confirmLabel="Delete 2 items" danger onConfirm={noop} onClose={noop} />,
    );
    expect(confirm).toContain('Delete 2 items');
    expect(confirm).toContain('Cancel');

    const paste = renderToStaticMarkup(<PasteUrlsDialog folderName="Work" onSubmit={noop} onClose={noop} />);
    expect(paste).toContain('Paste links');
    expect(paste).toContain('Adds them to Work');
    expect(paste).toContain('disabled');
  });

  it('shows tag suggestions in the bookmark dialog and a working tracking-clean button', () => {
    const html = renderToStaticMarkup(
      <BookmarkDialog
        mode="add"
        folderName="Inbox"
        folderId="f1"
        initial={{ id: 'b1', type: 'bookmark', title: 'Watch', url: 'https://video.example/watch?v=1&utm_source=mail', addDate: null, tags: ['frontend'] }}
        getSuggestions={() => ({ tags: ['frontend', 'video'], folderId: 'f2', folderLabel: 'Guides' })}
        onSubmit={noop}
        onClose={noop}
      />,
    );
    expect(html).toContain('Tags used for this site:');
    expect(html).toContain('suggest-chip is-on');
    expect(html).toContain('video');
    expect(html).toContain('Save in “Guides” instead');
    expect(html).toContain('Remove tracking parts from this link');
  });
});

describe('Sidebar markup', () => {
  const root: FolderNode = parseBookmarksHtml(`<DL><p>
      <DT><H3>Work</H3><DL><p>
        <DT><A HREF="https://docs.example/react" TAGS="frontend, reading">React Guide</A>
        <DD>Hooks notes
        <DT><A HREF="https://docs.example/vite" TAGS="frontend">Vite Guide</A>
      </DL><p>
    </DL><p>`);
  const index = buildIndex(root);

  const renderSidebar = (view: Parameters<typeof Sidebar>[0]['view']) =>
    renderToStaticMarkup(
      <Sidebar
        open
        hasData
        root={root}
        index={index}
        view={view}
        expanded={new Set(['root'])}
        dragIds={[]}
        dropTargetId={null}
        recentCount={1}
        weekCount={2}
        healthChecked
        healthUnreachable={0}
        onClose={noop}
        onToggle={noop}
        onSelectFolder={noop}
        onFindDuplicates={noop}
        onOpenRecent={noop}
        onOpenWeek={noop}
        onOpenHealth={noop}
        onImportClick={noop}
        onRenameFolder={noop}
        onTagClick={noop}
        onTagContextMenu={noop}
        onTagDragOver={noop}
        onTagDragLeave={noop}
        onTagDrop={noop}
        onFolderDragStart={noop}
        onFolderDragOver={noop}
        onFolderDragLeave={noop}
        onFolderDrop={noop}
        onDragEnd={noop}
      />,
    );

  it('shows smart views with counts and marks the current tag as current page', () => {
    const html = renderSidebar({ type: 'tag', tag: 'frontend' });
    expect(html).toContain('Recently added');
    expect(html).toContain('Added this week');
    expect(html).toContain('Link check');
    expect(html).toContain('aria-current="page"');
    expect(html).toContain('tag-list-item is-active');
    expect(html).toContain('aria-label="0 extra copies"');
    expect(html).toContain('Saved in this browser. Nothing is uploaded.');
  });

  it('marks the active smart view and keeps other tags inactive', () => {
    const html = renderSidebar({ type: 'recent' });
    expect(html).toMatch(/aria-current="page"[\s\S]*?Recently added/);
    expect(html).not.toContain('tag-list-item is-active');
  });
});

describe('ContextMenu markup', () => {
  it('shows menu items with disabled and danger states', () => {
    vi.stubGlobal('window', { innerHeight: 800, innerWidth: 1200 });
    try {
      const html = renderToStaticMarkup(
        <ContextMenu
          x={10}
          y={10}
          onClose={noop}
          items={[
            { label: 'Edit bookmark…', icon: 'edit', onClick: noop },
            { label: 'Clean tracking parts', icon: 'wand', disabled: true, onClick: noop },
            { label: 'Delete', icon: 'trash', danger: true, onClick: noop },
          ]}
        />,
      );
      expect(html).toContain('role="menu"');
      expect(html).toContain('role="menuitem"');
      expect(html).toContain('disabled');
      expect(html).toContain('is-danger');
      expect(html).toContain('Edit bookmark…');
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
