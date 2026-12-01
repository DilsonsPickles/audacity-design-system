import { describe, it, expect, vi, afterEach } from 'vitest';
import { handleSplitAtPlayhead, handleSplitAllTracks } from '../splitHandlers';
import { initialState, tracksReducer, type TracksState, type TracksAction, type Clip } from '../../../contexts/TracksContext';

const makeState = (o = {}) => ({ ...initialState, ...o });
const keyEvent = (over = {}) =>
  ({ key: 'i', metaKey: true, ctrlKey: false, shiftKey: false, preventDefault: () => {}, target: document.body, ...over } as unknown as KeyboardEvent);

afterEach(() => { document.body.innerHTML = ''; });

describe('handleSplitAtPlayhead', () => {
  it('splits the focused clip at the playhead (dispatches APPLY_CLIP_PLACEMENT)', () => {
    // A track with one clip spanning the playhead.
    const state = makeState({
      playheadPosition: 2,
      focusedTrackIndex: 0,
      tracks: [{ id: 1, name: 't', clips: [
        { id: 10, name: 'c', start: 0, duration: 5, envelopePoints: [] },
      ] }],
    });

    // The handler reads document.activeElement, then calls .closest('[data-clip-id]')
    // on it to find the clip wrapper element. From that wrapper element it reads
    // BOTH data-clip-id and data-track-index. Both attributes must be on the same
    // element that .closest('[data-clip-id]') resolves to.
    const el = document.createElement('div');
    el.setAttribute('data-clip-id', '10');
    el.setAttribute('data-track-index', '0');
    el.setAttribute('tabindex', '-1');
    document.body.appendChild(el);
    el.focus();

    const dispatch = vi.fn();
    handleSplitAtPlayhead(keyEvent(), { state, dispatch });

    const types = dispatch.mock.calls.map(c => c[0].type);
    expect(types).toContain('APPLY_CLIP_PLACEMENT');

    // Concrete payload assertion: the mutation must be type 'split' for clip id 10.
    // Source: splitHandlers.ts lines 126-132 — mutations.push({ type: 'split', clipId: clip.id, ... })
    const placementCall = dispatch.mock.calls.find(c => c[0].type === 'APPLY_CLIP_PLACEMENT');
    const mutation = placementCall![0].payload.mutations[0];
    expect(mutation.type).toBe('split');
    expect(mutation.clipId).toBe(10);
  });
});

describe('handleSplitAllTracks', () => {
  it('splits clips on all tracks at the playhead (dispatches APPLY_CLIP_PLACEMENT with split mutations for each track)', () => {
    // Two tracks, each with a clip spanning the playhead at position 3.
    // handleSplitAllTracks does NOT read document.activeElement — no DOM staging needed.
    const state = makeState({
      playheadPosition: 3,
      tracks: [
        { id: 1, name: 'track-a', clips: [
          { id: 10, name: 'clip-a', start: 0, duration: 8, envelopePoints: [] },
        ] },
        { id: 2, name: 'track-b', clips: [
          { id: 20, name: 'clip-b', start: 1, duration: 10, envelopePoints: [] },
        ] },
      ],
    });

    const dispatch = vi.fn();
    handleSplitAllTracks(keyEvent({ shiftKey: true }), { state, dispatch });

    const types = dispatch.mock.calls.map(c => c[0].type);
    expect(types).toContain('APPLY_CLIP_PLACEMENT');

    // Concrete payload assertion: one mutation per clip, each with type: 'split'
    // and leftEnd / rightStart equal to the playhead (3).
    // Source: splitHandlers.ts lines 181-188 — mutations.push({ type: 'split', clipId: c.id, leftEnd: playhead, rightStart: playhead })
    const placementCall = dispatch.mock.calls.find(c => c[0].type === 'APPLY_CLIP_PLACEMENT');
    const mutations = placementCall![0].payload.mutations as Array<{ type: string; clipId: number; leftEnd: number; rightStart: number }>;

    expect(mutations).toHaveLength(2);

    const mutForClip10 = mutations.find(m => m.clipId === 10);
    expect(mutForClip10).toBeDefined();
    expect(mutForClip10!.type).toBe('split');
    expect(mutForClip10!.leftEnd).toBe(3);
    expect(mutForClip10!.rightStart).toBe(3);

    const mutForClip20 = mutations.find(m => m.clipId === 20);
    expect(mutForClip20).toBeDefined();
    expect(mutForClip20!.type).toBe('split');
  });
});

/** A time range: Cmd+I splits at BOTH its edges and selects only what sat
 *  within it (2026-12-01). Run through the real reducer, so the pieces, the
 *  selection and the undo step are the app's. */
describe('handleSplitAtPlayhead with a time selection', () => {
  const clip = (id: number, start: number, duration: number, over: Partial<Clip> = {}): Clip =>
    ({ id, name: `c${id}`, start, duration, trimStart: 0, envelopePoints: [], ...over } as Clip);

  const setup = (trackClips: Clip[][], range: { startTime: number; endTime: number; tracks?: number[] }, over = {}) => {
    const state = {
      ...initialState,
      tracks: trackClips.map((clips, i) => ({ id: i + 1, name: `t${i}`, clips })),
      timeSelection: range,
      // a finished range drag parks the playhead at its start
      playheadPosition: range.startTime,
      focusedTrackIndex: 0,
      selectedTrackIndices: range.tracks ?? [],
      ...over,
    } as unknown as TracksState;
    const run = { state };
    const dispatch = (a: TracksAction) => { run.state = tracksReducer(run.state, a); };
    handleSplitAtPlayhead(keyEvent(), { state, dispatch: dispatch as React.Dispatch<TracksAction> });
    return run;
  };
  const pieces = (s: TracksState, t = 0) =>
    [...s.tracks[t].clips].sort((a, b) => a.start - b.start).map((c) => [c.start, c.duration, !!c.selected]);

  it('splits at both edges and selects only the piece inside the range', () => {
    const run = setup([[clip(1, 0, 10, { trimStart: 1 })]], { startTime: 3, endTime: 7, tracks: [0] });
    expect(pieces(run.state)).toEqual([[0, 3, false], [3, 4, true], [7, 3, false]]);
    const byStart = [...run.state.tracks[0].clips].sort((a, b) => a.start - b.start);
    expect(byStart.map((c) => c.trimStart)).toEqual([1, 4, 8]);
    expect(byStart.map((c) => c.sourceClipId ?? c.id)).toEqual([1, 1, 1]);
    expect(new Set(byStart.map((c) => c.id)).size).toBe(3);
    expect(run.state.timeSelection).toBeNull();
  });

  it('splits every track in the range, each with its own piece selected, and no other track', () => {
    const run = setup(
      [[clip(1, 0, 10)], [clip(2, 0, 10)], [clip(3, 0, 10)]],
      { startTime: 3, endTime: 7, tracks: [0, 1] },
    );
    expect(pieces(run.state, 0)).toEqual([[0, 3, false], [3, 4, true], [7, 3, false]]);
    expect(pieces(run.state, 1)).toEqual([[0, 3, false], [3, 4, true], [7, 3, false]]);
    expect(pieces(run.state, 2)).toEqual([[0, 10, false]]);
    expect(run.state.selectedTrackIndices).toEqual([0, 1]);
  });

  it('a range over one edge of a clip splits it once; a clip wholly inside is selected uncut', () => {
    const run = setup([[clip(1, 0, 5), clip(2, 5, 2), clip(3, 8, 5)]], { startTime: 3, endTime: 10, tracks: [0] });
    expect(pieces(run.state)).toEqual([
      [0, 3, false], [3, 2, true], [5, 2, true], [8, 2, true], [10, 3, false],
    ]);
  });

  it('drops a selection made before: a clip selected outside the range is neither split nor kept selected', () => {
    const run = setup(
      [[clip(1, 0, 10)], [clip(2, 0, 10, { selected: true })]],
      { startTime: 3, endTime: 7, tracks: [0] },
    );
    expect(pieces(run.state, 1)).toEqual([[0, 10, false]]);
    expect(pieces(run.state, 0)[1]).toEqual([3, 4, true]);
  });

  it('is one undo step', () => {
    const run = setup([[clip(1, 0, 10)]], { startTime: 3, endTime: 7, tracks: [0] });
    const undone = tracksReducer(run.state, { type: 'UNDO' });
    expect(undone.tracks[0].clips.map((c) => [c.start, c.duration])).toEqual([[0, 10]]);
  });

  it('a range that cuts no clip changes nothing', () => {
    const run = setup([[clip(1, 0, 2)]], { startTime: 3, endTime: 7, tracks: [0] });
    expect(pieces(run.state)).toEqual([[0, 2, false]]);
    expect(run.state.timeSelection).not.toBeNull();
  });

  it('a fade stays with its edge, shortened to fit; the cut edges have none', () => {
    const run = setup([[clip(1, 0, 10, { fadeIn: 5, fadeOut: 2 })]], { startTime: 3, endTime: 7, tracks: [0] });
    const [l, m, r] = [...run.state.tracks[0].clips].sort((a, b) => a.start - b.start);
    expect([l.fadeIn, l.fadeOut]).toEqual([3, undefined]);
    expect([m.fadeIn, m.fadeOut]).toEqual([undefined, undefined]);
    expect([r.fadeIn, r.fadeOut]).toEqual([undefined, 2]);
  });

  /** A GROUPED clip: the split selects its pieces alone, and the group stands (2026-12-01) */
  it('a range split of a grouped clip selects only the piece inside, every piece still in the group', () => {
    const run = setup([[clip(1, 0, 10, { groupId: 'g' })], [clip(2, 0, 10, { groupId: 'g' })]], { startTime: 3, endTime: 7, tracks: [0] });
    expect(pieces(run.state, 0)).toEqual([[0, 3, false], [3, 4, true], [7, 3, false]]);
    expect(pieces(run.state, 1)).toEqual([[0, 10, false]]);
    expect(run.state.tracks.flatMap((t) => t.clips.map((c) => c.groupId))).toEqual(['g', 'g', 'g', 'g']);
    expect(run.state.selectedTrackIndices).toEqual([0]);
  });

  it('⌘I at the playhead of a grouped clip selects only the left piece; so does ⌘⇧I', () => {
    const state = {
      ...initialState, playheadPosition: 4, focusedTrackIndex: 0,
      tracks: [
        { id: 1, name: 'a', clips: [clip(1, 0, 10, { groupId: 'g' })] },
        { id: 2, name: 'b', clips: [clip(2, 20, 5, { groupId: 'g' })] },
      ],
    } as unknown as TracksState;
    for (const handler of [handleSplitAtPlayhead, handleSplitAllTracks]) {
      let s = state;
      handler(keyEvent(), { state, dispatch: ((a: TracksAction) => { s = tracksReducer(s, a); }) as React.Dispatch<TracksAction> });
      expect(pieces(s, 0)).toEqual([[0, 4, true], [4, 6, false]]);
      expect(pieces(s, 1)).toEqual([[20, 5, false]]);
    }
  });
});

