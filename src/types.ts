export const ROOT_ID = 'root';

export interface BookmarkNode {
  id: string;
  type: 'bookmark';
  title: string;
  url: string;
  /** Seconds since the Unix epoch, as stored by browsers. */
  addDate: number | null;
  /** Free-text note shown under the bookmark. */
  note?: string;
  /** User tags, lowercase words without spaces. */
  tags?: string[];
}

export interface FolderNode {
  id: string;
  type: 'folder';
  title: string;
  addDate: number | null;
  lastModified: number | null;
  /** True for browser toolbar folders such as "Favorites bar". */
  personalToolbarFolder?: boolean;
  children: BookmarkItem[];
  /** Smart folder: shows bookmarks matching this saved search query. */
  smartQuery?: string;
  /** Sort chosen for this folder. Manual means the stored order is kept. */
  sortMode?: SortMode;
}

export type BookmarkItem = BookmarkNode | FolderNode;

export type IdFactory = (kind: 'bookmark' | 'folder') => string;

export type View =
  | { type: 'folder'; folderId: string }
  | { type: 'search' }
  | { type: 'duplicates' }
  | { type: 'tag'; tag: string }
  | { type: 'recent' }
  | { type: 'week' }
  | { type: 'health' };

export type SortMode =
  | 'manual'
  | 'title-asc'
  | 'title-desc'
  | 'date-newest'
  | 'date-oldest'
  | 'domain-asc';

export interface AppSettings {
  duplicateRules: ('url' | 'title' | 'domain')[];
  defaultSort: SortMode;
  confirmDelete: boolean;
  openLinksInNewTab: boolean;
}

export const DEFAULT_SETTINGS: AppSettings = {
  duplicateRules: ['url'],
  defaultSort: 'manual',
  confirmDelete: false,
  openLinksInNewTab: true,
};

let counter = 0;
const sessionTag = Math.random().toString(36).slice(2, 7);

/** Creates an id that is unique for this tab session. */
export function newId(kind: 'bookmark' | 'folder'): string {
  counter += 1;
  return `${kind === 'bookmark' ? 'b' : 'f'}_${sessionTag}${counter.toString(36)}`;
}

export function createRoot(): FolderNode {
  return {
    id: ROOT_ID,
    type: 'folder',
    title: 'All bookmarks',
    addDate: null,
    lastModified: null,
    children: [],
  };
}

export function isFolder(item: BookmarkItem): item is FolderNode {
  return item.type === 'folder';
}

export function getDirectBookmarks(folder: FolderNode): BookmarkNode[] {
  return folder.children.filter((child): child is BookmarkNode => child.type === 'bookmark');
}

export function normalizeTags(input: string): string[] {
  return input
    .split(/[\s,]+/)
    .map((tag) => tag.trim().toLowerCase().replace(/[^a-z0-9_-]/g, ''))
    .filter(Boolean)
    .filter((tag, index, list) => list.indexOf(tag) === index);
}