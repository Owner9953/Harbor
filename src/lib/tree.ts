import {
  ROOT_ID,
  type BookmarkItem,
  type BookmarkNode,
  type FolderNode,
  type SortMode,
  type AppSettings,
} from '../types';

export interface FolderEntry {
  folder: FolderNode;
  depth: number;
}

export interface DuplicateGroup {
  url: string;
  items: BookmarkNode[];
}

export interface TreeIndex {
  parent: Map<string, string | null>;
  byId: Map<string, BookmarkItem>;
  /** Full folder path (starting at the synthetic root) for each folder. */
  paths: Map<string, FolderNode[]>;
  /** Total bookmarks in each folder's subtree. */
  counts: Map<string, number>;
  /** All folders in display order, with their depth from the synthetic root. */
  folders: FolderEntry[];
  allBookmarks: BookmarkNode[];
  duplicateGroups: DuplicateGroup[];
  /** URL key to the number of copies, for bookmark ids that have copies. */
  duplicateCount: Map<string, number>;
  duplicateExtras: number;
  /** All tags used across bookmarks, sorted. */
  allTags: string[];
  /** Bookmarks grouped by tag. */
  bookmarksByTag: Map<string, BookmarkNode[]>;
}

/** The key used to decide whether two bookmarks are duplicates. */
export function duplicateKey(bookmark: BookmarkNode, rules: AppSettings['duplicateRules'] = ['url']): string {
  const parts: string[] = [];
  if (rules.includes('url')) parts.push(bookmark.url.trim().toLowerCase());
  if (rules.includes('title')) parts.push(bookmark.title.trim().toLowerCase());
  if (rules.includes('domain')) {
    let host = '';
    try {
      host = new URL(bookmark.url).hostname.toLowerCase().replace(/^www\./, '');
    } catch {
      host = '';
    }
    // URLs without a host (for example bookmarklets) compare by full URL.
    parts.push(host || bookmark.url.trim().toLowerCase());
  }
  return parts.join('|');
}

export function buildIndex(root: FolderNode, duplicateRules: AppSettings['duplicateRules'] = ['url']): TreeIndex {
  const parent = new Map<string, string | null>();
  const byId = new Map<string, BookmarkItem>();
  const paths = new Map<string, FolderNode[]>();
  const counts = new Map<string, number>();
  const folders: FolderEntry[] = [];
  const allBookmarks: BookmarkNode[] = [];

  const visitFolder = (folder: FolderNode, path: FolderNode[], depth: number): number => {
    const nextPath = [...path, folder];
    byId.set(folder.id, folder);
    paths.set(folder.id, nextPath);
    folders.push({ folder, depth });
    let total = 0;
    for (const child of folder.children) {
      parent.set(child.id, folder.id);
      if (child.type === 'folder') {
        total += visitFolder(child, nextPath, depth + 1);
      } else {
        byId.set(child.id, child);
        allBookmarks.push(child);
        total += 1;
      }
    }
    counts.set(folder.id, total);
    return total;
  };

  parent.set(root.id, null);
  visitFolder(root, [], 0);

  const groups = new Map<string, BookmarkNode[]>();
  for (const bookmark of allBookmarks) {
    const key = duplicateKey(bookmark, duplicateRules);
    const bucket = groups.get(key);
    if (bucket) bucket.push(bookmark);
    else groups.set(key, [bookmark]);
  }

  const duplicateGroups: DuplicateGroup[] = [];
  const duplicateCount = new Map<string, number>();
  let duplicateExtras = 0;
  for (const [key, items] of groups) {
    if (items.length < 2) continue;
    duplicateGroups.push({ url: key, items });
    duplicateExtras += items.length - 1;
    for (const item of items) duplicateCount.set(item.id, items.length);
  }

  // Tags index
  const tagMap = new Map<string, BookmarkNode[]>();
  for (const bookmark of allBookmarks) {
    for (const tag of bookmark.tags ?? []) {
      const bucket = tagMap.get(tag);
      if (bucket) bucket.push(bookmark);
      else tagMap.set(tag, [bookmark]);
    }
  }
  const allTags = [...tagMap.keys()].sort((a, b) => a.localeCompare(b));

  return {
    parent,
    byId,
    paths,
    counts,
    folders,
    allBookmarks,
    duplicateGroups,
    duplicateCount,
    duplicateExtras,
    allTags,
    bookmarksByTag: tagMap,
  };
}

export interface ParsedQuery {
  /** Plain words: each must appear in the title, URL, folder path, tags or note. */
  terms: string[];
  /** tag:NAME filters: the bookmark must have every tag. */
  tags: string[];
  /** note:TEXT filters: the note must contain every text. */
  notes: string[];
  /** folder:TEXT filters: the folder path must contain every text. */
  folders: string[];
  /** is:duplicate filter: only bookmarks with copies. */
  duplicatesOnly: boolean;
}

/** Reads a search query, including small filters: tag:x, note:x, folder:x, is:duplicate. */
export function parseQuery(query: string): ParsedQuery {
  const parsed: ParsedQuery = { terms: [], tags: [], notes: [], folders: [], duplicatesOnly: false };
  for (const token of query.trim().toLowerCase().split(/\s+/).filter(Boolean)) {
    const colon = token.indexOf(':');
    if (colon > 0) {
      const key = token.slice(0, colon);
      const value = token.slice(colon + 1);
      if (value && key === 'tag') {
        parsed.tags.push(value);
        continue;
      }
      if (value && key === 'note') {
        parsed.notes.push(value);
        continue;
      }
      if (value && key === 'folder') {
        parsed.folders.push(value);
        continue;
      }
      if (value === 'duplicate' && key === 'is') {
        parsed.duplicatesOnly = true;
        continue;
      }
    }
    parsed.terms.push(token);
  }
  return parsed;
}

export function isEmptyQuery(parsed: ParsedQuery): boolean {
  return (
    parsed.terms.length === 0 &&
    parsed.tags.length === 0 &&
    parsed.notes.length === 0 &&
    parsed.folders.length === 0 &&
    !parsed.duplicatesOnly
  );
}

/** Words to highlight in results: plain words and filter values. */
export function queryTokens(query: string): string[] {
  const parsed = parseQuery(query);
  return [...parsed.terms, ...parsed.tags, ...parsed.notes, ...parsed.folders];
}

/** True when a bookmark matches the parsed query. */
export function bookmarkMatchesQuery(
  index: TreeIndex,
  bookmark: BookmarkNode,
  parsed: ParsedQuery,
): boolean {
  if (isEmptyQuery(parsed)) return false;
  const parentId = index.parent.get(bookmark.id) ?? ROOT_ID;
  const path = pathLabel(index, parentId);
  const tags = bookmark.tags ?? [];
  const note = bookmark.note ?? '';
  if (parsed.duplicatesOnly && (index.duplicateCount.get(bookmark.id) ?? 0) < 2) return false;
  if (parsed.tags.some((tag) => !tags.includes(tag))) return false;
  if (parsed.notes.some((text) => !note.toLowerCase().includes(text))) return false;
  if (parsed.folders.some((text) => !path.toLowerCase().includes(text))) return false;
  if (parsed.terms.length > 0) {
    const haystack = `${bookmark.title}\n${bookmark.url}\n${path}\n${tags.join(' ')}\n${note}`.toLowerCase();
    if (!parsed.terms.every((term) => haystack.includes(term))) return false;
  }
  return true;
}

/** Bookmarks shown by a smart folder or the search view. All parts must match. */
export function bookmarksForQuery(index: TreeIndex, query: string): BookmarkNode[] {
  const parsed = parseQuery(query);
  if (isEmptyQuery(parsed)) return [];
  return index.allBookmarks.filter((bookmark) => bookmarkMatchesQuery(index, bookmark, parsed));
}

/** Human-readable folder path, for example "Favorites bar / Owne". */
export function pathLabel(index: TreeIndex, folderId: string, includeRoot = false): string {
  const path = index.paths.get(folderId) ?? [];
  const names = (includeRoot ? path : path.slice(1)).map((folder) => folder.title);
  if (names.length === 0) return 'All bookmarks';
  return names.join(' / ');
}

export function isDescendant(index: TreeIndex, nodeId: string, ancestorId: string): boolean {
  let current = index.parent.get(nodeId) ?? null;
  while (current !== null) {
    if (current === ancestorId) return true;
    current = index.parent.get(current) ?? null;
  }
  return false;
}

export function canMoveIds(index: TreeIndex, ids: string[], targetFolderId: string): boolean {
  if (ids.length === 0) return false;
  const target = index.byId.get(targetFolderId);
  if (!target || target.type !== 'folder') return false;
  for (const id of ids) {
    if (id === ROOT_ID) return false;
    const node = index.byId.get(id);
    if (!node) return false;
    if (id === targetFolderId) return false;
    // A folder cannot move into itself or into one of its own descendants.
    if (node.type === 'folder' && isDescendant(index, targetFolderId, id)) return false;
  }
  return true;
}

function removeItems(folder: FolderNode, ids: Set<string>): FolderNode {
  let changed = false;
  const children: BookmarkItem[] = [];
  for (const child of folder.children) {
    if (ids.has(child.id)) {
      changed = true;
      continue;
    }
    if (child.type === 'folder') {
      const next = removeItems(child, ids);
      if (next !== child) changed = true;
      children.push(next);
    } else {
      children.push(child);
    }
  }
  return changed ? { ...folder, children } : folder;
}

/** Removes bookmarks and folders (with their subtrees) by id. */
export function removeNodes(root: FolderNode, ids: Iterable<string>): FolderNode {
  const set = new Set(ids);
  if (set.size === 0 || set.has(ROOT_ID)) return root;
  return removeItems(root, set);
}

function appendItems(folder: FolderNode, targetId: string, items: BookmarkItem[]): FolderNode {
  if (folder.id === targetId) {
    return { ...folder, children: [...folder.children, ...items] };
  }
  let changed = false;
  const children = folder.children.map((child) => {
    if (child.type !== 'folder') return child;
    const next = appendItems(child, targetId, items);
    if (next !== child) {
      changed = true;
      return next;
    }
    return child;
  });
  return changed ? { ...folder, children } : folder;
}

export function insertNode(root: FolderNode, targetId: string, item: BookmarkItem): FolderNode {
  return appendItems(root, targetId, [item]);
}

function collectSelected(root: FolderNode, ids: Set<string>): BookmarkItem[] {
  const result: BookmarkItem[] = [];
  const visit = (folder: FolderNode, blocked: boolean) => {
    for (const child of folder.children) {
      const stop = blocked || ids.has(child.id);
      if (ids.has(child.id) && !blocked) result.push(child);
      if (child.type === 'folder') visit(child, stop);
    }
  };
  visit(root, false);
  return result;
}

/**
 * Moves items into a target folder, keeping their relative order. Returns the
 * same root object when nothing changes.
 */
export function moveNodes(
  root: FolderNode,
  index: TreeIndex,
  ids: string[],
  targetFolderId: string,
): FolderNode {
  if (!canMoveIds(index, ids, targetFolderId)) return root;
  const unique = [...new Set(ids)];
  // Nothing to do when every item already sits directly in the target folder.
  if (unique.every((id) => index.parent.get(id) === targetFolderId)) return root;
  const items = collectSelected(root, new Set(unique));
  if (items.length === 0) return root;
  const removed = removeNodes(root, unique);
  return appendItems(removed, targetFolderId, items);
}

/** Updates a bookmark's title/url/note/tags or a folder's title/smartQuery/sortMode. */
export function updateNode(
  root: FolderNode,
  id: string,
  patch: {
    title?: string;
    url?: string;
    note?: string;
    tags?: string[];
    smartQuery?: string;
    sortMode?: SortMode;
  },
): FolderNode {
  const visit = (folder: FolderNode): FolderNode => {
    let changed = false;
    const children = folder.children.map((child) => {
      if (child.id === id) {
        changed = true;
        if (child.type === 'bookmark') {
          return {
            ...child,
            ...(patch.title !== undefined ? { title: patch.title } : {}),
            ...(patch.url !== undefined ? { url: patch.url } : {}),
            ...(patch.note !== undefined ? { note: patch.note } : {}),
            ...(patch.tags !== undefined ? { tags: patch.tags } : {}),
          };
        }
        return {
          ...child,
          ...(patch.title !== undefined ? { title: patch.title } : {}),
          ...(patch.smartQuery !== undefined ? { smartQuery: patch.smartQuery } : {}),
          ...(patch.sortMode !== undefined ? { sortMode: patch.sortMode } : {}),
        };
      }
      if (child.type === 'folder') {
        const next = visit(child);
        if (next !== child) {
          changed = true;
          return next;
        }
      }
      return child;
    });
    return changed ? { ...folder, children } : folder;
  };
  return visit(root);
}

/** Compares two items for a sort mode. Folders always come before bookmarks. */
function compareItemsWithMode(a: BookmarkItem, b: BookmarkItem, mode: SortMode): number {
  if (a.type !== b.type) return a.type === 'folder' ? -1 : 1;
  switch (mode) {
    case 'title-asc':
    case 'title-desc': {
      const r = a.title.toLocaleLowerCase('en').localeCompare(b.title.toLocaleLowerCase('en'), 'en', { numeric: true });
      return mode === 'title-desc' ? -r : r;
    }
    case 'date-newest':
    case 'date-oldest': {
      const da = a.addDate ?? 0;
      const db = b.addDate ?? 0;
      return mode === 'date-newest' ? db - da : da - db;
    }
    case 'domain-asc': {
      if (a.type === 'bookmark' && b.type === 'bookmark') {
        const ha = hostnameForUrl(a.url);
        const hb = hostnameForUrl(b.url);
        const r = ha.localeCompare(hb);
        if (r !== 0) return r;
      }
      return a.title.toLocaleLowerCase('en').localeCompare(b.title.toLocaleLowerCase('en'), 'en', { numeric: true });
    }
    default:
      return 0;
  }
}

/** Sorts a plain list of bookmarks (for example a smart folder result). */
export function sortBookmarksWithMode(bookmarks: BookmarkNode[], mode: SortMode): BookmarkNode[] {
  if (mode === 'manual') return bookmarks;
  const sorted = [...bookmarks].sort((a, b) => compareItemsWithMode(a, b, mode));
  return sorted.every((bookmark, position) => bookmark === bookmarks[position]) ? bookmarks : sorted;
}

/** Sorts the direct children of one folder according to mode. */
export function sortFolderWithMode(
  root: FolderNode,
  folderId: string,
  mode: SortMode,
): FolderNode {
  const visit = (folder: FolderNode): FolderNode => {
    if (folder.id === folderId) {
      if (mode === 'manual') return folder;
      const sorted = [...folder.children].sort((a, b) => compareItemsWithMode(a, b, mode));
      const unchanged = sorted.every((child, position) => child === folder.children[position]);
      return unchanged ? folder : { ...folder, children: sorted };
    }
    let changed = false;
    const children = folder.children.map((child) => {
      if (child.type !== 'folder') return child;
      const next = visit(child);
      if (next !== child) {
        changed = true;
        return next;
      }
      return child;
    });
    return changed ? { ...folder, children } : folder;
  };
  return visit(root);
}

/**
 * Saves a sort mode on one folder and all its subfolders, and sorts each
 * regular folder's children. Smart folders keep their query order, then get
 * sorted when shown.
 */
export function sortSubtree(root: FolderNode, folderId: string, mode: SortMode): FolderNode {
  const visit = (folder: FolderNode, inScope: boolean): FolderNode | null => {
    if (!inScope && folder.id !== folderId) {
      let changed = false;
      const children: BookmarkItem[] = [];
      for (const child of folder.children) {
        if (child.type !== 'folder') {
          children.push(child);
          continue;
        }
        const next = visit(child, false);
        if (next) {
          changed = true;
          children.push(next);
        } else {
          children.push(child);
        }
      }
      return changed ? { ...folder, children } : null;
    }
    const base: FolderNode = folder.sortMode === mode ? folder : { ...folder, sortMode: mode };
    let children = base.children;
    if (mode !== 'manual' && !folder.smartQuery) {
      const sorted = [...children].sort((a, b) => compareItemsWithMode(a, b, mode));
      if (!sorted.every((child, position) => child === children[position])) children = sorted;
    }
    const mapped = children.map((child) => (child.type === 'folder' ? visit(child, true) ?? child : child));
    const childrenChanged = mapped.some((child, position) => child !== children[position]);
    return childrenChanged ? { ...base, children: mapped } : base;
  };
  return visit(root, false) ?? root;
}

/** Renames a tag on every bookmark. A name that already exists is merged. */
export function renameTag(root: FolderNode, from: string, to: string): FolderNode {
  if (!from || !to || from === to) return root;
  const visit = (folder: FolderNode): FolderNode => {
    let changed = false;
    const children = folder.children.map((child) => {
      if (child.type === 'folder') {
        const next = visit(child);
        if (next !== child) {
          changed = true;
          return next;
        }
        return child;
      }
      if (!child.tags || !child.tags.includes(from)) return child;
      changed = true;
      const tags: string[] = [];
      for (const tag of child.tags) {
        const value = tag === from ? to : tag;
        if (!tags.includes(value)) tags.push(value);
      }
      return { ...child, tags };
    });
    return changed ? { ...folder, children } : folder;
  };
  return visit(root);
}

/** Removes a tag from every bookmark. */
export function deleteTag(root: FolderNode, tag: string): FolderNode {
  const visit = (folder: FolderNode): FolderNode => {
    let changed = false;
    const children = folder.children.map((child) => {
      if (child.type === 'folder') {
        const next = visit(child);
        if (next !== child) {
          changed = true;
          return next;
        }
        return child;
      }
      if (!child.tags || !child.tags.includes(tag)) return child;
      changed = true;
      const tags = child.tags.filter((value) => value !== tag);
      if (tags.length === 0) {
        const { tags: _removed, ...rest } = child;
        return rest;
      }
      return { ...child, tags };
    });
    return changed ? { ...folder, children } : folder;
  };
  return visit(root);
}

/** Adds one tag to each listed bookmark that does not have it yet. */
export function addTagToBookmarks(root: FolderNode, ids: Iterable<string>, tag: string): FolderNode {
  const targets = new Set(ids);
  if (!tag || targets.size === 0) return root;
  const visit = (folder: FolderNode): FolderNode => {
    let changed = false;
    const children = folder.children.map((child) => {
      if (child.type === 'folder') {
        const next = visit(child);
        if (next !== child) {
          changed = true;
          return next;
        }
        return child;
      }
      if (!targets.has(child.id)) return child;
      const current = child.tags ?? [];
      if (current.includes(tag)) return child;
      changed = true;
      return { ...child, tags: [...current, tag] };
    });
    return changed ? { ...folder, children } : folder;
  };
  return visit(root);
}

/**
 * Moves bookmarks that sit directly in a folder to a new place next to a
 * target item in the same folder. Used for drag-to-reorder.
 */
export function reorderNodes(
  root: FolderNode,
  folderId: string,
  ids: string[],
  targetId: string,
  position: 'before' | 'after',
): FolderNode {
  const moving = new Set(ids);
  if (moving.size === 0 || moving.has(targetId)) return root;
  const visit = (folder: FolderNode): FolderNode => {
    if (folder.id !== folderId) {
      let changed = false;
      const children = folder.children.map((child) => {
        if (child.type !== 'folder') return child;
        const next = visit(child);
        if (next !== child) {
          changed = true;
          return next;
        }
        return child;
      });
      return changed ? { ...folder, children } : folder;
    }
    const moved = folder.children.filter((child) => moving.has(child.id));
    if (moved.length === 0) return folder;
    const rest = folder.children.filter((child) => !moving.has(child.id));
    const targetIndex = rest.findIndex((child) => child.id === targetId);
    if (targetIndex < 0) return folder;
    const insertAt = position === 'before' ? targetIndex : targetIndex + 1;
    const children = [...rest.slice(0, insertAt), ...moved, ...rest.slice(insertAt)];
    const unchanged = children.every((child, index) => child === folder.children[index]);
    return unchanged ? folder : { ...folder, children };
  };
  return visit(root);
}

const TRACKING_PARAMS = new Set([
  'fbclid',
  'gclid',
  'dclid',
  'gbraid',
  'wbraid',
  'msclkid',
  'mc_cid',
  'mc_eid',
  'igshid',
  'twclid',
  'yclid',
  '_ga',
  '_gl',
  'mkt_tok',
  'rb_clickid',
  's_cid',
]);

/**
 * Removes common tracking parts (utm_* and ad click ids) from a link. Links
 * that have nothing to remove are returned unchanged.
 */
export function stripTrackingParams(url: string): string {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return url;
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return url;
  const remove: string[] = [];
  for (const key of parsed.searchParams.keys()) {
    const lower = key.toLowerCase();
    if (lower.startsWith('utm_') || TRACKING_PARAMS.has(lower)) remove.push(key);
  }
  if (remove.length === 0) return url;
  for (const key of remove) parsed.searchParams.delete(key);
  return parsed.toString();
}

/** Cleans tracking parts from the listed bookmarks. */
export function cleanTrackingUrls(
  root: FolderNode,
  ids: Iterable<string>,
): { root: FolderNode; changed: number } {
  const lookup = buildIndex(root).byId;
  let next = root;
  let changed = 0;
  for (const id of new Set(ids)) {
    const node = lookup.get(id);
    if (!node || node.type !== 'bookmark') continue;
    const clean = stripTrackingParams(node.url);
    if (clean === node.url) continue;
    next = updateNode(next, id, { url: clean });
    changed += 1;
  }
  return { root: next, changed };
}

export interface UrlSuggestions {
  /** Tags used most often on bookmarks with the same domain. */
  tags: string[];
  /** Folder that holds most bookmarks with the same domain. */
  folderId: string | null;
  folderLabel: string | null;
}

/** Suggests tags and a folder for a URL, based on bookmarks with the same domain. */
export function suggestForUrl(index: TreeIndex, url: string): UrlSuggestions {
  const host = hostnameForUrl(url);
  if (!host || host === 'link') return { tags: [], folderId: null, folderLabel: null };
  const tagCounts = new Map<string, number>();
  const folderCounts = new Map<string, number>();
  for (const bookmark of index.allBookmarks) {
    if (hostnameForUrl(bookmark.url) !== host) continue;
    for (const tag of bookmark.tags ?? []) tagCounts.set(tag, (tagCounts.get(tag) ?? 0) + 1);
    const parentId = index.parent.get(bookmark.id) ?? ROOT_ID;
    const parent = index.byId.get(parentId);
    if (parent && parent.type === 'folder' && parent.id !== ROOT_ID && !parent.smartQuery) {
      folderCounts.set(parentId, (folderCounts.get(parentId) ?? 0) + 1);
    }
  }
  const tags = [...tagCounts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 4)
    .map(([tag]) => tag);
  let folderId: string | null = null;
  let best = 0;
  for (const [id, count] of folderCounts) {
    if (count > best) {
      best = count;
      folderId = id;
    }
  }
  return { tags, folderId, folderLabel: folderId ? pathLabel(index, folderId) : null };
}

export const DATE_FORMAT = new Intl.DateTimeFormat('en-US', {
  month: 'short',
  day: 'numeric',
  year: 'numeric',
});

export const FULL_DATE_FORMAT = new Intl.DateTimeFormat('en-US', {
  month: 'long',
  day: 'numeric',
  year: 'numeric',
});

export function formatSavedDate(seconds: number | null): string {
  if (seconds === null) return 'No date';
  const date = new Date(seconds * 1000);
  if (Number.isNaN(date.getTime())) return 'No date';
  return DATE_FORMAT.format(date);
}

export function formatFullDate(seconds: number | null): string {
  if (seconds === null) return 'No saved date';
  const date = new Date(seconds * 1000);
  if (Number.isNaN(date.getTime())) return 'No saved date';
  return `Saved ${FULL_DATE_FORMAT.format(date)}`;
}

/** Returns a URL with a scheme, or null when the input cannot be a URL. */
export function normalizeUrlInput(input: string): string | null {
  const trimmed = input.trim();
  if (!trimmed || /\s/.test(trimmed)) return null;
  const candidate = /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    const parsed = new URL(candidate);
    if (!parsed.protocol || candidate.startsWith(':')) return null;
    return candidate;
  } catch {
    return null;
  }
}

export function hostnameForUrl(url: string): string {
  try {
    const parsed = new URL(url);
    return parsed.hostname.replace(/^www\./i, '') || parsed.protocol.replace(':', '');
  } catch {
    return 'link';
  }
}

/** Builds the export wrapper for one folder, or the full tree for root. */
export function exportContainerFor(root: FolderNode, folderId: string): FolderNode {
  if (folderId === ROOT_ID) return root;
  const entry = (function find(folder: FolderNode): FolderNode | null {
    for (const child of folder.children) {
      if (child.type !== 'folder') continue;
      if (child.id === folderId) return child;
      const nested = find(child);
      if (nested) return nested;
    }
    return null;
  })(root);
  if (!entry) return root;
  return {
    id: ROOT_ID,
    type: 'folder',
    title: 'All bookmarks',
    addDate: null,
    lastModified: null,
    children: [entry],
  };
}

export function slugify(value: string): string {
  const slug = value
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return slug || 'bookmarks';
}

export function localDateStamp(date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}
