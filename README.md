# Harbor

Harbor is a private bookmark manager that runs in one browser page. It is built with Vite, React and TypeScript. It has no server and no account, and it does not upload your data. It is open source under the MIT License.

## What it does

- Import bookmarks and keep their folder tree. Drop a file on the page or pick one with the import button.
- Organize with tags, notes, folders and smart folders. A smart folder saves a search, like `tag:work` or `is:duplicate`.
- Search with plain words across titles, links, folders, tags and notes. Filters: `tag:`, `note:`, `folder:` and `is:duplicate`.
- Sort each folder by manual order, title or date. You can also add tags, rename, move, delete and export in bulk.
- Edit in place. Double-click a title or link, or use the small buttons for tags and notes.
- Work from the keyboard. Press `?` in the app to see the shortcut list, or `Ctrl+K` to open any bookmark.
- Clean up duplicates. Harbor marks them with rules you pick, such as same URL, same title or same site. Remove extra copies in one click, and undo if needed.
- Drag rows to reorder them in manual sort, or drag them onto a sidebar tag to tag them.
- See what is new with the "Recently added", "Added this week" and "Find duplicates" views.
- Check links on purpose. The "Link check" view contacts the sites in your list, and only when you start it. Results are a hint, not proof, because many sites block the check.
- Install it as an app and use it offline. A service worker keeps the last build.

Harbor saves a copy of your library and settings in this browser (IndexedDB), so your work is still there after a reload. Settings has a "Delete saved copy" button. Export a file to keep a separate backup. Nothing leaves the page except by a file you export or by the link check you start.

## Run it

You need Node.js 20 or newer.

```bash
npm install
npm run dev
```

Then open the address that Vite prints, by default http://localhost:5173.

To make a production build:

```bash
npm run build
npm run preview
```

## Test it

```bash
npm test
npm run typecheck
```

`npm test` runs the Vitest suite: library tests for the tree, sorting, search, CSV and import code, plus small tests that render the main parts. `npm run typecheck` runs the TypeScript check.

## Import and export formats

| Format | Import | Export | Notes |
| --- | --- | --- | --- |
| HTML | Yes | Yes | Netscape bookmark file, as saved by Edge, Chrome, Firefox, Safari and Brave. Export gives all bookmarks or just the open folder. |
| JSON | Yes | Yes | Harbor backup with the full folder tree, URLs, dates, tags and notes. Use it to move to another browser or to keep a safety copy. |
| CSV | Yes | Yes | One row per bookmark, for Excel or Google Sheets. Export uses a header row and quoted fields, and import reads the same layout. A folder name with `/` in it becomes nested folders on import. |
| Markdown | No | Yes | A nested list of folders and links for notes apps. |

Markdown and CSV are for reading in other tools. To bring a library back into Harbor with every detail, use HTML or the JSON backup.

## License

Harbor is open source under the [MIT License](LICENSE). You may use, change and share it, including in commercial work, as long as you keep the copyright and license notice.

## Project layout

- `src/App.tsx`: state, handlers and the page layout.
- `src/components/`: the row, sidebar, dialogs, menus and list components.
- `src/lib/`: pure logic for the bookmark tree, search, import and export, saved copy, keyboard helpers and link check.
- `src/lib/*.test.ts`, `src/components/components.test.tsx`: tests.
- `public/`: web manifest and service worker.
