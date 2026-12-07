import { describe, it, expect } from 'vitest';
import { computeGroupLayout } from '@audacity-ui/core';
import { selectionJoins } from '../selectionJoins';

type Row = { id: number; type?: string; folderId?: number; collapsed?: boolean };
const joins = (tracks: Row[], selected: number[]) =>
  selectionJoins(tracks, selected, computeGroupLayout(tracks, 114));
const none = { above: false, below: false };

describe('selectionJoins: a RUN of selected tracks wears ONE frame (2026-12-07, "it\'s not looking great with multiple tracks selected")', () => {
  const three: Row[] = [{ id: 1 }, { id: 2 }, { id: 3 }];

  it('a lone selected track joins nothing', () => {
    expect(joins(three, [1])).toEqual([none, none, none]);
  });

  it('two selected neighbours join each other: no line between them', () => {
    expect(joins(three, [0, 1])).toEqual([
      { above: false, below: true },
      { above: true, below: false },
      none,
    ]);
  });

  it('the middle of a run of three joins both ways', () => {
    expect(joins(three, [2, 0, 1])[1]).toEqual({ above: true, below: true });
  });

  it('selected tracks with an unselected one between them stay two frames', () => {
    expect(joins(three, [0, 2])).toEqual([none, none, none]);
  });

  it('a group header between two selected tracks keeps them apart, and is never joined itself', () => {
    const tracks: Row[] = [{ id: 1 }, { id: 9, type: 'folder' }, { id: 2, folderId: 9 }];
    expect(joins(tracks, [0, 1, 2])).toEqual([none, none, none]);
  });

  it('a group\'s floor keeps its last track apart from the track below the group', () => {
    const tracks: Row[] = [{ id: 9, type: 'folder' }, { id: 1, folderId: 9 }, { id: 2, folderId: 9 }, { id: 3 }];
    expect(joins(tracks, [1, 2, 3])).toEqual([
      none,
      { above: false, below: true },
      { above: true, below: false },
      none,
    ]);
  });

  it('rows hidden in a collapsed group are passed over, and join nothing', () => {
    const tracks: Row[] = [{ id: 1 }, { id: 9, type: 'folder', collapsed: true }, { id: 2, folderId: 9 }, { id: 3 }];
    // the collapsed header still stands between the two visible tracks
    expect(joins(tracks, [0, 2, 3])).toEqual([none, none, none, none]);
  });
});
