import type { Track } from '../contexts/TracksContext';

/**
 * ONE CLIP OF A GROUP IS SELECTED BY CLICKING IT AGAIN (2026-12-09, "How do
 * I select a single clip? perhaps click the group and then click the header
 * again?" — Keynote's and PowerPoint's rule: the first click selects the
 * group, the second the thing inside it).
 *
 * What a PLAIN click on a clip does to the selection:
 * - 'select' — the usual: the clip, and its whole group with it;
 * - 'alone'  — that clip and nothing else (`SELECT_CLIPS`, `exact`): the clip
 *   is in a group that is selected whole with nothing else selected, or the
 *   selection is already inside that group (one of its clips, a split's
 *   pieces) and the click is on another of its clips;
 * - 'none'   — the clip is selected and stays as it is: already alone, or one
 *   of a wider selection (a click on a selected clip never drops the others).
 */
export type PlainClipClick = 'select' | 'alone' | 'none';

export function plainClipClick(tracks: Track[], trackIndex: number, clipId: number): PlainClipClick {
  const track = tracks[trackIndex];
  const audio = track?.clips.find((c) => c.id === clipId);
  const clicked = audio ?? track?.midiClips?.find((c) => c.id === clipId);
  if (!clicked) return 'none';
  const groupId = audio?.groupId;
  if (!groupId) return clicked.selected ? 'none' : 'select';

  let groupSize = 0;
  let groupSelected = 0;
  let othersSelected = 0;
  for (const t of tracks) {
    for (const c of t.clips) {
      if (c.groupId === groupId) {
        groupSize += 1;
        if (c.selected) groupSelected += 1;
      } else if (c.selected) othersSelected += 1;
    }
    for (const c of t.midiClips ?? []) if (c.selected) othersSelected += 1;
  }
  // Something outside the group is selected: the group is one of several
  // things, and a click treats it as any clip
  if (othersSelected > 0) return clicked.selected ? 'none' : 'select';
  if (clicked.selected) return groupSelected === groupSize && groupSize > 1 ? 'alone' : 'none';
  return groupSelected > 0 ? 'alone' : 'select';
}

/**
 * The rest of the group while some of its clips are selected and others are
 * not: the ids of the UNSELECTED clips of every group that has a selected
 * clip. They wear an outline, so a clip selected alone still shows what it
 * moves with.
 */
export function groupMateIds(tracks: Track[]): Set<number> {
  const partly = new Set<string>();
  for (const t of tracks) for (const c of t.clips) if (c.selected && c.groupId) partly.add(c.groupId);
  const mates = new Set<number>();
  if (partly.size === 0) return mates;
  for (const t of tracks) {
    for (const c of t.clips) if (!c.selected && c.groupId && partly.has(c.groupId)) mates.add(c.id);
  }
  return mates;
}
