import {
  Fragment,
  useCallback,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
  type DragEvent as ReactDragEvent,
  type MouseEvent as ReactMouseEvent,
} from 'react';
import {
  createRoot,
  getDirectBookmarks,
  isFolder,
  newId,
  ROOT_ID,
  type BookmarkItem,
  type BookmarkNode,
  type FolderNode,
  type View,
  type AppSettings,
  type SortMode,
  DEFAULT_SETTINGS,
  normalizeTags,
} from './types';
import {
  countTopLevel,
  parseBookmarksHtml,
  parseCsvBookmarks,
  serializeBookmarks,
  serializeBookmarksCsv,
  type ParsedStats,
} from './lib/netscape';
import {
  addTagToBookmarks,
  bookmarksForQuery,
  buildIndex,
  canMoveIds,
  cleanTrackingUrls,
  deleteTag,
  exportContainerFor,
  isDescendant,
  localDateStamp,
  moveNodes,
  normalizeUrlInput,
  pathLabel,
  removeNodes,
  renameTag,
  reorderNodes,
  slugify,
  sortBookmarksWithMode,
  sortFolderWithMode,
  sortSubtree,
  stripTrackingParams,
  suggestForUrl,
  updateNode,
  insertNode,
} from './lib/tree';
import { clearWorkspace, loadWorkspace, saveWorkspace } from './lib/storage';
import { checkLinks, isCheckableUrl, type LinkStatus } from './lib/health';
import { BookmarkRow, Favicon, type InlineField } from './components/BookmarkRow';
import {
  FolderDialog,
  BookmarkDialog,
  MoveDialog,
  TagDialog,
  PasteUrlsDialog,
  ShortcutsDialog,
  ConfirmDialog,
} from './components/Dialogs';
import { QuickOpen } from './components/QuickOpen';
import { Icon, type IconName } from './components/Icon';
import { Sidebar } from './components/Sidebar';
import { VirtualList } from './components/VirtualList';
import { ContextMenu, type ContextMenuItem } from './components/ContextMenu';
import { SettingsDialog } from './components/SettingsDialog';

/* -------------------------------------------------------------------------- */
/*  History                                                                   */
/* -------------------------------------------------------------------------- */

interface HistoryEntry {
  doc: FolderNode;
  rev: number;
}

interface HistoryState {
  past: HistoryEntry[];
  present: HistoryEntry;
  future: HistoryEntry[];
  savedRev: number;
  nextRev: number;
}

type HistoryAction =
  | { type: 'commit'; doc: FolderNode }
  | { type: 'undo' }
  | { type: 'redo' }
  | { type: 'import'; doc: FolderNode; merge: boolean }
  | { type: 'markSaved' };

function createInitialHistory(_initial: null): HistoryState {
  return {
    past: [],
    present: { doc: createRoot(), rev: 0 },
    future: [],
    savedRev: 0,
    nextRev: 1,
  };
}

function historyReducer(state: HistoryState, action: HistoryAction): HistoryState {
  switch (action.type) {
    case 'commit': {
      if (action.doc === state.present.doc) return state;
      return {
        ...state,
        past: [...state.past, state.present].slice(-100),
        present: { doc: action.doc, rev: state.nextRev },
        future: [],
        nextRev: state.nextRev + 1,
      };
    }
    case 'undo': {
      if (state.past.length === 0) return state;
      const previous = state.past[state.past.length - 1];
      return {
        ...state,
        past: state.past.slice(0, -1),
        present: previous,
        future: [state.present, ...state.future],
      };
    }
    case 'redo': {
      if (state.future.length === 0) return state;
      const next = state.future[0];
      return {
        ...state,
        past: [...state.past, state.present],
        present: next,
        future: state.future.slice(1),
      };
    }
    case 'import': {
      if (action.merge) {
        if (action.doc === state.present.doc) return state;
        return {
          ...state,
          past: [...state.past, state.present].slice(-100),
          present: { doc: action.doc, rev: state.nextRev },
          future: [],
          nextRev: state.nextRev + 1,
        };
      }
      return {
        ...state,
        past: [],
        present: { doc: action.doc, rev: state.nextRev },
        future: [],
        savedRev: state.nextRev,
        nextRev: state.nextRev + 1,
      };
    }
    case 'markSaved':
      return state.savedRev === state.present.rev ? state : { ...state, savedRev: state.present.rev };
    default:
      return state;
  }
}

/* -------------------------------------------------------------------------- */
/*  Types                                                                     */
/* -------------------------------------------------------------------------- */

type DialogState =
  | { type: 'add-bookmark'; folderId: string }
  | { type: 'edit-bookmark'; bookmark: BookmarkNode }
  | { type: 'add-folder'; folderId: string }
  | { type: 'edit-folder'; folder: FolderNode }
  | { type: 'move'; ids: string[] }
  | { type: 'tag-rename'; tag: string }
  | { type: 'paste-urls'; folderId: string }
  | null;

interface ConfirmState {
  title: string;
  message: string;
  confirmLabel: string;
  onConfirm: () => void;
}

const REPO_URL = 'https://github.com/Owner9953/Harbor';

const SORT_OPTIONS: { value: SortMode; label: string; name: string }[] = [
  { value: 'manual', label: 'Sort: Manual', name: 'manual order' },
  { value: 'title-asc', label: 'Sort: Title A–Z', name: 'Title A–Z' },
  { value: 'title-desc', label: 'Sort: Title Z–A', name: 'Title Z–A' },
  { value: 'date-newest', label: 'Sort: Newest first', name: 'Newest first' },
  { value: 'date-oldest', label: 'Sort: Oldest first', name: 'Oldest first' },
  { value: 'domain-asc', label: 'Sort: Domain A–Z', name: 'Domain A–Z' },
];

function sortName(mode: SortMode): string {
  return SORT_OPTIONS.find((option) => option.value === mode)?.name ?? 'manual order';
}

interface ToastState {
  id: number;
  message: string;
  tone: 'info' | 'error';
  undo?: boolean;
}

interface ExportParsedFile {
  name: string;
  root: FolderNode;
  stats: ParsedStats;
}

type DuplicateRow =
  | {
      kind: 'group';
      key: string;
      url: string;
      items: BookmarkNode[];
    }
  | {
      kind: 'item';
      key: string;
      bookmark: BookmarkNode;
      selectIndex: number;
    };

function plural(count: number, singular: string, pluralForm = `${singular}s`): string {
  return `${count.toLocaleString('en-US')} ${count === 1 ? singular : pluralForm}`;
}

function isMobileViewport(): boolean {
  return typeof window !== 'undefined' && window.matchMedia('(max-width: 979px)').matches;
}

function triggerDownload(filename: string, content: string, mime: string) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.rel = 'noopener';
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 2000);
}

/* -------------------------------------------------------------------------- */
/*  App                                                                       */
/* -------------------------------------------------------------------------- */

export default function App() {
  const [history, dispatch] = useReducer(historyReducer, null, createInitialHistory);
  const doc = history.present.doc;
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const index = useMemo(() => buildIndex(doc, settings.duplicateRules), [doc, settings.duplicateRules]);
  const hasData = doc.children.length > 0;
  const isDirty = history.present.rev !== history.savedRev;
  const canUndo = history.past.length > 0;
  const canRedo = history.future.length > 0;
  const folderCount = Math.max(0, index.folders.length - 1);

  const [view, setView] = useState<View>({ type: 'folder', folderId: ROOT_ID });
  const [currentFolderId, setCurrentFolderId] = useState<string>(ROOT_ID);
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set([ROOT_ID]));
  const [query, setQuery] = useState('');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [anchor, setAnchor] = useState<{ id: string; index: number } | null>(null);
  const [dialog, setDialog] = useState<DialogState>(null);
  const [sidebarOpen, setSidebarOpen] = useState<boolean>(() => !isMobileViewport());
  const [menu, setMenu] = useState<'export' | 'folder' | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [contextMenu, setContextMenu] = useState<{ x: number; y: number; items: ContextMenuItem[] } | null>(null);
  const [toast, setToast] = useState<ToastState | null>(null);
  const [dragIds, setDragIds] = useState<string[]>([]);
  const [dropTargetId, setDropTargetId] = useState<string | null>(null);
  const [fileDragActive, setFileDragActive] = useState(false);
  const [inlineEdit, setInlineEdit] = useState<{ id: string; field: InlineField } | null>(null);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [quickOpen, setQuickOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [confirmState, setConfirmState] = useState<ConfirmState | null>(null);
  const [restored, setRestored] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);
  const [rowDrop, setRowDrop] = useState<{ id: string; position: 'before' | 'after' } | null>(null);
  const [tagDropTarget, setTagDropTarget] = useState<string | null>(null);
  const [healthResults, setHealthResults] = useState<Record<string, LinkStatus>>({});
  const [healthRunning, setHealthRunning] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const dragDepthRef = useRef(0);
  const toastSerialRef = useRef(0);
  const healthAbortRef = useRef<AbortController | null>(null);
  const healthResultsRef = useRef<Record<string, LinkStatus>>({});

  /* ----------------------------- Toast helpers ---------------------------- */

  const showToast = useCallback(
    (message: string, options: { tone?: 'info' | 'error'; undo?: boolean } = {}) => {
      toastSerialRef.current += 1;
      setToast({
        id: toastSerialRef.current,
        message,
        tone: options.tone ?? 'info',
        undo: options.undo,
      });
    },
    [],
  );

  useEffect(() => {
    if (!toast) return;
    const timeout = window.setTimeout(
      () => setToast((current) => (current?.id === toast.id ? null : current)),
      toast.undo ? 7000 : 4600,
    );
    return () => window.clearTimeout(timeout);
  }, [toast]);

  /* ------------------------------ Derived data ---------------------------- */

  const folderNode =
    view.type === 'folder' ? index.byId.get(view.folderId) : undefined;
  const activeFolder: FolderNode =
    folderNode && folderNode.type === 'folder' ? folderNode : doc;
  const activeFolderId = activeFolder.id;

  /** The sort mode shown for the open folder: its own mode, else the default. */
  const activeSortMode: SortMode = activeFolder.sortMode ?? settings.defaultSort;

  // The view sorts every folder with its own mode (or the default), so the list
  // order always matches the sort label. Manual keeps the stored order.
  const folderBookmarks = useMemo(() => {
    if (view.type !== 'folder' || !folderNode || folderNode.type !== 'folder') return [];
    const base = folderNode.smartQuery
      ? bookmarksForQuery(index, folderNode.smartQuery)
      : getDirectBookmarks(folderNode);
    return sortBookmarksWithMode(base, folderNode.sortMode ?? settings.defaultSort);
  }, [view.type, folderNode, index, settings.defaultSort]);

  const tagBookmarks = useMemo(() => {
    if (view.type !== 'tag') return [];
    return index.bookmarksByTag.get(view.tag) ?? [];
  }, [view.type, index, view.type === 'tag' ? view.tag : '']);

  const searchResults = useMemo(() => {
    if (view.type !== 'search') return [];
    return bookmarksForQuery(index, query);
  }, [view.type, index, query]);

  const recentBookmarks = useMemo(
    () =>
      index.allBookmarks
        .filter((bookmark) => bookmark.addDate !== null && Number.isFinite(bookmark.addDate))
        .sort((a, b) => (b.addDate ?? 0) - (a.addDate ?? 0))
        .slice(0, 30),
    [index],
  );

  const weekCutoff = Math.floor(Date.now() / 1000) - 7 * 24 * 60 * 60;
  const weekBookmarks = useMemo(
    () =>
      index.allBookmarks
        .filter((bookmark) => bookmark.addDate !== null && bookmark.addDate >= weekCutoff)
        .sort((a, b) => (b.addDate ?? 0) - (a.addDate ?? 0)),
    [index, weekCutoff],
  );

  const flatDuplicateBookmarks = useMemo(
    () => index.duplicateGroups.flatMap((group) => group.items),
    [index],
  );

  const duplicateExtraIds = useMemo(
    () => index.duplicateGroups.flatMap((group) => group.items.slice(1).map((bookmark) => bookmark.id)),
    [index],
  );

  const healthTargetsCount = useMemo(
    () => index.allBookmarks.filter((bookmark) => isCheckableUrl(bookmark.url)).length,
    [index],
  );
  const healthChecked = Object.keys(healthResults).length > 0;
  const healthUnreachable = useMemo(
    () => index.allBookmarks.filter((bookmark) => healthResults[bookmark.id] === 'unreachable').length,
    [index, healthResults],
  );
  const healthRows = useMemo(() => {
    const rank: Record<string, number> = { unreachable: 0, checking: 1, skipped: 2, ok: 3 };
    const checkable = index.allBookmarks.filter((bookmark) => isCheckableUrl(bookmark.url));
    return [...checkable].sort((a, b) => {
      const ra = rank[healthResults[a.id] ?? 'skipped'] ?? 2;
      const rb = rank[healthResults[b.id] ?? 'skipped'] ?? 2;
      return ra - rb;
    });
  }, [index, healthResults]);
  const healthChecking = useMemo(
    () => Object.values(healthResults).filter((status) => status === 'checking').length,
    [healthResults],
  );

  const selectable = useMemo(() => {
    if (view.type === 'folder') return folderBookmarks;
    if (view.type === 'search') return searchResults;
    if (view.type === 'tag') return tagBookmarks;
    if (view.type === 'recent') return recentBookmarks;
    if (view.type === 'week') return weekBookmarks;
    if (view.type === 'duplicates') return flatDuplicateBookmarks;
    return [];
  }, [
    view.type,
    folderBookmarks,
    searchResults,
    tagBookmarks,
    recentBookmarks,
    weekBookmarks,
    flatDuplicateBookmarks,
  ]);

  const duplicateRows = useMemo<DuplicateRow[]>(() => {
    const rows: DuplicateRow[] = [];
    let selectIndex = 0;
    for (const group of index.duplicateGroups) {
      rows.push({
        kind: 'group',
        key: `group:${group.url}`,
        url: group.url,
        items: group.items,
      });
      for (const bookmark of group.items) {
        rows.push({ kind: 'item', key: bookmark.id, bookmark, selectIndex });
        selectIndex += 1;
      }
    }
    return rows;
  }, [index]);

  const selectionCount = useMemo(() => {
    let count = 0;
    for (const bookmark of selectable) if (selectedIds.has(bookmark.id)) count += 1;
    return count;
  }, [selectable, selectedIds]);

  const currentFolder =
    index.byId.get(currentFolderId)?.type === 'folder'
      ? (index.byId.get(currentFolderId) as FolderNode)
      : doc;
  const currentFolderName = currentFolder.id === ROOT_ID ? 'All bookmarks' : currentFolder.title;

  /* ------------------------------ Keep state sane -------------------------- */

  useEffect(() => {
    if (view.type === 'folder' && !index.byId.has(view.folderId)) {
      setView({ type: 'folder', folderId: ROOT_ID });
      setCurrentFolderId(ROOT_ID);
    }
    if (!index.byId.has(currentFolderId)) setCurrentFolderId(ROOT_ID);
  }, [index, view, currentFolderId]);

  useEffect(() => {
    setSelectedIds((previous) => {
      if (previous.size === 0) return previous;
      const allowed = new Set(selectable.map((bookmark) => bookmark.id));
      let changed = false;
      const next = new Set<string>();
      for (const id of previous) {
        if (allowed.has(id)) next.add(id);
        else changed = true;
      }
      return changed ? next : previous;
    });
    setAnchor((previous) => {
      if (!previous) return previous;
      const position = selectable.findIndex((bookmark) => bookmark.id === previous.id);
      if (position < 0) return null;
      return position === previous.index ? previous : { ...previous, index: position };
    });
    setActiveId((previous) =>
      previous && selectable.some((bookmark) => bookmark.id === previous) ? previous : null,
    );
    setInlineEdit((previous) =>
      previous && selectable.some((bookmark) => bookmark.id === previous.id) ? previous : null,
    );
  }, [selectable]);

  /* --------------------------- Saved copy (this browser) ------------------- */

  // Restore the saved copy once when the app opens. In dev, StrictMode runs
  // this effect twice; the cancelled flag makes the first run a no-op.
  useEffect(() => {
    let cancelled = false;
    void loadWorkspace().then((saved) => {
      if (cancelled) return;
      if (saved) {
        setSettings(saved.settings);
        if (saved.doc.children.length > 0) {
          dispatch({ type: 'import', doc: saved.doc, merge: false });
          const savedIndex = buildIndex(saved.doc, saved.settings.duplicateRules);
          const firstFolder = saved.doc.children.find(isFolder);
          const target = firstFolder ? firstFolder.id : ROOT_ID;
          const path = savedIndex.paths.get(target)?.map((folder) => folder.id) ?? [ROOT_ID];
          setExpanded(
            new Set<string>([
              ROOT_ID,
              ...path,
              ...saved.doc.children.filter(isFolder).map((folder) => folder.id),
            ]),
          );
          setView({ type: 'folder', folderId: target });
          setCurrentFolderId(target);
          showToast('Restored your saved bookmarks from this browser.');
        }
      }
      setRestored(true);
    });
    return () => {
      cancelled = true;
    };
  }, [showToast]);

  // Save a copy shortly after every change. If saving fails, isDirty stays
  // true and the close warning still protects the work.
  useEffect(() => {
    if (!restored) return;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      void saveWorkspace(doc, settings).then((ok) => {
        if (cancelled) return;
        setSaveFailed(!ok);
        if (ok) dispatch({ type: 'markSaved' });
      });
    }, 300);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [doc, settings, restored]);

  /* ----------------------------- Before unload ----------------------------- */

  useEffect(() => {
    if (!isDirty) return;
    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [isDirty]);

  /* ------------------------------ Navigation ------------------------------- */

  const goToFolder = useCallback(
    (folderId: string) => {
      const target = index.byId.get(folderId);
      const nextId = target && target.type === 'folder' ? folderId : ROOT_ID;
      setView({ type: 'folder', folderId: nextId });
      setCurrentFolderId(nextId);
      setQuery('');
      setSelectedIds(new Set());
      setAnchor(null);
      setActiveId(null);
      setInlineEdit(null);
      setMenu(null);
      const ancestors = (index.paths.get(nextId) ?? []).slice(0, -1).map((folder) => folder.id);
      setExpanded((previous) => {
        if (ancestors.every((id) => previous.has(id))) return previous;
        const next = new Set(previous);
        ancestors.forEach((id) => next.add(id));
        return next;
      });
      if (isMobileViewport()) setSidebarOpen(false);
    },
    [index],
  );

  const handleSearchChange = (value: string) => {
    setQuery(value);
    setSelectedIds(new Set());
    setAnchor(null);
    setActiveId(null);
    setInlineEdit(null);
    setMenu(null);
    if (value.trim()) {
      setView((previous) => (previous.type === 'search' ? previous : { type: 'search' }));
    } else if (view.type === 'search') {
      setView({ type: 'folder', folderId: currentFolderId });
    }
  };

  /** Opens a non-folder view and clears the per-view state. */
  const openSpecialView = (next: View) => {
    setQuery('');
    setView(next);
    setSelectedIds(new Set());
    setAnchor(null);
    setActiveId(null);
    setInlineEdit(null);
    setMenu(null);
    if (isMobileViewport()) setSidebarOpen(false);
  };

  const openDuplicates = () => openSpecialView({ type: 'duplicates' });

  const toggleExpanded = (folderId: string) => {
    setExpanded((previous) => {
      const next = new Set(previous);
      if (next.has(folderId)) next.delete(folderId);
      else next.add(folderId);
      return next;
    });
  };

  /* ------------------------------- Selection ------------------------------- */

  const handleSelect = (
    event: ReactMouseEvent,
    bookmarkId: string,
    selectIndex: number,
    fromCheckbox = false,
  ) => {
    setActiveId(bookmarkId);
    if (event.shiftKey && anchor) {
      const start = Math.min(anchor.index, selectIndex);
      const end = Math.max(anchor.index, selectIndex);
      const range = selectable.slice(start, end + 1).map((bookmark) => bookmark.id);
      setSelectedIds((previous) => {
        if (event.ctrlKey || event.metaKey || fromCheckbox) {
          return new Set([...previous, ...range]);
        }
        return new Set(range);
      });
      return;
    }

    // A click on the checkbox toggles; a plain row click selects one row.
    const toggle = fromCheckbox ? true : event.ctrlKey || event.metaKey;
    if (toggle) {
      setSelectedIds((previous) => {
        const next = new Set(previous);
        if (next.has(bookmarkId)) next.delete(bookmarkId);
        else next.add(bookmarkId);
        return next;
      });
      setAnchor({ id: bookmarkId, index: selectIndex });
    } else {
      setSelectedIds(new Set([bookmarkId]));
      setAnchor({ id: bookmarkId, index: selectIndex });
    }
  };

  const clearSelection = () => {
    setSelectedIds(new Set());
    setAnchor(null);
  };

  /* -------------------------------- History -------------------------------- */

  const undo = useCallback(() => {
    dispatch({ type: 'undo' });
    setDialog(null);
    setMenu(null);
    setToast(null);
    setInlineEdit(null);
    setContextMenu(null);
  }, []);

  const redo = useCallback(() => {
    dispatch({ type: 'redo' });
    setDialog(null);
    setMenu(null);
    setToast(null);
    setInlineEdit(null);
    setContextMenu(null);
  }, []);

  const commitDoc = (nextDoc: FolderNode, message?: string, options?: { undo?: boolean }): boolean => {
    if (nextDoc === doc) return false;
    dispatch({ type: 'commit', doc: nextDoc });
    if (message) showToast(message, options);
    return true;
  };

  const openBookmark = useCallback(
    (bookmark: BookmarkNode) => {
      if (settings.openLinksInNewTab) {
        window.open(bookmark.url, '_blank', 'noopener,noreferrer');
      } else {
        window.location.assign(bookmark.url);
      }
    },
    [settings.openLinksInNewTab],
  );

  /* ----------------------------- Inline editing ---------------------------- */

  const startInlineEdit = (bookmark: BookmarkNode, field: InlineField) => {
    setMenu(null);
    setContextMenu(null);
    setActiveId(bookmark.id);
    setInlineEdit({ id: bookmark.id, field });
  };

  const saveInlineEdit = (bookmark: BookmarkNode, field: InlineField, raw: string): boolean => {
    const current = index.byId.get(bookmark.id);
    if (!current || current.type !== 'bookmark') {
      setInlineEdit(null);
      return true;
    }
    let patch: { title?: string; url?: string; note?: string; tags?: string[] };
    let message = 'Bookmark updated.';
    if (field === 'title') {
      const title = raw.trim();
      if (!title) {
        showToast('A title cannot be empty.', { tone: 'error' });
        return false;
      }
      if (title === current.title) {
        setInlineEdit(null);
        return true;
      }
      patch = { title };
      message = 'Title updated.';
    } else if (field === 'url') {
      const url = normalizeUrlInput(raw);
      if (!url) {
        showToast('Enter a valid web address, for example example.com or https://example.com', {
          tone: 'error',
        });
        return false;
      }
      if (url === current.url) {
        setInlineEdit(null);
        return true;
      }
      patch = { url };
      message = 'Web address updated.';
    } else if (field === 'tags') {
      const tags = normalizeTags(raw);
      const before = current.tags ?? [];
      if (tags.length === before.length && tags.every((tag, position) => tag === before[position])) {
        setInlineEdit(null);
        return true;
      }
      patch = { tags };
      message = tags.length > 0 ? 'Tags updated.' : 'Tags removed.';
    } else {
      const note = raw.trim();
      if (note === (current.note ?? '')) {
        setInlineEdit(null);
        return true;
      }
      patch = { note };
      message = note ? 'Note updated.' : 'Note removed.';
    }
    setInlineEdit(null);
    commitDoc(updateNode(doc, current.id, patch), message);
    return true;
  };

  /* ------------------------------ Tag tools -------------------------------- */

  const openTagRename = (tag: string) => {
    setDialog({ type: 'tag-rename', tag });
    setMenu(null);
    setContextMenu(null);
  };

  const handleTagRenameSubmit = (nextTag: string) => {
    if (!dialog || dialog.type !== 'tag-rename') return;
    const from = dialog.tag;
    setDialog(null);
    if (nextTag === from) return;
    const existed = index.bookmarksByTag.has(nextTag);
    const nextDoc = renameTag(doc, from, nextTag);
    if (nextDoc === doc) return;
    if (view.type === 'tag' && view.tag === from) setView({ type: 'tag', tag: nextTag });
    commitDoc(
      nextDoc,
      existed ? `Merged “${from}” into “${nextTag}”.` : `Renamed “${from}” to “${nextTag}”.`,
      { undo: true },
    );
  };

  const handleTagDelete = (tag: string) => {
    const count = index.bookmarksByTag.get(tag)?.length ?? 0;
    setContextMenu(null);
    const nextDoc = deleteTag(doc, tag);
    if (nextDoc === doc) return;
    if (view.type === 'tag' && view.tag === tag) {
      setView({ type: 'folder', folderId: currentFolderId });
    }
    commitDoc(nextDoc, `Removed tag “${tag}” from ${plural(count, 'bookmark')}.`, { undo: true });
  };

  const handleTagDragOver = (event: ReactDragEvent, tag: string) => {
    if (!dragIds.some((id) => index.byId.get(id)?.type === 'bookmark')) return;
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy';
    if (tagDropTarget !== tag) setTagDropTarget(tag);
  };

  const handleTagDragLeave = (tag: string) => {
    if (tagDropTarget === tag) setTagDropTarget(null);
  };

  const handleTagDrop = (event: ReactDragEvent, tag: string) => {
    event.preventDefault();
    event.stopPropagation();
    const ids = dragIds.filter((id) => index.byId.get(id)?.type === 'bookmark');
    clearDrag();
    if (ids.length === 0) return;
    const nextDoc = addTagToBookmarks(doc, ids, tag);
    if (nextDoc === doc) {
      showToast(`These bookmarks already have the tag “${tag}”.`);
      return;
    }
    commitDoc(nextDoc, `Tagged ${plural(ids.length, 'bookmark')} with “${tag}”.`);
    setSelectedIds(new Set());
    setAnchor(null);
  };

  /* --------------------------- Link cleanup helpers ------------------------ */

  const cleanLinks = (ids: string[]) => {
    const bookmarkIds = ids.filter((id) => index.byId.get(id)?.type === 'bookmark');
    if (bookmarkIds.length === 0) return;
    const result = cleanTrackingUrls(doc, bookmarkIds);
    if (result.changed === 0) {
      showToast('No tracking parts found in these links.');
      return;
    }
    commitDoc(result.root, `Cleaned ${plural(result.changed, 'link')}.`, { undo: true });
  };

  /* --------------------------- Drag to reorder rows ------------------------ */

  const canReorderOver = (targetId: string): boolean => {
    if (dragIds.length === 0 || view.type !== 'folder') return false;
    if (activeFolder.smartQuery || activeSortMode !== 'manual') return false;
    if (dragIds.includes(targetId)) return false;
    return dragIds.every((id) => index.parent.get(id) === activeFolder.id);
  };

  const handleRowDragOver = (event: ReactDragEvent, target: BookmarkNode) => {
    if (!canReorderOver(target.id)) return;
    event.preventDefault();
    event.stopPropagation();
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
    const rect = event.currentTarget.getBoundingClientRect();
    const position = event.clientY < rect.top + rect.height / 2 ? 'before' : 'after';
    if (rowDrop?.id !== target.id || rowDrop.position !== position) setRowDrop({ id: target.id, position });
  };

  const handleRowDragLeave = (bookmarkId: string) => {
    if (rowDrop?.id === bookmarkId) setRowDrop(null);
  };

  const handleRowDrop = (event: ReactDragEvent, target: BookmarkNode) => {
    event.preventDefault();
    event.stopPropagation();
    const ids = dragIds;
    const drop = rowDrop;
    clearDrag();
    if (!drop || drop.id !== target.id || ids.length === 0 || view.type !== 'folder') return;
    const nextDoc = reorderNodes(doc, activeFolder.id, ids, target.id, drop.position);
    if (nextDoc === doc) return;
    commitDoc(
      nextDoc,
      `Reordered ${ids.length === 1 ? '1 bookmark' : `${ids.length} bookmarks`}.`,
      { undo: true },
    );
  };

  /* ------------------------------- Link check ------------------------------ */

  const startHealthCheck = () => {
    if (healthRunning) return;
    if (healthAbortRef.current) return;
    const targets = index.allBookmarks
      .filter((bookmark) => isCheckableUrl(bookmark.url))
      .map((bookmark) => ({ id: bookmark.id, url: bookmark.url }));
    if (targets.length === 0) {
      showToast('No web links to check.');
      return;
    }
    const controller = new AbortController();
    healthAbortRef.current = controller;
    const initial: Record<string, LinkStatus> = {};
    for (const target of targets) initial[target.id] = 'checking';
    healthResultsRef.current = initial;
    setHealthResults({ ...initial });
    setHealthRunning(true);

    let flushTimer: number | null = null;
    const flush = () => {
      flushTimer = null;
      setHealthResults({ ...healthResultsRef.current });
    };
    const queueFlush = () => {
      if (flushTimer === null) flushTimer = window.setTimeout(flush, 150);
    };

    void checkLinks(
      targets,
      (id, status) => {
        healthResultsRef.current[id] = status;
        queueFlush();
      },
      { signal: controller.signal },
    ).then(() => {
      if (flushTimer !== null) window.clearTimeout(flushTimer);
      const stopped = controller.signal.aborted;
      if (stopped) {
        for (const id of Object.keys(healthResultsRef.current)) {
          if (healthResultsRef.current[id] === 'checking') healthResultsRef.current[id] = 'skipped';
        }
      }
      const results = { ...healthResultsRef.current };
      const unreachable = Object.values(results).filter((status) => status === 'unreachable').length;
      setHealthResults(results);
      setHealthRunning(false);
      if (healthAbortRef.current === controller) healthAbortRef.current = null;
      if (stopped) {
        showToast('Link check stopped.');
      } else if (unreachable === 0) {
        showToast(`All ${plural(targets.length, 'link')} answered.`);
      } else {
        showToast(
          `${plural(unreachable, 'link')} did not answer. ${plural(
            targets.length - unreachable,
            'link',
          )} answered.`,
        );
      }
    });
  };

  const stopHealthCheck = () => {
    healthAbortRef.current?.abort();
  };

  useEffect(() => {
    return () => {
      healthAbortRef.current?.abort();
    };
  }, []);

  /* ---------------------------- Keyboard shortcuts ------------------------- */

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (dialog || quickOpen || settingsOpen || shortcutsOpen || confirmState || contextMenu) return;
      const target = event.target as HTMLElement | null;
      const typing =
        !!target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);
      const modifier = event.ctrlKey || event.metaKey;

      if (modifier && !event.altKey && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setMenu(null);
        setQuickOpen(true);
        return;
      }

      if (event.key === 'Escape') {
        if (menu) setMenu(null);
        if (activeId) setActiveId(null);
        if (inlineEdit) setInlineEdit(null);
        if (document.activeElement === searchRef.current && query) handleSearchChange('');
        return;
      }

      if (typing) return;

      if (modifier && !event.altKey) {
        const key = event.key.toLowerCase();
        if (key === 'z') {
          event.preventDefault();
          if (event.shiftKey) redo();
          else undo();
          return;
        }
        if (key === 'y') {
          event.preventDefault();
          redo();
          return;
        }
      }

      if (event.key === '/' && !modifier && !event.altKey) {
        event.preventDefault();
        searchRef.current?.focus();
        searchRef.current?.select();
        return;
      }

      if (event.key === '?') {
        event.preventDefault();
        setShortcutsOpen(true);
        return;
      }

      if (selectable.length === 0) return;
      const currentIndex = activeId ? selectable.findIndex((bookmark) => bookmark.id === activeId) : -1;
      const activeBookmark = currentIndex >= 0 ? selectable[currentIndex] : null;

      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault();
        const nextIndex =
          event.key === 'ArrowDown'
            ? currentIndex < 0
              ? 0
              : Math.min(selectable.length - 1, currentIndex + 1)
            : currentIndex <= 0
              ? currentIndex < 0
                ? selectable.length - 1
                : 0
              : currentIndex - 1;
        const nextBookmark = selectable[nextIndex];
        if (event.shiftKey) {
          const base = anchor?.index ?? (currentIndex >= 0 ? currentIndex : nextIndex);
          const start = Math.min(base, nextIndex);
          const end = Math.max(base, nextIndex);
          setSelectedIds(new Set(selectable.slice(start, end + 1).map((bookmark) => bookmark.id)));
          if (!anchor) setAnchor({ id: selectable[base].id, index: base });
        }
        setInlineEdit(null);
        setActiveId(nextBookmark.id);
        return;
      }

      if (!activeBookmark) return;

      if (event.key === 'Enter') {
        event.preventDefault();
        openBookmark(activeBookmark);
        return;
      }

      if (event.key === ' ') {
        event.preventDefault();
        setSelectedIds((previous) => {
          const next = new Set(previous);
          if (next.has(activeBookmark.id)) next.delete(activeBookmark.id);
          else next.add(activeBookmark.id);
          return next;
        });
        setAnchor({ id: activeBookmark.id, index: currentIndex });
        return;
      }

      if (event.key === 'F2') {
        event.preventDefault();
        startInlineEdit(activeBookmark, 'title');
        return;
      }

      if (event.key === 'Delete') {
        event.preventDefault();
        const ids = selectedIds.has(activeBookmark.id)
          ? [...selectedIds]
          : [activeBookmark.id];
        deleteIds(ids);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  });

  /* -------------------------------- Import --------------------------------- */

  const handleFiles = useCallback(
    async (files: File[]) => {
      if (files.length === 0) return;
      const parsed: ExportParsedFile[] = [];
      const errors: string[] = [];

      for (const file of files) {
        const name = file.name.toLowerCase();
        try {
          const text = await file.text();
          let root: FolderNode;
          if (/\.json$/i.test(name)) {
            const parsedJson = JSON.parse(text);
            const candidate = parsedJson?.bookmarks ?? parsedJson;
            if (!candidate || candidate.type !== 'folder') {
              throw new Error('Not a Harbor JSON backup');
            }
            root = candidate as FolderNode;
          } else if (/\.csv$/i.test(name)) {
            root = parseCsvBookmarks(text);
          } else {
            const looksLikeHtml =
              /\.(html?|xhtml)$/i.test(name) ||
              file.type === 'text/html' ||
              file.type === 'application/xhtml+xml' ||
              file.type === '';
            if (!looksLikeHtml) {
              throw new Error('not an HTML, JSON or CSV file');
            }
            root = parseBookmarksHtml(text);
          }
          const stats = countTopLevel(root);
          if (stats.bookmarks + stats.folders === 0) {
            throw new Error('No bookmarks or folders were found');
          }
          parsed.push({ name: file.name, root, stats });
        } catch (error) {
          const detail = error instanceof Error ? error.message : 'Could not read this file';
          errors.push(`${file.name}: ${detail}`);
        }
      }

      if (parsed.length === 0) {
        showToast(
          errors[0]
            ? `Import failed. ${errors[0]}`
            : 'Choose a bookmarks HTML file exported by Edge, Chrome, Firefox, Safari or Brave.',
          { tone: 'error' },
        );
        return;
      }

      const isMerge = doc.children.length > 0;
      const addedTop: BookmarkItem[] = parsed.flatMap((file) => file.root.children);
      let nextDoc: FolderNode;
      if (isMerge) {
        nextDoc = { ...doc, children: [...doc.children, ...addedTop] };
      } else {
        nextDoc = createRoot();
        nextDoc.children = addedTop;
      }

      const nextIndex = buildIndex(nextDoc);

      if (isMerge) {
        dispatch({ type: 'commit', doc: nextDoc });
        setExpanded((previous) => {
          const next = new Set(previous);
          next.add(ROOT_ID);
          addedTop.filter(isFolder).forEach((folder) => next.add(folder.id));
          return next;
        });
      } else {
        dispatch({ type: 'import', doc: nextDoc, merge: false });
        const targetTop = addedTop.find(isFolder);
        const targetId = targetTop ? targetTop.id : ROOT_ID;
        const targetPath = nextIndex.paths.get(targetId)?.map((folder) => folder.id) ?? [ROOT_ID];
        const topFolders = addedTop.filter(isFolder).map((folder) => folder.id);
        setExpanded(new Set<string>([ROOT_ID, ...targetPath, ...topFolders]));
        setView({ type: 'folder', folderId: targetId });
        setCurrentFolderId(targetId);
        setQuery('');
        setSelectedIds(new Set());
        setAnchor(null);
        setMenu(null);
        if (isMobileViewport()) setSidebarOpen(false);
      }

      setDialog(null);

      const bookmarks = parsed.reduce((sum, file) => sum + file.stats.bookmarks, 0);
      const folders = parsed.reduce((sum, file) => sum + file.stats.folders, 0);
      let message = `${
        isMerge ? 'Merged' : 'Imported'
      } ${plural(bookmarks, 'bookmark')} in ${plural(folders, 'folder')} from ${plural(parsed.length, 'file')}.`;
      if (nextIndex.duplicateExtras > 0) {
        message += ` ${plural(nextIndex.duplicateExtras, 'duplicate')} marked.`;
      }
      if (errors.length > 0) {
        message += ` Skipped ${plural(errors.length, 'unreadable file')}.`;
      }
      showToast(message);
    },
    [doc, showToast],
  );

  const openImportPicker = () => {
    const input = fileInputRef.current;
    if (!input) return;
    input.value = '';
    input.click();
  };

  useEffect(() => {
    const hasFiles = (event: DragEvent) =>
      Array.from(event.dataTransfer?.types ?? []).includes('Files');
    const handleDragEnter = (event: DragEvent) => {
      if (!hasFiles(event)) return;
      event.preventDefault();
      dragDepthRef.current += 1;
      setFileDragActive(true);
    };
    const handleDragOver = (event: DragEvent) => {
      if (!hasFiles(event)) return;
      event.preventDefault();
      if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy';
    };
    const handleDragLeave = (event: DragEvent) => {
      if (!hasFiles(event)) return;
      dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
      if (dragDepthRef.current === 0) setFileDragActive(false);
    };
    const handleDrop = (event: DragEvent) => {
      if (!hasFiles(event)) return;
      event.preventDefault();
      dragDepthRef.current = 0;
      setFileDragActive(false);
      const files = Array.from(event.dataTransfer?.files ?? []);
      if (files.length > 0) void handleFiles(files);
    };
    const preventInternalDropNavigation = (event: DragEvent) => {
      if (!hasFiles(event) && dragIds.length > 0) event.preventDefault();
    };
    window.addEventListener('dragenter', handleDragEnter);
    window.addEventListener('dragover', handleDragOver);
    window.addEventListener('dragleave', handleDragLeave);
    window.addEventListener('drop', handleDrop);
    window.addEventListener('dragover', preventInternalDropNavigation);
    window.addEventListener('drop', preventInternalDropNavigation);
    return () => {
      window.removeEventListener('dragenter', handleDragEnter);
      window.removeEventListener('dragover', handleDragOver);
      window.removeEventListener('dragleave', handleDragLeave);
      window.removeEventListener('drop', handleDrop);
      window.removeEventListener('dragover', preventInternalDropNavigation);
      window.removeEventListener('drop', preventInternalDropNavigation);
    };
  }, [handleFiles, dragIds]);

  /* ------------------------------ Drag and drop ---------------------------- */

  const clearDrag = () => {
    setDragIds([]);
    setDropTargetId(null);
    setRowDrop(null);
    setTagDropTarget(null);
  };

  const handleBookmarkDragStart = (event: ReactDragEvent, bookmarkId: string) => {
    const ids = selectedIds.has(bookmarkId) ? [...selectedIds] : [bookmarkId];
    if (!selectedIds.has(bookmarkId)) {
      setSelectedIds(new Set([bookmarkId]));
      const position = selectable.findIndex((bookmark) => bookmark.id === bookmarkId);
      setAnchor({ id: bookmarkId, index: position });
    }
    setDragIds(ids);
    setDropTargetId(null);
    setMenu(null);
    event.dataTransfer.setData('text/plain', ids.join('\n'));
  };

  const handleFolderDragStart = (event: ReactDragEvent, folder: FolderNode) => {
    if (folder.id === ROOT_ID) {
      event.preventDefault();
      return;
    }
    setDragIds([folder.id]);
    setDropTargetId(null);
    setMenu(null);
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData('text/plain', folder.id);
  };

  const canDropOnFolder = (folderId: string): boolean => {
    if (dragIds.length === 0) return false;
    if (!canMoveIds(index, dragIds, folderId)) return false;
    // Dropping everything back into the folder it came from changes nothing.
    return !dragIds.every((id) => index.parent.get(id) === folderId);
  };

  const handleFolderDragOver = (event: ReactDragEvent, folderId: string) => {
    if (!canDropOnFolder(folderId)) return;
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
    if (dropTargetId !== folderId) setDropTargetId(folderId);
  };

  const handleFolderDragLeave = (folderId: string) => {
    if (dropTargetId === folderId) setDropTargetId(null);
  };

  const moveItems = (ids: string[], targetFolderId: string) => {
    const target = index.byId.get(targetFolderId);
    if (!target || target.type !== 'folder' || ids.length === 0) return false;
    if (!canMoveIds(index, ids, targetFolderId)) return false;
    const nextDoc = moveNodes(doc, index, ids, targetFolderId);
    if (nextDoc === doc) return false;
    dispatch({ type: 'commit', doc: nextDoc });
    setDialog(null);
    setMenu(null);
    setSelectedIds(new Set());
    setAnchor(null);
    const targetName = target.id === ROOT_ID ? 'All bookmarks' : target.title;
    showToast(`Moved ${ids.length === 1 ? '1 item' : `${ids.length} items`} to “${targetName}”.`);
    return true;
  };

  const handleFolderDrop = (event: ReactDragEvent, folderId: string) => {
    event.preventDefault();
    event.stopPropagation();
    const ids = dragIds;
    const allowed = canDropOnFolder(folderId);
    clearDrag();
    if (!allowed || ids.length === 0) return;
    moveItems(ids, folderId);
  };

  /* -------------------------------- Editing -------------------------------- */

  const openAddBookmark = () => {
    const destination =
      view.type === 'folder'
        ? activeFolderId
        : index.byId.get(currentFolderId)?.type === 'folder'
          ? currentFolderId
          : ROOT_ID;
    setDialog({ type: 'add-bookmark', folderId: destination });
    setMenu(null);
  };

  const openAddFolder = (folderId?: string) => {
    const destination = folderId ?? (view.type === 'folder' ? activeFolderId : currentFolderId);
    setDialog({
      type: 'add-folder',
      folderId: index.byId.get(destination)?.type === 'folder' ? destination : ROOT_ID,
    });
    setMenu(null);
  };

  const handleBookmarkSubmit = (values: {
    title: string;
    url: string;
    note?: string;
    tags?: string[];
    folderId?: string;
  }) => {
    if (!dialog) return;
    if (dialog.type === 'add-bookmark') {
      // A folder suggested for this site wins when the user keeps the box checked.
      const suggested = values.folderId ? index.byId.get(values.folderId) : undefined;
      const destinationId = suggested && suggested.type === 'folder' ? suggested.id : dialog.folderId;
      const target = index.byId.get(destinationId);
      if (!target || target.type !== 'folder') {
        setDialog(null);
        showToast('That folder no longer exists. Choose another folder.', { tone: 'error' });
        return;
      }
      const bookmark: BookmarkNode = {
        id: newId('bookmark'),
        type: 'bookmark',
        title: values.title,
        url: values.url,
        addDate: Math.floor(Date.now() / 1000),
        ...(values.note ? { note: values.note } : {}),
        ...(values.tags && values.tags.length > 0 ? { tags: values.tags } : {}),
      };
      const nextDoc = insertNode(doc, destinationId, bookmark);
      const targetName = target.id === ROOT_ID ? 'All bookmarks' : target.title;
      setDialog(null);
      if (commitDoc(nextDoc, `Bookmark added to “${targetName}”.`)) {
        const ancestors = (index.paths.get(destinationId) ?? []).map((folder) => folder.id);
        setExpanded((previous) => new Set([...previous, ...ancestors]));
      }
      return;
    }

    if (dialog.type === 'edit-bookmark') {
      const current = index.byId.get(dialog.bookmark.id);
      if (!current || current.type !== 'bookmark') {
        setDialog(null);
        return;
      }
      if (
        current.title === values.title &&
        current.url === values.url &&
        (current.note ?? '') === (values.note ?? '') &&
        JSON.stringify(current.tags ?? []) === JSON.stringify(values.tags ?? [])
      ) {
        setDialog(null);
        return;
      }
      const nextDoc = updateNode(doc, current.id, {
        title: values.title,
        url: values.url,
        note: values.note,
        tags: values.tags,
      });
      setDialog(null);
      commitDoc(nextDoc, 'Bookmark updated.');
    }
  };

  const openPasteUrls = () => {
    const destination =
      view.type === 'folder'
        ? activeFolderId
        : index.byId.get(currentFolderId)?.type === 'folder'
          ? currentFolderId
          : ROOT_ID;
    setDialog({
      type: 'paste-urls',
      folderId: index.byId.get(destination)?.type === 'folder' ? destination : ROOT_ID,
    });
    setMenu(null);
  };

  const handlePasteUrls = (urls: string[]) => {
    if (!dialog || dialog.type !== 'paste-urls') return;
    const target = index.byId.get(dialog.folderId);
    if (!target || target.type !== 'folder') {
      setDialog(null);
      showToast('That folder no longer exists. Choose another folder.', { tone: 'error' });
      return;
    }
    const now = Math.floor(Date.now() / 1000);
    let nextDoc = doc;
    for (const url of urls) {
      const bookmark: BookmarkNode = {
        id: newId('bookmark'),
        type: 'bookmark',
        title: url,
        url,
        addDate: now,
      };
      nextDoc = insertNode(nextDoc, dialog.folderId, bookmark);
    }
    const targetName = target.id === ROOT_ID ? 'All bookmarks' : target.title;
    setDialog(null);
    if (commitDoc(nextDoc, `Added ${plural(urls.length, 'bookmark')} to “${targetName}”.`)) {
      setExpanded((previous) =>
        new Set([...previous, dialog.folderId, ...(index.paths.get(dialog.folderId) ?? []).map((folder) => folder.id)]),
      );
    }
  };

  const handleFolderSubmit = (title: string) => {
    if (!dialog) return;
    if (dialog.type === 'add-folder') {
      const target = index.byId.get(dialog.folderId);
      if (!target || target.type !== 'folder') {
        setDialog(null);
        return;
      }
      const folder: FolderNode = {
        id: newId('folder'),
        type: 'folder',
        title,
        addDate: Math.floor(Date.now() / 1000),
        lastModified: Math.floor(Date.now() / 1000),
        children: [],
      };
      const nextDoc = insertNode(doc, dialog.folderId, folder);
      setDialog(null);
      if (commitDoc(nextDoc, `Created folder “${title}”.`)) {
        setExpanded((previous) => {
          const next = new Set(previous);
          next.add(dialog.folderId);
          next.add(folder.id);
          return next;
        });
      }
      return;
    }

    if (dialog.type === 'edit-folder') {
      const current = index.byId.get(dialog.folder.id);
      if (!current || current.type !== 'folder' || current.id === ROOT_ID) {
        setDialog(null);
        return;
      }
      if (current.title === title) {
        setDialog(null);
        return;
      }
      const nextDoc = updateNode(doc, current.id, { title });
      setDialog(null);
      commitDoc(nextDoc, 'Folder renamed.');
    }
  };

  const deleteIdsNow = (existing: string[], message?: string) => {
    const nextDoc = removeNodes(doc, existing);
    if (nextDoc === doc) return;
    dispatch({ type: 'commit', doc: nextDoc });
    setDialog(null);
    setMenu(null);
    setSelectedIds(new Set());
    setAnchor(null);
    setActiveId(null);
    setInlineEdit(null);
    showToast(
      message ?? `Deleted ${existing.length === 1 ? '1 item' : `${existing.length} items`}.`,
      { undo: true },
    );
  };

  const deleteIds = (ids: string[], message?: string) => {
    const existing = [...new Set(ids)].filter((id) => id !== ROOT_ID && index.byId.has(id));
    if (existing.length === 0) return;
    if (settings.confirmDelete) {
      setConfirmState({
        title: 'Delete bookmarks?',
        message: `Delete ${existing.length === 1 ? '1 item' : `${existing.length} items`}? You can still undo this with the Undo button.`,
        confirmLabel: existing.length === 1 ? 'Delete item' : `Delete ${existing.length} items`,
        onConfirm: () => deleteIdsNow(existing, message),
      });
      return;
    }
    deleteIdsNow(existing, message);
  };

  const deleteSelection = () => {
    deleteIds([...selectedIds]);
  };

  const keepFirstOfGroup = (items: BookmarkNode[]) => {
    if (items.length < 2) return;
    const extras = items.slice(1).map((bookmark) => bookmark.id);
    const nextDoc = removeNodes(doc, extras);
    if (nextDoc === doc) return;
    dispatch({ type: 'commit', doc: nextDoc });
    showToast(`Removed ${plural(extras.length, 'duplicate copy', 'duplicate copies')}.`, {
      undo: true,
    });
  };

  const removeAllDuplicateExtras = () => {
    if (duplicateExtraIds.length === 0) return;
    const nextDoc = removeNodes(doc, duplicateExtraIds);
    if (nextDoc === doc) return;
    commitDoc(
      nextDoc,
      `Removed ${plural(duplicateExtraIds.length, 'extra copy', 'extra copies')}. Kept the first of each group.`,
      { undo: true },
    );
    setSelectedIds(new Set());
    setAnchor(null);
    setActiveId(null);
  };

  /** Sorts the open folder and remembers the choice on the folder itself. */
  const handleSort = (mode: SortMode) => {
    if (view.type !== 'folder') return;
    const name = activeFolder.id === ROOT_ID ? 'All bookmarks' : activeFolder.title;
    if (mode === 'manual') {
      if (activeFolder.sortMode === mode) return;
      commitDoc(updateNode(doc, activeFolder.id, { sortMode: mode }), `“${name}” uses manual order now.`);
      return;
    }
    let nextDoc = updateNode(doc, activeFolder.id, { sortMode: mode });
    if (!activeFolder.smartQuery) nextDoc = sortFolderWithMode(nextDoc, activeFolder.id, mode);
    if (nextDoc === doc) {
      showToast(`“${name}” is already sorted.`);
      return;
    }
    commitDoc(nextDoc, `Sorted “${name}” by ${sortName(mode)}.`);
  };

  /** Applies the open folder's sort mode to every subfolder inside it. */
  const applySortToSubfolders = () => {
    if (view.type !== 'folder') return;
    const name = activeFolder.id === ROOT_ID ? 'All bookmarks' : activeFolder.title;
    const below = index.folders.filter(({ folder }) =>
      folder.id === activeFolder.id ? false : isDescendant(index, folder.id, activeFolder.id),
    );
    if (below.length === 0) {
      showToast('This folder has no subfolders.');
      return;
    }
    const nextDoc = sortSubtree(doc, activeFolder.id, activeSortMode);
    if (nextDoc === doc) {
      showToast(`Subfolders in “${name}” already use ${sortName(activeSortMode)}.`);
      return;
    }
    commitDoc(
      nextDoc,
      `Applied ${sortName(activeSortMode)} to ${plural(below.length, 'subfolder')} in “${name}”.`,
    );
  };

  /* -------------------------------- Export --------------------------------- */

  const fileStamp = localDateStamp();
  const allCount = index.allBookmarks.length;

  const exportAllHtml = () => {
    if (!hasData) return;
    const html = serializeBookmarks(doc);
    const filename = `bookmarks-${fileStamp}.html`;
    triggerDownload(filename, html, 'text/html;charset=utf-8');
    dispatch({ type: 'markSaved' });
    setMenu(null);
    showToast(`Exported ${plural(allCount, 'bookmark')} to ${filename}.`);
  };

  const exportFolderHtml = () => {
    if (!hasData) return;
    if (currentFolderId === ROOT_ID) {
      exportAllHtml();
      return;
    }
    const container = exportContainerFor(doc, currentFolderId);
    if (container === doc) {
      exportAllHtml();
      return;
    }
    const html = serializeBookmarks(container);
    const name = currentFolderName;
    const filename = `${slugify(name)}-${fileStamp}.html`;
    const count = index.counts.get(currentFolderId) ?? 0;
    triggerDownload(filename, html, 'text/html;charset=utf-8');
    setMenu(null);
    showToast(`Exported ${plural(count, 'bookmark')} from “${name}” to ${filename}.`);
  };

  const exportJson = () => {
    if (!hasData) return;
    const filename = `bookmarks-backup-${fileStamp}.json`;
    const backup = {
      format: 'harbor-bookmarks-backup',
      version: 1,
      exportedAt: new Date().toISOString(),
      counts: { bookmarks: allCount, folders: folderCount },
      bookmarks: doc,
    };
    triggerDownload(filename, JSON.stringify(backup, null, 2), 'application/json;charset=utf-8');
    dispatch({ type: 'markSaved' });
    setMenu(null);
    showToast(`Saved JSON backup to ${filename}.`);
  };

  const exportCsv = () => {
    if (!hasData) return;
    const filename = `bookmarks-${fileStamp}.csv`;
    triggerDownload(filename, serializeBookmarksCsv(doc), 'text/csv;charset=utf-8');
    setMenu(null);
    showToast(`Exported ${plural(allCount, 'bookmark')} to ${filename}.`);
  };

  const exportMarkdown = () => {
    if (!hasData) return;
    const lines: string[] = ['# Bookmarks', ''];
    const visit = (folder: FolderNode, depth: number) => {
      const heading = '#'.repeat(Math.min(depth + 2, 6));
      lines.push(`${heading} ${folder.id === ROOT_ID ? 'All bookmarks' : folder.title}`, '');
      for (const child of folder.children) {
        if (child.type === 'folder') {
          visit(child, depth + 1);
        } else {
          lines.push(`- [${child.title}](${child.url})`);
          if (child.note) lines.push(`  > ${child.note}`);
          if (child.tags && child.tags.length > 0) lines.push(`  _Tags: ${child.tags.join(', ')}_`);
        }
      }
      lines.push('');
    };
    visit(doc, 0);
    const filename = `bookmarks-${fileStamp}.md`;
    triggerDownload(filename, lines.join('\n'), 'text/markdown;charset=utf-8');
    setMenu(null);
    showToast(`Exported ${plural(allCount, 'bookmark')} to ${filename}.`);
  };

  /* ------------------------------- Rendering ------------------------------- */

  const modalFolderName =
    dialog &&
    (dialog.type === 'add-bookmark' || dialog.type === 'add-folder' || dialog.type === 'paste-urls')
      ? index.byId.get(dialog.folderId)?.type === 'folder'
        ? (() => {
            const folder = index.byId.get(dialog.folderId) as FolderNode;
            return folder.id === ROOT_ID ? 'All bookmarks' : folder.title;
          })()
        : undefined
      : undefined;

  const isFolderView = view.type === 'folder';
  const directCount = folderBookmarks.length;
  const subfolderCount = isFolderView
    ? activeFolder.children.filter((child) => child.type === 'folder').length
    : 0;
  const breadcrumb = isFolderView ? index.paths.get(activeFolderId) ?? [doc] : [];
  const smartViewBookmarks =
    view.type === 'recent' ? recentBookmarks : view.type === 'week' ? weekBookmarks : [];
  const activeIndex = activeId ? selectable.findIndex((bookmark) => bookmark.id === activeId) : -1;

  /** Row heights follow the content: tags, notes and inline editors add lines. */
  const rowHeightFor = (bookmark: BookmarkNode, base: number): number => {
    const hasMeta = Boolean(bookmark.tags && bookmark.tags.length > 0) || Boolean(bookmark.note);
    const editing = inlineEdit && inlineEdit.id === bookmark.id ? inlineEdit.field : null;
    let height = base;
    if (hasMeta || editing === 'tags' || editing === 'note') height += 24;
    if (editing === 'title' || editing === 'url') height += 12;
    return height;
  };

  const viewCrumb: { icon: IconName; label: string } =
    view.type === 'search'
      ? { icon: 'search', label: 'Search' }
      : view.type === 'tag'
        ? { icon: 'tag', label: 'Tag' }
        : view.type === 'recent'
          ? { icon: 'clock', label: 'Smart views' }
          : view.type === 'week'
            ? { icon: 'calendar', label: 'Smart views' }
            : view.type === 'health'
              ? { icon: 'pulse', label: 'Smart views' }
              : { icon: 'duplicate', label: 'All folders' };
  const viewCrumbTail =
    view.type === 'duplicates'
      ? 'Duplicate links'
      : view.type === 'recent'
        ? 'Recently added'
        : view.type === 'week'
          ? 'Added this week'
          : view.type === 'health'
            ? 'Link check'
            : null;

  let subline = '';
  if (isFolderView) {
    if (activeFolderId === ROOT_ID) {
      subline = hasData
        ? `${plural(allCount, 'bookmark')} in ${plural(folderCount, 'folder')}`
        : '';
    } else {
      subline =
        plural(directCount, 'bookmark') +
        (subfolderCount > 0 ? ` · ${plural(subfolderCount, 'subfolder')}` : '') +
        (activeSortMode !== 'manual' ? ` · sorted by ${sortName(activeSortMode)}` : '');
    }
  } else if (view.type === 'search') {
    subline = `${plural(searchResults.length, 'match', 'matches')} for “${query.trim()}”`;
  } else if (view.type === 'tag') {
    subline = `${plural(tagBookmarks.length, 'bookmark')} tagged “${view.tag}”`;
  } else if (view.type === 'recent') {
    subline = `${plural(recentBookmarks.length, 'bookmark')} added most recently`;
  } else if (view.type === 'week') {
    subline = `${plural(weekBookmarks.length, 'bookmark')} added in the last 7 days`;
  } else if (view.type === 'health') {
    subline = healthChecked
      ? healthChecking > 0
        ? `Checking ${healthChecking} of ${plural(healthRows.length, 'link')}…`
        : `${plural(healthRows.length, 'link')} checked · ${plural(healthUnreachable, 'link')} did not answer`
      : `${plural(healthTargetsCount, 'web link')} in your library`;
  } else {
    subline =
      index.duplicateGroups.length > 0
        ? `${plural(index.duplicateGroups.length, 'group')} with copies · ${plural(
            index.duplicateExtras,
            'extra bookmark',
          )}`
        : 'No repeated bookmarks found';
  }

  const renderBookmarkRow = (
    bookmark: BookmarkNode,
    selectIndex: number,
    options: { path?: string; query?: string } = {},
  ) => (
    <BookmarkRow
      key={bookmark.id}
      bookmark={bookmark}
      folderPath={options.path}
      duplicateCount={index.duplicateCount.get(bookmark.id) ?? 0}
      selected={selectedIds.has(bookmark.id)}
      active={activeId === bookmark.id}
      query={options.query}
      selectIndex={selectIndex}
      editingField={inlineEdit?.id === bookmark.id ? inlineEdit.field : null}
      dropPosition={rowDrop?.id === bookmark.id ? rowDrop.position : null}
      onSelect={handleSelect}
      onEdit={(target) => {
        setInlineEdit(null);
        setDialog({ type: 'edit-bookmark', bookmark: target });
        setMenu(null);
      }}
      onEditField={startInlineEdit}
      onInlineSave={saveInlineEdit}
      onInlineCancel={() => setInlineEdit(null)}
      onDragStart={handleBookmarkDragStart}
      onDragEnd={clearDrag}
      onDragOver={handleRowDragOver}
      onDragLeave={handleRowDragLeave}
      onDrop={handleRowDrop}
      onContextMenu={(event, target) => {
        setContextMenu({
          x: event.clientX,
          y: event.clientY,
          items: [
            {
              label: 'Edit bookmark…',
              icon: 'edit',
              onClick: () => setDialog({ type: 'edit-bookmark', bookmark: target }),
            },
            {
              label: 'Rename in place',
              icon: 'keyboard',
              onClick: () => startInlineEdit(target, 'title'),
            },
            {
              label: 'Edit tags in place',
              icon: 'tag',
              onClick: () => startInlineEdit(target, 'tags'),
            },
            {
              label: 'Edit note in place',
              icon: 'fileText',
              onClick: () => startInlineEdit(target, 'note'),
            },
            {
              label: 'Move to…',
              icon: 'move',
              onClick: () => setDialog({ type: 'move', ids: [target.id] }),
            },
            {
              label: 'Clean tracking parts',
              icon: 'wand',
              disabled: stripTrackingParams(target.url) === target.url,
              onClick: () => cleanLinks([target.id]),
            },
            {
              label: 'Copy URL',
              icon: 'external',
              onClick: () => {
                void navigator.clipboard?.writeText(target.url);
                showToast('Copied the link.');
              },
            },
            {
              label: 'Open in new tab',
              icon: 'external',
              onClick: () => window.open(target.url, '_blank', 'noopener,noreferrer'),
            },
            {
              label: 'Delete',
              icon: 'trash',
              danger: true,
              onClick: () => deleteIds([target.id]),
            },
          ],
        });
      }}
    />
  );

  const rootFolders = isFolderView
    ? activeFolder.children.filter(isFolder).slice(0, 8)
    : [];

  return (
    <div className="app-shell">
      <button
        type="button"
        className={`sidebar-backdrop${sidebarOpen ? ' is-open' : ''}`}
        aria-label="Close folders"
        tabIndex={-1}
        onClick={() => setSidebarOpen(false)}
      />

      <Sidebar
        open={sidebarOpen}
        hasData={hasData}
        root={doc}
        index={index}
        view={view}
        expanded={expanded}
        dragIds={dragIds}
        dropTargetId={dropTargetId}
        tagDropTarget={tagDropTarget}
        recentCount={recentBookmarks.length}
        weekCount={weekBookmarks.length}
        healthChecked={healthChecked}
        healthUnreachable={healthUnreachable}
        onClose={() => setSidebarOpen(false)}
        onToggle={toggleExpanded}
        onSelectFolder={goToFolder}
        onFindDuplicates={openDuplicates}
        onOpenRecent={() => openSpecialView({ type: 'recent' })}
        onOpenWeek={() => openSpecialView({ type: 'week' })}
        onOpenHealth={() => openSpecialView({ type: 'health' })}
        onImportClick={openImportPicker}
        onRenameFolder={(folder) => {
          setDialog({ type: 'edit-folder', folder });
          setMenu(null);
        }}
        onFolderContextMenu={(event, folder) => {
          setContextMenu({
            x: event.clientX,
            y: event.clientY,
            items: [
              { label: 'Rename', icon: 'edit', onClick: () => setDialog({ type: 'edit-folder', folder }) },
              { label: 'New subfolder', icon: 'folderPlus', onClick: () => openAddFolder(folder.id) },
              { label: 'Move to…', icon: 'move', onClick: () => setDialog({ type: 'move', ids: [folder.id] }) },
              {
                label: 'Sort A–Z',
                icon: 'sort',
                onClick: () => {
                  // Store the mode too, so the folder's sort label matches its new order.
                  const withMode = updateNode(doc, folder.id, { sortMode: 'title-asc' });
                  const nextDoc = sortFolderWithMode(withMode, folder.id, 'title-asc');
                  if (nextDoc !== doc) commitDoc(nextDoc, `Sorted “${folder.title}” by Title A–Z.`);
                },
              },
              { label: 'Delete', icon: 'trash', danger: true, onClick: () => deleteIds([folder.id]) },
            ],
          });
        }}
        onTagClick={(tag) => {
          openSpecialView({ type: 'tag', tag });
        }}
        onTagContextMenu={(event, tag) => {
          setContextMenu({
            x: event.clientX,
            y: event.clientY,
            items: [
              { label: 'Rename tag…', icon: 'edit', onClick: () => openTagRename(tag) },
              { label: 'Delete tag', icon: 'trash', danger: true, onClick: () => handleTagDelete(tag) },
            ],
          });
        }}
        onTagDragOver={handleTagDragOver}
        onTagDragLeave={handleTagDragLeave}
        onTagDrop={handleTagDrop}
        onFolderDragStart={handleFolderDragStart}
        onFolderDragOver={handleFolderDragOver}
        onFolderDragLeave={handleFolderDragLeave}
        onFolderDrop={handleFolderDrop}
        onDragEnd={clearDrag}
      />

      <main className="main">
        <header className="topbar">
          <button
            type="button"
            className="icon-btn menu-btn"
            aria-label="Open folders"
            aria-controls="sidebar"
            onClick={() => setSidebarOpen(true)}
          >
            <Icon name="menu" size={20} />
          </button>

          <div className={`search-field top-search${view.type === 'search' ? ' is-active' : ''}`}>
            <span className="search-icon">
              <Icon name="search" size={18} />
            </span>
            <input
              ref={searchRef}
              className="search-input"
              type="text"
              value={query}
              onChange={(event) => handleSearchChange(event.target.value)}
              placeholder="Search bookmarks, tags, notes"
              aria-label="Search bookmarks"
              title="Search titles, links, tags, notes and folders. Filters: tag:work note:recipe folder:guides is:duplicate"
              autoComplete="off"
              spellCheck={false}
            />
            {query ? (
              <button
                type="button"
                className="search-clear"
                aria-label="Clear search"
                onClick={() => handleSearchChange('')}
              >
                <Icon name="close" size={15} />
              </button>
            ) : (
              <kbd className="search-kbd" aria-hidden="true">
                /
              </kbd>
            )}
          </div>

          <div className="topbar-right">
            {hasData && (
              <span
                className={`save-state ${isDirty || saveFailed ? 'is-dirty' : 'is-clean'}`}
                title={
                  saveFailed
                    ? 'Harbor could not save a copy in this browser. These edits are only in this tab. Export a file before closing.'
                    : isDirty
                      ? 'Saving a copy in this browser. Keep this tab open for a moment.'
                      : 'A copy is saved in this browser. Export a file to keep a separate backup.'
                }
              >
                {isDirty || saveFailed ? <span className="save-dot" /> : <Icon name="check" size={13} />}
                <span className="save-label-full">
                  {saveFailed ? 'Not saved' : isDirty ? 'Saving…' : 'Saved in browser'}
                </span>
                <span className="save-label-short">
                  {saveFailed ? 'Not saved' : isDirty ? 'Saving' : 'Saved'}
                </span>
              </span>
            )}

            <button
              type="button"
              className="icon-btn"
              aria-label="Undo"
              title="Undo (Ctrl+Z)"
              disabled={!canUndo}
              onClick={undo}
            >
              <Icon name="undo" size={18} />
            </button>
            <button
              type="button"
              className="icon-btn"
              aria-label="Redo"
              title="Redo (Ctrl+Shift+Z)"
              disabled={!canRedo}
              onClick={redo}
            >
              <Icon name="redo" size={18} />
            </button>

            <button
              type="button"
              className="icon-btn quick-open-btn"
              aria-label="Quick open"
              title="Quick open (Ctrl+K)"
              disabled={!hasData}
              onClick={() => setQuickOpen(true)}
            >
              <Icon name="search" size={18} />
            </button>
            <button
              type="button"
              className="icon-btn"
              aria-label="Keyboard shortcuts"
              title="Keyboard shortcuts (?)"
              onClick={() => setShortcutsOpen(true)}
            >
              <Icon name="keyboard" size={18} />
            </button>
            <button
              type="button"
              className="icon-btn"
              aria-label="Settings"
              title="Settings"
              onClick={() => setSettingsOpen(true)}
            >
              <Icon name="settings" size={18} />
            </button>

            <div className="menu-wrap">
              <button
                type="button"
                className="btn btn-primary export-btn"
                aria-haspopup="menu"
                aria-expanded={menu === 'export'}
                disabled={!hasData}
                onClick={() => setMenu((previous) => (previous === 'export' ? null : 'export'))}
              >
                <Icon name="download" size={17} />
                <span className="btn-label">Export</span>
                <Icon name="chevronDown" size={14} />
              </button>

              {menu === 'export' && hasData && (
                <>
                  <button
                    type="button"
                    className="menu-scrim"
                    aria-label="Close export menu"
                    tabIndex={-1}
                    onClick={() => setMenu(null)}
                  />
                  <div className="popover export-menu" role="menu" aria-label="Export options">
                    <button type="button" className="menu-item" role="menuitem" onClick={exportAllHtml}>
                      <span className="menu-item-icon">
                        <Icon name="download" size={17} />
                      </span>
                      <span className="menu-item-text">
                        <span className="menu-item-title">Bookmarks HTML</span>
                        <span className="menu-item-sub">
                          All {plural(allCount, 'bookmark')}. Imports into any browser.
                        </span>
                      </span>
                    </button>

                    {currentFolderId !== ROOT_ID && (
                      <button
                        type="button"
                        className="menu-item"
                        role="menuitem"
                        onClick={exportFolderHtml}
                      >
                        <span className="menu-item-icon">
                          <Icon name="folderOpen" size={17} />
                        </span>
                        <span className="menu-item-text">
                          <span className="menu-item-title">Selected folder only</span>
                          <span className="menu-item-sub">
                            “{currentFolderName}” and its {index.counts.get(currentFolderId) ?? 0} bookmarks.
                          </span>
                        </span>
                      </button>
                    )}

                    <div className="menu-divider" role="separator" />

                    <button type="button" className="menu-item" role="menuitem" onClick={exportJson}>
                      <span className="menu-item-icon">
                        <Icon name="layers" size={17} />
                      </span>
                      <span className="menu-item-text">
                        <span className="menu-item-title">JSON backup</span>
                        <span className="menu-item-sub">Complete tree, URLs and dates for safekeeping.</span>
                      </span>
                    </button>

                    <button type="button" className="menu-item" role="menuitem" onClick={exportCsv}>
                      <span className="menu-item-icon">
                        <Icon name="fileText" size={17} />
                      </span>
                      <span className="menu-item-text">
                        <span className="menu-item-title">CSV spreadsheet</span>
                        <span className="menu-item-sub">One row per bookmark for Excel or Sheets.</span>
                      </span>
                    </button>

                    <button type="button" className="menu-item" role="menuitem" onClick={exportMarkdown}>
                      <span className="menu-item-icon">
                        <Icon name="fileText" size={17} />
                      </span>
                      <span className="menu-item-text">
                        <span className="menu-item-title">Markdown list</span>
                        <span className="menu-item-sub">Nested folders and links for notes apps.</span>
                      </span>
                    </button>

                    <p className="menu-footnote">
                      <Icon name="lock" size={12} />
                      Files are built in this tab. Nothing is uploaded.
                    </p>
                  </div>
                </>
              )}
            </div>
          </div>
        </header>

        {hasData ? (
          <>
            <section className="workspace-head">
              <div className="workspace-head-main">
                <nav className="breadcrumb" aria-label="Breadcrumb">
                  {isFolderView ? (
                    breadcrumb.map((folder, position) => (
                      <Fragment key={folder.id}>
                        {position > 0 && (
                          <span className="crumb-sep" aria-hidden="true">
                            <Icon name="chevronRight" size={12} />
                          </span>
                        )}
                        <button
                          type="button"
                          className={`crumb${position === breadcrumb.length - 1 ? ' is-current' : ''}`}
                          aria-current={position === breadcrumb.length - 1 ? 'page' : undefined}
                          onClick={() => goToFolder(folder.id)}
                        >
                          {folder.id === ROOT_ID ? 'All bookmarks' : folder.title}
                        </button>
                      </Fragment>
                    ))
                  ) : (
                    <>
                      <span className="crumb-static">
                        <Icon name={viewCrumb.icon} size={13} />
                        {viewCrumb.label}
                      </span>
                      {viewCrumbTail && (
                        <>
                          <span className="crumb-sep" aria-hidden="true">
                            <Icon name="chevronRight" size={12} />
                          </span>
                          <span className="crumb is-current">{viewCrumbTail}</span>
                        </>
                      )}
                    </>
                  )}
                </nav>

                <div className="heading-row">
                  <div className="heading-text">
                    <h1 className="page-title">
                      {isFolderView
                        ? activeFolder.id === ROOT_ID
                          ? 'All bookmarks'
                          : activeFolder.title
                        : view.type === 'search'
                          ? 'Search results'
                          : view.type === 'tag'
                            ? `Tag: ${view.tag}`
                            : view.type === 'duplicates'
                              ? 'Duplicate links'
                              : view.type === 'recent'
                                ? 'Recently added'
                                : view.type === 'week'
                                  ? 'Added this week'
                                  : 'Link check'}
                    </h1>
                    <p className="page-sub">{subline}</p>
                  </div>

                  <div className="workspace-actions">
                    {selectionCount > 0 ? (
                      <>
                        <span className="selected-pill">{selectionCount} selected</span>
                        <button
                          type="button"
                          className="btn btn-soft"
                          onClick={() => {
                            setDialog({ type: 'move', ids: [...selectedIds] });
                            setMenu(null);
                          }}
                        >
                          <Icon name="move" size={16} />
                          Move to…
                        </button>
                        <button type="button" className="btn btn-danger-soft" onClick={deleteSelection}>
                          <Icon name="trash" size={16} />
                          Delete
                        </button>
                        <button
                          type="button"
                          className="btn btn-soft"
                          onClick={() => {
                            const tag = window.prompt('Tag to add to selected bookmarks:');
                            if (!tag) return;
                            const normalized = tag.trim().toLowerCase();
                            if (!normalized) return;
                            let nextDoc = doc;
                            for (const id of selectedIds) {
                              const node = index.byId.get(id);
                              if (!node || node.type !== 'bookmark') continue;
                              const tags = [...new Set([...(node.tags ?? []), normalized])];
                              nextDoc = updateNode(nextDoc, id, { tags });
                            }
                            if (nextDoc !== doc) commitDoc(nextDoc, `Tagged ${selectedIds.size} bookmarks with “${normalized}”.`);
                          }}
                        >
                          <Icon name="tag" size={16} />
                          Tag
                        </button>
                        <button
                          type="button"
                          className="btn btn-soft"
                          onClick={() => {
                            const text = [...selectedIds]
                              .map((id) => {
                                const n = index.byId.get(id);
                                return n && n.type === 'bookmark' ? `${n.title}\t${n.url}` : '';
                              })
                              .filter(Boolean)
                              .join('\n');
                            navigator.clipboard?.writeText(text);
                            showToast(`Copied ${plural(selectedIds.size, 'bookmark', 'bookmarks')}.`);
                          }}
                        >
                          <Icon name="external" size={16} />
                          Copy URLs
                        </button>
                        <button
                          type="button"
                          className="btn btn-soft"
                          title="Remove tracking parts (utm_* and click ids) from the selected links"
                          onClick={() => cleanLinks([...selectedIds])}
                        >
                          <Icon name="wand" size={16} />
                          Clean links
                        </button>
                        <button type="button" className="btn btn-ghost btn-compact" onClick={clearSelection}>
                          Clear
                        </button>
                      </>
                    ) : view.type === 'search' && query.trim() ? (
                      <button
                        type="button"
                        className="btn btn-soft"
                        onClick={() => {
                          const q = query.trim();
                          const folder: FolderNode = {
                            id: newId('folder'),
                            type: 'folder',
                            title: `Search: ${q}`,
                            addDate: Math.floor(Date.now() / 1000),
                            lastModified: Math.floor(Date.now() / 1000),
                            children: [],
                            smartQuery: q,
                          };
                          const nextDoc = insertNode(doc, ROOT_ID, folder);
                          if (commitDoc(nextDoc, `Created smart folder “${folder.title}”.`)) {
                            setExpanded((prev) => new Set(prev).add(folder.id));
                          }
                        }}
                      >
                        <Icon name="sparkle" size={16} />
                        Save as smart folder
                      </button>
                    ) : isFolderView ? (
                      <>
                        <button type="button" className="btn btn-primary" onClick={openAddBookmark}>
                          <Icon name="plus" size={16} />
                          Add bookmark
                        </button>
                        <button
                          type="button"
                          className="btn btn-soft"
                          title="Add several bookmarks at once from pasted links"
                          onClick={openPasteUrls}
                        >
                          <Icon name="fileText" size={16} />
                          Paste links
                        </button>
                        <button type="button" className="btn btn-soft" onClick={() => openAddFolder()}>
                          <Icon name="folderPlus" size={16} />
                          New folder
                        </button>
                        {(activeFolder.children.length > 1 ||
                          activeSortMode !== 'manual' ||
                          (Boolean(activeFolder.smartQuery) && folderBookmarks.length > 1)) && (
                          <select
                            className="sort-select"
                            value={activeSortMode}
                            onChange={(event) => handleSort(event.target.value as SortMode)}
                            aria-label="Sort bookmarks"
                            title={
                              activeFolder.smartQuery
                                ? 'Sort the results of this smart folder'
                                : 'Sort this folder. Harbor remembers the choice for it.'
                            }
                          >
                            {SORT_OPTIONS.map((option) => (
                              <option key={option.value} value={option.value}>
                                {option.label}
                              </option>
                            ))}
                          </select>
                        )}
                        {activeFolder.id !== ROOT_ID && (
                          <div className="menu-wrap">
                            <button
                              type="button"
                              className="btn btn-soft btn-icon-only"
                              aria-label="Folder actions"
                              aria-haspopup="menu"
                              aria-expanded={menu === 'folder'}
                              title="Folder actions"
                              onClick={() =>
                                setMenu((previous) => (previous === 'folder' ? null : 'folder'))
                              }
                            >
                              <Icon name="more" size={18} />
                            </button>
                            {menu === 'folder' && (
                              <>
                                <button
                                  type="button"
                                  className="menu-scrim"
                                  aria-label="Close folder menu"
                                  tabIndex={-1}
                                  onClick={() => setMenu(null)}
                                />
                                <div className="popover folder-menu" role="menu" aria-label="Folder actions">
                                  <button
                                    type="button"
                                    className="menu-item menu-item-compact"
                                    role="menuitem"
                                    onClick={() => {
                                      setDialog({ type: 'edit-folder', folder: activeFolder });
                                      setMenu(null);
                                    }}
                                  >
                                    <span className="menu-item-icon">
                                      <Icon name="edit" size={16} />
                                    </span>
                                    <span className="menu-item-text">
                                      <span className="menu-item-title">Rename folder</span>
                                    </span>
                                  </button>
                                  <button
                                    type="button"
                                    className="menu-item menu-item-compact"
                                    role="menuitem"
                                    onClick={() => {
                                      setDialog({ type: 'move', ids: [activeFolder.id] });
                                      setMenu(null);
                                    }}
                                  >
                                    <span className="menu-item-icon">
                                      <Icon name="move" size={16} />
                                    </span>
                                    <span className="menu-item-text">
                                      <span className="menu-item-title">Move folder to…</span>
                                    </span>
                                  </button>
                                  <button
                                    type="button"
                                    className="menu-item menu-item-compact"
                                    role="menuitem"
                                    onClick={() => openAddFolder(activeFolder.id)}
                                  >
                                    <span className="menu-item-icon">
                                      <Icon name="folderPlus" size={16} />
                                    </span>
                                    <span className="menu-item-text">
                                      <span className="menu-item-title">New subfolder</span>
                                    </span>
                                  </button>
                                  <button
                                    type="button"
                                    className="menu-item menu-item-compact"
                                    role="menuitem"
                                    onClick={() => {
                                      applySortToSubfolders();
                                      setMenu(null);
                                    }}
                                  >
                                    <span className="menu-item-icon">
                                      <Icon name="sort" size={16} />
                                    </span>
                                    <span className="menu-item-text">
                                      <span className="menu-item-title">
                                        Apply sort to all subfolders
                                      </span>
                                      <span className="menu-item-sub">
                                        Uses {sortName(activeSortMode)}
                                      </span>
                                    </span>
                                  </button>
                                  <div className="menu-divider" role="separator" />
                                  <button
                                    type="button"
                                    className="menu-item menu-item-compact menu-item-danger"
                                    role="menuitem"
                                    onClick={() =>
                                      deleteIds(
                                        [activeFolder.id],
                                        `Deleted folder “${activeFolder.title}”.`,
                                      )
                                    }
                                  >
                                    <span className="menu-item-icon">
                                      <Icon name="trash" size={16} />
                                    </span>
                                    <span className="menu-item-text">
                                      <span className="menu-item-title">Delete folder</span>
                                    </span>
                                  </button>
                                </div>
                              </>
                            )}
                          </div>
                        )}
                      </>
                    ) : view.type === 'tag' ? (
                      <>
                        <button
                          type="button"
                          className="btn btn-soft"
                          onClick={() => openTagRename(view.tag)}
                        >
                          <Icon name="edit" size={16} />
                          Rename tag
                        </button>
                        <button
                          type="button"
                          className="btn btn-danger-soft"
                          onClick={() => handleTagDelete(view.tag)}
                        >
                          <Icon name="trash" size={16} />
                          Delete tag
                        </button>
                      </>
                                          ) : view.type === 'duplicates' ? (
                      duplicateExtraIds.length > 0 && (
                        <button
                          type="button"
                          className="btn btn-soft"
                          onClick={removeAllDuplicateExtras}
                        >
                          <Icon name="trash" size={16} />
                          Remove {plural(duplicateExtraIds.length, 'extra copy', 'extra copies')}
                        </button>
                      )
                    ) : view.type === 'health' ? (
                      healthRunning ? (
                        <button type="button" className="btn btn-soft" onClick={stopHealthCheck}>
                          <Icon name="close" size={16} />
                          Stop check
                        </button>
                      ) : (
                        <button
                          type="button"
                          className="btn btn-primary"
                          disabled={healthTargetsCount === 0}
                          onClick={startHealthCheck}
                        >
                          <Icon name="pulse" size={16} />
                          {healthChecked ? 'Check again' : `Check ${plural(healthTargetsCount, 'link')}`}
                        </button>
                      )
                    ) : (
                      selectable.length > 0 && (
                        <span className="header-hint">
                          Click to select · Ctrl/Shift for more · right-click for actions
                        </span>
                      )
                    )}
                  </div>
                </div>
              </div>
            </section>

            <div className="workspace-body">
              {isFolderView && folderBookmarks.length > 0 && (
                <VirtualList
                  key={`folder:${activeFolderId}`}
                  items={folderBookmarks}
                  rowHeight={(bookmark) => rowHeightFor(bookmark, 78)}
                  getKey={(bookmark) => bookmark.id}
                  ariaLabel={`Bookmarks in ${activeFolder.title}`}
                  scrollToIndex={activeIndex}
                  renderRow={(bookmark, position) => renderBookmarkRow(bookmark, position)}
                />
              )}

              {isFolderView && folderBookmarks.length === 0 && (
                <div className="empty-state">
                  {activeFolder.id === ROOT_ID && hasData && subfolderCount > 0 ? (
                    <>
                      <span className="empty-icon empty-icon-soft">
                        <Icon name="layers" size={26} />
                      </span>
                      <h2>{index.allBookmarks.length === 0 ? 'Folders are ready' : 'Open a folder to start'}</h2>
                      <p>
                        {index.allBookmarks.length === 0
                          ? 'This export has folders but no bookmarks inside them yet. Add one, or drop another export to merge.'
                          : `${plural(allCount, 'bookmark')} across ${plural(folderCount, 'folder')}. Choose a folder on the left, or jump into one below.`}
                      </p>
                      {rootFolders.length > 0 && (
                        <div className="folder-chips">
                          {rootFolders.map((folder) => (
                            <button
                              key={folder.id}
                              type="button"
                              className="folder-chip"
                              onClick={() => goToFolder(folder.id)}
                            >
                              <Icon
                                name={folder.personalToolbarFolder ? 'bookmark' : 'folder'}
                                size={15}
                              />
                              <span>{folder.title}</span>
                              <span className="folder-chip-count">
                                {(index.counts.get(folder.id) ?? 0).toLocaleString('en-US')}
                              </span>
                            </button>
                          ))}
                        </div>
                      )}
                      <div className="empty-actions">
                        <button type="button" className="btn btn-primary" onClick={openAddBookmark}>
                          <Icon name="plus" size={16} />
                          Add bookmark here
                        </button>
                        <button type="button" className="btn btn-soft" onClick={openImportPicker}>
                          <Icon name="upload" size={16} />
                          Import another file
                        </button>
                      </div>
                    </>
                  ) : (
                    <>
                      <span className="empty-icon empty-icon-soft">
                        <Icon name="folderOpen" size={26} />
                      </span>
                      <h2>This folder is empty</h2>
                      <p>
                        Add a bookmark here, make a subfolder, or drag a bookmark row onto this
                        folder in the sidebar.
                      </p>
                      <div className="empty-actions">
                        <button type="button" className="btn btn-primary" onClick={openAddBookmark}>
                          <Icon name="plus" size={16} />
                          Add bookmark
                        </button>
                        <button type="button" className="btn btn-soft" onClick={() => openAddFolder()}>
                          <Icon name="folderPlus" size={16} />
                          New folder
                        </button>
                      </div>
                    </>
                  )}
                </div>
              )}

              {view.type === 'search' && searchResults.length > 0 && (
                <VirtualList
                  key={`search:${query.trim().toLowerCase()}`}
                  items={searchResults}
                  rowHeight={(bookmark) => rowHeightFor(bookmark, 92)}
                  getKey={(bookmark) => bookmark.id}
                  ariaLabel="Search results"
                  scrollToIndex={activeIndex}
                  renderRow={(bookmark, position) =>
                    renderBookmarkRow(bookmark, position, {
                      path: pathLabel(index, index.parent.get(bookmark.id) ?? ROOT_ID),
                      query,
                    })
                  }
                />
              )}

              {view.type === 'search' && searchResults.length === 0 && (
                <div className="empty-state">
                  <span className="empty-icon empty-icon-soft">
                    <Icon name="search" size={26} />
                  </span>
                  <h2>No bookmarks match “{query.trim()}”</h2>
                  <p>
                    Try fewer words, or search for part of a title, a link, a tag, a note or a
                    folder name. Filters like tag:work, note:recipe, folder:guides or
                    is:duplicate narrow the list.
                  </p>
                  <div className="empty-actions">
                    <button type="button" className="btn btn-soft" onClick={() => handleSearchChange('')}>
                      Clear search
                    </button>
                  </div>
                </div>
              )}

              {view.type === 'tag' && tagBookmarks.length > 0 && (
                <VirtualList
                  key={`tag:${view.tag}`}
                  items={tagBookmarks}
                  rowHeight={(bookmark) => rowHeightFor(bookmark, 92)}
                  getKey={(bookmark) => bookmark.id}
                  ariaLabel={`Bookmarks tagged ${view.tag}`}
                  scrollToIndex={activeIndex}
                  renderRow={(bookmark, position) =>
                    renderBookmarkRow(bookmark, position, {
                      path: pathLabel(index, index.parent.get(bookmark.id) ?? ROOT_ID),
                      query: '',
                    })
                  }
                />
              )}

              {view.type === 'tag' && tagBookmarks.length === 0 && (
                <div className="empty-state">
                  <span className="empty-icon empty-icon-soft">
                    <Icon name="tag" size={26} />
                  </span>
                  <h2>No bookmarks tagged “{view.tag}”</h2>
                  <p>Add this tag to a bookmark to see it here.</p>
                </div>
              )}

              {view.type === 'duplicates' && duplicateRows.length > 0 && (
                <VirtualList
                  key="duplicates"
                  items={duplicateRows}
                  rowHeight={(row) => (row.kind === 'group' ? 58 : rowHeightFor(row.bookmark, 92))}
                  getKey={(row) => row.key}
                  ariaLabel="Duplicate bookmarks"
                  scrollToIndex={
                    activeId
                      ? duplicateRows.findIndex(
                          (row) => row.kind === 'item' && row.bookmark.id === activeId,
                        )
                      : undefined
                  }
                  renderRow={(row) => {
                    if (row.kind === 'group') {
                      return (
                        <div className="dup-group-head">
                          <span className="dup-group-icon">
                            <Icon name="duplicate" size={16} />
                          </span>
                          <div className="dup-group-main">
                            <span className="dup-group-url" title={row.url}>
                              {row.url}
                            </span>
                            <span className="dup-group-sub">
                              {plural(row.items.length, 'copy', 'copies')} · keep one, remove{' '}
                              {row.items.length - 1 === 1 ? '1 extra' : `${row.items.length - 1} extras`}
                            </span>
                          </div>
                          <button
                            type="button"
                            className="btn btn-soft btn-compact"
                            onClick={() => keepFirstOfGroup(row.items)}
                          >
                            Keep first
                          </button>
                        </div>
                      );
                    }
                    return renderBookmarkRow(row.bookmark, row.selectIndex, {
                      path: pathLabel(index, index.parent.get(row.bookmark.id) ?? ROOT_ID),
                    });
                  }}
                />
              )}

              {view.type === 'duplicates' && duplicateRows.length === 0 && (
                <div className="empty-state">
                  <span className="empty-icon empty-icon-ok">
                    <Icon name="check" size={26} />
                  </span>
                  <h2>No duplicates found</h2>
                  <p>No bookmarks match your duplicate rules. Nothing to tidy here.</p>
                </div>
              )}

              {(view.type === 'recent' || view.type === 'week') && smartViewBookmarks.length > 0 && (
                <VirtualList
                  key={`view:${view.type}`}
                  items={smartViewBookmarks}
                  rowHeight={(bookmark) => rowHeightFor(bookmark, 92)}
                  getKey={(bookmark) => bookmark.id}
                  ariaLabel={
                    view.type === 'recent'
                      ? 'Recently added bookmarks'
                      : 'Bookmarks added this week'
                  }
                  scrollToIndex={activeIndex}
                  renderRow={(bookmark, position) =>
                    renderBookmarkRow(bookmark, position, {
                      path: pathLabel(index, index.parent.get(bookmark.id) ?? ROOT_ID),
                      query: '',
                    })
                  }
                />
              )}

              {(view.type === 'recent' || view.type === 'week') && smartViewBookmarks.length === 0 && (
                <div className="empty-state">
                  <span className="empty-icon empty-icon-soft">
                    <Icon name={view.type === 'recent' ? 'clock' : 'calendar'} size={26} />
                  </span>
                  <h2>
                    {view.type === 'recent'
                      ? 'No bookmarks with a saved date'
                      : 'Nothing added in the last 7 days'}
                  </h2>
                  <p>
                    {view.type === 'recent'
                      ? 'Imported bookmarks with a saved date show up here, newest first.'
                      : 'Bookmarks you add this week show up here. Imported bookmarks count when their saved date is within the last 7 days.'}
                  </p>
                </div>
              )}

              {view.type === 'health' && !healthChecked && (
                <div className="empty-state">
                  <span className="empty-icon empty-icon-soft">
                    <Icon name="pulse" size={26} />
                  </span>
                  <h2>Check your links</h2>
                  <p>
                    Harbor can ask your browser to contact each website and show which links do
                    not answer.
                  </p>
                  <div className="health-note">
                    <Icon name="alert" size={15} />
                    <span>
                      This check sends requests to the sites in your list. Some sites block the
                      check and look unreachable even when they work. Treat the result as a hint,
                      not proof. Bookmarklets and other non-web links are skipped.
                    </span>
                  </div>
                  <div className="empty-actions">
                    <button
                      type="button"
                      className="btn btn-primary"
                      disabled={healthTargetsCount === 0}
                      onClick={startHealthCheck}
                    >
                      <Icon name="pulse" size={16} />
                      Check {plural(healthTargetsCount, 'link')}
                    </button>
                  </div>
                </div>
              )}

              {view.type === 'health' && healthChecked && healthRows.length === 0 && (
                <div className="empty-state">
                  <span className="empty-icon empty-icon-soft">
                    <Icon name="pulse" size={26} />
                  </span>
                  <h2>No web links to check</h2>
                  <p>Only http and https links can be checked. Bookmarklets are skipped.</p>
                </div>
              )}

              {view.type === 'health' && healthChecked && healthRows.length > 0 && (
                <VirtualList
                  key="health"
                  items={healthRows}
                  rowHeight={76}
                  getKey={(bookmark) => bookmark.id}
                  ariaLabel="Link check results"
                  renderRow={(bookmark) => {
                    const status = healthResults[bookmark.id] ?? 'skipped';
                    const label =
                      status === 'ok'
                        ? 'Answers'
                        : status === 'unreachable'
                          ? 'No answer'
                          : status === 'checking'
                            ? 'Checking…'
                            : 'Skipped';
                    const path = pathLabel(index, index.parent.get(bookmark.id) ?? ROOT_ID);
                    return (
                      <div className={`health-row is-${status}`} data-health-id={bookmark.id}>
                        <span className="health-status">
                          <span className="health-dot" aria-hidden="true" />
                          {label}
                        </span>
                        <Favicon url={bookmark.url} title={bookmark.title} size="sm" />
                        <div className="health-main">
                          <span className="health-title" title={bookmark.title}>
                            {bookmark.title}
                          </span>
                          <span className="health-url" title={bookmark.url}>
                            {bookmark.url}
                          </span>
                          <span className="health-path" title={path}>
                            <Icon name="folder" size={11} />
                            {path}
                          </span>
                        </div>
                        <button
                          type="button"
                          className="btn btn-ghost btn-compact"
                          aria-label={`Open ${bookmark.title} in a new tab`}
                          onClick={() => window.open(bookmark.url, '_blank', 'noopener,noreferrer')}
                        >
                          <Icon name="external" size={14} />
                          Open
                        </button>
                        <button
                          type="button"
                          className="btn btn-danger-soft btn-compact"
                          aria-label={`Delete ${bookmark.title}`}
                          onClick={() => deleteIds([bookmark.id])}
                        >
                          <Icon name="trash" size={14} />
                          Delete
                        </button>
                      </div>
                    );
                  }}
                />
              )}
            </div>
          </>
        ) : (
          <div className="hero-wrap">
            <div className="hero-glow" aria-hidden="true" />
            <section className="hero">
              <span className="hero-eyebrow">
                <Icon name="sparkle" size={14} />
                Private by design
              </span>
              <h1>
                Every bookmark,
                <br />
                back in order.
              </h1>
              <p className="hero-lede">
                Bring in years of bookmarks from Edge, Chrome, Firefox, Brave or Safari. Tidy the
                tree, then export one clean file any browser can import.
              </p>

              <div
                className="hero-drop"
                onClick={openImportPicker}
                role="button"
                tabIndex={0}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault();
                    openImportPicker();
                  }
                }}
              >
                <span className="hero-drop-icon">
                  <Icon name="upload" size={24} />
                </span>
                <span className="hero-drop-text">
                  <strong>Drop bookmarks HTML files here</strong>
                  <span>or click to choose one or more files</span>
                </span>
                <span className="btn btn-primary hero-drop-btn">
                  <Icon name="folderOpen" size={16} />
                  Choose files
                </span>
              </div>

              <ul className="hero-points">
                <li>
                  <Icon name="check" size={15} />
                  Full folder tree kept exactly
                </li>
                <li>
                  <Icon name="check" size={15} />
                  Edit with undo and redo
                </li>
                <li>
                  <Icon name="check" size={15} />
                  Nothing leaves this tab
                </li>
              </ul>

              <p className="hero-help">
                In your browser, open the bookmarks manager, choose Export, and save the HTML file.
                Multiple files merge into one tree.
              </p>
              <p className="hero-repo">
                Harbor is open source. See the code on{' '}
                <a href={REPO_URL} target="_blank" rel="noreferrer">
                  GitHub
                </a>
                .
              </p>
            </section>
          </div>
        )}
      </main>

      <input
        ref={fileInputRef}
        className="visually-hidden"
        type="file"
        accept=".html,.htm,.xhtml,.json,.csv,text/html,application/xhtml+xml,application/json,text/csv"
        multiple
        tabIndex={-1}
        aria-hidden="true"
        onChange={(event) => {
          const files = Array.from(event.target.files ?? []);
          event.target.value = '';
          void handleFiles(files);
        }}
      />

      {fileDragActive && (
        <div className="drop-overlay" aria-hidden="true">
          <div className="drop-card">
            <span className="drop-card-icon">
              <Icon name="upload" size={28} />
            </span>
            <h2>Drop to import</h2>
            <p>Bookmark files in HTML, JSON or CSV format.</p>
          </div>
        </div>
      )}

      {dialog?.type === 'add-bookmark' && (
        <BookmarkDialog
          mode="add"
          folderName={modalFolderName}
          folderId={dialog.folderId}
          getSuggestions={(value) => suggestForUrl(index, value)}
          onSubmit={handleBookmarkSubmit}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog?.type === 'edit-bookmark' && (
        <BookmarkDialog
          mode="edit"
          initial={dialog.bookmark}
          getSuggestions={(value) => suggestForUrl(index, value)}
          onSubmit={handleBookmarkSubmit}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog?.type === 'tag-rename' && (
        <TagDialog
          tag={dialog.tag}
          count={index.bookmarksByTag.get(dialog.tag)?.length ?? 0}
          onSubmit={handleTagRenameSubmit}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog?.type === 'paste-urls' && (
        <PasteUrlsDialog
          folderName={modalFolderName}
          onSubmit={handlePasteUrls}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog?.type === 'add-folder' && (
        <FolderDialog
          mode="add"
          parentName={modalFolderName ? `“${modalFolderName}”` : undefined}
          onSubmit={handleFolderSubmit}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog?.type === 'edit-folder' && (
        <FolderDialog
          mode="edit"
          initialTitle={dialog.folder.title}
          onSubmit={handleFolderSubmit}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog?.type === 'move' && (
        <MoveDialog
          ids={dialog.ids}
          index={index}
          onMove={(targetId) => {
            moveItems(dialog.ids, targetId);
          }}
          onClose={() => setDialog(null)}
        />
      )}

      {settingsOpen && (
        <SettingsDialog
          settings={settings}
          onSave={(next) => setSettings(next)}
          onClose={() => setSettingsOpen(false)}
          onClearSaved={() => {
            void clearWorkspace().then(() => {
              showToast('Deleted the saved copy from this browser. Export a file to keep a backup.');
            });
            setSettingsOpen(false);
          }}
        />
      )}

      {quickOpen && (
        <QuickOpen
          index={index}
          onOpen={(bookmark) => {
            setQuickOpen(false);
            openBookmark(bookmark);
          }}
          onClose={() => setQuickOpen(false)}
        />
      )}

      {shortcutsOpen && <ShortcutsDialog onClose={() => setShortcutsOpen(false)} />}

      {confirmState && (
        <ConfirmDialog
          title={confirmState.title}
          message={confirmState.message}
          confirmLabel={confirmState.confirmLabel}
          danger
          onConfirm={confirmState.onConfirm}
          onClose={() => setConfirmState(null)}
        />
      )}

      {contextMenu && (
        <ContextMenu
          x={contextMenu.x}
          y={contextMenu.y}
          items={contextMenu.items}
          onClose={() => setContextMenu(null)}
        />
      )}

      {toast && (
        <div
          className={`toast${toast.tone === 'error' ? ' is-error' : ''}`}
          role={toast.tone === 'error' ? 'alert' : 'status'}
          aria-live={toast.tone === 'error' ? 'assertive' : 'polite'}
        >
          <span className="toast-icon">
            <Icon name={toast.tone === 'error' ? 'alert' : 'check'} size={16} />
          </span>
          <span className="toast-message">{toast.message}</span>
          {toast.undo && (
            <button
              type="button"
              className="toast-action"
              onClick={() => {
                dispatch({ type: 'undo' });
                setToast(null);
              }}
            >
              Undo
            </button>
          )}
          <button
            type="button"
            className="toast-close"
            aria-label="Dismiss notification"
            onClick={() => setToast(null)}
          >
            <Icon name="close" size={14} />
          </button>
        </div>
      )}
    </div>
  );
}
