import { describe, it, expect } from 'vitest';
import { tracksReducer, initialState, type TracksState, type Clip, type Track } from '../TracksContext';

/** A MOVE TAKES THE WHOLE GROUP (2026-12-01): a split can leave one piece
 *  of a group selected; moving it selects and moves every clip in it. */
const clip = (id: number, start: number, over: Partial<Clip> = {}): Clip =>
  ({ id, name: `c${id}`, start, duration: 2, envelopePoints: [], ...over } as Clip);
const state = (): TracksState => ({
  ...initialState,
  tracks: [
    { id: 1, name: 'a', clips: [clip(1, 1, { groupId: 'g' }), clip(2, 4, { groupId: 'g', selected: true }), clip(3, 20)] },
    { id: 2, name: 'b', clips: [clip(4, 9, { groupId: 'g' })] },
  ],
} as unknown as TracksState);
const where = (s: TracksState) => Object.fromEntries(
  s.tracks.flatMap((t, ti) => t.clips.map((c) => [c.id, [ti, c.start, !!c.selected]])),
);

describe('a move takes the whole group', () => {
  it('⌘← / ⌘→: every clip of the group moves and is selected, its tracks with it; other clips stay', () => {
    const next = tracksReducer(state(), { type: 'MOVE_SELECTED_CLIPS', payload: { deltaSeconds: 1 } });
    expect(where(next)).toEqual({ 1: [0, 2, true], 2: [0, 5, true], 3: [0, 20, false], 4: [1, 10, true] });
    expect(next.selectedTrackIndices).toEqual([0, 1]);
  });

  it('the earliest clip of the GROUP is what stops at zero', () => {
    const next = tracksReducer(state(), { type: 'MOVE_SELECTED_CLIPS', payload: { deltaSeconds: -3 } });
    expect(where(next)).toMatchObject({ 1: [0, 0, true], 2: [0, 3, true], 4: [1, 8, true] });
  });

  it('to another track: the group moves together, or not at all past the last track', () => {
    const three = { ...state(), tracks: [...state().tracks, { id: 3, name: 'c', clips: [] } as unknown as Track] };
    const down = tracksReducer(three, { type: 'MOVE_SELECTED_CLIPS_TO_TRACK', payload: { direction: 1 } });
    expect(where(down)).toEqual({ 1: [1, 1, true], 2: [1, 4, true], 3: [0, 20, false], 4: [2, 9, true] });
    const s = state();
    expect(where(tracksReducer(s, { type: 'MOVE_SELECTED_CLIPS_TO_TRACK', payload: { direction: 1 } }))).toEqual(where(s));
  });

  it('onto a new track', () => {
    const next = tracksReducer(state(), { type: 'MOVE_SELECTED_CLIPS_TO_NEW_TRACK', payload: { newTrack: { id: 9, name: 'n', clips: [] } as unknown as Track } });
    expect(where(next)).toMatchObject({ 1: [1, 1, true], 2: [1, 4, true], 4: [2, 9, true] });
  });
});
