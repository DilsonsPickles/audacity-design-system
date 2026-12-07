import type { TracksState, TracksAction } from '../../contexts/TracksContext';
import { selectTrackExclusive, toggleTrackSelection } from '../../utils/trackSelection';
import { nearestFocusableTrack } from '../../utils/trackFocus';

export interface NavigationHandlerDeps {
  state: TracksState;
  dispatch: React.Dispatch<TracksAction>;
  selectionAnchor: number | null;
  setSelectionAnchor: React.Dispatch<React.SetStateAction<number | null>>;
  selectionAnchorRef: React.MutableRefObject<number | null>;
  selectionEdgesRef: React.MutableRefObject<{ startTime: number; endTime: number } | null>;
  isFlatNavigation: boolean;
  scrollPlayheadIntoView: () => void;
  trackSelectionMode: 'classic' | 'follows-focus';
}

/** Project end = latest clip end across audio and MIDI clips. Shared by
 *  the End key and the transport Skip-to-end button. */
export function computeProjectEnd(tracks: TracksState['tracks']): number {
  return tracks.reduce((max, track) => {
    const audioMax = track.clips.reduce((m, clip) => Math.max(m, clip.start + clip.duration), max);
    return (track.midiClips || []).reduce((m, clip) => Math.max(m, clip.start + clip.duration), audioMax);
  }, 0);
}

/** Home/End: jump playhead with optional Shift to extend time selection.
 *  Plain Home/End are selection-NEUTRAL (persistent-selection model:
 *  moving the playhead never destroys a selection — playback simply
 *  unbinds when the playhead leaves the range). They still reset the
 *  Shift-extend anchors so the next Shift+Arrow starts fresh. */
export function handleHomeEnd(e: KeyboardEvent, deps: NavigationHandlerDeps): void {
  const { state, dispatch, selectionAnchorRef, selectionEdgesRef, scrollPlayheadIntoView } = deps;

  if (e.key === 'Home') {
    if (e.shiftKey) {
      if (selectionAnchorRef.current === null) {
        selectionAnchorRef.current = state.playheadPosition;
        dispatch({ type: 'DESELECT_ALL_CLIPS' });
      }
      dispatch({
        type: 'SET_TIME_SELECTION',
        payload: {
          startTime: 0,
          endTime: selectionAnchorRef.current,
          // Preserve an existing scope; a fresh keyboard selection is
          // scoped to the focused track (spec: the gesture defines
          // the scope). No scope when nothing is focused — consumers
          // fall back to selectedTrackIndices, then all tracks.
          tracks: state.timeSelection?.tracks
            ?? (state.focusedTrackIndex != null ? [state.focusedTrackIndex] : undefined),
        },
      });
      dispatch({ type: 'SET_PLAYHEAD_POSITION', payload: 0 });
    } else {
      selectionAnchorRef.current = null;
      selectionEdgesRef.current = null;
      dispatch({ type: 'SET_PLAYHEAD_POSITION', payload: 0 });
    }
  } else {
    // End key
    const projectEnd = computeProjectEnd(state.tracks);

    if (e.shiftKey) {
      if (selectionAnchorRef.current === null) {
        selectionAnchorRef.current = state.playheadPosition;
        dispatch({ type: 'DESELECT_ALL_CLIPS' });
      }
      dispatch({
        type: 'SET_TIME_SELECTION',
        payload: {
          startTime: selectionAnchorRef.current,
          endTime: projectEnd,
          // Preserve an existing scope; a fresh keyboard selection is
          // scoped to the focused track (spec: the gesture defines
          // the scope). No scope when nothing is focused — consumers
          // fall back to selectedTrackIndices, then all tracks.
          tracks: state.timeSelection?.tracks
            ?? (state.focusedTrackIndex != null ? [state.focusedTrackIndex] : undefined),
        },
      });
      dispatch({ type: 'SET_PLAYHEAD_POSITION', payload: projectEnd });
    } else {
      selectionAnchorRef.current = null;
      selectionEdgesRef.current = null;
      dispatch({ type: 'SET_PLAYHEAD_POSITION', payload: projectEnd });
    }
  }
  scrollPlayheadIntoView();
}

/** F6 / Shift+F6: the next / previous SECTION of the window — the real
 *  build's nav-next-section / nav-prev-section (MuseScore's). Every
 *  profile since 2026-10-12 (it was the flat profile's alone), and the
 *  bottom selection bar is a stop: that is where a keyboard user types a
 *  selection's edges to the sample ("couldn't they use the bottom bar
 *  selection timecode?"). Reading order, top to bottom; wraps. */
export const F6_SECTIONS: ReadonlyArray<() => HTMLElement | null> = [
  // the menu bar's first item (its buttons carry no aria-label)
  () => document.querySelector<HTMLElement>('[role="menubar"] button, [role="menubar"] [role="menuitem"]'),
  // the project toolbar's Home / Project / … tabs ("Main menu" group)
  () => document.querySelector<HTMLElement>('[aria-label="Main menu"] [tabindex="0"], [aria-label="Main menu"] button'),
  () => document.querySelector<HTMLElement>('[aria-label="Play"]'),
  () => document.querySelector<HTMLElement>('[aria-label="Add track"]'),
  () => document.querySelector<HTMLElement>('[aria-label*="track controls"]'),
  () => document.querySelector<HTMLElement>('[aria-label="Selection start"]'),
];

export function handleF6(e: KeyboardEvent, _deps: NavigationHandlerDeps): void {
  const majorBlocks = F6_SECTIONS;
  const currentElement = document.activeElement as HTMLElement | null;
  // Which section holds the focus: the section's element, or anything
  // inside the same landmark (its toolbar / list / bar)
  const sectionOf = (el: HTMLElement | null) => el?.closest<HTMLElement>('[role="menubar"], [aria-label="Main menu"], .transport-toolbar, .track-control-side-panel, .selection-toolbar') ?? null;
  // The stop itself (or something inside it) first; only then the
  // landmark — two stops can share one (Add track and the headers both
  // live in the side panel), and the exact match must win
  let currentBlockIndex = -1;
  const resolved = majorBlocks.map((b) => b());
  if (currentElement) {
    currentBlockIndex = resolved.findIndex((el) => !!el && (el === currentElement || el.contains(currentElement)));
    if (currentBlockIndex === -1) {
      const landmark = sectionOf(currentElement);
      if (landmark) currentBlockIndex = resolved.findIndex((el) => !!el && sectionOf(el) === landmark);
    }
  }
  // Step to the next section THAT EXISTS (a project with no tracks has
  // no header; a hidden bar is no stop) — never stall on a missing one
  const step = e.shiftKey ? -1 : 1;
  for (let n = 1; n <= majorBlocks.length; n++) {
    const idx = (currentBlockIndex + step * n + majorBlocks.length * n) % majorBlocks.length;
    const next = majorBlocks[idx]();
    const target = next && focusTargetOf(next);
    if (!target) continue;
    target.focus();
    // A stop that is in the DOM but cannot take focus (hidden — the
    // in-app menu bar under Electron's native one, say) is no stop
    // either: the focus did not move, so walk on (2026-10-12, "F6 is
    // skipping Home" — it was stuck on the menu bar before Home)
    if (document.activeElement === target || target.contains(document.activeElement)) return;
  }
}

const FOCUSABLE = 'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]';
/** The element itself when it can take focus, else its first control —
 *  a section may be named on a wrapper (the Add track group is a div
 *  around its button; a div with no tabindex cannot be focused) */
function focusTargetOf(el: HTMLElement): HTMLElement | null {
  if (el.matches(FOCUSABLE)) return el;
  return el.querySelector<HTMLElement>(FOCUSABLE);
}

/** ArrowUp/Down: move track focus with optional Shift for range selection */
export function handleTrackFocus(e: KeyboardEvent, deps: NavigationHandlerDeps): void {
  const { state, dispatch, selectionAnchor, setSelectionAnchor, trackSelectionMode } = deps;

  // Cmd/Ctrl held = "peek" decouple modifier in follows-focus mode:
  // focus moves but selection is left alone.
  const decouple = e.metaKey || e.ctrlKey;

  if (state.focusedTrackIndex !== null) {
    const delta = e.key === 'ArrowDown' ? 1 : -1;
    // Steps OVER folder headers and hidden children — the same rule the
    // per-track handler uses, so the two arrow paths can't disagree.
    const newIndex = nearestFocusableTrack(state.tracks, state.focusedTrackIndex, delta);

    if (newIndex !== null) {
      dispatch({ type: 'SET_FOCUSED_TRACK', payload: newIndex });

      if (e.shiftKey) {
        const anchor = selectionAnchor ?? state.focusedTrackIndex;
        if (selectionAnchor === null) {
          setSelectionAnchor(state.focusedTrackIndex);
        }

        const start = Math.min(anchor, newIndex);
        const end = Math.max(anchor, newIndex);
        const newSelection: number[] = [];
        for (let i = start; i <= end; i++) {
          newSelection.push(i);
        }
        dispatch({ type: 'SET_SELECTED_TRACKS', payload: newSelection });
      } else if (trackSelectionMode === 'follows-focus' && !decouple) {
        // Plain arrow in follows-focus mode: selection moves with focus.
        dispatch({ type: 'SELECT_TRACK', payload: newIndex });
        dispatch({ type: 'SET_TIME_SELECTION', payload: null });
        setSelectionAnchor(newIndex);
      } else {
        setSelectionAnchor(null);
      }

      // Focus the new track DOM element so subsequent arrows go through
      // the Track's own keydown (which knows about Option+Arrow reorder
      // etc.) instead of bouncing through this global handler each time.
      setTimeout(() => {
        const target = document.querySelector(
          `.track-wrapper[data-track-index="${newIndex}"] .track`,
        ) as HTMLElement | null;
        if (target) {
          target.setAttribute('data-focus-from-nav', '1');
          target.focus();
        }
      }, 0);
    } else {
      // NOWHERE TO GO (the first or last track): show where you are.
      // Since 2026-12-07 nothing draws the focused track at rest, so a
      // press here did nothing that could be seen; the track's row takes
      // the focus and, arrowed to, wears the keyboard's outline.
      const here = state.focusedTrackIndex;
      setTimeout(() => {
        const target = document.querySelector(
          `.track-wrapper[data-track-index="${here}"] .track`,
        ) as HTMLElement | null;
        if (target && document.activeElement !== target) {
          target.setAttribute('data-focus-from-nav', '1');
          target.focus();
        }
      }, 0);
    }
  } else if (state.tracks.length > 0) {
    // First FOCUSABLE row — the list may start with a folder header.
    const first = nearestFocusableTrack(state.tracks, -1, 1);
    if (first === null) return;
    dispatch({ type: 'SET_FOCUSED_TRACK', payload: first });
    if (trackSelectionMode === 'follows-focus' && !decouple) {
      dispatch({ type: 'SELECT_TRACK', payload: first });
    }
    setTimeout(() => {
      const target = document.querySelector(
        `.track-wrapper[data-track-index="${first}"] .track`,
      ) as HTMLElement | null;
      if (target) {
        target.setAttribute('data-focus-from-nav', '1');
        target.focus();
      }
    }, 0);
  }
}

/** Enter: toggle clip and track selection */
export function handleEnterSelection(e: KeyboardEvent, deps: NavigationHandlerDeps): void {
  const { state, dispatch, selectionAnchor, setSelectionAnchor } = deps;

  // Check if any clips are selected
  const selectedClips: Array<{ trackIndex: number; clipId: number }> = [];
  state.tracks.forEach((track, trackIndex) => {
    track.clips.forEach(clip => {
      if (clip.selected) {
        selectedClips.push({ trackIndex, clipId: clip.id });
      }
    });
  });

  if (selectedClips.length > 0) {
    const firstSelectedClip = selectedClips[0];

    if (e.shiftKey && state.lastSelectedClip) {
      dispatch({
        type: 'SELECT_CLIP_RANGE',
        payload: { trackIndex: state.lastSelectedClip.trackIndex, clipId: state.lastSelectedClip.clipId },
      });
    } else if (e.metaKey || e.ctrlKey) {
      dispatch({
        type: 'TOGGLE_CLIP_SELECTION',
        payload: { trackIndex: firstSelectedClip.trackIndex, clipId: firstSelectedClip.clipId },
      });
    } else {
      if (selectedClips.length === 1) {
        dispatch({ type: 'DESELECT_ALL_CLIPS' });
      } else {
        dispatch({
          type: 'SELECT_CLIP',
          payload: { trackIndex: firstSelectedClip.trackIndex, clipId: firstSelectedClip.clipId },
        });
      }
    }
    return;
  }

  // No clips selected — fall back to track selection
  if (state.focusedTrackIndex !== null) {
    if (e.shiftKey && !e.metaKey && !e.ctrlKey) {
      const anchor = selectionAnchor ?? (state.selectedTrackIndices.length > 0 ? state.selectedTrackIndices[0] : state.focusedTrackIndex);
      if (selectionAnchor === null) setSelectionAnchor(state.focusedTrackIndex);
      const start = Math.min(anchor, state.focusedTrackIndex);
      const end = Math.max(anchor, state.focusedTrackIndex);
      const newSelection: number[] = [];
      for (let i = start; i <= end; i++) newSelection.push(i);
      if (state.timeSelection) {
        // Active time range: extend the RANGE's row scope (the
        // reducer mirrors it into the track selection).
        dispatch({
          type: 'SET_TIME_SELECTION',
          payload: { ...state.timeSelection, tracks: newSelection },
        });
      } else {
        dispatch({ type: 'SET_SELECTED_TRACKS', payload: newSelection });
      }
    } else if (e.metaKey || e.ctrlKey) {
      toggleTrackSelection(state.focusedTrackIndex, state.selectedTrackIndices, dispatch);
      const ts = state.timeSelection;
      if (ts) {
        const currentScope = ts.tracks ?? state.selectedTrackIndices;
        const idx = state.focusedTrackIndex;
        const newScope = currentScope.includes(idx)
          ? currentScope.filter((i) => i !== idx)
          : [...currentScope, idx].sort((a, b) => a - b);
        dispatch({
          type: 'SET_TIME_SELECTION',
          payload: newScope.length > 0 ? { ...ts, tracks: newScope } : null,
        });
      }
    } else if (state.timeSelection) {
      // Plain Enter with an active time range: TRANSFER the range to
      // the focused track — the reducer mirrors the new scope, making
      // it the only selected track (mirrors handleContainerEnter).
      dispatch({
        type: 'SET_TIME_SELECTION',
        payload: { ...state.timeSelection, tracks: [state.focusedTrackIndex] },
      });
      setSelectionAnchor(state.focusedTrackIndex);
    } else {
      // Pressing Enter on a track that's already (exclusively) selected
      // toggles it OFF — same intuition as "Enter selects, Enter again
      // deselects". With Shift/Cmd held the earlier branches handle the
      // range/toggle cases instead.
      const isOnlySelection =
        state.selectedTrackIndices.length === 1 &&
        state.selectedTrackIndices[0] === state.focusedTrackIndex;
      if (isOnlySelection) {
        dispatch({ type: 'SET_SELECTED_TRACKS', payload: [] });
        setSelectionAnchor(null);
      } else {
        selectTrackExclusive(state.focusedTrackIndex, dispatch);
        dispatch({ type: 'SET_TIME_SELECTION', payload: null });
      }
    }
  }
}
