import { describe, expect, it } from 'vitest';
import type { BookmarkNode, FolderNode } from '../types';
import { parseBookmarksHtml } from './netscape';
import {
  addTagToBookmarks,
  bookmarksForQuery,
  buildIndex,
  canMoveIds,
  cleanTrackingUrls,
  deleteTag,
  duplicateKey,
  formatSavedDate,
  moveNodes,
  normalizeUrlInput,
  parseQuery,
  removeNodes,
  renameTag,
  reorderNodes,
  sortBookmarksWithMode,
  sortFolderWithMode,
  sortSubtree,
  stripTrackingParams,
  suggestForUrl,
  updateNode,
} from './tree';

function tree() {
  let id = 0;
  const makeId = (kind: 'bookmark' | 'folder') => `${kind}${++id}`;
  const root = parseBookmarksHtml(
    `<DL><p>
      <DT><H3>Work</H3><DL><p>
        <DT><H3>Zeta</H3><DL><p>
          <DT><A HREF="https://z.example/">Zebra</A>
          <DT><A HREF="https://a.example/">alpha</A>
        </DL><p>
        <DT><A HREF="https://m.example/">Middle</A>
      </DL><p>
      <DT><H3>Alpha</H3><DL><p>
        <DT><A HREF="https://dup.example/">Dup one</A>
        <DT><A HREF="https://dup.example/">Dup two</A>
      </DL><p>
    </DL><p>`,
    { makeId },
  );
  return root;
}

describe('tree edits', () => {
  it('renames and edits a URL without touching other nodes', () => {
    const root = tree();
    const index = buildIndex(root);
    const alpha = index.allBookmarks.find((b) => b.title === 'alpha')!;
    const next = updateNode(root, alpha.id, { title: 'Alpha, renamed', url: 'https://new.example/' });
    const nextIndex = buildIndex(next);
    expect(nextIndex.byId.get(alpha.id)).toMatchObject({
      title: 'Alpha, renamed',
      url: 'https://new.example/',
      addDate: null,
    });
    expect(nextIndex.allBookmarks).toHaveLength(5);
    expect(buildIndex(root).byId.get(alpha.id)).toMatchObject({ title: 'alpha' });
  });

  it('deletes a folder subtree and can restore it by keeping the old snapshot', () => {
    const root = tree();
    const work = root.children.find((c) => c.title === 'Work')!;
    const next = removeNodes(root, [work.id]);
    expect(buildIndex(next).allBookmarks.map((b) => b.title)).toEqual(['Dup one', 'Dup two']);
    expect(buildIndex(root).allBookmarks).toHaveLength(5);
  });

  it('moves bookmarks and folders, and refuses invalid moves', () => {
    const root = tree();
    const index = buildIndex(root);
    const work = index.folders.find((f) => f.folder.title === 'Work')!.folder;
    const zeta = index.folders.find((f) => f.folder.title === 'Zeta')!.folder;
    const alpha = index.folders.find((f) => f.folder.title === 'Alpha')!.folder;
    const zebra = index.allBookmarks.find((b) => b.title === 'Zebra')!;

    expect(canMoveIds(index, [work.id], zeta.id)).toBe(false); // into its own child
    expect(canMoveIds(index, [work.id], work.id)).toBe(false);
    expect(moveNodes(root, index, [work.id], zeta.id)).toBe(root);

    const moved = moveNodes(root, index, [zebra.id, alpha.id], zeta.id);
    const movedIndex = buildIndex(moved);
    expect(movedIndex.parent.get(zebra.id)).toBe(zeta.id);
    expect(movedIndex.parent.get(alpha.id)).toBe(zeta.id);
    expect(movedIndex.allBookmarks).toHaveLength(5);
    expect(moved).not.toBe(root);
  });

  it('moves multiple bookmarks to the root and preserves order', () => {
    const root = tree();
    const index = buildIndex(root);
    const ids = index.allBookmarks
      .filter((b) => ['Middle', 'Zebra'].includes(b.title))
      .map((b) => b.id);
    const moved = moveNodes(root, index, ids, root.id);
    expect(moved.children.slice(-2).map((c) => c.title)).toEqual(['Zebra', 'Middle']);
  });

  it('sorts only the chosen folder, folders first and then bookmarks A–Z', () => {
    const root = tree();
    const index = buildIndex(root);
    const work = index.folders.find((f) => f.folder.title === 'Work')!.folder;
    const zeta = index.folders.find((f) => f.folder.title === 'Zeta')!.folder;

    // Sorting Work puts its subfolder before its bookmark, but does not touch Zeta.
    const workSorted = sortFolderWithMode(root, work.id, 'title-asc');
    const sortedWork = buildIndex(workSorted).byId.get(work.id) as FolderNode;
    expect(sortedWork.children.map((c) => c.title)).toEqual(['Zeta', 'Middle']);
    expect((sortedWork.children[0] as FolderNode).children.map((c) => c.title)).toEqual([
      'Zebra',
      'alpha',
    ]);

    // Sorting Zeta itself orders its bookmarks A–Z, ignoring letter case.
    const zetaSorted = sortFolderWithMode(root, zeta.id, 'title-asc');
    const sortedZeta = buildIndex(zetaSorted).byId.get(zeta.id) as FolderNode;
    expect(sortedZeta.children.map((c) => c.title)).toEqual(['alpha', 'Zebra']);
    // Siblings of the sorted folder keep their order.
    expect(zetaSorted.children.map((c) => c.title)).toEqual(['Work', 'Alpha']);
  });

  it('finds duplicate groups by identical URL', () => {
    const root = tree();
    const index = buildIndex(root);
    expect(index.duplicateGroups).toHaveLength(1);
    expect(index.duplicateGroups[0].items.map((b) => b.title)).toEqual(['Dup one', 'Dup two']);
    expect(index.duplicateExtras).toBe(1);
  });
});

function duplicateTree() {
  let id = 0;
  const makeId = (kind: 'bookmark' | 'folder') => `${kind}${++id}`;
  return parseBookmarksHtml(
    `<DL><p>
      <DT><H3>Reading</H3><DL><p>
        <DT><A HREF="https://a.example/one">Read later</A>
        <DT><A HREF="https://a.example/two">  read later  </A>
        <DT><A HREF="https://b.example/three">Read later</A>
        <DT><A HREF="https://www.b.example/four">B four</A>
        <DT><A HREF="https://www.b.example/five">B five</A>
      </DL><p>
      <DT><H3>Tools</H3><DL><p>
        <DT><A HREF="https://a.example/one">Read later copy</A>
        <DT><A HREF="javascript:alert(1)">Bookmarklet one</A>
        <DT><A HREF="javascript:alert(2)">Bookmarklet two</A>
      </DL><p>
    </DL><p>`,
    { makeId },
  );
}

function titlesOfDuplicates(root: FolderNode, rules: Parameters<typeof buildIndex>[1]) {
  return buildIndex(root, rules).duplicateGroups.map((group) =>
    group.items.map((item) => item.title.trim()).sort(),
  );
}

describe('duplicate rules', () => {
  it('uses only identical URLs by default', () => {
    const root = duplicateTree();
    const index = buildIndex(root);
    expect(index.duplicateGroups).toHaveLength(1);
    expect(index.duplicateGroups[0].items.map((b) => b.title)).toEqual([
      'Read later',
      'Read later copy',
    ]);
    expect(index.duplicateExtras).toBe(1);
  });

  it('groups by title, ignoring case and extra spaces', () => {
    const root = duplicateTree();
    expect(titlesOfDuplicates(root, ['title'])).toEqual([['Read later', 'Read later', 'read later']]);
    const index = buildIndex(root, ['title']);
    expect(index.duplicateExtras).toBe(2);
    expect(index.duplicateCount.size).toBe(3);
  });

  it('groups by domain across subdomains and ignores www', () => {
    const root = duplicateTree();
    expect(titlesOfDuplicates(root, ['domain'])).toEqual([
      ['Read later', 'Read later copy', 'read later'],
      ['B five', 'B four', 'Read later'],
    ]);
    // Bookmarklets have no host, so they compare by full URL and stay apart.
    const index = buildIndex(root, ['domain']);
    expect(index.duplicateGroups).toHaveLength(2);
    expect(index.duplicateExtras).toBe(4);

    const book = buildIndex(root).allBookmarks.find((b) => b.title === 'B four')!;
    expect(duplicateKey(book, ['domain'])).toBe('b.example');
    expect(duplicateKey(book, ['url'])).toBe('https://www.b.example/four');
  });

  it('requires all chosen rules to match', () => {
    const root = duplicateTree();
    // Same URL but a different title is not a duplicate when both rules apply.
    expect(titlesOfDuplicates(root, ['url', 'title'])).toEqual([]);
    // Same title on two different domains does not group under title + domain.
    expect(titlesOfDuplicates(root, ['title', 'domain'])).toEqual([
      ['Read later', 'read later'],
    ]);
    // Same URL must also sit on the same domain (it does), so all three match.
    expect(titlesOfDuplicates(root, ['url', 'domain'])).toEqual([
      ['Read later', 'Read later copy'],
    ]);
  });
});

function queryTree() {
  let id = 0;
  const makeId = (kind: 'bookmark' | 'folder') => `${kind}${++id}`;
  return parseBookmarksHtml(
    `<DL><p>
      <DT><H3>Work</H3><DL><p>
        <DT><H3>Guides</H3><DL><p>
          <DT><A HREF="https://docs.example/react">React Guide</A>
          <DT><A HREF="https://docs.example/vite">Vite Guide</A>
        </DL><p>
        <DT><A HREF="https://news.example/">Daily News</A>
      </DL><p>
      <DT><H3>Home</H3><DL><p>
        <DT><A HREF="https://react.dev/">React Home</A>
        <DT><A HREF="https://recipe.example/guides/cake">Chocolate cake</A>
      </DL><p>
    </DL><p>`,
    { makeId },
  );
}

describe('smart folder queries', () => {
  const root = queryTree();
  const index = buildIndex(root);
  const titles = (query: string) => bookmarksForQuery(index, query).map((b) => b.title);

  it('matches every word against title, URL and folder path, ignoring case', () => {
    expect(titles('react')).toEqual(['React Guide', 'React Home']);
    expect(titles('REACT')).toEqual(['React Guide', 'React Home']);
    expect(titles('react guide')).toEqual(['React Guide']);
    expect(titles('  react   home ')).toEqual(['React Home']);
    expect(titles('docs.example vite')).toEqual(['Vite Guide']);
    expect(titles('guide')).toEqual(['React Guide', 'Vite Guide', 'Chocolate cake']);
    expect(titles('work')).toEqual(['React Guide', 'Vite Guide', 'Daily News']);
    expect(titles('work guides')).toEqual(['React Guide', 'Vite Guide']);
  });

  it('returns nothing for an empty query or words that do not all match', () => {
    expect(titles('')).toEqual([]);
    expect(titles('   ')).toEqual([]);
    expect(titles('react cake')).toEqual([]);
    expect(titles('missing')).toEqual([]);
    expect(titles('work home')).toEqual([]);
  });

  it('drives a smart folder from its saved query without changing the tree', () => {
    const work = index.folders.find(({ folder }) => folder.title === 'Work')!.folder;
    const smart: FolderNode = {
      id: 'smart1',
      type: 'folder',
      title: 'Search: react',
      addDate: null,
      lastModified: null,
      children: [],
      smartQuery: 'react',
    };
    const next = { ...root, children: [...root.children, smart] };
    const nextIndex = buildIndex(next);

    expect((nextIndex.byId.get('smart1') as FolderNode).smartQuery).toBe('react');
    expect((nextIndex.byId.get('smart1') as FolderNode).children).toEqual([]);
    expect(
      bookmarksForQuery(nextIndex, (nextIndex.byId.get('smart1') as FolderNode).smartQuery!).map(
        (b) => b.title,
      ),
    ).toEqual(['React Guide', 'React Home']);
    // The query is saved on the folder, and bookmarks keep their own folders.
    const news = index.allBookmarks.find((b) => b.title === 'Daily News')!;
    expect(nextIndex.parent.get(news.id)).toBe(work.id);
    expect(nextIndex.allBookmarks).toHaveLength(index.allBookmarks.length);

    // The query can also be set and changed with updateNode.
    const edited = updateNode(next, smart.id, { smartQuery: 'vite' });
    const editedIndex = buildIndex(edited);
    const saved = editedIndex.byId.get(smart.id) as FolderNode;
    expect(saved.smartQuery).toBe('vite');
    expect(bookmarksForQuery(editedIndex, saved.smartQuery!).map((b) => b.title)).toEqual([
      'Vite Guide',
    ]);
  });
});

function sortTree() {
  let id = 0;
  const makeId = (kind: 'bookmark' | 'folder') => `${kind}${++id}`;
  return parseBookmarksHtml(
    `<DL><p>
      <DT><H3>Folder B</H3><DL><p>
        <DT><A HREF="https://m.example/">Middle</A>
      </DL><p>
      <DT><H3>Folder A</H3><DL><p>
        <DT><H3>Sub</H3><DL><p>
        </DL><p>
        <DT><A HREF="https://zeta.example/2" ADD_DATE="20">Project 2</A>
        <DT><A HREF="https://www.alpha.example/10" ADD_DATE="10">Project 10</A>
        <DT><A HREF="https://beta.example/1">apple</A>
        <DT><A HREF="https://alpha.example/2" ADD_DATE="30">Zebra</A>
      </DL><p>
    </DL><p>`,
    { makeId },
  );
}

describe('sort modes', () => {
  const root = sortTree();
  const index = buildIndex(root);
  const folderA = index.folders.find(({ folder }) => folder.title === 'Folder A')!.folder;
  const folderB = index.folders.find(({ folder }) => folder.title === 'Folder B')!.folder;
  const sortedTitles = (mode: Parameters<typeof sortFolderWithMode>[2]) => {
    const next = sortFolderWithMode(root, folderA.id, mode);
    return (buildIndex(next).byId.get(folderA.id) as FolderNode).children.map((c) => c.title);
  };

  it('keeps the current order in manual mode and leaves other folders alone', () => {
    expect(sortFolderWithMode(root, folderA.id, 'manual')).toBe(root);
    expect(sortedTitles('title-asc')).toEqual(['Sub', 'apple', 'Project 2', 'Project 10', 'Zebra']);
    const next = sortFolderWithMode(root, folderA.id, 'title-asc');
    expect(next.children.map((c) => c.title)).toEqual(['Folder B', 'Folder A']);
    expect(buildIndex(next).byId.get(folderB.id)).toBe(folderB);
  });

  it('sorts titles A–Z and Z–A with numbers in number order and folders first', () => {
    expect(sortedTitles('title-asc')).toEqual(['Sub', 'apple', 'Project 2', 'Project 10', 'Zebra']);
    expect(sortedTitles('title-desc')).toEqual(['Sub', 'Zebra', 'Project 10', 'Project 2', 'apple']);
  });

  it('sorts by date, newest first and oldest first, with missing dates treated as oldest', () => {
    expect(sortedTitles('date-newest')).toEqual([
      'Sub',
      'Zebra',
      'Project 2',
      'Project 10',
      'apple',
    ]);
    expect(sortedTitles('date-oldest')).toEqual([
      'Sub',
      'apple',
      'Project 10',
      'Project 2',
      'Zebra',
    ]);
  });

  it('sorts by domain A–Z, ignoring www, and breaks ties by title', () => {
    expect(sortedTitles('domain-asc')).toEqual(['Sub', 'Project 10', 'Zebra', 'apple', 'Project 2']);
  });

  it('returns the same tree when the folder is already sorted or unknown', () => {
    const once = sortFolderWithMode(root, folderA.id, 'title-asc');
    expect(sortFolderWithMode(once, folderA.id, 'title-asc')).toBe(once);
    expect(sortFolderWithMode(root, 'no-such-folder', 'title-asc')).toBe(root);
  });
});

describe('search filters', () => {
  let id = 0;
  const makeId = (kind: 'bookmark' | 'folder') => `${kind}${++id}`;
  const root = parseBookmarksHtml(
    `<DL><p>
      <DT><H3>Work</H3><DL><p>
        <DT><H3>Guides</H3><DL><p>
          <DT><A HREF="https://docs.example/react" TAGS="frontend, reading">React Guide</A>
          <DD>Hooks and state patterns
          <DT><A HREF="https://docs.example/vite" TAGS="frontend">Vite Guide</A>
        </DL><p>
        <DT><A HREF="https://news.example/" TAGS="news">Daily News</A>
        <DT><A HREF="https://docs.example/react">React Guide copy</A>
      </DL><p>
    </DL><p>`,
    { makeId },
  );
  const index = buildIndex(root);
  const titles = (query: string) => bookmarksForQuery(index, query).map((b) => b.title);

  it('finds words in notes and tags with plain search', () => {
    expect(titles('patterns')).toEqual(['React Guide']);
    expect(titles('hooks state')).toEqual(['React Guide']);
    expect(titles('frontend')).toEqual(['React Guide', 'Vite Guide']);
    expect(titles('reading patterns')).toEqual(['React Guide']);
    expect(titles('news')).toEqual(['Daily News']);
  });

  it('reads tag:, note:, folder: and is:duplicate filters', () => {
    expect(parseQuery('React tag:frontend note:hooks folder:guides is:duplicate')).toEqual({
      terms: ['react'],
      tags: ['frontend'],
      notes: ['hooks'],
      folders: ['guides'],
      duplicatesOnly: true,
    });
    expect(parseQuery('https://docs.example/react')).toMatchObject({
      terms: ['https://docs.example/react'],
      tags: [],
      notes: [],
      folders: [],
      duplicatesOnly: false,
    });
    expect(titles('tag:frontend')).toEqual(['React Guide', 'Vite Guide']);
    expect(titles('tag:frontend note:patterns')).toEqual(['React Guide']);
    expect(titles('tag:frontend folder:work')).toEqual(['React Guide', 'Vite Guide']);
    expect(titles('folder:guides')).toEqual(['React Guide', 'Vite Guide']);
    expect(titles('tag:reading note:state')).toEqual(['React Guide']);
  });

  it('filters to duplicates only when is:duplicate is present', () => {
    expect(titles('is:duplicate')).toEqual(['React Guide', 'React Guide copy']);
    expect(titles('is:duplicate tag:frontend')).toEqual(['React Guide']);
    expect(titles('is:duplicate tag:news')).toEqual([]);
    // Unknown filter-like words still work as plain text.
    expect(titles('is:other')).toEqual([]);
    expect(titles('tag:')).toEqual([]);
  });
});

function tagTree() {
  let id = 0;
  const makeId = (kind: 'bookmark' | 'folder') => `${kind}${++id}`;
  return parseBookmarksHtml(
    `<DL><p>
      <DT><H3>Work</H3><DL><p>
        <DT><A HREF="https://one.example/">One</A>
        <DT><A HREF="https://two.example/">Two</A>
      </DL><p>
      <DT><A HREF="https://three.example/">Three</A>
    </DL><p>`,
    { makeId },
  );
}

describe('tag tools', () => {
  it('renames a tag everywhere and merges it into an existing tag', () => {
    const root = tagTree();
    const index = buildIndex(root);
    const one = index.allBookmarks.find((b) => b.title === 'One')!;
    const two = index.allBookmarks.find((b) => b.title === 'Two')!;
    const three = index.allBookmarks.find((b) => b.title === 'Three')!;
    let doc = updateNode(root, one.id, { tags: ['old', 'keep'] });
    doc = updateNode(doc, two.id, { tags: ['old'] });
    doc = updateNode(doc, three.id, { tags: ['target', 'old'] });

    const renamed = renameTag(doc, 'old', 'new');
    const renamedIndex = buildIndex(renamed);
    expect(renamedIndex.bookmarksByTag.get('new')?.map((b) => b.title)).toEqual([
      'One',
      'Two',
      'Three',
    ]);
    expect(renamedIndex.bookmarksByTag.has('old')).toBe(false);
    expect(renamedIndex.allBookmarks.find((b) => b.title === 'One')?.tags).toEqual(['new', 'keep']);

    const merged = renameTag(doc, 'old', 'target');
    const mergedIndex = buildIndex(merged);
    expect(mergedIndex.allBookmarks.find((b) => b.title === 'Three')?.tags).toEqual(['target']);
    expect(mergedIndex.bookmarksByTag.get('target')).toHaveLength(3);
    expect(renameTag(doc, 'old', 'old')).toBe(doc);
    expect(renameTag(doc, 'missing', 'new')).toBe(doc);
  });

  it('deletes a tag and adds one to selected bookmarks', () => {
    const root = tagTree();
    const index = buildIndex(root);
    const one = index.allBookmarks.find((b) => b.title === 'One')!;
    const two = index.allBookmarks.find((b) => b.title === 'Two')!;
    let doc = updateNode(root, one.id, { tags: ['a'] });
    doc = updateNode(doc, two.id, { tags: ['a', 'b'] });

    const afterDelete = buildIndex(deleteTag(doc, 'a'));
    expect(afterDelete.allBookmarks.find((b) => b.title === 'One')?.tags).toBeUndefined();
    expect('tags' in afterDelete.allBookmarks.find((b) => b.title === 'One')!).toBe(false);
    expect(afterDelete.allBookmarks.find((b) => b.title === 'Two')?.tags).toEqual(['b']);
    expect(deleteTag(doc, 'missing')).toBe(doc);

    const tagged = buildIndex(addTagToBookmarks(root, [one.id, two.id], 'fresh'));
    expect(tagged.allBookmarks.find((b) => b.title === 'One')?.tags).toEqual(['fresh']);
    expect(tagged.allBookmarks.find((b) => b.title === 'Three')?.tags).toBeUndefined();
    expect(addTagToBookmarks(root, [], 'fresh')).toBe(root);
  });
});

describe('drag reorder', () => {
  const root = tagTree();
  const index = buildIndex(root);
  const work = index.folders.find(({ folder }) => folder.title === 'Work')!.folder;
  const titles = (doc: FolderNode) =>
    ((buildIndex(doc).byId.get(work.id) as FolderNode).children as BookmarkNode[]).map((c) => c.title);

  it('moves a bookmark before or after a sibling in the same folder', () => {
    const one = index.allBookmarks.find((b) => b.title === 'One')!;
    const two = index.allBookmarks.find((b) => b.title === 'Two')!;
    expect(titles(reorderNodes(root, work.id, [one.id], two.id, 'after'))).toEqual(['Two', 'One']);
    expect(titles(reorderNodes(root, work.id, [two.id], one.id, 'before'))).toEqual(['Two', 'One']);
    expect(titles(reorderNodes(root, work.id, [two.id], one.id, 'after'))).toEqual(['One', 'Two']);
    // Already in place returns the same tree.
    expect(reorderNodes(root, work.id, [one.id], two.id, 'before')).toBe(root);
    // Dropping onto itself, an unknown target, or a bookmark in another folder changes nothing.
    expect(reorderNodes(root, work.id, [one.id], one.id, 'after')).toBe(root);
    expect(reorderNodes(root, work.id, [one.id], 'nope', 'after')).toBe(root);
    const three = index.allBookmarks.find((b) => b.title === 'Three')!;
    expect(reorderNodes(root, work.id, [one.id], three.id, 'after')).toBe(root);
  });
});

describe('remembered sort', () => {
  const root = sortTree();
  const index = buildIndex(root);
  const folderA = index.folders.find(({ folder }) => folder.title === 'Folder A')!.folder;
  const folderB = index.folders.find(({ folder }) => folder.title === 'Folder B')!.folder;

  it('sorts a plain bookmark list and leaves manual order alone', () => {
    const list = folderA.children.filter((c): c is BookmarkNode => c.type === 'bookmark');
    expect(sortBookmarksWithMode(list, 'manual')).toBe(list);
    expect(sortBookmarksWithMode(list, 'title-asc').map((b) => b.title)).toEqual([
      'apple',
      'Project 2',
      'Project 10',
      'Zebra',
    ]);
    expect(sortBookmarksWithMode(list, 'domain-asc').map((b) => b.title)).toEqual([
      'Project 10',
      'Zebra',
      'apple',
      'Project 2',
    ]);
  });

  it('stores the sort on a folder and applies it to all subfolders', () => {
    const edited = updateNode(root, folderA.id, { sortMode: 'date-newest' });
    expect((buildIndex(edited).byId.get(folderA.id) as FolderNode).sortMode).toBe('date-newest');

    const next = sortSubtree(root, folderA.id, 'title-desc');
    const nextIndex = buildIndex(next);
    const nextA = nextIndex.byId.get(folderA.id) as FolderNode;
    const sub = nextA.children.find((c): c is FolderNode => c.type === 'folder' && c.title === 'Sub')!;
    expect(nextA.sortMode).toBe('title-desc');
    expect(sub.sortMode).toBe('title-desc');
    expect(nextA.children.map((c) => c.title)).toEqual([
      'Sub',
      'Zebra',
      'Project 10',
      'Project 2',
      'apple',
    ]);
    // Other folders keep their own mode and order.
    expect((nextIndex.byId.get(folderB.id) as FolderNode).sortMode).toBeUndefined();
    expect(nextIndex.byId.get(folderB.id)).toBe(folderB);

    // A smart folder keeps its own children, but still records the mode.
    const smart: FolderNode = {
      id: 'smart',
      type: 'folder',
      title: 'Search: x',
      addDate: null,
      lastModified: null,
      children: [],
      smartQuery: 'x',
    };
    const withSmart = { ...root, children: [...root.children, smart] };
    const smartSorted = buildIndex(sortSubtree(withSmart, 'smart', 'title-asc'));
    expect((smartSorted.byId.get('smart') as FolderNode).sortMode).toBe('title-asc');
  });
});

describe('tracking cleanup', () => {
  it('removes utm parameters and common click ids, and keeps other parts', () => {
    expect(stripTrackingParams('https://example.com/page?id=7&utm_source=x&utm_medium=y')).toBe(
      'https://example.com/page?id=7',
    );
    expect(
      stripTrackingParams('https://Example.com/a?fbclid=1&key=value&utm_campaign=z&GCLID=2#part'),
    ).toBe('https://example.com/a?key=value#part');
    expect(stripTrackingParams('https://example.com/page?id=7')).toBe(
      'https://example.com/page?id=7',
    );
    expect(stripTrackingParams('https://example.com/')).toBe('https://example.com/');
    expect(stripTrackingParams('javascript:alert(1)')).toBe('javascript:alert(1)');
    expect(stripTrackingParams('not a url')).toBe('not a url');
  });

  it('cleans only the listed bookmarks and counts the changes', () => {
    const base = parseBookmarksHtml(
      `<DL><p>
        <DT><A HREF="https://a.example/watch?v=1&amp;utm_source=mail&amp;fbclid=abc">A</A>
        <DT><A HREF="https://b.example/clean">B</A>
        <DT><A HREF="https://c.example/x?utm_term=go">C</A>
      </DL><p>`,
    );
    const index = buildIndex(base);
    const byTitle = new Map(index.allBookmarks.map((b) => [b.title, b]));
    const { root, changed } = cleanTrackingUrls(base, [
      byTitle.get('A')!.id,
      byTitle.get('B')!.id,
      'missing',
    ]);
    expect(changed).toBe(1);
    expect(buildIndex(root).allBookmarks.map((b) => b.url)).toEqual([
      'https://a.example/watch?v=1',
      'https://b.example/clean',
      'https://c.example/x?utm_term=go',
    ]);
    expect(cleanTrackingUrls(base, []).root).toBe(base);
  });
});

describe('suggestions from the same domain', () => {
  const root = parseBookmarksHtml(
    `<DL><p>
      <DT><H3>Guides</H3><DL><p>
        <DT><A HREF="https://docs.example/a" TAGS="frontend, reading">A</A>
        <DT><A HREF="https://docs.example/b" TAGS="frontend, react">B</A>
      </DL><p>
      <DT><H3>Other</H3><DL><p>
        <DT><A HREF="https://www.docs.example/c" TAGS="frontend, react, patterns">C</A>
        <DT><A HREF="https://elsewhere.example/" TAGS="news">D</A>
      </DL><p>
    </DL><p>`,
  );
  const index = buildIndex(root);

  it('suggests the most used tags and folder for a URL domain', () => {
    const suggestions = suggestForUrl(index, 'https://docs.example/new-page');
    expect(suggestions.tags[0]).toBe('frontend');
    expect(suggestions.tags.slice(0, 2).sort()).toEqual(['frontend', 'react']);
    expect(suggestions.tags).not.toContain('news');
    expect(suggestions.folderLabel).toBeTruthy();
    expect(suggestions.folderId).toBeTruthy();
  });

  it('returns nothing for an unknown domain or a non-web link', () => {
    expect(suggestForUrl(index, 'https://unknown.example/')).toEqual({
      tags: [],
      folderId: null,
      folderLabel: null,
    });
    expect(suggestForUrl(index, 'javascript:alert(1)').tags).toEqual([]);
    expect(suggestForUrl(index, '').tags).toEqual([]);
  });
});

describe('small helpers', () => {
  it('formats dates and normalizes URL input', () => {
    expect(formatSavedDate(0)).toBe('Jan 1, 1970');
    expect(formatSavedDate(null)).toBe('No date');
    expect(normalizeUrlInput('example.com/path')).toBe('https://example.com/path');
    expect(normalizeUrlInput('  https://example.com/a?b=1 ')).toBe('https://example.com/a?b=1');
    expect(normalizeUrlInput('not a url')).toBeNull();
    expect(normalizeUrlInput('')).toBeNull();
  });
});
