// THE RECOVERY FOLDER (2026-12-09, "Now do the recovery folder for unsaved
// audio"): audio that is in no project file yet — a recording, an import, a
// generated tone — is written here as it is made, a WAV per clip in a folder
// per project (userData/project-recovery/<project>/<clip>.wav), so a reload
// or a crash brings it back with the project's draft. A save to the
// project's file clears its folder: the audio is in the file then.
//
// It is this process's own folder: the page names a project and a clip by
// id, and an id that is not a plain name is refused.
const fs = require('node:fs/promises');
const path = require('node:path');

const PLAIN_NAME = /^[A-Za-z0-9_-][A-Za-z0-9._-]{0,119}$/;
const plain = (id) => {
  const name = String(id ?? '');
  if (!PLAIN_NAME.test(name) || name.includes('..')) throw new Error('bad-id');
  return name;
};
const gone = (error) => error && error.code === 'ENOENT';

/** `deps`: { dir } — the folder the recovery folders are kept in */
function createProjectRecovery({ dir }) {
  const folderOf = (projectId) => path.join(dir, plain(projectId));

  return {
    /** One clip's audio, replaced whole */
    async write(projectId, clipId, bytes) {
      const folder = folderOf(projectId);
      const file = path.join(folder, `${plain(clipId)}.wav`);
      await fs.mkdir(folder, { recursive: true });
      const temporary = `${file}.${process.pid}.${Date.now()}.tmp`;
      try {
        await fs.writeFile(temporary, bytes);
        await fs.rename(temporary, file);
      } catch (error) {
        await fs.rm(temporary, { force: true });
        throw error;
      }
    },
    /** Everything kept for a project */
    async read(projectId) {
      const folder = folderOf(projectId);
      let names;
      try { names = await fs.readdir(folder); } catch (error) {
        if (gone(error)) return [];
        throw error;
      }
      const clips = [];
      for (const name of names) {
        if (!name.endsWith('.wav')) continue;
        clips.push({ clipId: name.slice(0, -4), bytes: await fs.readFile(path.join(folder, name)) });
      }
      return clips;
    },
    async clear(projectId) {
      await fs.rm(folderOf(projectId), { recursive: true, force: true });
    },
    /** Removes the folders of projects that no longer exist; how many went */
    async prune(keep) {
      const kept = new Set(Array.isArray(keep) ? keep.map(String) : []);
      let entries;
      try { entries = await fs.readdir(dir, { withFileTypes: true }); } catch (error) {
        if (gone(error)) return 0;
        throw error;
      }
      let removed = 0;
      for (const entry of entries) {
        if (!entry.isDirectory() || kept.has(entry.name)) continue;
        await fs.rm(path.join(dir, entry.name), { recursive: true, force: true });
        removed += 1;
      }
      return removed;
    },
  };
}

module.exports = { createProjectRecovery };
