/**
 * Where the Files panel reads from: the desktop shell's read-only bridge, or
 * — in a browser — the folders the user opens (the File System Access API;
 * a plain folder input where a browser has none). Ids are opaque to the panel.
 */
import { isAudioFileName } from './audioFileTypes';

export interface FilePlace { id: string; name: string; removable: boolean }
export interface FileEntry { id: string; name: string; kind: 'folder' | 'audio'; size?: number }

export interface FileSource {
  kind: 'desktop' | 'browser' | 'input';
  places(): Promise<FilePlace[]>;
  list(id: string): Promise<FileEntry[]>;
  read(id: string): Promise<ArrayBuffer>;
  /** Null when the user cancels */
  addFolder(): Promise<{ id: string; name: string } | null>;
  removeFolder(id: string): Promise<void>;
  /** Show in Finder — the desktop app alone */
  reveal?(id: string): Promise<void>;
}

const byName = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
/** Folders first, then files, each by name ("Take 2" before "Take 10") */
export const sortEntries = (entries: FileEntry[]): FileEntry[] =>
  [...entries].sort((a, b) => (a.kind === b.kind ? byName.compare(a.name, b.name) : a.kind === 'folder' ? -1 : 1));

/** Why a folder would not open, in the panel's words */
export function listErrorText(error: unknown, os: 'macos' | 'windows'): string {
  const text = error instanceof Error ? `${error.name} ${error.message}` : String(error);
  if (/EPERM|EACCES|NotAllowed|permission/i.test(text)) {
    return os === 'macos' && typeof window !== 'undefined' && window.electronFiles
      ? 'Audacity is not allowed to open this folder. Allow it in System Settings › Privacy & Security › Files and Folders'
      : 'This folder needs your permission to open';
  }
  if (/ENOENT|NotFound/i.test(text)) return 'This folder is not there any more';
  return 'This folder could not be opened';
}

export function desktopSource(api: NonNullable<Window['electronFiles']>): FileSource {
  return {
    kind: 'desktop',
    places: () => api.places(),
    list: async (id) => sortEntries(await api.list(id)),
    read: async (id) => {
      const bytes = await api.read(id);
      // (the whole of its buffer, as it arrives over the bridge: no copy)
      if (bytes.byteOffset === 0 && bytes.byteLength === bytes.buffer.byteLength) return bytes.buffer as ArrayBuffer;
      return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
    },
    addFolder: () => api.addFolder(),
    removeFolder: (id) => api.removeFolder(id),
    reveal: (id) => api.reveal(id),
  };
}

// The parts of the File System Access API that lib.dom has no types for
type PermissionedHandle = FileSystemDirectoryHandle & {
  values(): AsyncIterable<FileSystemDirectoryHandle | FileSystemFileHandle>;
  queryPermission?(o: { mode: 'read' }): Promise<PermissionState>;
  requestPermission?(o: { mode: 'read' }): Promise<PermissionState>;
};
export type DirectoryPicker = (o: { mode: 'read'; id?: string; startIn?: string }) => Promise<FileSystemDirectoryHandle>;

/** Keeps the opened folders' handles between visits */
export interface HandleStore {
  load(): Promise<Array<{ id: string; handle: FileSystemDirectoryHandle }>>;
  put(id: string, handle: FileSystemDirectoryHandle): Promise<void>;
  remove(id: string): Promise<void>;
}

export function browserSource(pick: DirectoryPicker, store: HandleStore): FileSource {
  const places = new Map<string, FileSystemDirectoryHandle>();
  const files = new Map<string, FileSystemFileHandle>();
  let loaded: Promise<void> | null = null;
  const load = () => (loaded ??= store.load().then((all) => all.forEach(({ id, handle }) => places.set(id, handle)), () => undefined));

  /** An id is the place's, then one segment a folder; names never hold a "/" */
  const resolve = async (id: string): Promise<PermissionedHandle> => {
    await load();
    const [placeId, ...names] = id.split('/');
    let dir = places.get(placeId) as PermissionedHandle | undefined;
    if (!dir) throw new DOMException('gone', 'NotFoundError');
    if (dir.queryPermission && (await dir.queryPermission({ mode: 'read' })) !== 'granted'
      && (await dir.requestPermission?.({ mode: 'read' })) !== 'granted') {
      throw new DOMException('permission', 'NotAllowedError');
    }
    for (const name of names) dir = (await dir.getDirectoryHandle(name)) as PermissionedHandle;
    return dir;
  };

  return {
    kind: 'browser',
    places: async () => { await load(); return [...places].map(([id, h]) => ({ id, name: h.name, removable: true })); },
    list: async (id) => {
      const dir = await resolve(id);
      const entries: FileEntry[] = [];
      for await (const child of dir.values()) {
        if (child.name.startsWith('.')) continue;
        const childId = `${id}/${child.name}`;
        if (child.kind === 'directory') entries.push({ id: childId, name: child.name, kind: 'folder' });
        else if (isAudioFileName(child.name)) {
          files.set(childId, child);
          entries.push({ id: childId, name: child.name, kind: 'audio', size: (await child.getFile()).size });
        }
      }
      return sortEntries(entries);
    },
    read: async (id) => {
      const slash = id.lastIndexOf('/');
      const handle = files.get(id) ?? await (await resolve(id.slice(0, slash))).getFileHandle(id.slice(slash + 1));
      return (await handle.getFile()).arrayBuffer();
    },
    addFolder: async () => {
      let handle: FileSystemDirectoryHandle;
      try {
        handle = await pick({ mode: 'read', id: 'audacity-files', startIn: 'music' });
      } catch (error) {
        if (error instanceof DOMException && error.name === 'AbortError') return null;
        throw error;
      }
      await load();
      for (const [id, known] of places) {
        if (await known.isSameEntry(handle)) return { id, name: known.name };
      }
      const id = `f${Date.now().toString(36)}${places.size}`;
      places.set(id, handle);
      await store.put(id, handle).catch(() => undefined);
      return { id, name: handle.name };
    },
    removeFolder: async (id) => { places.delete(id); await store.remove(id).catch(() => undefined); },
  };
}

/** A browser with no directory picker (Safari, Firefox): a folder input,
 *  whose files are listed for the session */
export function inputSource(pickFiles: () => Promise<File[]>): FileSource {
  const folders = new Map<string, Map<string, FileEntry>>();
  const files = new Map<string, File>();
  const roots: FilePlace[] = [];
  const folder = (id: string) => {
    let found = folders.get(id);
    if (!found) { found = new Map(); folders.set(id, found); }
    return found;
  };
  return {
    kind: 'input',
    places: async () => [...roots],
    list: async (id) => sortEntries([...(folders.get(id)?.values() ?? [])]),
    read: async (id) => {
      const file = files.get(id);
      if (!file) throw new DOMException('gone', 'NotFoundError');
      return file.arrayBuffer();
    },
    addFolder: async () => {
      const picked = await pickFiles();
      if (picked.length === 0) return null;
      const rootName = picked[0].webkitRelativePath.split('/')[0] || 'Folder';
      const rootId = `i${roots.length}-${rootName}`;
      folder(rootId);
      for (const file of picked) {
        const names = file.webkitRelativePath.split('/').slice(1);
        if (names.length === 0 || !isAudioFileName(file.name) || names.some((n) => n.startsWith('.'))) continue;
        let at = rootId;
        for (const name of names.slice(0, -1)) {
          const id = `${at}/${name}`;
          folder(at).set(id, { id, name, kind: 'folder' });
          at = id;
        }
        const id = `${at}/${file.name}`;
        files.set(id, file);
        folder(at).set(id, { id, name: file.name, kind: 'audio', size: file.size });
      }
      const place = { id: rootId, name: rootName, removable: true };
      roots.push(place);
      return place;
    },
    removeFolder: async (id) => {
      const at = roots.findIndex((r) => r.id === id);
      if (at >= 0) roots.splice(at, 1);
    },
  };
}

/** The folder input; resolves to nothing when it is cancelled */
function pickFilesWithInput(): Promise<File[]> {
  return new Promise((done) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.multiple = true;
    input.setAttribute('webkitdirectory', '');
    input.addEventListener('change', () => done([...(input.files ?? [])]));
    input.addEventListener('cancel', () => done([]));
    input.click();
  });
}

let current: FileSource | null = null;
/** The one source this window reads from */
export function getFileSource(loadStore: () => HandleStore): FileSource {
  if (current) return current;
  const picker = (window as unknown as { showDirectoryPicker?: DirectoryPicker }).showDirectoryPicker;
  current = window.electronFiles
    ? desktopSource(window.electronFiles)
    : picker
      ? browserSource((o) => picker.call(window, o), loadStore())
      : inputSource(pickFilesWithInput);
  return current;
}
