/**
 * F2 RENAMES — ONE KEY FOR CLIPS AND TRACKS (user decision 2026-12-28,
 * after a look at the real build and other DAWs: AU4's F2 is one
 * `rename-item` for clips and labels but refuses a multi-selection;
 * GarageBand's ⇧N and Logic's rename ALL selected regions, Logic
 * numbering them). What F2 renames, in order:
 *
 * 1. A FOCUSED CLIP (or one of its handles): that clip — and, when it is
 *    selected, every selected clip, its field the one you type in.
 * 2. A FOCUSED TRACK (its header or row): that track — and, when it is
 *    selected, every selected track.
 * 3. Nothing focused: the SELECTED CLIPS, typed in the last selected one;
 *    else the SELECTED TRACKS, typed in the focused one or the first;
 *    else the focused track alone.
 *
 * A name ending in a number NUMBERS the targets in order (clips by track,
 * then by start; tracks top to bottom): "Take 1" → Take 1, Take 2, Take 3,
 * keeping the digits' width ("Take 01" → Take 02). Without a number they
 * all take the name. MIDI clips have no header to rename (not targets).
 */

export interface RenameClipRef { trackIndex: number; clipId: number }

export type RenameScope =
  | { kind: 'clip'; anchor: RenameClipRef; targets: RenameClipRef[] }
  | { kind: 'track'; anchor: number; targets: number[] };

interface RenameTrack {
  type?: string;
  clips: ReadonlyArray<{ id: number; start: number; selected?: boolean }>;
}

export interface RenameFocus {
  /** The clip with DOM focus (a clip wrapper or one of its handles) */
  focusedClip: RenameClipRef | null;
  /** The track you are on when the DOM focus is on a track's header or
   *  row (not a clip in it): the app's focused track, which follows the
   *  latest click, else the track the DOM focus is in */
  focusedTrackDom: number | null;
  /** The app's focused track (state), used when the DOM has no focus */
  focusedTrackIndex: number | null;
  selectedTrackIndices: ReadonlyArray<number>;
  /** The clip selected last (the state's selection anchor) */
  lastSelectedClip: RenameClipRef | null;
}

/** The selected audio clips, by track then start */
export function selectedClipRefs(tracks: ReadonlyArray<RenameTrack>): RenameClipRef[] {
  const out: Array<RenameClipRef & { start: number }> = [];
  tracks.forEach((t, trackIndex) => {
    for (const c of t.clips) if (c.selected) out.push({ trackIndex, clipId: c.id, start: c.start });
  });
  out.sort((a, b) => a.trackIndex - b.trackIndex || a.start - b.start);
  return out.map(({ trackIndex, clipId }) => ({ trackIndex, clipId }));
}

const sameClip = (a: RenameClipRef | null, b: RenameClipRef) =>
  !!a && a.trackIndex === b.trackIndex && a.clipId === b.clipId;

export function resolveRenameScope(tracks: ReadonlyArray<RenameTrack>, focus: RenameFocus): RenameScope | null {
  const validTrack = (i: number | null): i is number => i !== null && i >= 0 && i < tracks.length;
  const selectedTracks = [...new Set(focus.selectedTrackIndices)].filter(validTrack).sort((a, b) => a - b);

  // 1. A focused clip
  if (focus.focusedClip) {
    const { trackIndex, clipId } = focus.focusedClip;
    const clip = tracks[trackIndex]?.clips.find((c) => c.id === clipId);
    if (!clip) return null; // a MIDI clip, or gone: nothing to rename
    const anchor = { trackIndex, clipId };
    return { kind: 'clip', anchor, targets: clip.selected ? selectedClipRefs(tracks) : [anchor] };
  }

  // 2. A focused track
  if (validTrack(focus.focusedTrackDom)) {
    const anchor = focus.focusedTrackDom;
    return { kind: 'track', anchor, targets: selectedTracks.includes(anchor) ? selectedTracks : [anchor] };
  }

  // 3. The selection
  const clips = selectedClipRefs(tracks);
  if (clips.length > 0) {
    const anchor = clips.find((c) => sameClip(focus.lastSelectedClip, c)) ?? clips[clips.length - 1];
    return { kind: 'clip', anchor, targets: clips };
  }
  // A focused track OUTSIDE the selected tracks takes over, alone — the
  // keyboard ranges' rule (a lane click with the 'playhead-only' lane
  // behaviour moves the focus and leaves the old track selected)
  if (selectedTracks.length > 0 && !(validTrack(focus.focusedTrackIndex) && !selectedTracks.includes(focus.focusedTrackIndex))) {
    const anchor = validTrack(focus.focusedTrackIndex) ? focus.focusedTrackIndex : selectedTracks[0];
    return { kind: 'track', anchor, targets: selectedTracks };
  }
  if (validTrack(focus.focusedTrackIndex)) {
    return { kind: 'track', anchor: focus.focusedTrackIndex, targets: [focus.focusedTrackIndex] };
  }
  return null;
}

/** The names `count` targets take from one typed name (see above) */
export function numberedNames(name: string, count: number): string[] {
  const m = /^(.*?)(\d+)$/.exec(name);
  if (!m || count < 2) return Array.from({ length: count }, () => name);
  const [, prefix, digits] = m;
  const first = Number(digits);
  return Array.from({ length: count }, (_, i) => prefix + String(first + i).padStart(digits.length, '0'));
}
