/** The master row travels in the project file. */
import { describe, it, expect } from 'vitest';
import { buildProjectFile, readProjectFile } from '../projectFile';
import { DEFAULT_MASTER_TRACK } from '../../utils/masterTrack';

const bundle = { title: 'Song', tracks: [], masterEffects: [], playheadPosition: 0, audioBuffers: {} };

describe('the master row in a project file', () => {
  it('comes back as it was saved, a −∞ point included', async () => {
    const masterTrack = { envelope: [{ time: 1, db: 0 }, { time: 5, db: -Infinity }], show: true, height: 200 };
    const read = await readProjectFile(await buildProjectFile({ ...bundle, masterTrack }));
    expect(read.masterTrack).toMatchObject(masterTrack);
    // Saved with volume points and no lane (before 2026-12-17): it opens
    // with a Volume lane, so the points are seen
    expect(read.masterTrack.lanes).toEqual([{ id: 1, param: 'volume' }]);
  });

  it('a file saved before the master row reads as the default', async () => {
    const read = await readProjectFile(await buildProjectFile(bundle));
    expect(read.masterTrack).toEqual(DEFAULT_MASTER_TRACK);
  });
});
