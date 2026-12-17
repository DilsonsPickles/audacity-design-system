/**
 * THE MASTER'S AUTOMATION LANES (2026-12-16, "Have we done enough to weave
 * this back into master track? The whole exercise was to explore how we'd
 * deal with master effects" → "you tell me"): the master row keeps its
 * volume line as its body, and takes LANES under it for its effects'
 * parameters — the tracks' lanes, owned by the master. Same actions, the
 * owner `'master'` where a track's index goes.
 */
import { describe, it, expect } from 'vitest';
import { tracksReducer, initialState, hasUnsavedChanges, type TracksState, type TracksAction } from '../TracksContext';
import { masterTrackOf, readMasterTrack } from '../../utils/masterTrack';
import { selectedLaneOf } from '../../utils/automationLanes';

const run = (s: TracksState, ...actions: TracksAction[]) => actions.reduce(tracksReducer, s);
const reverb = { id: 'reverb', name: 'Reverb', enabled: true };
const withReverb = () => run(initialState, { type: 'ADD_MASTER_EFFECT', payload: reverb });
const add = (param?: `fx:${number}:${string}`): TracksAction => ({ type: 'ADD_AUTOMATION_LANE', payload: { trackIndex: 'master', ...(param ? { param } : {}) } });
const points = (param: `fx:${number}:${string}`, pts: { time: number; db: number }[]): TracksAction =>
  ({ type: 'SET_AUTOMATION_POINTS', payload: { trackIndex: 'master', param, points: pts } });

describe('the master\'s automation lanes', () => {
  it('a master effect gets an instance id, so its parameters can be named', () => {
    const s = run(withReverb(), { type: 'ADD_MASTER_EFFECT', payload: reverb });
    expect(s.masterEffects.map((e) => e.instanceId)).toEqual([1, 2]);
    // …and so do master effects that arrive without one
    const loaded = run(initialState, { type: 'SET_MASTER_EFFECTS', payload: [reverb, reverb] });
    expect(loaded.masterEffects.map((e) => e.instanceId)).toEqual([1, 2]);
  });

  it('Add automation lane adds an empty lane to the master, which starts with none', () => {
    expect(initialState.masterLanes).toEqual([]);
    const s = run(withReverb(), add(), add());
    expect(s.masterLanes).toEqual([{ id: 1 }, { id: 2 }]);
    expect(s.tracks).toBe(initialState.tracks);
  });

  it('a lane shows a parameter of a master effect, or the master\'s Volume; pan and effects the master has not got are refused', () => {
    const s = run(withReverb(), add());
    const set = (param: string): TracksAction => ({ type: 'SET_AUTOMATION_LANE_PARAM', payload: { trackIndex: 'master', laneId: 1, param: param as 'volume' } });
    expect(run(s, set('fx:1:wet')).masterLanes).toEqual([{ id: 1, param: 'fx:1:wet' }]);
    expect(run(s, set('volume')).masterLanes).toEqual([{ id: 1, param: 'volume' }]);
    // The master has no pan
    expect(run(s, set('pan'))).toBe(s);
    expect(run(s, set('fx:9:wet'))).toBe(s);
  });

  it('a lane\'s points are the master\'s own curve: an edit, undoable and unsaved; the volume line is untouched', () => {
    const base = run(withReverb(), { type: 'SET_MASTER_ENVELOPE', payload: [{ time: 1, db: -3 }] }, add('fx:1:wet'));
    const s = run(base, points('fx:1:wet', [{ time: 4, db: 20 }, { time: 2, db: 80 }]));
    expect(s.masterAutomation).toEqual({ 'fx:1:wet': [{ time: 2, db: 80 }, { time: 4, db: 20 }] });
    expect(s.masterEnvelope).toEqual([{ time: 1, db: -3 }]);
    expect(hasUnsavedChanges(s)).toBe(true);
    const back = run(s, { type: 'UNDO' });
    expect(back.masterAutomation).toEqual({});
    expect(back.masterLanes).toEqual([{ id: 1, param: 'fx:1:wet' }]);
    expect(run(back, { type: 'REDO' }).masterAutomation).toEqual(s.masterAutomation);
    // A parameter the master has not got is refused
    expect(run(base, points('fx:7:wet', [{ time: 0, db: 1 }]))).toBe(base);
  });

  it('removing a lane takes its points with it, as the last lane showing them; one undo brings both back', () => {
    const s = run(withReverb(), add('fx:1:wet'), add('fx:1:wet'), points('fx:1:wet', [{ time: 2, db: 50 }]));
    const one = run(s, { type: 'REMOVE_AUTOMATION_LANE', payload: { trackIndex: 'master', laneId: 1 } });
    expect(one.masterLanes.map((l) => l.id)).toEqual([2]);
    expect(one.masterAutomation['fx:1:wet']).toEqual([{ time: 2, db: 50 }]);
    const none = run(one, { type: 'REMOVE_AUTOMATION_LANE', payload: { trackIndex: 'master', laneId: 2 } });
    expect(none.masterLanes).toEqual([]);
    expect(none.masterAutomation).toEqual({});
    const back = run(none, { type: 'UNDO' });
    expect(back.masterLanes.map((l) => l.id)).toEqual([2]);
    expect(back.masterAutomation['fx:1:wet']).toEqual([{ time: 2, db: 50 }]);
  });

  it('removing the master effect empties the lanes that showed its parameters and drops their curves', () => {
    const s = run(withReverb(), { type: 'ADD_MASTER_EFFECT', payload: reverb },
      add('fx:1:wet'), add('fx:2:wet'), points('fx:1:wet', [{ time: 2, db: 50 }]), points('fx:2:wet', [{ time: 3, db: 10 }]),
      { type: 'REMOVE_MASTER_EFFECT', payload: 0 });
    expect(s.masterLanes).toEqual([{ id: 1 }, { id: 2, param: 'fx:2:wet' }]);
    expect(s.masterAutomation).toEqual({ 'fx:2:wet': [{ time: 3, db: 10 }] });
  });

  it('folding and resizing are the view: no undo step, and an undo keeps them; reorder and colour are edits', () => {
    const s = run(withReverb(), add('fx:1:wet'), add());
    const viewed = run(s,
      { type: 'SET_AUTOMATION_LANE_HEIGHT', payload: { trackIndex: 'master', laneId: 1, height: 120 } },
      { type: 'SET_AUTOMATION_LANES_COLLAPSED', payload: { trackIndex: 'master', collapsed: true } });
    expect(viewed.past).toHaveLength(s.past.length);
    expect(viewed.masterLanes[0].height).toBe(120);
    expect(viewed.masterLanesCollapsed).toBe(true);
    const moved = run(viewed, { type: 'MOVE_AUTOMATION_LANE', payload: { trackIndex: 'master', laneId: 1, beforeLaneId: null } },
      { type: 'SET_AUTOMATION_LANE_COLOR', payload: { trackIndex: 'master', laneId: 2, color: 'red' } });
    expect(moved.masterLanes.map((l) => l.id)).toEqual([2, 1]);
    expect(moved.masterLanes[0].color).toBe('red');
    const back = run(moved, { type: 'UNDO' }, { type: 'UNDO' });
    expect(back.masterLanes.map((l) => l.id)).toEqual([1, 2]);
    // The view survives the undo
    expect(back.masterLanes[0].height).toBe(120);
    expect(back.masterLanesCollapsed).toBe(true);
    // Adding a lane unfolds: what was asked for is seen
    expect(run(back, add()).masterLanesCollapsed).toBe(false);
  });

  it('is saved with the master row and read back, a −∞ point through JSON\'s null', () => {
    const s = run(withReverb(), add('fx:1:wet'), add(), points('fx:1:wet', [{ time: 1, db: 0 }, { time: 2, db: 100 }]),
      { type: 'SET_AUTOMATION_LANE_HEIGHT', payload: { trackIndex: 'master', laneId: 2, height: 90 } });
    const saved = JSON.parse(JSON.stringify(masterTrackOf(s)));
    const read = readMasterTrack(saved);
    expect(read.lanes).toEqual([{ id: 1, param: 'fx:1:wet' }, { id: 2, height: 90 }]);
    expect(read.automation).toEqual({ 'fx:1:wet': [{ time: 1, db: 0 }, { time: 2, db: 100 }] });
    const loaded = run(initialState, { type: 'LOAD_MASTER_TRACK', payload: read });
    expect(loaded.masterLanes).toEqual(read.lanes);
    expect(loaded.masterAutomation).toEqual(read.automation);
    // A master row saved before lanes reads as none
    expect(readMasterTrack({ envelope: [], show: true, height: 64 }).lanes).toEqual([]);
  });

  it('a master lane is selected like a track\'s: no track is, and any other selection lets it go', () => {
    const base = run({ ...withReverb(), showMasterTrack: true, tracks: [{ id: 5, name: 'A', clips: [] }], selectedTrackIndices: [0] }, add('fx:1:wet'), add());
    const s = run(base, { type: 'SELECT_AUTOMATION_LANE', payload: { trackIndex: 'master', laneId: 2 } });
    expect(selectedLaneOf(s)).toEqual({ trackIndex: 'master', laneId: 2 });
    expect(s.selectedTrackIndices).toEqual([]);
    expect(selectedLaneOf(run(s, { type: 'SELECT_TRACK', payload: 0 }))).toBeNull();
    // Hidden with its row, or folded away, it is not selected
    expect(selectedLaneOf(run(s, { type: 'SET_SHOW_MASTER_TRACK', payload: false }))).toBeNull();
    expect(selectedLaneOf(run(s, { type: 'SET_AUTOMATION_LANES_COLLAPSED', payload: { trackIndex: 'master', collapsed: true } }))).toBeNull();
    // A lane that is not there is not selected
    expect(selectedLaneOf(run(base, { type: 'SELECT_AUTOMATION_LANE', payload: { trackIndex: 'master', laneId: 9 } }))).toBeNull();
  });
});

// 2026-12-17, "So... volume automation is on by default?" → "But why have it
// on anyway?" → "Yes, build that": the master's VOLUME is a lane like any
// other — none until it is asked for. Its points are still the master's own
// volume line (`masterEnvelope`), which is what plays and what is saved.
describe('the master\'s volume automation is a lane, added on request', () => {
  const volumeLane: TracksAction = { type: 'ADD_AUTOMATION_LANE', payload: { trackIndex: 'master', param: 'volume' } };
  const volumePoints = (pts: { time: number; db: number }[]): TracksAction =>
    ({ type: 'SET_AUTOMATION_POINTS', payload: { trackIndex: 'master', param: 'volume', points: pts } });

  it('the master starts with no volume lane; adding one needs no effect', () => {
    expect(initialState.masterLanes).toEqual([]);
    expect(run(initialState, volumeLane).masterLanes).toEqual([{ id: 1, param: 'volume' }]);
  });

  it('its points are the master\'s volume line — what plays — and never a second curve', () => {
    const s = run(initialState, volumeLane, volumePoints([{ time: 2, db: -6 }, { time: 1, db: 0 }]));
    expect(s.masterEnvelope).toEqual([{ time: 1, db: 0 }, { time: 2, db: -6 }]);
    expect(s.masterAutomation).toEqual({});
    expect(hasUnsavedChanges(s)).toBe(true);
    const back = run(s, { type: 'UNDO' });
    expect(back.masterEnvelope).toEqual([]);
    expect(back.masterLanes).toEqual([{ id: 1, param: 'volume' }]);
  });

  it('removing the lane takes the volume points with it; one undo brings both back', () => {
    const s = run(initialState, volumeLane, volumePoints([{ time: 1, db: -6 }]));
    const gone = run(s, { type: 'REMOVE_AUTOMATION_LANE', payload: { trackIndex: 'master', laneId: 1 } });
    expect(gone.masterLanes).toEqual([]);
    expect(gone.masterEnvelope).toEqual([]);
    const back = run(gone, { type: 'UNDO' });
    expect(back.masterLanes).toEqual([{ id: 1, param: 'volume' }]);
    expect(back.masterEnvelope).toEqual([{ time: 1, db: -6 }]);
  });

  it('an effect lane\'s edit leaves the volume line as it was', () => {
    const base = run(withReverb(), volumeLane, volumePoints([{ time: 1, db: -6 }]), add('fx:1:wet'));
    const s = run(base, points('fx:1:wet', [{ time: 3, db: 50 }]));
    expect(s.masterEnvelope).toBe(base.masterEnvelope);
    expect(s.masterAutomation).toEqual({ 'fx:1:wet': [{ time: 3, db: 50 }] });
  });

  it('a save keeps the lane; a project saved before, with volume points and no lane, opens WITH the lane, so nothing plays unseen', () => {
    const s = run(initialState, volumeLane, volumePoints([{ time: 1, db: -6 }]));
    const read = readMasterTrack(JSON.parse(JSON.stringify(masterTrackOf(s))));
    expect(read.lanes).toEqual([{ id: 1, param: 'volume' }]);
    expect(read.envelope).toEqual([{ time: 1, db: -6 }]);
    expect(read.automation).toEqual({});
    // Saved before the lane existed: the points get one, first
    const older = readMasterTrack({ envelope: [{ time: 1, db: -6 }], show: true, height: 64, lanes: [{ id: 1, param: 'fx:1:wet' }] });
    expect(older.lanes).toEqual([{ id: 2, param: 'volume' }, { id: 1, param: 'fx:1:wet' }]);
    // No points, no lane
    expect(readMasterTrack({ envelope: [], show: true, height: 64 }).lanes).toEqual([]);
    // The master still has no pan
    expect(readMasterTrack({ envelope: [], lanes: [{ id: 1, param: 'pan' }] }).lanes).toEqual([{ id: 1 }]);
  });
});
