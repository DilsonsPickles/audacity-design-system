/**
 * DELETE ON A SELECTED AUTOMATION LANE (2026-12-16, "I'd also like to be
 * able to press delete to delete the lane" → "Yes, lane and points"): it is
 * the lane's own Remove lane — the lane goes, and its points with it unless
 * another lane still shows them. The lane was the last thing selected, so
 * it comes before the clips and the range.
 */
import { describe, it, expect } from 'vitest';
import { handleDelete } from '../deleteHandlers';
import { initialState, tracksReducer, type Track, type TracksState, type TracksAction } from '../../../contexts/TracksContext';
import { selectedLaneOf } from '../../../utils/automationLanes';

const seed = (): TracksState => ({
  ...initialState,
  tracks: [
    {
      id: 11, name: 'A',
      clips: [{ id: 1, name: 'c', start: 0, duration: 1, waveform: [], selected: true }] as unknown as Track['clips'],
      automationLanes: [{ id: 1, param: 'volume' }, { id: 2, param: 'pan' }, { id: 3, param: 'volume' }],
      automation: { volume: [{ time: 1, db: -6 }], pan: [{ time: 2, db: 50 }] },
    },
  ],
});
const reduce = (s: TracksState, ...actions: TracksAction[]) => actions.reduce(tracksReducer, s);
const select = (laneId: number): TracksAction => ({ type: 'SELECT_AUTOMATION_LANE', payload: { trackIndex: 0, laneId } });
const press = (state: TracksState) => {
  const out = { state };
  handleDelete({
    state,
    dispatch: ((a: TracksAction) => { out.state = tracksReducer(out.state, a); }) as React.Dispatch<TracksAction>,
    selectionAnchorRef: { current: null },
    selectionEdgesRef: { current: null },
    isKeyboardNavigating: false,
  });
  return out.state;
};
const laneIds = (s: TracksState) => (s.tracks[0].automationLanes ?? []).map((l) => l.id);

describe('Delete on a selected automation lane', () => {
  it('removes the lane and, as the last lane showing its parameter, its points — and nothing else', () => {
    const after = press(reduce(seed(), select(2)));
    expect(laneIds(after)).toEqual([1, 3]);
    expect(after.tracks[0].automation?.pan).toBeUndefined();
    expect(after.tracks[0].automation?.volume).toEqual([{ time: 1, db: -6 }]);
    // The selected clip is not what Delete took
    expect(after.tracks[0].clips).toHaveLength(1);
  });

  // 2026-12-16, "1. Moves to next lane": the list's rule — the lane below
  // takes the selection, else the one above; the last lane leaves none
  it('hands the selection to the next lane, else the one before, skipping hidden lanes', () => {
    expect(selectedLaneOf(press(reduce(seed(), select(2))))).toEqual({ trackIndex: 0, laneId: 3 });
    expect(selectedLaneOf(press(reduce(seed(), select(3))))).toEqual({ trackIndex: 0, laneId: 2 });
    const hidden = reduce(seed(), { type: 'SET_AUTOMATION_LANE_HIDDEN', payload: { trackIndex: 0, laneId: 2, hidden: true } }, select(1));
    expect(selectedLaneOf(press(hidden))).toEqual({ trackIndex: 0, laneId: 3 });
  });

  it('the last lane leaves no lane selected, and its track still selected', () => {
    const one = press(press(reduce(seed(), select(1))));
    expect(laneIds(one)).toEqual([3]);
    const none = press(one);
    expect(laneIds(none)).toEqual([]);
    expect(selectedLaneOf(none)).toBeNull();
    expect(none.selectedTrackIndices).toEqual([0]);
    expect(none.tracks).toHaveLength(1);
  });

  it('keeps the points while another lane still shows them', () => {
    const after = press(reduce(seed(), select(1)));
    expect(laneIds(after)).toEqual([2, 3]);
    expect(after.tracks[0].automation?.volume).toEqual([{ time: 1, db: -6 }]);
  });

  it('is one undo step: the lane and its points come back together', () => {
    const before = reduce(seed(), select(2));
    const back = reduce(press(before), { type: 'UNDO' });
    expect(laneIds(back)).toEqual([1, 2, 3]);
    expect(back.tracks[0].automation?.pan).toEqual([{ time: 2, db: 50 }]);
  });

  it('with no lane selected, Delete is what it was: the selected clip goes', () => {
    const after = press(seed());
    expect(laneIds(after)).toEqual([1, 2, 3]);
    expect(after.tracks[0].clips).toHaveLength(0);
  });
});
