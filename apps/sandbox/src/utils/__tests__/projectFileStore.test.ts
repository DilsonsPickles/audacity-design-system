import 'fake-indexeddb/auto';
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { clearAllProjects, getProject, saveProject, updateProject } from '../projectDatabase';
import { writeProjectFile, loadLocalProject, displayPath, untitledName, bytesToBlob, type ProjectFilesApi } from '../projectFileStore';
import { readProjectFile } from '../../lib/projectFile';
import { clipsNeedingRecovery, forgetProjectAudio } from '../audioRecovery';

// A project's file, from the page's side (2026-12-09): the bridge is the
// main process's — here it is a map of paths to bytes.
const disk = new Map<string, Uint8Array>();
const api: ProjectFilesApi = {
  chooseSave: async () => null,
  chooseOpen: async () => null,
  write: async (path, bytes) => { disk.set(path, bytes); return { path, name: path.split('/').pop()!.replace(/\.audacityweb$/, '') }; },
  read: async (path) => { const b = disk.get(path); if (!b) throw new Error('not-found'); return b; },
  exists: async (paths) => paths.map((p) => disk.has(p)),
  rename: async (path, name) => ({ path, name }),
  forget: async () => {},
  reveal: async () => {},
};
// …and the recovery folder: project id → clip id → bytes
const recovery = new Map<string, Map<string, Uint8Array>>();
const withRecovery: ProjectFilesApi = {
  ...api,
  recoveryWrite: async (projectId, clipId, bytes) => { (recovery.get(projectId) ?? recovery.set(projectId, new Map()).get(projectId)!).set(clipId, bytes); },
  recoveryRead: async (projectId) => [...(recovery.get(projectId) ?? [])].map(([clipId, bytes]) => ({ clipId, bytes })),
  recoveryClear: async (projectId) => { recovery.delete(projectId); },
  recoveryPrune: async () => 0,
};
const wav = () => new Uint8Array([1, 2, 3, 4]).buffer;
const content = (tracks: unknown[]) => ({ tracks, masterEffects: [], playheadPosition: 2, audioBuffers: { '7': wav() } });
const row = (id: string) => ({ id, title: 'Untitled', dateCreated: 1, dateModified: 1, isCloudProject: false, untitled: true });

beforeEach(async () => { disk.clear(); recovery.clear(); forgetProjectAudio('p'); await clearAllProjects(); window.electronProjectFiles = api; });
afterEach(() => { delete window.electronProjectFiles; });

describe('a project\'s file', () => {
  it('saving writes the whole project to the path, audio included', async () => {
    await saveProject(row('p'));
    await writeProjectFile(api, 'p', '/music/Song.audacityweb', content([{ id: 1, clips: [] }]));
    const bundle = await readProjectFile(bytesToBlob(disk.get('/music/Song.audacityweb')!));
    expect(bundle.tracks).toEqual([{ id: 1, clips: [] }]);
    expect(bundle.playheadPosition).toBe(2);
    expect(new Uint8Array(bundle.audioBuffers['7'])).toEqual(new Uint8Array([1, 2, 3, 4]));
  });

  it('the stored row then names the file, takes its name, is neither untitled nor unsaved, and holds no audio', async () => {
    await saveProject({ ...row('p'), data: { tracks: [], playheadPosition: 0, audioBuffers: { '7': wav() } } });
    await writeProjectFile(api, 'p', '/music/Song.audacityweb', content([{ id: 1 }]));
    const stored = await getProject('p');
    expect(stored).toMatchObject({ title: 'Song', filePath: '/music/Song.audacityweb', untitled: false, unsaved: false });
    expect(stored?.data?.tracks).toEqual([{ id: 1 }]);
    expect(stored?.data?.audioBuffers).toBeUndefined();
  });

  it('a project with a file opens FROM the file, not from the row', async () => {
    await saveProject(row('p'));
    await writeProjectFile(api, 'p', '/music/Song.audacityweb', content([{ id: 1, name: 'in the file' }]));
    await updateProject('p', (r) => ({ ...r, data: { tracks: [{ id: 9, name: 'stale row' }], playheadPosition: 0 } }));
    const opened = await loadLocalProject('p');
    expect(opened?.data?.tracks).toEqual([{ id: 1, name: 'in the file' }]);
    expect(new Uint8Array(opened!.data!.audioBuffers!['7'])).toEqual(new Uint8Array([1, 2, 3, 4]));
  });

  it('one with unsaved edits opens with the edits, and the file\'s audio', async () => {
    await saveProject(row('p'));
    await writeProjectFile(api, 'p', '/music/Song.audacityweb', content([{ id: 1 }]));
    await updateProject('p', (r) => ({ ...r, unsaved: true, data: { tracks: [{ id: 1 }, { id: 2, name: 'edited since' }], playheadPosition: 5 } }));
    const opened = await loadLocalProject('p');
    expect(opened?.data?.tracks).toHaveLength(2);
    expect(opened?.unsaved).toBe(true);
    expect(new Uint8Array(opened!.data!.audioBuffers!['7'])).toEqual(new Uint8Array([1, 2, 3, 4]));
  });

  it('a file that has gone says so', async () => {
    await saveProject({ ...row('p'), untitled: false, filePath: '/music/Gone.audacityweb' });
    await expect(loadLocalProject('p')).rejects.toThrow('not-found');
  });

  it('a project with no file opens from the row, as before — and so does every project in the browser', async () => {
    await saveProject({ ...row('p'), data: { tracks: [{ id: 3 }], playheadPosition: 1 } });
    expect((await loadLocalProject('p'))?.data?.tracks).toEqual([{ id: 3 }]);
    await writeProjectFile(api, 'p', '/music/Song.audacityweb', content([{ id: 1 }]));
    delete window.electronProjectFiles;
    expect((await loadLocalProject('p'))?.data?.tracks).toEqual([{ id: 1 }]);
  });

  it('updateProject changes a row in one step, and leaves a missing one alone', async () => {
    await saveProject(row('p'));
    expect((await updateProject('p', (r) => ({ ...r, title: 'Renamed' })))?.title).toBe('Renamed');
    expect((await getProject('p'))?.title).toBe('Renamed');
    expect(await updateProject('nope', (r) => r)).toBeNull();
  });

  it('names: the home folder reads as ~, and new projects are Untitled, Untitled 2, …', () => {
    expect(displayPath('/Users/someone/Music/Song.audacityweb')).toBe('~/Music/Song.audacityweb');
    expect(displayPath('/Volumes/Disk/Song.audacityweb')).toBe('/Volumes/Disk/Song.audacityweb');
    expect(untitledName([])).toBe('Untitled');
    expect(untitledName(['Untitled', 'Untitled 2', 'Song'])).toBe('Untitled 3');
  });

  // THE RECOVERY FOLDER (2026-12-09): audio in no project file yet
  describe('with the recovery folder', () => {
    beforeEach(() => { window.electronProjectFiles = withRecovery; });
    const take = new Uint8Array([9, 9]);

    it('a project never saved to a file opens with the audio kept for it', async () => {
      await saveProject({ ...row('p'), data: { tracks: [{ id: 1, clips: [{ id: 50 }] }], playheadPosition: 0 } });
      await withRecovery.recoveryWrite!('p', '50', take);
      const opened = await loadLocalProject('p');
      expect(new Uint8Array(opened!.data!.audioBuffers!['50'])).toEqual(take);
      expect(opened?.data?.tracks).toHaveLength(1);
    });

    it('an unsaved project with a file opens with the file\'s audio AND what was recorded since', async () => {
      await saveProject(row('p'));
      await writeProjectFile(withRecovery, 'p', '/music/Song.audacityweb', content([{ id: 1, clips: [{ id: 7 }] }]));
      await updateProject('p', (r) => ({ ...r, unsaved: true, data: { tracks: [{ id: 1, clips: [{ id: 7 }, { id: 50 }] }], playheadPosition: 0 } }));
      await withRecovery.recoveryWrite!('p', '50', take);
      const opened = await loadLocalProject('p');
      expect(Object.keys(opened!.data!.audioBuffers!).sort()).toEqual(['50', '7']);
      expect(new Uint8Array(opened!.data!.audioBuffers!['50'])).toEqual(take);
    });

    it('what a project opens with is not written to the folder again', async () => {
      await saveProject({ ...row('p'), data: { tracks: [{ id: 1, clips: [{ id: 50 }] }], playheadPosition: 0 } });
      await withRecovery.recoveryWrite!('p', '50', take);
      const opened = await loadLocalProject('p');
      expect(clipsNeedingRecovery('p', opened!.data!.tracks, ['50', '51'])).toEqual([]);
      expect(clipsNeedingRecovery('p', [{ id: 1, clips: [{ id: 50 }, { id: 51 }] }], ['50', '51'])).toEqual(['51']);
    });

    it('a save to the file empties the folder: the audio is in the file', async () => {
      await saveProject(row('p'));
      await withRecovery.recoveryWrite!('p', '7', take);
      await writeProjectFile(withRecovery, 'p', '/music/Song.audacityweb', content([{ id: 1, clips: [{ id: 7 }] }]));
      expect(recovery.has('p')).toBe(false);
      expect(clipsNeedingRecovery('p', [{ id: 1, clips: [{ id: 7 }] }], ['7'])).toEqual([]);
    });

    it('a shell with no recovery folder (not yet restarted) opens and saves as before', async () => {
      window.electronProjectFiles = api;
      await saveProject({ ...row('p'), data: { tracks: [{ id: 3 }], playheadPosition: 1 } });
      expect((await loadLocalProject('p'))?.data?.tracks).toEqual([{ id: 3 }]);
      await writeProjectFile(api, 'p', '/music/Song.audacityweb', content([{ id: 1 }]));
      expect(disk.has('/music/Song.audacityweb')).toBe(true);
    });
  });
});
