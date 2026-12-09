import 'fake-indexeddb/auto';
import { describe, it, expect, beforeEach } from 'vitest';
import { getProjects, getProject, saveProject, clearAllProjects } from '../projectDatabase';

// THE PROJECT LIST IS NAMES AND DATES, NOT THE PROJECTS (2026-12-09, found
// chasing the desktop out-of-memory crash): the list loaded every stored
// project whole — tracks, waveforms and audio — about 64 MB for 27
// projects, and the app kept up to three copies of it. A list entry now
// carries what Home and the tabs show, and how many tracks the project
// has; the project itself is read one at a time, by id.

const audio = () => new Uint8Array(4096).buffer;
const project = (id: string, tracks: unknown[]) => ({
  id,
  title: `Project ${id}`,
  dateCreated: 0,
  dateModified: 0,
  thumbnailUrl: `data:image/png;base64,${id}`,
  isCloudProject: false,
  data: { tracks, masterEffects: [], playheadPosition: 1.5, audioBuffers: { clip: audio() } },
});

beforeEach(async () => {
  await clearAllProjects();
});

describe('the project list', () => {
  it('lists what Home and the tabs show, without the project itself', async () => {
    await saveProject(project('a', [{ id: 1, clips: [{ waveform: [0.1, 0.2] }] }, { id: 2, clips: [] }]));
    const [entry] = await getProjects();
    expect(entry).toMatchObject({ id: 'a', title: 'Project a', thumbnailUrl: 'data:image/png;base64,a', isCloudProject: false });
    expect(typeof entry.dateModified).toBe('number');
    expect(typeof entry.dateCreated).toBe('number');
    expect('data' in entry).toBe(false);
  });

  it('says how many tracks each project has, so Home can still leave out an empty one', async () => {
    await saveProject(project('full', [{ id: 1 }, { id: 2 }, { id: 3 }]));
    await saveProject(project('empty', []));
    await saveProject({ ...project('bare', []), data: undefined });
    const byId = new Map((await getProjects()).map((p) => [p.id, p.trackCount]));
    expect(byId.get('full')).toBe(3);
    expect(byId.get('empty')).toBe(0);
    expect(byId.get('bare')).toBe(0);
  });

  it('is newest first, as before', async () => {
    await saveProject(project('old', []));
    await new Promise((r) => setTimeout(r, 5));
    await saveProject(project('new', []));
    expect((await getProjects()).map((p) => p.id)).toEqual(['new', 'old']);
  });

  it('a project read by its id is still whole', async () => {
    await saveProject(project('a', [{ id: 1 }]));
    const whole = await getProject('a');
    expect(whole?.data?.tracks).toEqual([{ id: 1 }]);
    expect(whole?.data?.playheadPosition).toBe(1.5);
    expect(whole?.data?.audioBuffers?.clip.byteLength).toBe(4096);
  });
});
