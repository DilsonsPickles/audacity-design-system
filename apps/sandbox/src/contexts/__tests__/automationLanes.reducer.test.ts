/**
 * AUTOMATION LANES (2026-12-15): a track's lanes are part of the track —
 * adding, editing and removing them are edits (undoable, unsaved); hiding
 * and resizing them are the view (never undone, as track height is not).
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
  tracks: [
    { id: 1, name: 'A', clips: [] as Track['clips'] },
    { id: 2, name: 'B', clips: [] as Track['clips'] },
  ],
});
const run = (s: TracksState, ...actions: TracksAction[]) => actions.reduce(tracksReducer, s);
const add: TracksAction = { type: 'ADD_AUTOMATION_LANE', payload: { trackIndex: 0, param: 'volume' } };
const points = (p: { time: number; db: number }[]): TracksAction => ({
  type: 'SET_AUTOMATION_POINTS', payload: { trackIndex: 0, param: 'volume', points: p },
});
const lanes = (s: TracksState, i = 0) => s.tracks[i].automationLanes ?? [];

describe('automation lanes', () => {
  it('Add automation adds a lane for the parameter, empty and shown', () => {
    const s = run(seed(), add);
    expect(lanes(s)).toEqual([{ param: 'volume', points: [] }]);
    expect(lanes(s, 1)).toEqual([]);
  });

  it('adding a parameter that already has a lane shows that lane rather than adding a second', () => {
    const s = run(seed(), add, { type: 'SET_AUTOMATION_LANE_HIDDEN', payload: { trackIndex: 0, param: 'volume', hidden: true } }, add);
    expect(lanes(s)).toHaveLength(1);
    expect(lanes(s)[0].hidden).toBeFalsy();
  });

  it('points are kept in time order, and an edit is undoable and unsaved', () => {
    const s = run(seed(), add, points([{ time: 4, db: -6 }, { time: 1, db: 0 }]));
    expect(lanes(s)[0].points.map((p) => p.time)).toEqual([1, 4]);
    expect(hasUnsavedChanges(s)).toBe(true);
    const undone = run(s, { type: 'UNDO' });
    expect(lanes(undone)[0].points).toEqual([]);
  });

  it('a drag is one undo step', () => {
    const s = run(seed(), add, points([{ time: 1, db: 0 }]), points([{ time: 1, db: -3 }]), points([{ time: 1, db: -6 }]));
    expect(lanes(run(s, { type: 'UNDO' }))[0].points).toEqual([]);
  });

  it('Remove lane deletes the lane and its points; undo brings them back', () => {
    const s = run(seed(), add, points([{ time: 1, db: -6 }]), { type: 'REMOVE_AUTOMATION_LANE', payload: { trackIndex: 0, param: 'volume' } });
    expect(lanes(s)).toEqual([]);
    expect(lanes(run(s, { type: 'UNDO' }))[0].points).toEqual([{ time: 1, db: -6 }]);
  });

  it('hiding and resizing are the view: not undo steps, and an undo keeps them', () => {
    const base = run(seed(), add, points([{ time: 1, db: -6 }]));
    const viewed = run(base,
      { type: 'SET_AUTOMATION_LANE_HIDDEN', payload: { trackIndex: 0, param: 'volume', hidden: true } },
      { type: 'SET_AUTOMATION_LANE_HEIGHT', payload: { trackIndex: 0, param: 'volume', height: 90 } });
    expect(viewed.past.length).toBe(base.past.length);
    expect(lanes(viewed)[0]).toMatchObject({ hidden: true, height: 90 });
    const undone = run(viewed, { type: 'UNDO' });
    expect(lanes(undone)[0]).toMatchObject({ hidden: true, height: 90, points: [] });
  });

  it('a lane is no taller than 400 and no shorter than 44', () => {
    const h = (height: number) => lanes(run(seed(), add, { type: 'SET_AUTOMATION_LANE_HEIGHT', payload: { trackIndex: 0, param: 'volume', height } }))[0].height;
    expect(h(10)).toBe(44);
    expect(h(1000)).toBe(400);
  });

  it('tracks read back from a saved project get their −∞ points back (JSON writes them as null)', () => {
    const saved = JSON.parse(JSON.stringify([{ id: 1, name: 'A', clips: [], automationLanes: [{ param: 'volume', points: [{ time: 2, db: -Infinity }, { time: 1, db: 0 }] }] }]));
    expect(saved[0].automationLanes[0].points[0].db).toBeNull();
    const s = run(initialState, { type: 'SET_TRACKS', payload: saved });
    expect(lanes(s)[0].points).toEqual([{ time: 1, db: 0 }, { time: 2, db: -Infinity }]);
  });
});
