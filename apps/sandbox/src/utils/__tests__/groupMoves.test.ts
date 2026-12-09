import { describe, expect, it } from 'vitest';
import type { Track } from '../../contexts/TracksContext';
import { isInsideGroup, movingTrackSpan, withGroupMembers } from '../groupMoves';

function tracks(): Track[] {
  return [
    { id: 1, name: 'a', clips: [
      { id: 1, start: 1, duration: 1, groupId: 'g', selected: false },
      { id: 2, start: 4, duration: 1, groupId: 'g', selected: true },
    ] },
    { id: 2, name: 'b', clips: [] },
    { id: 3, name: 'c', clips: [{ id: 4, start: 9, duration: 1, groupId: 'g', selected: false }] },
  ] as unknown as Track[];
}

describe('inside an entered group (2026-12-09)', () => {
  it('the selection is inside the group while every selected clip is in it', () => {
    expect(isInsideGroup(tracks(), 'g')).toBe(true);
    expect(isInsideGroup(tracks(), null)).toBe(false);
    expect(isInsideGroup(tracks(), 'h')).toBe(false);
    const wider = tracks();
    wider[1].clips.push({ id: 9, start: 0, duration: 1, selected: true } as unknown as Track['clips'][number]);
    expect(isInsideGroup(wider, 'g')).toBe(false);
    const none = tracks();
    none[0].clips[1].selected = false;
    expect(isInsideGroup(none, 'g')).toBe(false);
  });

  it('a drag inside it takes the clips named, not the rest of the group', () => {
    const named = [{ clipId: 2, trackIndex: 0, startTime: 4 }];
    expect(withGroupMembers(tracks(), named, 'g')).toEqual(named);
    expect(withGroupMembers(tracks(), named, null).map((p) => p.clipId)).toEqual([2, 1, 4]);
    // a press on an unselected clip OF THE SAME group drags it alone too
    expect(withGroupMembers(tracks(), [{ clipId: 4, trackIndex: 2, startTime: 9 }], 'g')).toEqual([{ clipId: 4, trackIndex: 2, startTime: 9 }]);
  });

  it('a drag of a clip of ANOTHER group, while inside one, takes that whole group', () => {
    const t = tracks();
    t[1].clips.push(
      { id: 7, start: 0, duration: 1, groupId: 'h' } as unknown as Track['clips'][number],
      { id: 8, start: 3, duration: 1, groupId: 'h' } as unknown as Track['clips'][number],
    );
    expect(withGroupMembers(t, [{ clipId: 7, trackIndex: 1, startTime: 0 }], 'g').map((p) => p.clipId)).toEqual([7, 8]);
  });

  it('the rows a key move takes clips from are the selected clip\'s alone', () => {
    expect(movingTrackSpan(tracks(), 'g')).toEqual({ min: 0, max: 0 });
    expect(movingTrackSpan(tracks(), null)).toEqual({ min: 0, max: 2 });
  });
});
