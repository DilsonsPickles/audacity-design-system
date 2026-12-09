import type { TracksState, TracksAction, Label, TimeSelection } from '../TracksContext';
import { expandSelectionToGroups, tracksWithSelectedClips } from './shared';

/** The clip selections: each one leaves the entered group, except the one
 *  that enters it (2026-12-09) */
const CLIP_SELECTIONS = new Set<TracksAction['type']>([
  'SELECT_CLIP', 'SELECT_CLIPS', 'SELECT_CLIP_RANGE', 'TOGGLE_CLIP_SELECTION', 'DESELECT_ALL_CLIPS',
]);

export function selectionReducer(state: TracksState, action: TracksAction): TracksState {
  const next = selectionReducerInner(state, action);
  if (!CLIP_SELECTIONS.has(action.type)) return next;
  const entered = action.type === 'SELECT_CLIPS' ? action.enterGroup ?? null : null;
  return next.enteredGroupId === entered ? next : { ...next, enteredGroupId: entered };
}

function selectionReducerInner(state: TracksState, action: TracksAction): TracksState {
  switch (action.type) {
    case 'SET_SELECTED_TRACKS':
      return { ...state, selectedTrackIndices: action.payload };

    case 'SET_FOCUSED_TRACK':
      return { ...state, focusedTrackIndex: action.payload };

    case 'SELECT_TRACK': {
      return {
        ...state,
        selectedTrackIndices: [action.payload],
        focusedTrackIndex: action.payload,
      };
    }

    case 'SELECT_CLIP': {
      const { trackIndex, clipId } = action.payload;
      const newTracks = state.tracks.map((track, tIndex) => ({
        ...track,
        clips: track.clips.map(clip => ({
          ...clip,
          selected: tIndex === trackIndex && clip.id === clipId
        })),
        midiClips: track.midiClips?.map(clip => ({
          ...clip,
          selected: tIndex === trackIndex && clip.id === clipId
        })),
      }));

      const expandedTracks = expandSelectionToGroups(newTracks);

      // Selecting a clip selects the tracks holding the selected clips
      // (2026-09-10 rule, reversing the earlier decoupling decision) —
      // computed after group expansion so grouped clips count.
      return {
        ...state,
        tracks: expandedTracks,
        selectedTrackIndices: tracksWithSelectedClips(expandedTracks),
        focusedTrackIndex: trackIndex,
        selectedLabelIds: [],
        timeSelection: null,
        clipDurationIndicator: null,
        lastSelectedClip: { trackIndex, clipId },
      };
    }

    case 'SELECT_CLIPS': {
      // Multi-clip exclusive selection — sets `selected: true` on every
      // clip in the payload and clears it on every other clip.
      const wanted = new Set(action.payload.map(p => `${p.trackIndex}:${p.clipId}`));
      const newTracks = state.tracks.map((track, tIndex) => ({
        ...track,
        clips: track.clips.map(clip => ({
          ...clip,
          selected: wanted.has(`${tIndex}:${clip.id}`),
        })),
        midiClips: track.midiClips?.map(clip => ({
          ...clip,
          selected: wanted.has(`${tIndex}:${clip.id}`),
        })),
      }));
      const expandedTracks = action.exact ? newTracks : expandSelectionToGroups(newTracks);
      const last = action.payload[action.payload.length - 1];
      // Clip selection selects the holding tracks (2026-09-10 rule).
      // Focus is still intentionally left untouched — moving focus to
      // the last clip's track was silently dragging the user's focus
      // during automatic promotes (e.g. Cmd+Arrow on a time selection
      // spanning many rows). Callers that want focus to follow
      // dispatch SET_FOCUSED_TRACK themselves.
      return {
        ...state,
        tracks: expandedTracks,
        selectedTrackIndices: tracksWithSelectedClips(expandedTracks),
        selectedLabelIds: [],
        // Clear the time selection — a batch clip select has no single
        // representative range to mirror in the ruler.
        timeSelection: null,
        clipDurationIndicator: null,
        lastSelectedClip: last ? { trackIndex: last.trackIndex, clipId: last.clipId } : state.lastSelectedClip,
      };
    }

    case 'SELECT_CLIP_RANGE': {
      const { trackIndex, clipId } = action.payload;

      // Helper: look up a clip on a given track, in either audio or midi pool.
      const findClipOn = (ti: number, cid: number) => {
        const t = state.tracks[ti];
        if (!t) return null;
        const audio = t.clips.find(c => c.id === cid);
        if (audio) return audio;
        return (t.midiClips || []).find(c => c.id === cid) || null;
      };

      const targetClip = findClipOn(trackIndex, clipId);

      // With no anchor (or the anchor's clip has disappeared), the shift-click
      // collapses to a plain single-clip selection and becomes the new anchor.
      const anchorRef = state.lastSelectedClip;
      const anchorClip = anchorRef ? findClipOn(anchorRef.trackIndex, anchorRef.clipId) : null;

      if (!targetClip || !anchorRef || !anchorClip) {
        const newTracks = state.tracks.map((track, tIndex) => ({
          ...track,
          clips: track.clips.map(clip => ({
            ...clip,
            selected: tIndex === trackIndex && clip.id === clipId,
          })),
          midiClips: track.midiClips?.map(clip => ({
            ...clip,
            selected: tIndex === trackIndex && clip.id === clipId,
          })),
        }));

        const expandedTracks = expandSelectionToGroups(newTracks);

        return {
          ...state,
          tracks: expandedTracks,
          selectedTrackIndices: tracksWithSelectedClips(expandedTracks),
          focusedTrackIndex: trackIndex,
          selectedLabelIds: [],
          lastSelectedClip: { trackIndex, clipId },
        };
      }

      // Box-select: build the invisible bounding rectangle that spans both
      // the anchor and the shift-clicked clip, then mark every clip whose
      // time range overlaps the box and whose track is inside the band as
      // selected. Works in any direction (right+down, left+up, same track,
      // etc.) because we use min/max on both axes.
      const timeStart = Math.min(anchorClip.start, targetClip.start);
      const timeEnd = Math.max(
        anchorClip.start + anchorClip.duration,
        targetClip.start + targetClip.duration,
      );
      const trackMin = Math.min(anchorRef.trackIndex, trackIndex);
      const trackMax = Math.max(anchorRef.trackIndex, trackIndex);
      const EPS = 0.0001;

      const clipInBox = (c: { start: number; duration: number }, tIndex: number) =>
        tIndex >= trackMin
        && tIndex <= trackMax
        && c.start < timeEnd - EPS
        && c.start + c.duration > timeStart + EPS;

      const newTracks = state.tracks.map((track, tIndex) => ({
        ...track,
        clips: track.clips.map(clip => ({
          ...clip,
          selected: clipInBox(clip, tIndex),
        })),
        midiClips: track.midiClips?.map(clip => ({
          ...clip,
          selected: clipInBox(clip, tIndex),
        })),
      }));

      const expandedTracks = expandSelectionToGroups(newTracks);

      return {
        ...state,
        tracks: expandedTracks,
        selectedTrackIndices: tracksWithSelectedClips(expandedTracks),
        focusedTrackIndex: trackIndex,
        selectedLabelIds: [],
        // Preserve the anchor so chained shift-clicks always extend from
        // the original selection point, not the most recent one.
        lastSelectedClip: anchorRef,
      };
    }

    case 'TOGGLE_CLIP_SELECTION': {
      const { trackIndex, clipId } = action.payload;
      const newTracks = state.tracks.map((track, tIndex) => ({
        ...track,
        clips: track.clips.map(clip => {
          if (tIndex === trackIndex && clip.id === clipId) {
            return { ...clip, selected: !clip.selected };
          }
          return clip;
        }),
        midiClips: track.midiClips?.map(clip => {
          if (tIndex === trackIndex && clip.id === clipId) {
            return { ...clip, selected: !clip.selected };
          }
          return clip;
        }),
      }));

      const expandedTracks = expandSelectionToGroups(newTracks);

      // Determine if the clip was selected (not deselected)
      const wasClipSelected = (expandedTracks[trackIndex]?.clips.find(c => c.id === clipId)?.selected
        || expandedTracks[trackIndex]?.midiClips?.find(c => c.id === clipId)?.selected) ?? false;

      return {
        ...state,
        tracks: expandedTracks,
        // Toggling recomputes which tracks still hold selected clips
        // (2026-09-10 rule) — deselecting a track's last clip
        // deselects that track.
        selectedTrackIndices: tracksWithSelectedClips(expandedTracks),
        selectedLabelIds: [], // Clear label selection when toggling clip
        timeSelection: null,
        clipDurationIndicator: null,
        // Update lastSelectedClip only if the clip was selected (not deselected)
        lastSelectedClip: wasClipSelected ? { trackIndex, clipId } : state.lastSelectedClip,
      };
    }

    case 'DESELECT_ALL_CLIPS': {
      const newTracks = state.tracks.map(track => ({
        ...track,
        clips: track.clips.map(clip => ({ ...clip, selected: false })),
        midiClips: track.midiClips?.map(clip => ({ ...clip, selected: false })),
      }));

      return {
        ...state,
        tracks: newTracks,
        clipDurationIndicator: null, // Clear duration indicator when deselecting
        // Clear ruler-only time selection that was showing clip duration
        timeSelection: state.timeSelection?.renderOnCanvas === false ? null : state.timeSelection,
        lastSelectedClip: null, // Clear range selection anchor when deselecting all
      };
    }

    case 'SET_SELECTED_LABELS': {
      // Clear all clip selections when selecting labels
      const newTracks = state.tracks.map(track => ({
        ...track,
        clips: track.clips.map(clip => ({ ...clip, selected: false })),
        midiClips: track.midiClips?.map(clip => ({ ...clip, selected: false })),
      }));

      // If exactly one label is selected, mirror its time range on
      // the ruler (matches clip-selection behaviour).
      let newTimeSelection: TimeSelection | null = null;
      if (action.payload.length > 0) {
        const selectedLabels: Label[] = [];
        state.tracks.forEach((track, trackIndex) => {
          track.labels?.forEach(label => {
            const labelKeyId = `${trackIndex}-${label.id}`;
            if (action.payload.includes(labelKeyId)) {
              selectedLabels.push(label);
            }
          });
        });
        if (selectedLabels.length === 1) {
          const label = selectedLabels[0];
          newTimeSelection = {
            startTime: label.startTime,
            endTime: label.endTime,
          };
        }
      }

      // Track selection and focus are intentionally NOT touched here.
      // Clearing labels (SET_SELECTED_LABELS: []) used to reset
      // selectedTrackIndices to [] which — combined with the
      // follows-focus effect in App.tsx — rewrote the selection to
      // whatever track had focus, leaking through as "clicking
      // another track deselects the previous track". Label selection
      // is now orthogonal to track selection, matching the clip /
      // track decoupling.
      return {
        ...state,
        selectedLabelIds: action.payload,
        tracks: newTracks,
        // Mirror a single selected label's range; otherwise PRESERVE the
        // existing time selection. The track-background click handler
        // dispatches SET_SELECTED_LABELS: [] on every canvas track click,
        // and unconditionally nulling here destroyed multi-track time
        // selections the moment the user clicked another track — the
        // second "clicking another track deselects" leak through this
        // case (see the comment above for the first). Ruler-only
        // selections still clear, matching DESELECT_ALL_CLIPS.
        timeSelection: newTimeSelection
          ?? (state.timeSelection?.renderOnCanvas === false ? null : state.timeSelection),
      };
    }

    case 'TOGGLE_LABEL_SELECTION': {
      const labelId = action.payload;
      const isSelected = state.selectedLabelIds.includes(labelId);
      const newSelectedLabelIds = isSelected
        ? state.selectedLabelIds.filter(id => id !== labelId)
        : [...state.selectedLabelIds, labelId];

      // Check if there are any selected clips
      const selectedClipsCount = state.tracks.reduce(
        (count, track) => count + track.clips.filter(c => c.selected).length,
        0
      );

      // Calculate time selection from selected labels
      // Only set time selection if there are NO selected clips and at least 1 label selected
      let newTimeSelection: TimeSelection | null = null;
      if (selectedClipsCount === 0 && newSelectedLabelIds.length > 0) {
        const selectedLabels: Label[] = [];
        state.tracks.forEach((track, trackIndex) => {
          track.labels?.forEach(label => {
            const labelKeyId = `${trackIndex}-${label.id}`;
            if (newSelectedLabelIds.includes(labelKeyId)) {
              selectedLabels.push(label);
            }
          });
        });

        // Only create time selection if exactly ONE label is selected (like clips)
        if (selectedLabels.length === 1) {
          const label = selectedLabels[0];
          newTimeSelection = {
            startTime: label.startTime,
            endTime: label.endTime,
          };
        }
      }

      return {
        ...state,
        selectedLabelIds: newSelectedLabelIds,
        timeSelection: newTimeSelection,
      };
    }

    case 'SET_HOVERED_POINT':
      return { ...state, hoveredPoint: action.payload };

    default:
      return state;
  }
}
