// PROJECTS ARE FILES (2026-12-09, "can't we just write project files to disk
// so we can actually save projects properly?"): this process writes and
// reads `.audacityweb` project files, and ONLY at paths the user picked in a
// native dialog (Save as, Open). The picked paths are kept here
// (userData/project-files.json) so the recent projects open again after a
// relaunch; the renderer can name any path it likes and is refused one that
// was never picked.
const fs = require('node:fs/promises');
const path = require('node:path');

const EXTENSION = '.audacityweb';
const nameOf = (file) => path.basename(file, EXTENSION);
const withExtension = (file) => (file.toLowerCase().endsWith(EXTENSION) ? file : `${file}${EXTENSION}`);
const refuse = (code) => { throw new Error(code); };

/** `deps`: { storeFile, showSaveDialog(defaultName) → path | null, showOpenDialog() → path | null } */
function createProjectFiles({ storeFile, showSaveDialog, showOpenDialog }) {
  let granted = null;
  const load = async () => {
    if (granted) return granted;
    try {
      const stored = JSON.parse(await fs.readFile(storeFile, 'utf8'));
      granted = new Set(Array.isArray(stored) ? stored.filter((p) => typeof p === 'string') : []);
    } catch { granted = new Set(); }
    return granted;
  };
  const store = async () => {
    await fs.mkdir(path.dirname(storeFile), { recursive: true });
    await fs.writeFile(storeFile, JSON.stringify([...granted]));
  };
  const grant = async (file) => { (await load()).add(file); await store(); };
  const allowed = async (target) => {
    if (typeof target !== 'string' || !(await load()).has(target)) refuse('not-allowed');
    return target;
  };

  return {
    /** Save as: where to — nothing is written yet */
    async chooseSave(name) {
      const picked = await showSaveDialog(`${String(name || 'Untitled')}${EXTENSION}`);
      if (!picked) return null;
      const file = withExtension(picked);
      await grant(file);
      return { path: file, name: nameOf(file) };
    },
    async chooseOpen() {
      const file = await showOpenDialog();
      if (!file) return null;
      await grant(file);
      return { path: file, name: nameOf(file) };
    },
    /** The whole file, replaced in one step: written beside itself, then
     *  renamed over — a save that fails half-way leaves the old file */
    async write(target, bytes) {
      const file = await allowed(target);
      const temporary = `${file}.${process.pid}.${Date.now()}.tmp`;
      try {
        await fs.writeFile(temporary, bytes);
        await fs.rename(temporary, file);
      } catch (error) {
        await fs.rm(temporary, { force: true });
        throw error;
      }
      return { path: file, name: nameOf(file) };
    },
    async read(target) {
      const file = await allowed(target);
      try { return await fs.readFile(file); } catch (error) {
        if (error && error.code === 'ENOENT') refuse('not-found');
        throw error;
      }
    },
    /** Which of these picked files are still there */
    async exists(targets) {
      const known = await load();
      return Promise.all((Array.isArray(targets) ? targets : []).map(async (t) => {
        if (!known.has(t)) return false;
        try { await fs.access(t); return true; } catch { return false; }
      }));
    },
    /** A new name, in the same folder; never over another file */
    async rename(target, name) {
      const file = await allowed(target);
      const clean = String(name ?? '').trim();
      if (!clean || clean !== path.basename(clean) || clean.startsWith('.')) refuse('bad-name');
      const next = path.join(path.dirname(file), withExtension(clean));
      if (next === file) return { path: file, name: nameOf(file) };
      try { await fs.access(next); refuse('exists'); } catch (error) {
        if (error && error.message === 'exists') throw error;
      }
      await fs.rename(file, next);
      granted.delete(file);
      await grant(next);
      return { path: next, name: nameOf(next) };
    },
    /** Off the list; the file stays where it is */
    async forget(target) {
      (await load()).delete(target);
      await store();
    },
  };
}

module.exports = { createProjectFiles, PROJECT_FILE_EXTENSION: EXTENSION };
