/** The master row's saved form, read back from JSON. */
import { describe, it, expect } from 'vitest';
import { readMasterTrack, masterTrackOf, DEFAULT_MASTER_TRACK } from '../masterTrack';

describe('the saved master row', () => {
  it('a −∞ point survives JSON (which writes it as null)', () => {
    const saved = JSON.parse(JSON.stringify({ envelope: [{ time: 3, db: -Infinity }, { time: 1, db: -6 }], show: true, height: 80 }));
    const read = readMasterTrack(saved);
    expect(read.envelope).toEqual([{ time: 1, db: -6 }, { time: 3, db: -Infinity }]);
    expect(read.show).toBe(true);
    expect(read.height).toBe(80);
  });

  it('nothing saved is the default', () => {
    expect(readMasterTrack(undefined)).toEqual(DEFAULT_MASTER_TRACK);
    expect(DEFAULT_MASTER_TRACK).toEqual({ envelope: [], show: false, height: 64, lanes: [], automation: {}, lanesCollapsed: false });
  });

  it('a malformed field falls back to the default field by field', () => {
    expect(readMasterTrack({ envelope: 'x', show: true, height: 'tall' })).toEqual({ envelope: [], show: true, height: 64, lanes: [], automation: {}, lanesCollapsed: false });
    expect(readMasterTrack({ envelope: [{ time: 'a', db: 0 }, { time: 2, db: 0 }, null], height: 900 }))
      // …and the points that survive get a Volume lane to be seen in
      .toEqual({ envelope: [{ time: 2, db: 0 }], show: false, height: 400, lanes: [{ id: 1, param: 'volume' }], automation: {}, lanesCollapsed: false });
  });

  it('is read from the state', () => {
    expect(masterTrackOf({ masterEnvelope: [{ time: 1, db: 0 }], showMasterTrack: true, masterTrackHeight: 90 }))
      .toEqual({ envelope: [{ time: 1, db: 0 }], show: true, height: 90, lanes: [], automation: {}, lanesCollapsed: false });
  });
});
