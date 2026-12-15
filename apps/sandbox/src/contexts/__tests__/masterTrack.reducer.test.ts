/**
 * The master row's state: the master volume automation is on the undo
 * chain (beside the tracks, never trampling them); showing the row and its
 * height are the view, not the document.
 */
import { describe, it, expect } from 'vitest';
import {
  tracksReducer,
  initialState,
  hasUnsavedChanges,
  type Track,
  type TracksState,
  type TracksAction,
} from '../TracksContext';

const seed = (): TracksState => ({
  ...initialState,
  tracks: [{ id: 1, name: 'T', clips: [{ id: 1, name: 'A', start: 0, duration: 4, envelopePoints: [] } as Track['clips'][number]] }],
});
const run = (s: TracksState, ...actions: TracksAction[]) => actions.reduce(tracksReducer, s);
const fade = [{ time: 2, db: 0 }, { time: 6, db: -Infinity }];
const setMaster = (payload: { time: number; db: number }[]): TracksAction => ({ type: 'SET_MASTER_ENVELOPE', payload });
const clipEdit: TracksAction = { type: 'UPDATE_CLIP_ENVELOPE_POINTS', payload: { trackIndex: 0, clipId: 1, envelopePoints: [{ time: 1, db: -6 }] } };
const clipPoints = (s: TracksState) => s.tracks[0].clips[0].envelopePoints;

describe('the master volume automation', () => {
  it('starts empty, hidden, at the default height', () => {
    expect(initialState.masterEnvelope).toEqual([]);
    expect(initialState.showMasterTrack).toBe(false);
    expect(initialState.masterTrackHeight).toBe(64);
  });

  it('is an edit: one undo entry, the project unsaved; undo and redo bring it back', () => {
    let s = run(seed(), setMaster(fade));
    expect(s.masterEnvelope).toEqual(fade);
    expect(s.past).toHaveLength(1);
    expect(hasUnsavedChanges(s)).toBe(true);
    s = run(s, { type: 'UNDO' });
    expect(s.masterEnvelope).toEqual([]);
    expect(hasUnsavedChanges(s)).toBe(false);
    s = run(s, { type: 'REDO' });
    expect(s.masterEnvelope).toEqual(fade);
  });

  it('a drag of the line is one undo entry', () => {
    const s = run(seed(), setMaster([{ time: 1, db: 0 }]), setMaster([{ time: 1, db: -3 }]), setMaster([{ time: 1, db: -6 }]));
    expect(s.past).toHaveLength(1);
    expect(run(s, { type: 'UNDO' }).masterEnvelope).toEqual([]);
  });

  it('a master edit then a clip edit: each undo takes back its own', () => {
    let s = run(seed(), setMaster(fade), clipEdit);
    s = run(s, { type: 'UNDO' });
    expect(clipPoints(s)).toEqual([]);
    expect(s.masterEnvelope).toEqual(fade);
    s = run(s, { type: 'UNDO' });
    expect(s.masterEnvelope).toEqual([]);
    s = run(s, { type: 'REDO' }, { type: 'REDO' });
    expect(s.masterEnvelope).toEqual(fade);
    expect(clipPoints(s)).toEqual([{ time: 1, db: -6 }]);
  });

  it('a clip edit then a master edit: each undo takes back its own', () => {
    let s = run(seed(), clipEdit, setMaster(fade));
    s = run(s, { type: 'UNDO' });
    expect(s.masterEnvelope).toEqual([]);
    expect(clipPoints(s)).toEqual([{ time: 1, db: -6 }]);
    s = run(s, { type: 'UNDO' });
    expect(clipPoints(s)).toEqual([]);
    s = run(s, { type: 'REDO' });
    expect(clipPoints(s)).toEqual([{ time: 1, db: -6 }]);
    expect(s.masterEnvelope).toEqual([]);
  });

  it('inside an undo gesture: cancel puts it back, end pushes one entry', () => {
    let s = run(seed(), { type: 'BEGIN_UNDO_GESTURE' }, setMaster(fade), clipEdit);
    expect(s.past).toHaveLength(0);
    const cancelled = run(s, { type: 'CANCEL_UNDO_GESTURE' });
    expect(cancelled.masterEnvelope).toEqual([]);
    expect(clipPoints(cancelled)).toEqual([]);
    s = run(s, { type: 'END_UNDO_GESTURE' });
    expect(s.past).toHaveLength(1);
    s = run(s, { type: 'UNDO' });
    expect(s.masterEnvelope).toEqual([]);
    expect(clipPoints(s)).toEqual([]);
  });

  it('a gesture that only moved the master still pushes its entry', () => {
    let s = run(seed(), { type: 'BEGIN_UNDO_GESTURE' }, setMaster(fade), { type: 'END_UNDO_GESTURE' });
    expect(s.past).toHaveLength(1);
    s = run(s, { type: 'UNDO' });
    expect(s.masterEnvelope).toEqual([]);
  });
});

describe('showing the row and its height', () => {
  it('are not edits: no undo entry, the project stays saved', () => {
    const s = run(seed(), { type: 'SET_SHOW_MASTER_TRACK', payload: true }, { type: 'SET_MASTER_TRACK_HEIGHT', payload: 200 });
    expect(s.showMasterTrack).toBe(true);
    expect(s.masterTrackHeight).toBe(200);
    expect(s.past).toHaveLength(0);
    expect(hasUnsavedChanges(s)).toBe(false);
  });

  it('the height stays between 58 (a collapsed track\'s 44px card + its 12px and 2px insets) and 400', () => {
    expect(run(seed(), { type: 'SET_MASTER_TRACK_HEIGHT', payload: 10 }).masterTrackHeight).toBe(58);
    expect(run(seed(), { type: 'SET_MASTER_TRACK_HEIGHT', payload: 900 }).masterTrackHeight).toBe(400);
  });

  it('undo after showing the row leaves it shown', () => {
    let s = run(seed(), setMaster(fade), { type: 'SET_SHOW_MASTER_TRACK', payload: true });
    s = run(s, { type: 'UNDO' });
    expect(s.showMasterTrack).toBe(true);
    expect(s.masterEnvelope).toEqual([]);
  });

  it('loading a project replaces all three and clears nothing else', () => {
    const s = run(seed(), { type: 'LOAD_MASTER_TRACK', payload: { envelope: fade, show: true, height: 80 } });
    expect(s.masterEnvelope).toEqual(fade);
    expect(s.showMasterTrack).toBe(true);
    expect(s.masterTrackHeight).toBe(80);
    expect(s.past).toHaveLength(0);
    expect(hasUnsavedChanges(s)).toBe(false);
  });

  it('a project loaded with SET_TRACKS drops the master history with the rest', () => {
    let s = run(seed(), setMaster(fade));
    s = run(s, { type: 'SET_TRACKS', payload: s.tracks });
    expect(s.past).toHaveLength(0);
    s = run(s, { type: 'UNDO' });
    expect(s.masterEnvelope).toEqual(fade);
  });
});
