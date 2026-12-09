import { describe, expect, it } from 'vitest';
import type { Track } from '../../contexts/TracksContext';
import { groupMateIds, plainClipClick } from '../groupClickSelection';

/** A track of clips written as [id, groupId, selected] */
function track(...clips: Array<[number, string | undefined, boolean]>): Track {
  return {
    id: 1,
    name: 'Track',
    clips: clips.map(([id, groupId, selected]) => ({
      id, name: `Clip ${id}`, start: id, duration: 1, selected, groupId,
    })),
  } as unknown as Track;
}

describe('a plain click on a clip of a group (2026-12-09, "click the group and then click the header again")', () => {
  it('an unselected clip is selected the usual way — its whole group with it', () => {
    const tracks = [track([1, 'g', false], [2, 'g', false])];
    expect(plainClipClick(tracks, 0, 1)).toBe('select');
  });

  it('a clip of a group that is wholly selected, and nothing else, is selected ALONE', () => {
    const tracks = [track([1, 'g', true]), track([2, 'g', true], [3, undefined, false])];
    expect(plainClipClick(tracks, 0, 1)).toBe('alone');
    expect(plainClipClick(tracks, 1, 2)).toBe('alone');
  });

  it('with one clip of the group selected, a click on ANOTHER clip of that group moves the selection to it, alone', () => {
    const tracks = [track([1, 'g', true], [2, 'g', false], [3, 'g', false])];
    expect(plainClipClick(tracks, 0, 2)).toBe('alone');
  });

  it('a second click on the clip already selected alone changes nothing', () => {
    const tracks = [track([1, 'g', true], [2, 'g', false])];
    expect(plainClipClick(tracks, 0, 1)).toBe('none');
  });

  it('a selected clip in a WIDER selection keeps the selection, as any selected clip does', () => {
    const tracks = [track([1, 'g', true], [2, 'g', true], [3, undefined, true])];
    expect(plainClipClick(tracks, 0, 1)).toBe('none');
    const twoGroups = [track([1, 'g', true], [2, 'g', true], [3, 'h', true], [4, 'h', true])];
    expect(plainClipClick(twoGroups, 0, 1)).toBe('none');
  });

  it('a clip in no group is unchanged: selected when it is not, left alone when it is', () => {
    const tracks = [track([1, undefined, false], [2, undefined, true])];
    expect(plainClipClick(tracks, 0, 1)).toBe('select');
    expect(plainClipClick(tracks, 0, 2)).toBe('none');
  });

  it('a clip of a group clicked while something OUTSIDE the group is selected selects its group, as usual', () => {
    const tracks = [track([1, 'g', false], [2, 'g', true], [3, undefined, true])];
    expect(plainClipClick(tracks, 0, 1)).toBe('select');
    const otherGroup = [track([1, 'g', false], [2, 'g', false], [3, 'h', true], [4, 'h', false])];
    expect(plainClipClick(otherGroup, 0, 1)).toBe('select');
  });

  it('a clip that is not there changes nothing', () => {
    expect(plainClipClick([track([1, 'g', true])], 0, 99)).toBe('none');
    expect(plainClipClick([track([1, 'g', true])], 4, 1)).toBe('none');
  });
});

describe('the rest of the group, while one of its clips is selected alone', () => {
  it('is every UNSELECTED clip of a group that has a selected clip', () => {
    const tracks = [track([1, 'g', true], [2, 'g', false]), track([3, 'g', false], [4, 'h', false], [5, undefined, false])];
    expect([...groupMateIds(tracks)].sort()).toEqual([2, 3]);
  });

  it('is nothing for a group selected whole, or not selected at all', () => {
    expect(groupMateIds([track([1, 'g', true], [2, 'g', true])]).size).toBe(0);
    expect(groupMateIds([track([1, 'g', false], [2, 'g', false])]).size).toBe(0);
    expect(groupMateIds([track([1, undefined, true], [2, undefined, false])]).size).toBe(0);
  });
});
