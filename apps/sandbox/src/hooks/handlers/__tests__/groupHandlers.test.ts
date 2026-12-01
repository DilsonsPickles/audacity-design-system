import { describe, it, expect } from 'vitest';
import { handleGroupClips, handleUngroupClips, selectionCanGroup } from '../groupHandlers';
import { initialState, tracksReducer, type TracksState, type TracksAction, type Clip } from '../../../contexts/TracksContext';

const clip = (id: number, over: Partial<Clip> = {}): Clip =>
  ({ id, name: `c${id}`, start: id * 10, duration: 5, envelopePoints: [], ...over } as Clip);
const stateOf = (...tracks: Clip[][]): TracksState =>
  ({ ...initialState, tracks: tracks.map((clips, i) => ({ id: i + 1, name: `t${i}`, clips })) } as unknown as TracksState);
const run = (fn: typeof handleGroupClips, state: TracksState) => {
  const out = { state, actions: 0 };
  fn({ state, dispatch: ((a: TracksAction) => { out.actions++; out.state = tracksReducer(out.state, a); }) as React.Dispatch<TracksAction> });
  return out;
};
const groups = (s: TracksState) => s.tracks.flatMap((t) => t.clips.map((c) => c.groupId));

describe('⌘G / ⌘⇧G on the selected clips', () => {
  it('groups the selected clips, across tracks, and no other', () => {
    const { state } = run(handleGroupClips, stateOf([clip(1, { selected: true }), clip(2)], [clip(3, { selected: true })]));
    const [a, b, c] = groups(state);
    expect(a).toBeTruthy();
    expect(c).toBe(a);
    expect(b).toBeUndefined();
  });

  it('one selected clip is not a group: nothing happens', () => {
    expect(run(handleGroupClips, stateOf([clip(1, { selected: true }), clip(2)])).actions).toBe(0);
  });

  it('clips that are already one whole group are left alone; adding a clip to them regroups', () => {
    const grouped = [clip(1, { selected: true, groupId: 'g' }), clip(2, { selected: true, groupId: 'g' })];
    expect(selectionCanGroup(stateOf(grouped).tracks)).toBe(false);
    expect(run(handleGroupClips, stateOf(grouped)).actions).toBe(0);
    const { state } = run(handleGroupClips, stateOf([...grouped, clip(3, { selected: true })]));
    expect(new Set(groups(state)).size).toBe(1);
  });

  it('⌘⇧G ungroups every group in the selection and leaves the others', () => {
    const { state } = run(handleUngroupClips, stateOf([
      clip(1, { selected: true, groupId: 'g' }), clip(2, { selected: true, groupId: 'g' }),
      clip(3, { groupId: 'h' }), clip(4, { groupId: 'h' }),
    ]));
    expect(groups(state)).toEqual([undefined, undefined, 'h', 'h']);
  });

  it('some of a group\'s clips (a split\'s piece selection) can become a group of their own', () => {
    const part = [clip(1, { selected: true, groupId: 'g' }), clip(2, { selected: true, groupId: 'g' }), clip(3, { groupId: 'g' })];
    expect(selectionCanGroup(stateOf(part).tracks)).toBe(true);
  });
});
