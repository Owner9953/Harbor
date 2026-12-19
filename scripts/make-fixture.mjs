// Generates a large Edge-style bookmarks export for tests and browser checks.
// It has the same shape as the owner's export: 1,443 bookmarks, 70 folders,
// a "Favorites bar" toolbar folder, saved dates, icons, entities and duplicates.
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const outPath = resolve(here, '../tests/fixtures/favorites_12_15_26.html');

const BASE_ADD_DATE = 1709731839;

function esc(value) {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function buildTree() {
  let folderSerial = 0;
  const folder = (title, addDate, children = [], toolbar = false) => {
    folderSerial += 1;
    return {
      kind: 'folder',
      title,
      addDate,
      lastModified: addDate + 86400,
      toolbar,
      children,
      serial: folderSerial,
    };
  };

  const favorites = folder('Favorites bar', 1792581275, [], true);
  const other = folder('Other favorites', 1765000000);

  const categories = [
    'Owne',
    'Work & Clients',
    'Design',
    'Development',
    'Learning',
    'Reading',
    'Tools',
    'News & Ideas',
    'Shopping',
    'Travel',
    'Music & Film',
    'Later',
  ];
  const subNames = ['Guides', 'References', 'Inspiration', 'Archive'];

  categories.forEach((name, index) => {
    const subfolders = subNames.map((sub, subIndex) =>
      folder(`${sub}`, BASE_ADD_DATE + index * 4000 + subIndex * 300),
    );
    const category = folder(name, BASE_ADD_DATE + index * 5000, subfolders);
    favorites.children.push(category);
    if (index === 0) {
      // Add eight deeper folders so the tree has nested levels (70 folders total).
      for (let extra = 1; extra <= 8; extra += 1) {
        const leaf = folder(`Project ${String(extra).padStart(2, '0')}`, 1730000000 + extra * 999);
        subfolders[0].children.push(leaf);
      }
    }
  });

  return { favorites, other };
}

const { favorites, other } = buildTree();

const allFolders = [];
(function collect(folder) {
  allFolders.push(folder);
  for (const child of folder.children) if (child.kind === 'folder') collect(child);
})(favorites);
allFolders.push(other);

const TOTAL_BOOKMARKS = 1443;
const DUPLICATE_COPIES = 18;
const uniqueCount = TOTAL_BOOKMARKS - DUPLICATE_COPIES;

const seeds = [
  ['Owner | Home', 'https://owner9953.pages.dev/', 1718756794],
  [
    'ArtiBot.ai — AI Powered Bot for Lead Capture',
    'https://app.artibot.ai/bots/b23ec947-f060-424e-a82a-4f1aad1f0949',
    1718757364,
  ],
  ['GitHub', 'https://github.com/', 1709731839],
  ['Figma', 'https://www.figma.com/', 1710532671],
  ['Minecraft Wiki', 'https://minecraft.wiki/', 1790212650],
  ['MDN Web Docs', 'https://developer.mozilla.org/en-US/docs/Web', 1716472780],
  ['Hacker News', 'https://news.ycombinator.com/', 1717039197],
  ['YouTube', 'https://www.youtube.com/', 1709731839],
  ["Itsme64's Minecraft Texture Pack Updater", 'https://www.convertmcpack.net/', 1749422098],
  ['RGB Birdflop Animated TAB', 'https://www.birdflop.com/resources/animtab/', 1752408478],
  ['Research & Notes', 'https://example.org/search?topic=design&sort=recent', 1720000011],
  ['Free Icons & Illustrations', 'https://icons.example.com/free?style=outline&license=open', 1720000022],
  ['Vite | Next Generation Frontend Tooling', 'https://vite.dev/', 1720000033],
  ['React', 'https://react.dev/', 1720000044],
  ['TypeScript: JavaScript With Syntax For Types', 'https://www.typescriptlang.org/', 1720000055],
];

const topics = [
  'Design systems',
  'CSS layouts',
  'Typography',
  'Accessibility',
  'TypeScript notes',
  'React patterns',
  'Performance',
  'Color theory',
  'Icon libraries',
  'Photography',
  'Typography',
  'Weekend reading',
  'Home lab',
  'Budget planning',
  'Recipes',
  'City guides',
  'Synth playlists',
  'Film lists',
  'Writing prompts',
  'Project ideas',
];

const shapes = ['Reference', 'Guide', 'Deep dive', 'Checklist', 'Collection', 'Case study'];
const domains = [
  'notes.example.com',
  'reading.example.org',
  'studio.example.net',
  'lab.example.dev',
  'library.example.io',
  'fieldnotes.example.com',
];

const bookmarks = [];
for (let index = 0; index < uniqueCount; index += 1) {
  let title;
  let url;
  let addDate;
  if (index < seeds.length) {
    [title, url, addDate] = seeds[index];
  } else {
    const topic = topics[index % topics.length];
    const shape = shapes[(index * 3) % shapes.length];
    const domain = domains[(index * 7) % domains.length];
    title = `${topic} — ${shape} ${index + 1}`;
    if (index % 29 === 0) title += ' & more';
    if (index % 37 === 0) title = `${topic}’s field notes ${index + 1}`;
    const slug = topic.toLowerCase().replace(/[^a-z0-9]+/g, '-');
    url = `https://${domain}/${slug}/${shape.toLowerCase().replace(/ /g, '-')}-${index + 1}?ref=library&page=${index + 1}`;
    addDate = 1709731839 + index * 4367 + (index % 17) * 31;
  }
  bookmarks.push({ title, url, addDate, icon: index % 5 === 0 });
}

// Put the first 24 in Favorites bar itself, the next 18 in Other favorites,
// then spread the rest across every folder (round robin from the end so the
// deep folders also get bookmarks).
const placed = [];
let cursor = 0;
const takeNext = () => bookmarks[cursor++];

for (let i = 0; i < 24; i += 1) favorites.children.push({ kind: 'bookmark', ...takeNext() });
for (let i = 0; i < 18; i += 1) other.children.push({ kind: 'bookmark', ...takeNext() });

const foldersForRoundRobin = [...allFolders].reverse();
let round = 0;
while (cursor < bookmarks.length) {
  const target = foldersForRoundRobin[round % foldersForRoundRobin.length];
  target.children.push({ kind: 'bookmark', ...takeNext() });
  round += 1;
}

// Duplicate identical URLs (with a different title) so duplicate detection has
// real copies to find. Copies go into a mix of folders.
const duplicateTargets = [];
for (let i = 0; i < DUPLICATE_COPIES; i += 1) {
  const source = bookmarks[(i * 71 + 9) % bookmarks.length];
  const target = allFolders[(i * 5 + 3) % allFolders.length];
  target.children.push({
    kind: 'bookmark',
    title: `Copy of ${source.title}`,
    url: source.url,
    addDate: source.addDate + 86400,
    icon: i % 3 === 0,
  });
  duplicateTargets.push(target.title);
}

const iconData = (index) =>
  `data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAYAAAAf8/9hAAAA${String(index).padStart(4, '0')}AAAAAElFTkSuQmCC`;

function renderFolder(folder, depth) {
  const pad = '    '.repeat(depth);
  const lines = [];
  const toolbar = folder.toolbar ? ' PERSONAL_TOOLBAR_FOLDER="true"' : '';
  lines.push(
    `${pad}<DT><H3 ADD_DATE="${folder.addDate}" LAST_MODIFIED="${folder.lastModified}"${toolbar}>${esc(folder.title)}</H3>`,
  );
  lines.push(`${pad}<DL><p>`);
  for (const child of folder.children) {
    if (child.kind === 'folder') {
      lines.push(...renderFolder(child, depth + 1));
    } else {
      const icon = child.icon
        ? ` ICON="${iconData(Math.abs(hash(child.url)) % 10000)}"`
        : '';
      lines.push(
        `${pad}    <DT><A HREF="${esc(child.url)}" ADD_DATE="${child.addDate}"${icon}>${esc(child.title)}</A>`,
      );
    }
  }
  lines.push(`${pad}</DL><p>`);
  return lines;
}

function hash(text) {
  let value = 0;
  for (let i = 0; i < text.length; i += 1) value = (value * 31 + text.charCodeAt(i)) | 0;
  return value;
}

const html = [
  '<!DOCTYPE NETSCAPE-Bookmark-file-1>',
  '<!-- This is an automatically generated file.',
  '     It will be read and overwritten.',
  '     DO NOT EDIT! -->',
  '<META HTTP-EQUIV="Content-Type" CONTENT="text/html; charset=UTF-8">',
  '<TITLE>Bookmarks</TITLE>',
  '<H1>Bookmarks</H1>',
  '<DL><p>',
  ...renderFolder(favorites, 1),
  ...renderFolder(other, 1),
  '',
  '</DL><p>',
  '',
].join('\r\n');

// Count folders (excluding the implicit root) and bookmarks before writing.
let folderCount = 0;
let bookmarkCount = 0;
(function countFolder(folder) {
  folderCount += 1;
  for (const child of folder.children) {
    if (child.kind === 'folder') countFolder(child);
    else bookmarkCount += 1;
  }
})(favorites);
(function countFolder(folder) {
  folderCount += 1;
  for (const child of folder.children) {
    if (child.kind === 'folder') countFolder(child);
    else bookmarkCount += 1;
  }
})(other);

if (folderCount !== 70 || bookmarkCount !== TOTAL_BOOKMARKS) {
  throw new Error(`Fixture shape mismatch: ${folderCount} folders, ${bookmarkCount} bookmarks`);
}

mkdirSync(dirname(outPath), { recursive: true });
writeFileSync(outPath, html, 'utf8');
console.log(`Wrote ${outPath}: ${bookmarkCount} bookmarks, ${folderCount} folders, ${html.length} bytes`);
