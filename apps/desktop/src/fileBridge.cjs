// THE FILES PANEL'S BRIDGE (2026-11-30): read-only, and only inside the
// folders on its list — the OS's own places (Music, Downloads, Desktop,
// Documents) plus the ones the user picked in the native folder dialog,
// which THIS process keeps (userData/file-browser-folders.json). The renderer
// can name any path it likes; a path that does not resolve (symlinks
// followed) inside one of those folders is refused, and only audio files are
// ever read.
const fs = require('node:fs/promises');
const path = require('node:path');

// Keep in step with apps/sandbox/src/files/audioFileTypes.ts
const AUDIO_EXTENSIONS = new Set(['wav', 'wave', 'aif', 'aiff', 'aifc', 'mp3', 'm4a', 'aac', 'flac', 'ogg', 'oga', 'opus', 'webm']);
/** A file is read whole, over IPC */
const MAX_READ_BYTES = 2 ** 30;

const extensionOf = (name) => path.extname(name).slice(1).toLowerCase();
const isInside = (root, target) => {
  const rel = path.relative(root, target);
  return rel === '' || (!rel.startsWith(`..${path.sep}`) && rel !== '..' && !path.isAbsolute(rel));
};

/** `deps`: { standardPlaces: () => [{ path, name }], storeFile, pickFolder, reveal } */
function createFileBridge({ standardPlaces, storeFile, pickFolder, reveal }) {
  let picked = null;
  const loadPicked = async () => {
    if (picked) return picked;
    try {
      const stored = JSON.parse(await fs.readFile(storeFile, 'utf8'));
      picked = Array.isArray(stored) ? stored.filter((p) => typeof p === 'string') : [];
    } catch { picked = []; }
    return picked;
  };
  const savePicked = async (next) => {
    picked = next;
    await fs.mkdir(path.dirname(storeFile), { recursive: true });
    await fs.writeFile(storeFile, JSON.stringify(next));
  };

  const roots = async () => [...standardPlaces().map((p) => p.path), ...(await loadPicked())];
  /** The real path, or a refusal */
  const allowed = async (target) => {
    if (typeof target !== 'string' || !path.isAbsolute(target)) throw new Error('not-allowed');
    const real = await fs.realpath(target);
    for (const root of await roots()) {
      let realRoot;
      try { realRoot = await fs.realpath(root); } catch { continue; }
      if (isInside(realRoot, real)) return real;
    }
    throw new Error('not-allowed');
  };

  return {
    async places() {
      const list = standardPlaces().map((p) => ({ ...p, id: p.path, removable: false }));
      for (const p of await loadPicked()) list.push({ id: p, path: p, name: path.basename(p) || p, removable: true });
      return list.map(({ id, name, removable }) => ({ id, name, removable }));
    },
    async list(target) {
      const dir = await allowed(target);
      const found = await fs.readdir(dir, { withFileTypes: true });
      const entries = await Promise.all(found.filter((d) => !d.name.startsWith('.')).map(async (d) => {
        const full = path.join(target, d.name);
        try {
          // a link is what it points at; one that points outside is refused when opened
          const stat = d.isSymbolicLink() ? await fs.stat(full) : null;
          if (stat ? stat.isDirectory() : d.isDirectory()) return { id: full, name: d.name, kind: 'folder' };
          if (!AUDIO_EXTENSIONS.has(extensionOf(d.name))) return null;
          return { id: full, name: d.name, kind: 'audio', size: (stat ?? await fs.stat(full)).size };
        } catch { return null; }
      }));
      return entries.filter(Boolean);
    },
    async read(target) {
      if (!AUDIO_EXTENSIONS.has(extensionOf(String(target)))) throw new Error('not-allowed');
      const file = await allowed(target);
      if (!AUDIO_EXTENSIONS.has(extensionOf(file))) throw new Error('not-allowed');
      const { size } = await fs.stat(file);
      if (size > MAX_READ_BYTES) throw new Error('too-large');
      return fs.readFile(file);
    },
    async addFolder() {
      const folder = await pickFolder();
      if (!folder) return null;
      if (!(await roots()).includes(folder)) await savePicked([...(await loadPicked()), folder]);
      return { id: folder, name: path.basename(folder) || folder };
    },
    async removeFolder(id) { await savePicked((await loadPicked()).filter((p) => p !== id)); },
    async reveal(target) { reveal(await allowed(target)); },
  };
}

module.exports = { createFileBridge, AUDIO_EXTENSIONS };
