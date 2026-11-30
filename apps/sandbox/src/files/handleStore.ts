import Dexie, { type Table } from 'dexie';
import type { HandleStore } from './fileSources';

interface StoredFolder { id: string; handle: FileSystemDirectoryHandle }

/** The folders opened in the browser, kept between visits: a directory
 *  handle is structured-cloneable, but not JSON, so they are not preferences */
class FileBrowserDatabase extends Dexie {
  folders!: Table<StoredFolder, string>;
  constructor() {
    super('AudacityFileBrowser');
    this.version(1).stores({ folders: 'id' });
  }
}

export function dexieHandleStore(): HandleStore {
  const db = new FileBrowserDatabase();
  return {
    load: () => db.folders.toArray(),
    put: async (id, handle) => { await db.folders.put({ id, handle }); },
    remove: async (id) => { await db.folders.delete(id); },
  };
}
