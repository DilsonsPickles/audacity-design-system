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

/** INSIDE A GROUP A CLIP MOVES ALONE (2026-12-09, "This should let me move
 *  it independently from the group. Like entering a group in adobe
 *  illustrator"): the second click enters the group (SELECT_CLIPS with
 *  `enterGroup`), and from there a move takes the selected clip alone. */
describe('inside a group a clip moves alone', () => {
  const entered = (): TracksState =>
    tracksReducer(state(), { type: 'SELECT_CLIPS', payload: [{ trackIndex: 0, clipId: 2 }], exact: true, enterGroup: 'g' });

  it('the second click enters the group; any other selection leaves it', () => {
    expect(entered().enteredGroupId).toBe('g');
    expect(tracksReducer(entered(), { type: 'DESELECT_ALL_CLIPS' }).enteredGroupId).toBeNull();
    expect(tracksReducer(entered(), { type: 'SELECT_CLIP', payload: { trackIndex: 0, clipId: 3 } }).enteredGroupId).toBeNull();
    expect(tracksReducer(entered(), { type: 'SELECT_CLIPS', payload: [{ trackIndex: 0, clipId: 1 }], exact: true }).enteredGroupId).toBeNull();
    expect(tracksReducer(entered(), { type: 'TOGGLE_CLIP_SELECTION', payload: { trackIndex: 0, clipId: 3 } }).enteredGroupId).toBeNull();
  });

  it('⌘← / ⌘→ move the selected clip alone; the group is left where it is, still a group', () => {
    const next = tracksReducer(entered(), { type: 'MOVE_SELECTED_CLIPS', payload: { deltaSeconds: 1 } });
    expect(where(next)).toEqual({ 1: [0, 1, false], 2: [0, 5, true], 3: [0, 20, false], 4: [1, 9, false] });
    expect(next.tracks[0].clips.find((c) => c.id === 2)?.groupId).toBe('g');
    expect(next.enteredGroupId).toBe('g');
  });

  it('⌘↑ / ⌘↓ and onto a new track: the clip alone', () => {
    const three = { ...entered(), tracks: [...entered().tracks, { id: 3, name: 'c', clips: [] } as unknown as Track] };
    const down = tracksReducer(three, { type: 'MOVE_SELECTED_CLIPS_TO_TRACK', payload: { direction: 1 } });
    expect(where(down)).toEqual({ 1: [0, 1, false], 2: [1, 4, true], 3: [0, 20, false], 4: [1, 9, false] });
    const fresh = tracksReducer(entered(), { type: 'MOVE_SELECTED_CLIPS_TO_NEW_TRACK', payload: { newTrack: { id: 9, name: 'n', clips: [] } as unknown as Track } });
    // the clip alone steps down a track (the action's own rule); the rest
    // of its group stays, and nothing reaches the new track
    expect(where(fresh)).toEqual({ 1: [0, 1, false], 2: [1, 4, true], 3: [0, 20, false], 4: [1, 9, false] });
  });

  it('an entered group that no longer holds the selection does not count: the move takes the group again', () => {
    // the entered id is left behind by an action that is not a clip
    // selection (a split's pieces, a macro) — only a selection wholly
    // inside the entered group keeps it entered
    const stale = { ...state(), enteredGroupId: 'h' } as TracksState;
    const next = tracksReducer(stale, { type: 'MOVE_SELECTED_CLIPS', payload: { deltaSeconds: 1 } });
    expect(where(next)).toMatchObject({ 1: [0, 2, true], 2: [0, 5, true], 4: [1, 10, true] });
  });
});
