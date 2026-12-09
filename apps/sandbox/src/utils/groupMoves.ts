import type { Track } from '../contexts/TracksContext';

/**
 * A MOVE TAKES THE WHOLE GROUP (2026-12-01). Selecting a clip selects its
 * group, except that a SPLIT selects only the pieces it should — so a group
 * can have one piece selected, for Delete, Cut, Copy and the edits. Moving
 * that piece, by drag or by key, selects and moves every clip in its group.
 */

export interface MovePosition { clipId: number; trackIndex: number; startTime: number }

type Movable = { selected?: boolean; groupId?: string };

/** INSIDE A GROUP A CLIP MOVES ALONE (2026-12-09, "This should let me move
 *  it independently from the group. Like entering a group in adobe
 *  illustrator"): the user has ENTERED a group (the second click on one of
 *  its clips, TracksState.enteredGroupId) and every selected clip is still
 *  in it. Then a move takes the selected clips alone. */
export function isInsideGroup(tracks: Track[], enteredGroupId: string | null | undefined): boolean {
  if (!enteredGroupId) return false;
  let any = false;
  for (const t of tracks) {
    for (const c of t.clips) {
      if (!c.selected) continue;
      if (c.groupId !== enteredGroupId) return false;
      any = true;
    }
    if (t.midiClips?.some((c) => c.selected)) return false;
  }
  return any;
}

/** Whether a clip moves when the selection does: it is selected, or a clip
 *  of its group is — unless the selection is inside an entered group */
export function movesWithSelection(tracks: Track[], enteredGroupId?: string | null): (clip: Movable) => boolean {
  if (isInsideGroup(tracks, enteredGroupId)) return (clip) => !!clip.selected;
  const groups = new Set<string>();
  for (const t of tracks) for (const c of t.clips) if (c.selected && c.groupId) groups.add(c.groupId);
  return (clip) => !!clip.selected || (clip.groupId !== undefined && groups.has(clip.groupId));
}

/** The rows the move takes clips from, or null when nothing moves */
export function movingTrackSpan(tracks: Track[], enteredGroupId?: string | null): { min: number; max: number } | null {
  const moves = movesWithSelection(tracks, enteredGroupId);
  const rows = tracks.flatMap((t, i) => (t.clips.some(moves) || t.midiClips?.some((c) => moves(c as Movable)) ? [i] : []));
  return rows.length > 0 ? { min: rows[0], max: rows[rows.length - 1] } : null;
}

/** A drag's clips, with the rest of their groups added after them — none
 *  inside an entered group */
export function withGroupMembers(tracks: Track[], positions: MovePosition[], enteredGroupId?: string | null): MovePosition[] {
  if (isInsideGroup(tracks, enteredGroupId) && positions.every((p) => tracks[p.trackIndex]?.clips.find((c) => c.id === p.clipId)?.groupId === enteredGroupId)) {
    return positions;
  }
  const named = new Set(positions.map((p) => `${p.trackIndex}:${p.clipId}`));
  const groups = new Set<string>();
  tracks.forEach((t, ti) => t.clips.forEach((c) => {
    if (c.groupId && named.has(`${ti}:${c.id}`)) groups.add(c.groupId);
  }));
  if (groups.size === 0) return positions;
  const rest: MovePosition[] = [];
  tracks.forEach((t, ti) => t.clips.forEach((c) => {
    if (c.groupId && groups.has(c.groupId) && !named.has(`${ti}:${c.id}`)) {
      rest.push({ clipId: c.id, trackIndex: ti, startTime: c.start });
    }
  }));
  return [...positions, ...rest];
}
