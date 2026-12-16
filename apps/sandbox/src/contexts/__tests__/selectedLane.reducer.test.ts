/**
 * A SELECTED AUTOMATION LANE (2026-12-16, "an issue I'm having is fighting
 * the urge to click a lane to select it" → "Try it"): one lane at a time.
 * Selecting it selects (and focuses) its track; any other selection lets it
 * go. Selection is not an edit: no undo step, not an unsaved change.
 */
import { describe, it, expect } from 'vitest';
import { tracksReducer, initialState, hasUnsavedChanges, type Track, type TracksState, type TracksAction } from '../TracksContext';
import { selectedLaneOf } from '../../utils/automationLanes';

const seed = (): TracksState => ({
  ...initialState,
  tracks: [
    { id: 11, name: 'A', clips: [{ id: 1, name: 'c', start: 0, duration: 1, waveform: [] }] as unknown as Track['clips'], automationLanes: [{ id: 1, param: 'volume' }, { id: 2 }] },
    { id: 22, name: 'B', clips: [] as Track['clips'], automationLanes: [{ id: 1, param: 'pan' }] },
  ],
});
const run = (s: TracksState, ...actions: TracksAction[]) => actions.reduce(tracksReducer, s);
const select = (trackIndex: number, laneId: number): TracksAction => ({ type: 'SELECT_AUTOMATION_LANE', payload: { trackIndex, laneId } });

describe('a selected automation lane', () => {
  it('selecting a lane selects and focuses its track, and it is the one selected lane', () => {
    const s = run(seed(), select(0, 2));
    expect(selectedLaneOf(s)).toEqual({ trackIndex: 0, laneId: 2 });
    expect(s.selectedTrackIndices).toEqual([0]);
    expect(s.focusedTrackIndex).toBe(0);
    // Another lane, on another track: the selection moves, track and all
    const t = run(s, select(1, 1));
    expect(selectedLaneOf(t)).toEqual({ trackIndex: 1, laneId: 1 });
    expect(t.selectedTrackIndices).toEqual([1]);
  });

  it('a lane that is not there is not selected', () => {
    const s = run(seed(), select(0, 9));
    expect(selectedLaneOf(s)).toBeNull();
    expect(run(seed(), select(5, 1))).toEqual(seed());
  });

  it('is not an edit: no undo step, not an unsaved change', () => {
    const before = seed();
    const s = run(before, select(0, 1));
    expect(s.past).toHaveLength(before.past.length);
    expect(hasUnsavedChanges(s)).toBe(hasUnsavedChanges(before));
  });

  it('any other selection lets it go: a track, a set of tracks, a clip, a time range', () => {
    const selected = run(seed(), select(0, 1));
    const others: TracksAction[] = [
      { type: 'SELECT_TRACK', payload: 0 },
      { type: 'SET_SELECTED_TRACKS', payload: [0, 1] },
      { type: 'SELECT_CLIP', payload: { trackIndex: 0, clipId: 1 } },
      { type: 'SET_TIME_SELECTION', payload: { startTime: 0, endTime: 1, tracks: [0] } },
      { type: 'DESELECT_AUTOMATION_LANE' },
    ];
    for (const action of others) {
      expect(selectedLaneOf(run(selected, action)), action.type).toBeNull();
    }
    // Clearing a time selection, or moving the focus alone, does not
    expect(selectedLaneOf(run(selected, { type: 'SET_TIME_SELECTION', payload: null }))).toEqual({ trackIndex: 0, laneId: 1 });
  });

  it('follows its track when the tracks reorder, and goes with a lane that is removed, hidden or folded away', () => {
    const selected = run(seed(), select(0, 1));
    const moved: TracksState = { ...selected, tracks: [selected.tracks[1], selected.tracks[0]], selectedTrackIndices: [1] };
    expect(selectedLaneOf(moved)).toEqual({ trackIndex: 1, laneId: 1 });
    expect(selectedLaneOf(run(selected, { type: 'REMOVE_AUTOMATION_LANE', payload: { trackIndex: 0, laneId: 1 } }))).toBeNull();
    expect(selectedLaneOf(run(selected, { type: 'SET_AUTOMATION_LANE_HIDDEN', payload: { trackIndex: 0, laneId: 1, hidden: true } }))).toBeNull();
    expect(selectedLaneOf(run(selected, { type: 'SET_AUTOMATION_LANES_COLLAPSED', payload: { trackIndex: 0, collapsed: true } }))).toBeNull();
    // Its track no longer selected: neither is the lane
    expect(selectedLaneOf({ ...selected, selectedTrackIndices: [1] })).toBeNull();
  });

  it('a removed lane takes the selection with it for good: a new lane that gets its id is not selected', () => {
    const selected = run(seed(), select(1, 1));
    const again = run(selected,
      { type: 'REMOVE_AUTOMATION_LANE', payload: { trackIndex: 1, laneId: 1 } },
      { type: 'ADD_AUTOMATION_LANE', payload: { trackIndex: 1, param: 'volume' } });
    expect(again.tracks[1].automationLanes).toEqual([{ id: 1, param: 'volume' }]);
    expect(again.selectedLane).toBeNull();
    expect(selectedLaneOf(again)).toBeNull();
  });

  it('an edit to the selected lane keeps it selected', () => {
    const selected = run(seed(), select(0, 1));
    const edited = run(selected, { type: 'SET_AUTOMATION_POINTS', payload: { trackIndex: 0, param: 'volume', points: [{ time: 1, db: -6 }] } });
    expect(selectedLaneOf(edited)).toEqual({ trackIndex: 0, laneId: 1 });
  });
});
