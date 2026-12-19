import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { createRoot, type BookmarkItem, type FolderNode } from '../types';
import {
  countTopLevel,
  parseBookmarksHtml,
  parseCsvBookmarks,
  serializeBookmarks,
  serializeBookmarksCsv,
} from './netscape';
import { buildIndex, exportContainerFor, pathLabel, updateNode } from './tree';

const FIXTURE_PATH = fileURLToPath(
  new URL('../../tests/fixtures/favorites_12_15_26.html', import.meta.url),
);

interface TreeNodeSnapshot {
  type: 'bookmark' | 'folder';
  title: string;
  addDate: number | null;
  url?: string;
  lastModified?: number | null;
  toolbar?: boolean;
  children?: TreeNodeSnapshot[];
}

/** Structure-only snapshot, so ids (which are regenerated) are ignored. */
function snapshot(item: BookmarkItem): TreeNodeSnapshot {
  if (item.type === 'bookmark') {
    return { type: 'bookmark', title: item.title, url: item.url, addDate: item.addDate };
  }
  return {
    type: 'folder',
    title: item.title,
    addDate: item.addDate,
    lastModified: item.lastModified,
    toolbar: Boolean(item.personalToolbarFolder),
    children: item.children.map(snapshot),
  };
}

function rootSnapshot(root: FolderNode): TreeNodeSnapshot[] {
  return root.children.map(snapshot);
}

describe('parseBookmarksHtml', () => {
  const html = readFileSync(FIXTURE_PATH, 'utf8');

  it('parses the large Edge-style export: 1,443 bookmarks and 70 folders', () => {
    const root = parseBookmarksHtml(html);
    const stats = countTopLevel(root);
    expect(stats.bookmarks).toBe(1443);
    expect(stats.folders).toBe(70);

    const index = buildIndex(root);
    expect(index.allBookmarks).toHaveLength(1443);
    expect(index.folders).toHaveLength(71); // 70 imported folders + synthetic root
  });

  it('keeps the folder hierarchy, bookmark fields and saved dates', () => {
    const root = parseBookmarksHtml(html);
    expect(root.children.map((child) => child.title)).toEqual(['Favorites bar', 'Other favorites']);

    const favorites = root.children[0];
    expect(favorites.type).toBe('folder');
    if (favorites.type !== 'folder') return;
    expect(favorites.personalToolbarFolder).toBe(true);
    expect(favorites.addDate).toBe(1792581275);
    expect(favorites.lastModified).toBe(1792667675);

    const owne = favorites.children.find((child) => child.title === 'Owne');
    expect(owne?.type).toBe('folder');
    if (!owne || owne.type !== 'folder') return;
    expect(
      owne.children.filter((child) => child.type === 'folder').map((child) => child.title),
    ).toEqual(['Guides', 'References', 'Inspiration', 'Archive']);

    const guides = owne.children.find(
      (child) => child.type === 'folder' && child.title === 'Guides',
    );
    if (!guides || guides.type !== 'folder') return;
    expect(
      guides.children
        .filter((child) => child.type === 'folder')
        .map((child) => child.title),
    ).toEqual(Array.from({ length: 8 }, (_, i) => `Project ${String(i + 1).padStart(2, '0')}`));

    const index = buildIndex(root);
    const home = index.allBookmarks.find((bookmark) => bookmark.title === 'Owner | Home');
    expect(home).toMatchObject({
      url: 'https://owner9953.pages.dev/',
      addDate: 1718756794,
    });
    const encoded = index.allBookmarks.find((bookmark) => bookmark.title === 'Research & Notes');
    expect(encoded?.url).toBe('https://example.org/search?topic=design&sort=recent');
    expect(index.allBookmarks.some((b) => b.title === "Itsme64's Minecraft Texture Pack Updater")).toBe(
      true,
    );
  });

  it('marks identical URLs as duplicates', () => {
    const root = parseBookmarksHtml(html);
    const index = buildIndex(root);
    expect(index.duplicateGroups.length).toBeGreaterThan(0);
    expect(index.duplicateExtras).toBe(18);
    for (const group of index.duplicateGroups) {
      expect(group.items.length).toBeGreaterThanOrEqual(2);
      expect(new Set(group.items.map((item) => item.url)).size).toBe(1);
    }
  });

  it('ignores embedded base64 icons', () => {
    const root = parseBookmarksHtml(html);
    const text = JSON.stringify(root);
    expect(text).not.toContain('base64');
    expect(text).not.toContain('ICON');
    expect(text.length).toBeLessThan(600_000);
  });
});

describe('serializeBookmarks', () => {
  const html = readFileSync(FIXTURE_PATH, 'utf8');

  it('round-trips the full export without losing structure or dates', () => {
    const original = parseBookmarksHtml(html);
    const exported = serializeBookmarks(original);

    expect(exported).toContain('<!DOCTYPE NETSCAPE-Bookmark-file-1>');
    expect(exported).toContain('<META HTTP-EQUIV="Content-Type" CONTENT="text/html; charset=UTF-8">');
    expect(exported).not.toContain('ICON=');
    expect(exported).not.toContain('base64');

    const reparsed = parseBookmarksHtml(exported);
    expect(countTopLevel(reparsed)).toEqual({ bookmarks: 1443, folders: 70 });
    expect(rootSnapshot(reparsed)).toEqual(rootSnapshot(original));
    expect(buildIndex(reparsed).duplicateExtras).toBe(buildIndex(original).duplicateExtras);
  });

  it('round-trips markup-heavy titles, URLs, empty folders and missing dates', () => {
    const tricky = `<!DOCTYPE NETSCAPE-Bookmark-file-1>
<TITLE>Bookmarks</TITLE><H1>Bookmarks</H1>
<DL><p>
  <DT><H3 ADD_DATE="10" LAST_MODIFIED="20" PERSONAL_TOOLBAR_FOLDER="true">Favorites &amp; more</H3>
  <DL><p>
    <DT><A HREF="https://example.com/?a=1&amp;b=2" ADD_DATE="30">Cats &lt;3 &amp; &quot;dogs&quot; &#39;too&#39;</A>
    <DT><A HREF='https://example.org/quiz?x=1&y=2'>Plain title</A>
    <DT><H3>Empty folder</H3>
    <DL><p>
    </DL><p>
    <DT><A HREF="javascript:(function(){alert('hi')})()">Bookmarklet</A>
  </DL><p>
</DL><p>`;

    const original = parseBookmarksHtml(tricky);
    expect(rootSnapshot(original)).toEqual([
      {
        type: 'folder',
        title: 'Favorites & more',
        addDate: 10,
        lastModified: 20,
        toolbar: true,
        children: [
          {
            type: 'bookmark',
            title: `Cats <3 & "dogs" 'too'`,
            url: 'https://example.com/?a=1&b=2',
            addDate: 30,
          },
          {
            type: 'bookmark',
            title: 'Plain title',
            url: 'https://example.org/quiz?x=1&y=2',
            addDate: null,
          },
          {
            type: 'folder',
            title: 'Empty folder',
            addDate: null,
            lastModified: null,
            toolbar: false,
            children: [],
          },
          {
            type: 'bookmark',
            title: 'Bookmarklet',
            url: "javascript:(function(){alert('hi')})()",
            addDate: null,
          },
        ],
      },
    ]);

    const exported = serializeBookmarks(original);
    const reparsed = parseBookmarksHtml(exported);
    expect(rootSnapshot(reparsed)).toEqual(rootSnapshot(original));
    expect(exported).toContain('<DT><H3>Empty folder</H3>');
  });

  it('handles folders that are not followed by a DL and stray closing tags', () => {
    const odd = `<DL><p>
      <DT><H3>Lonely folder</H3>
      <DT><A HREF="https://one.example/">One</A>
      </DL><p></DL><p></DL><p>
      <DT><H3>Second top folder</H3><DL><p>
        <DT><A HREF="https://two.example/">Two</A>
      </DL><p>`;
    const original = parseBookmarksHtml(odd);
    expect(rootSnapshot(original)).toEqual([
      {
        type: 'folder',
        title: 'Lonely folder',
        addDate: null,
        lastModified: null,
        toolbar: false,
        children: [],
      },
      { type: 'bookmark', title: 'One', url: 'https://one.example/', addDate: null },
      {
        type: 'folder',
        title: 'Second top folder',
        addDate: null,
        lastModified: null,
        toolbar: false,
        children: [
          { type: 'bookmark', title: 'Two', url: 'https://two.example/', addDate: null },
        ],
      },
    ]);
    expect(rootSnapshot(parseBookmarksHtml(serializeBookmarks(original)))).toEqual(
      rootSnapshot(original),
    );
  });

  it('exports one folder and re-imports it as the same subtree', () => {
    const original = parseBookmarksHtml(html);
    const index = buildIndex(original);
    const owne = index.folders.find(({ folder }) => folder.title === 'Owne')?.folder;
    expect(owne).toBeDefined();
    if (!owne) return;

    const container = exportContainerFor(original, owne.id);
    const exported = serializeBookmarks(container);
    const reparsed = parseBookmarksHtml(exported);

    expect(reparsed.children).toHaveLength(1);
    expect(countTopLevel(reparsed)).toEqual(countTopLevel({ ...original, children: [owne] }));
    expect(rootSnapshot(reparsed)).toEqual([
      snapshot(owne),
    ]);
  });

  it('writes a well-formed empty export and rejects files with nothing to import', () => {
    const empty = serializeBookmarks(createRoot());
    expect(empty).toContain('<DL><p>\r\n</DL><p>');
    // A file with no folders or bookmarks is rejected instead of imported.
    expect(() => parseBookmarksHtml('<html><body>not a bookmark file</body></html>')).toThrow();
    expect(() => parseBookmarksHtml(empty)).toThrow();
  });
});

describe('tags and notes in HTML', () => {
  const html = `<!DOCTYPE NETSCAPE-Bookmark-file-1>
<DL><p>
  <DT><H3>Work</H3><DL><p>
    <DT><A HREF="https://example.com/a" ADD_DATE="100" TAGS="Design, work,design">Example &amp; Co</A>
    <DD>First line &amp; &lt;b&gt;bold&lt;/b&gt; note
    <DT><A HREF="https://example.com/b" ADD_DATE="200">Plain</A>
  </DL><p>
</DL><p>`;

  it('reads TAGS attributes (lowercase, no repeats) and DD notes', () => {
    const root = parseBookmarksHtml(html);
    const folder = root.children[0];
    expect(folder.type).toBe('folder');
    if (folder.type !== 'folder') return;
    const [first, second] = folder.children;
    expect(first.type).toBe('bookmark');
    expect(second.type).toBe('bookmark');
    if (first.type !== 'bookmark' || second.type !== 'bookmark') return;

    expect(first.tags).toEqual(['design', 'work']);
    expect(first.note).toBe('First line & <b>bold</b> note');
    expect(first.addDate).toBe(100);
    // A bookmark without TAGS or a DD keeps no empty fields.
    expect(second.tags).toBeUndefined();
    expect(second.note).toBeUndefined();
    expect('tags' in second).toBe(false);
    expect('note' in second).toBe(false);
  });

  it('writes tags and notes so a re-import gives the same values back', () => {
    const original = parseBookmarksHtml(html);
    const exported = serializeBookmarks(original);

    expect(exported).toContain('<DT><A HREF="https://example.com/a" ADD_DATE="100" TAGS="design,work">');
    expect(exported).toContain('<DD>First line &amp; &lt;b&gt;bold&lt;/b&gt; note');
    expect(exported).toContain('<DT><A HREF="https://example.com/b" ADD_DATE="200">Plain</A>\r\n');

    const reparsed = parseBookmarksHtml(exported);
    const folder = reparsed.children[0];
    if (folder.type !== 'folder') throw new Error('expected a folder');
    const [first, second] = folder.children;
    if (first.type !== 'bookmark' || second.type !== 'bookmark') throw new Error('expected bookmarks');
    expect(first.tags).toEqual(['design', 'work']);
    expect(first.note).toBe('First line & <b>bold</b> note');
    expect(second.tags).toBeUndefined();
    expect(second.note).toBeUndefined();
  });

  it('keeps tags and notes added to imported bookmarks through export and import', () => {
    const original = parseBookmarksHtml(html);
    const index = buildIndex(original);
    const plain = index.allBookmarks.find((b) => b.title === 'Plain')!;
    const withNote = updateNode(original, plain.id, {
      tags: ['personal', 'read-later'],
      note: 'Quotes "single" & \'double\', <angle> brackets and café ☕',
    });
    expect(withNote).not.toBe(original);

    const reparsed = parseBookmarksHtml(serializeBookmarks(withNote));
    const byTitle = new Map(buildIndex(reparsed).allBookmarks.map((b) => [b.title, b]));
    expect(byTitle.get('Plain')?.tags).toEqual(['personal', 'read-later']);
    expect(byTitle.get('Plain')?.note).toBe('Quotes "single" & \'double\', <angle> brackets and café ☕');
    expect(byTitle.get('Example & Co')?.tags).toEqual(['design', 'work']);
    expect(byTitle.get('Example & Co')?.note).toBe('First line & <b>bold</b> note');
  });

  it('ignores a DD that does not follow a bookmark', () => {
    const root = parseBookmarksHtml(`<DL><p>
      <DT><H3>Work</H3>
      <DD>Folder description
      <DL><p>
        <DT><A HREF="https://example.com/">One</A>
        <DD>   
        <DT><A HREF="https://example.org/">Two</A>
        <DD>Real note
      </DL><p>
    </DL><p>`);
    const folder = root.children[0];
    if (folder.type !== 'folder') throw new Error('expected a folder');
    expect(folder.children.map((c) => (c.type === 'bookmark' ? c.note : 'folder'))).toEqual([
      undefined,
      'Real note',
    ]);
  });
});

describe('parseCsvBookmarks', () => {
  const csv = [
    'Title,URL,Folder,Tags,Note,Date',
    '"Owner | Home","https://owner9953.pages.dev/","Favorites bar / Owne","home; personal","My ""home"" page, keep it","2024-06-19T00:00:00.000Z"',
    '"Research, notes","https://example.org/search?topic=design&sort=recent","Favorites bar / Owne / Guides","research","Line one",""',
    '"No folder","https://plain.example/","","","","2020-01-01T00:00:00Z"',
  ].join('\r\n');

  it('imports rows with folders, tags, notes and dates', () => {
    const root = parseCsvBookmarks(csv);
    expect(countTopLevel(root)).toEqual({ bookmarks: 3, folders: 3 });
    expect(root.children.map((c) => c.title)).toEqual(['Favorites bar', 'No folder']);

    const index = buildIndex(root);
    const byTitle = new Map(index.allBookmarks.map((b) => [b.title, b]));

    expect(byTitle.get('Owner | Home')).toMatchObject({
      url: 'https://owner9953.pages.dev/',
      addDate: 1718755200,
      tags: ['home', 'personal'],
      note: 'My "home" page, keep it',
    });
    expect(byTitle.get('Research, notes')).toMatchObject({
      url: 'https://example.org/search?topic=design&sort=recent',
      addDate: null,
      tags: ['research'],
      note: 'Line one',
    });
    expect(byTitle.get('No folder')).toMatchObject({
      url: 'https://plain.example/',
      addDate: 1577836800,
    });
    expect(byTitle.get('No folder')?.tags).toBeUndefined();
    expect(byTitle.get('No folder')?.note).toBeUndefined();

    // Shared folder paths reuse the same folders instead of making copies.
    const favorites = root.children[0];
    if (favorites.type !== 'folder') throw new Error('expected a folder');
    const owne = favorites.children[0];
    if (owne.type !== 'folder') throw new Error('expected a folder');
    expect(owne.title).toBe('Owne');
    expect(owne.children.filter((c) => c.type === 'folder').map((c) => c.title)).toEqual(['Guides']);
    expect(owne.children.filter((c) => c.type === 'bookmark').map((c) => c.title)).toEqual([
      'Owner | Home',
    ]);
  });

  it('accepts rows without a header and falls back to the URL as the title', () => {
    const root = parseCsvBookmarks(
      ['"","https://one.example/a,b",""', 'Skip me,,', 'Two,"https://two.example/"'].join('\n'),
    );
    expect(countTopLevel(root)).toEqual({ bookmarks: 2, folders: 0 });
    expect(buildIndex(root).allBookmarks.map((b) => ({ title: b.title, url: b.url }))).toEqual([
      { title: 'https://one.example/a,b', url: 'https://one.example/a,b' },
      { title: 'Two', url: 'https://two.example/' },
    ]);
  });

  it('ignores bad dates and keeps an empty CSV as an error', () => {
    const root = parseCsvBookmarks('Title,URL,Folder,Tags,Note,Date\n"One","https://one.example/","","","","not a date"');
    expect(buildIndex(root).allBookmarks[0].addDate).toBeNull();
    expect(() => parseCsvBookmarks('')).toThrow('No bookmarks found in CSV');
    expect(() => parseCsvBookmarks('Title,URL,Folder,Tags,Note,Date\n')).toThrow(
      'No bookmarks found in CSV',
    );
    expect(() => parseCsvBookmarks('only one column\nsecond line\n')).toThrow(
      'No bookmarks found in CSV',
    );
  });

  it('imports notes with quoted line breaks and a leading byte-order mark', () => {
    const text =
      '\uFEFF' +
      [
        'Title,URL,Folder,Tags,Note,Date',
        '"Long note","https://note.example/","Reading / Week 1","a;b","Line one\n\nLine two, with ""quotes""","2024-01-02T03:04:05.000Z"',
        '"After","https://after.example/","Reading","","",""',
      ].join('\r\n');
    const root = parseCsvBookmarks(text);
    const index = buildIndex(root);
    const note = index.allBookmarks.find((b) => b.title === 'Long note')!;
    expect(note.note).toBe('Line one\n\nLine two, with "quotes"');
    expect(note.tags).toEqual(['a', 'b']);
    expect(note.addDate).toBe(1704164645);
    expect(index.allBookmarks).toHaveLength(2);
    expect(index.allBookmarks.find((b) => b.title === 'After')?.addDate).toBeNull();
  });
});

describe('CSV export and import round trip', () => {
  it('gives back the same titles, folders, tags, notes and dates', () => {
    const original = parseBookmarksHtml(`<DL><p>
      <DT><H3>Work</H3><DL><p>
        <DT><H3>Guides</H3><DL><p>
          <DT><A HREF="https://docs.example/react?a=1&amp;b=2" ADD_DATE="1718756794" TAGS="frontend, react">React, "guide"</A>
          <DD>First line
          <DT><A HREF="https://docs.example/vite" ADD_DATE="1718756800">Vite guide</A>
        </DL><p>
      </DL><p>
      <DT><A HREF="https://root.example/" ADD_DATE="1718756900" TAGS="home">Root level</A>
    </DL><p>`);
    const index = buildIndex(original);
    const react = index.allBookmarks.find((b) => b.title.startsWith('React'))!;
    const doc = updateNode(original, react.id, {
      note: 'Line one\nLine two, with "quotes" and a comma',
    });

    const csv = serializeBookmarksCsv(doc);
    expect(csv.startsWith('Title,URL,Folder,Tags,Note,Date\r\n')).toBe(true);
    expect(csv).toContain('"Line one\nLine two, with ""quotes"" and a comma"');

    const back = parseCsvBookmarks(csv);
    const backIndex = buildIndex(back);
    const snapshot = (source: typeof index) =>
      source.allBookmarks
        .map((bookmark) => ({
          title: bookmark.title,
          url: bookmark.url,
          folder: pathLabel(source, source.parent.get(bookmark.id) ?? 'root'),
          tags: bookmark.tags ?? [],
          note: bookmark.note ?? '',
          addDate: bookmark.addDate,
        }))
        .sort((a, b) => a.title.localeCompare(b.title));

    expect(snapshot(backIndex)).toEqual(snapshot(buildIndex(doc)));
    expect(countTopLevel(back)).toEqual(countTopLevel(doc));
  });
});
