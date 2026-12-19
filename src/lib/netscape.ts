import {
  createRoot,
  newId,
  normalizeTags,
  type FolderNode,
  type BookmarkItem,
  type BookmarkNode,
  type IdFactory,
} from '../types';

/**
 * Splits CSV text into records. Quoted fields may hold commas, quotes (written
 * as two quotes) and line breaks, so notes with several lines stay whole.
 */
function parseCsvRecords(text: string): string[][] {
  const source = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  const records: string[][] = [];
  let record: string[] = [];
  let field = '';
  let inQuotes = false;
  for (let i = 0; i < source.length; i += 1) {
    const char = source[i];
    if (inQuotes) {
      if (char === '"') {
        if (source[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += char;
      }
    } else if (char === '"') {
      inQuotes = true;
    } else if (char === ',') {
      record.push(field);
      field = '';
    } else if (char === '\r' || char === '\n') {
      if (char === '\r' && source[i + 1] === '\n') i += 1;
      record.push(field);
      field = '';
      records.push(record);
      record = [];
    } else {
      field += char;
    }
  }
  if (field.length > 0 || record.length > 0) {
    record.push(field);
    records.push(record);
  }
  return records;
}

/** Parses a CSV export (Title,URL,Folder,Tags,Note,Date). */
export function parseCsvBookmarks(csv: string): FolderNode {
  const root = createRoot();
  const records = parseCsvRecords(csv);
  // Skip the header if present.
  let startIndex = 0;
  const first = (records[0] ?? []).join(',').toLowerCase();
  if (first.includes('title') && first.includes('url')) startIndex = 1;
  const getFolder = (path: string): FolderNode => {
    if (!path || path === 'All bookmarks') return root;
    const parts = path.split('/').map((p) => p.trim()).filter(Boolean);
    let current = root;
    for (const part of parts) {
      let child = current.children.find(
        (c) => c.type === 'folder' && c.title === part,
      ) as FolderNode | undefined;
      if (!child) {
        child = {
          id: newId('folder'),
          type: 'folder',
          title: part,
          addDate: null,
          lastModified: null,
          children: [],
        };
        current.children.push(child);
      }
      current = child;
    }
    return current;
  };
  let count = 0;
  for (let i = startIndex; i < records.length; i += 1) {
    const cols = records[i];
    if (cols.every((col) => !col.trim())) continue;
    const title = (cols[0] ?? '').trim();
    const url = (cols[1] ?? '').trim();
    if (!url) continue;
    const folderPath = (cols[2] ?? '').trim();
    const tags = (cols[3] ?? '').trim();
    const note = (cols[4] ?? '').trim();
    const dateStr = (cols[5] ?? '').trim();
    const folder = getFolder(folderPath);
    let addDate: number | null = null;
    if (dateStr) {
      const ts = Date.parse(dateStr);
      if (!Number.isNaN(ts)) addDate = Math.floor(ts / 1000);
    }
    const bookmark: BookmarkNode = {
      id: newId('bookmark'),
      type: 'bookmark',
      title: title || url,
      url,
      addDate,
      ...(tags ? { tags: tags.split(';').map((t) => t.trim()).filter(Boolean) } : {}),
      ...(note ? { note } : {}),
    };
    folder.children.push(bookmark);
    count += 1;
  }
  if (count === 0) throw new Error('No bookmarks found in CSV');
  return root;
}

/** Writes the CSV export. The columns match parseCsvBookmarks. */
export function serializeBookmarksCsv(container: FolderNode): string {
  const rows: string[] = ['Title,URL,Folder,Tags,Note,Date'];
  const quote = (value: string) => `"${value.replace(/"/g, '""')}"`;
  const visit = (folder: FolderNode, path: string) => {
    for (const child of folder.children) {
      if (child.type === 'folder') {
        visit(child, path ? `${path} / ${child.title}` : child.title);
      } else {
        const date =
          child.addDate !== null && Number.isFinite(child.addDate)
            ? new Date(child.addDate * 1000).toISOString()
            : '';
        rows.push(
          [
            quote(child.title),
            quote(child.url),
            quote(path || 'All bookmarks'),
            quote((child.tags ?? []).join(';')),
            quote(child.note ?? ''),
            quote(date),
          ].join(','),
        );
      }
    }
  };
  visit(container, '');
  return `${rows.join('\r\n')}\r\n`;
}

/**
 * Netscape bookmark files are an old, forgiving HTML dialect. This parser
 * reads the tags that carry bookmarks and folders, and ignores everything
 * else (icons, descriptions, comments, style).
 */

const NAMED_ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  ndash: '–',
  mdash: '—',
  hellip: '…',
  lsquo: '‘',
  rsquo: '’',
  ldquo: '“',
  rdquo: '”',
  laquo: '«',
  raquo: '»',
  copy: '©',
  reg: '®',
  trade: '™',
  middot: '·',
  bull: '•',
};

export function decodeEntities(value: string): string {
  return value.replace(/&(#x[0-9a-f]+|#\d+|[a-z][a-z0-9]+);/gi, (match, code: string) => {
    if (code[0] === '#') {
      const isHex = code[1] === 'x' || code[1] === 'X';
      const point = Number.parseInt(code.slice(isHex ? 2 : 1), isHex ? 16 : 10);
      if (!Number.isFinite(point) || point <= 0 || point > 0x10ffff) return match;
      try {
        return String.fromCodePoint(point);
      } catch {
        return match;
      }
    }
    const named = NAMED_ENTITIES[code.toLowerCase()];
    return named ?? match;
  });
}

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function parseAttributes(source: string): Map<string, string> {
  const attrs = new Map<string, string>();
  const attrRe = /([A-Za-z_:][\w:.-]*)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/g;
  let match: RegExpExecArray | null;
  while ((match = attrRe.exec(source)) !== null) {
    const name = match[1].toUpperCase();
    const raw = match[2] ?? match[3] ?? match[4] ?? '';
    attrs.set(name, decodeEntities(raw));
  }
  return attrs;
}

function toDate(value: string | undefined): number | null {
  if (value === undefined) return null;
  const trimmed = value.trim();
  if (!/^-?\d+$/.test(trimmed)) return null;
  const parsed = Number(trimmed);
  // Keep dates inside JavaScript's valid Date range (year 9999 or earlier).
  return Number.isSafeInteger(parsed) && parsed >= 0 && parsed <= 253402300799 ? parsed : null;
}

function isPersonalToolbarFolder(attrs: Map<string, string>, source: string): boolean {
  if (attrs.has('PERSONAL_TOOLBAR_FOLDER')) {
    const value = (attrs.get('PERSONAL_TOOLBAR_FOLDER') ?? '').trim().toLowerCase();
    return value === '' || value === 'true' || value === '1' || value === 'yes';
  }
  return /(?:^|\s)PERSONAL_TOOLBAR_FOLDER(?=\s|$)/i.test(source);
}

function cleanText(source: string): string {
  const withoutTags = source.replace(/<br\s*\/?>/gi, ' ').replace(/<[^>]*>/g, '');
  return decodeEntities(withoutTags).replace(/\s+/g, ' ').trim();
}

const TOKEN_RE =
  /<DL\b[^>]*>|<\/DL\s*>|<DT\b[^>]*>|<H3\b([^>]*)>([\s\S]*?)<\/H3\s*>|<A\b([^>]*)>([\s\S]*?)<\/A\s*>|<DD\b[^>]*>([\s\S]*?)(?=<)/gi;

export interface ParseOptions {
  /** Optional id factory. Useful for deterministic tests. */
  makeId?: IdFactory;
  rootTitle?: string;
}

export interface ParsedStats {
  bookmarks: number;
  folders: number;
}

export function countTopLevel(root: FolderNode): ParsedStats {
  let bookmarks = 0;
  let folders = 0;
  const visit = (item: BookmarkItem) => {
    if (item.type === 'bookmark') {
      bookmarks += 1;
      return;
    }
    folders += 1;
    item.children.forEach(visit);
  };
  root.children.forEach(visit);
  return { bookmarks, folders };
}

/**
 * Parses a Netscape bookmark file (Edge, Chrome, Brave, Firefox, Safari).
 * Returns a synthetic root folder whose children are the file's top-level
 * bookmarks and folders. The synthetic root is never written to exports.
 */
export function parseBookmarksHtml(html: string, options: ParseOptions = {}): FolderNode {
  if (typeof html !== 'string' || !html.trim()) {
    throw new Error('The file is empty. Choose a bookmarks HTML export.');
  }

  const makeId: IdFactory = options.makeId ?? newId;
  const root = createRoot();
  if (options.rootTitle) root.title = options.rootTitle;

  const stack: FolderNode[] = [root];
  let pendingFolder: FolderNode | null = null;
  const stats: ParsedStats = { bookmarks: 0, folders: 0 };

  // Comments may contain anything, including tag-like text. Remove them first.
  const source = html.replace(/<!--[\s\S]*?-->/g, '');
  TOKEN_RE.lastIndex = 0;

  let match: RegExpExecArray | null;
  while ((match = TOKEN_RE.exec(source)) !== null) {
    const token = match[0];
    const head = token.slice(0, 3).toUpperCase();

    if (head === '<DL') {
      if (pendingFolder) {
        stack.push(pendingFolder);
        pendingFolder = null;
      }
      // The outermost <DL> is just the file container; the stack stays at root.
      continue;
    }

    if (head === '</D') {
      if (stack.length > 1) stack.pop();
      pendingFolder = null;
      continue;
    }

    if (head === '<DT') {
      pendingFolder = null;
      continue;
    }

    if (head === '<H3') {
      pendingFolder = null;
      const attrSource = match[1] ?? '';
      const attrs = parseAttributes(attrSource);
      const folder: FolderNode = {
        id: makeId('folder'),
        type: 'folder',
        title: cleanText(match[2] ?? '') || 'Untitled folder',
        addDate: toDate(attrs.get('ADD_DATE')),
        lastModified: toDate(attrs.get('LAST_MODIFIED')),
        children: [],
      };
      if (isPersonalToolbarFolder(attrs, attrSource)) {
        folder.personalToolbarFolder = true;
      }
      stack[stack.length - 1].children.push(folder);
      stats.folders += 1;
      // The folder starts collecting children when its <DL> arrives next.
      pendingFolder = folder;
      continue;
    }

    if (/^<A\b/i.test(token)) {
      pendingFolder = null;
      const attrs = parseAttributes(match[3] ?? '');
      const url = (attrs.get('HREF') ?? '').trim();
      if (!url) continue;
      const title = cleanText(match[4] ?? '') || url;
      const tagsRaw = attrs.get('TAGS');
      const tags = tagsRaw ? normalizeTags(tagsRaw) : undefined;
      stack[stack.length - 1].children.push({
        id: makeId('bookmark'),
        type: 'bookmark',
        title,
        url,
        addDate: toDate(attrs.get('ADD_DATE')),
        ...(tags && tags.length > 0 ? { tags } : {}),
      });
      stats.bookmarks += 1;
      continue;
    }

    if (head === '<DD') {
      // A DD after a folder heading is that folder's description. Keep the
      // pending folder so its following <DL> still opens the folder.
      const note = cleanText(match[5] ?? '');
      const parent = stack[stack.length - 1];
      const last = parent.children[parent.children.length - 1];
      if (last && last.type === 'bookmark' && note) {
        (last as BookmarkNode).note = note;
      }
      continue;
    }
  }

  if (stats.bookmarks === 0 && stats.folders === 0) {
    throw new Error(
      'No bookmarks or folders were found. Choose a bookmarks HTML export from your browser.',
    );
  }

  return root;
}

function escapeAttribute(value: string): string {
  return escapeHtml(value.replace(/[\r\n\t]+/g, ' '));
}

function dateAttributes(node: { addDate: number | null; lastModified?: number | null }): string {
  let out = '';
  if (node.addDate !== null && Number.isFinite(node.addDate)) {
    out += ` ADD_DATE="${Math.trunc(node.addDate)}"`;
  }
  if (
    node.lastModified !== undefined &&
    node.lastModified !== null &&
    Number.isFinite(node.lastModified)
  ) {
    out += ` LAST_MODIFIED="${Math.trunc(node.lastModified)}"`;
  }
  return out;
}

/**
 * Writes a Netscape bookmark file. Pass the synthetic root to export
 * everything, or a wrapper root that contains one folder to export a subtree.
 * Icons are never written; this keeps the file small and clean.
 */
export function serializeBookmarks(container: FolderNode): string {
  const lines: string[] = [
    '<!DOCTYPE NETSCAPE-Bookmark-file-1>',
    '<!-- This is an automatically generated file.',
    '     It will be read and overwritten.',
    '     DO NOT EDIT! -->',
    '<META HTTP-EQUIV="Content-Type" CONTENT="text/html; charset=UTF-8">',
    '<TITLE>Bookmarks</TITLE>',
    '<H1>Bookmarks</H1>',
    '<DL><p>',
  ];

  const writeItem = (item: BookmarkItem, depth: number) => {
    const pad = '    '.repeat(depth);
    if (item.type === 'bookmark') {
      let attrs = dateAttributes(item);
      if (item.tags && item.tags.length > 0) {
        attrs += ` TAGS="${escapeAttribute(item.tags.join(','))}"`;
      }
      lines.push(
        `${pad}<DT><A HREF="${escapeAttribute(item.url)}"${attrs}>${escapeHtml(
          item.title.replace(/\s+/g, ' ').trim() || item.url,
        )}</A>`,
      );
      if (item.note) {
        lines.push(`${pad}<DD>${escapeHtml(item.note.replace(/\s+/g, ' ').trim())}`);
      }
      return;
    }

    const toolbar = item.personalToolbarFolder ? ' PERSONAL_TOOLBAR_FOLDER="true"' : '';
    lines.push(
      `${pad}<DT><H3${dateAttributes(item)}${toolbar}>${escapeHtml(
        item.title.replace(/\s+/g, ' ').trim() || 'Untitled folder',
      )}</H3>`,
    );
    lines.push(`${pad}<DL><p>`);
    for (const child of item.children) writeItem(child, depth + 1);
    lines.push(`${pad}</DL><p>`);
  };

  for (const child of container.children) writeItem(child, 1);
  lines.push('</DL><p>');
  return `${lines.join('\r\n')}\r\n`;
}

