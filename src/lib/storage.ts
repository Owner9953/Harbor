import { DEFAULT_SETTINGS, type AppSettings, type FolderNode } from '../types';

/** A saved copy of the workspace, kept in this browser only. */

export interface SavedWorkspace {
  doc: FolderNode;
  settings: AppSettings;
}

const DB_NAME = 'harbor';
const DB_VERSION = 1;
const STORE = 'workspace';
const KEY = 'current';

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB is not available'));
      return;
    }
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Could not open browser storage'));
  });
}

function cleanSettings(value: unknown): AppSettings {
  const raw = (value ?? {}) as Partial<AppSettings>;
  const rules = Array.isArray(raw.duplicateRules)
    ? raw.duplicateRules.filter((rule): rule is 'url' | 'title' | 'domain' =>
        rule === 'url' || rule === 'title' || rule === 'domain',
      )
    : [];
  return {
    ...DEFAULT_SETTINGS,
    ...raw,
    duplicateRules: rules.length > 0 ? rules : DEFAULT_SETTINGS.duplicateRules,
  };
}

export async function loadWorkspace(): Promise<SavedWorkspace | null> {
  try {
    const db = await openDb();
    try {
      return await new Promise<SavedWorkspace | null>((resolve) => {
        const tx = db.transaction(STORE, 'readonly');
        const request = tx.objectStore(STORE).get(KEY);
        request.onsuccess = () => {
          const value = request.result as Partial<SavedWorkspace> | undefined;
          if (
            value &&
            value.doc &&
            value.doc.type === 'folder' &&
            Array.isArray(value.doc.children)
          ) {
            resolve({
              doc: value.doc,
              settings: cleanSettings(value.settings),
            });
          } else {
            resolve(null);
          }
        };
        request.onerror = () => resolve(null);
      });
    } finally {
      db.close();
    }
  } catch {
    return null;
  }
}

export async function saveWorkspace(doc: FolderNode, settings: AppSettings): Promise<boolean> {
  try {
    const db = await openDb();
    try {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE, 'readwrite');
        tx.objectStore(STORE).put({ doc, settings }, KEY);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error ?? new Error('Could not save'));
        tx.onabort = () => reject(tx.error ?? new Error('Could not save'));
      });
      return true;
    } finally {
      db.close();
    }
  } catch {
    return false;
  }
}

export async function clearWorkspace(): Promise<void> {
  try {
    const db = await openDb();
    try {
      await new Promise<void>((resolve) => {
        const tx = db.transaction(STORE, 'readwrite');
        tx.objectStore(STORE).delete(KEY);
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
        tx.onabort = () => resolve();
      });
    } finally {
      db.close();
    }
  } catch {
    // Nothing to clear.
  }
}
