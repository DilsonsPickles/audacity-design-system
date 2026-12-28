import { describe, expect, it } from 'vitest';
import { numberedNames, resolveRenameScope, type RenameFocus } from '../renameTargets';

const tracks = [
  { clips: [{ id: 1, start: 4, selected: true }, { id: 2, start: 0, selected: true }] },
  { clips: [{ id: 3, start: 1, selected: false }] },
  { clips: [{ id: 4, start: 0, selected: true }] },
];

const noFocus: RenameFocus = {
  focusedClip: null,
  focusedTrackDom: null,
  focusedTrackIndex: null,
  selectedTrackIndices: [],
  lastSelectedClip: null,
};

describe('numberedNames', () => {
  it('numbers a name ending in a number, keeping the digits\' width', () => {
    expect(numberedNames('Take 1', 3)).toEqual(['Take 1', 'Take 2', 'Take 3']);
    expect(numberedNames('Take 09', 3)).toEqual(['Take 09', 'Take 10', 'Take 11']);
  });
  it('gives every target the name when it has no number', () => {
    expect(numberedNames('Intro', 2)).toEqual(['Intro', 'Intro']);
  });
  it('never numbers a lone target', () => {
    expect(numberedNames('Mix 2', 1)).toEqual(['Mix 2']);
  });
});

describe('resolveRenameScope', () => {
  it('a focused selected clip renames every selected clip, by track then start', () => {
    const scope = resolveRenameScope(tracks, { ...noFocus, focusedClip: { trackIndex: 0, clipId: 1 } });
    expect(scope).toEqual({
      kind: 'clip',
      anchor: { trackIndex: 0, clipId: 1 },
      targets: [{ trackIndex: 0, clipId: 2 }, { trackIndex: 0, clipId: 1 }, { trackIndex: 2, clipId: 4 }],
    });
  });

  it('a focused unselected clip is renamed alone', () => {
    const scope = resolveRenameScope(tracks, { ...noFocus, focusedClip: { trackIndex: 1, clipId: 3 } });
    expect(scope).toEqual({ kind: 'clip', anchor: { trackIndex: 1, clipId: 3 }, targets: [{ trackIndex: 1, clipId: 3 }] });
  });

  it('a focused MIDI clip (not in clips) renames nothing', () => {
    expect(resolveRenameScope(tracks, { ...noFocus, focusedClip: { trackIndex: 1, clipId: 99 } })).toBeNull();
  });

  it('a focused track beats the clip selection; selected tracks come with it', () => {
    const focus = { ...noFocus, focusedTrackDom: 1, selectedTrackIndices: [2, 1] };
    expect(resolveRenameScope(tracks, focus)).toEqual({ kind: 'track', anchor: 1, targets: [1, 2] });
    expect(resolveRenameScope(tracks, { ...focus, focusedTrackDom: 0 })).toEqual({ kind: 'track', anchor: 0, targets: [0] });
  });

  it('with no focus, the clip selection types in the last selected clip', () => {
    const scope = resolveRenameScope(tracks, { ...noFocus, lastSelectedClip: { trackIndex: 0, clipId: 2 } });
    expect(scope?.kind).toBe('clip');
    expect(scope?.anchor).toEqual({ trackIndex: 0, clipId: 2 });
  });

  it('with no focus and no clips selected, the selected tracks; else the focused track', () => {
    const bare = tracks.map((t) => ({ clips: t.clips.map((c) => ({ ...c, selected: false })) }));
    expect(resolveRenameScope(bare, { ...noFocus, selectedTrackIndices: [0, 2], focusedTrackIndex: 2 }))
      .toEqual({ kind: 'track', anchor: 2, targets: [0, 2] });
    expect(resolveRenameScope(bare, { ...noFocus, focusedTrackIndex: 1 }))
      .toEqual({ kind: 'track', anchor: 1, targets: [1] });
    expect(resolveRenameScope(bare, noFocus)).toBeNull();
  });

  it('a focused track outside the selected tracks is renamed alone', () => {
    const bare = tracks.map((t) => ({ clips: t.clips.map((c) => ({ ...c, selected: false })) }));
    expect(resolveRenameScope(bare, { ...noFocus, selectedTrackIndices: [0], focusedTrackIndex: 2 }))
      .toEqual({ kind: 'track', anchor: 2, targets: [2] });
  });
});
