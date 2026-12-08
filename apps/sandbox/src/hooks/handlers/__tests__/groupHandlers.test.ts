import { describe, it, expect, vi, beforeEach } from 'vitest';

const toastSuccess = vi.fn();
vi.mock('@audacity-ui/components', async (orig) => ({
  ...(await orig<typeof import('@audacity-ui/components')>()),
  toast: { success: (...a: unknown[]) => toastSuccess(...a) },
}));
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

describe('grouping says so in a toast', () => {
  beforeEach(() => toastSuccess.mockClear());

  it('⌘G: "Clips grouped", how many and on how many tracks', () => {
    run(handleGroupClips, stateOf([clip(1, { selected: true }), clip(2, { selected: true })], [clip(3, { selected: true })]));
    expect(toastSuccess).toHaveBeenCalledWith('Clips grouped', '3 clips on 2 tracks');
  });

  it('one track reads in the singular', () => {
    run(handleGroupClips, stateOf([clip(1, { selected: true }), clip(2, { selected: true })]));
    expect(toastSuccess).toHaveBeenCalledWith('Clips grouped', '2 clips on 1 track');
  });

  it('⌘⇧G: "Clips ungrouped", the clips set free', () => {
    run(handleUngroupClips, stateOf([clip(1, { selected: true, groupId: 'g' }), clip(2, { selected: true, groupId: 'g' }), clip(3, { selected: true, groupId: 'g' })]));
    expect(toastSuccess).toHaveBeenCalledWith('Clips ungrouped', '3 clips');
  });

  it('several groups at once say how many groups', () => {
    run(handleUngroupClips, stateOf([
      clip(1, { selected: true, groupId: 'g' }), clip(2, { selected: true, groupId: 'g' }),
      clip(3, { selected: true, groupId: 'h' }), clip(4, { selected: true, groupId: 'h' }),
    ]));
    expect(toastSuccess).toHaveBeenCalledWith('Clips ungrouped', '2 groups, 4 clips');
  });

  it('nothing to group or ungroup: no toast', () => {
    run(handleGroupClips, stateOf([clip(1, { selected: true }), clip(2)]));
    run(handleUngroupClips, stateOf([clip(1, { selected: true })]));
    expect(toastSuccess).not.toHaveBeenCalled();
  });
});
