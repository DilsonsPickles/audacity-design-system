import { useEffect, useRef } from 'react';
import type { TracksState, TracksAction, Clip, Label } from '../contexts/TracksContext';
import type { MidiClip } from '@audacity-ui/core';
import { useEditingBehaviorPrefs, announce, getInputMode } from '@audacity-ui/components';
import type { AudioPlaybackManager } from '@audacity-ui/audio';
import type { EffectsPanelState } from './useContextMenuState';
import { handleCopy, handleCut, handlePaste } from './handlers/clipboardHandlers';
import { handleDelete } from './handlers/deleteHandlers';
import { handleSpacebar, handlePlaySelection, handlePlayToCursor, handlePlayStopSetCursor, handleRecordToggle, handleLoopToggle } from './handlers/transportHandlers';
import { handleHomeEnd, handleF6, handleTrackFocus, handleEnterSelection } from './handlers/navigationHandlers';
import { handlePlayheadMove, handleEscape, handleDeleteTimeRange, handleBracketEdge } from './handlers/playheadSelectionHandlers';
import { scrollPlayheadIntoView } from '../utils/scrollPlayheadIntoView';
import { handleTrackCreation } from './handlers/trackCreationHandlers';
import { handleEffectsKey } from './handlers/effectsPanelHandlers';
import { handleGroupClips, handleUngroupClips } from './handlers/groupHandlers';
import { handleSplitAtPlayhead, handleSplitAllTracks } from './handlers/splitHandlers';
import { handleDuplicate } from './handlers/duplicateHandlers';
import { pendingClipMoveResolution } from '../utils/pendingClipMoveResolution';
import { confirmTrackDelete } from '../utils/confirmTrackDelete';
import { resolveTimeSelectionScope } from '../utils/timeSelectionScope';
import { dialogOwnsKeyboard } from '../utils/focusRouting';
import { arrowLeavesToolbarForTracks } from '../utils/toolbarTrackArrows';

export interface ClipboardState {
  clips: ((Clip | MidiClip) & { trackIndex: number })[];
  /** Copied LABELS (Cmd+C with labels selected). A labels clipboard has
   *  clips: [] — the two payloads are mutually exclusive by construction. */
  labels?: (Label & { trackIndex: number })[];
  operation: 'copy' | 'cut';
  timeSelection?: { startTime: number; endTime: number };
  /**
   * Source groupIds captured whole (every member, untrimmed) at copy/cut
   * time. Paste mints one fresh groupId per entry; clips from groups not
   * listed here paste ungrouped. Computed at copy time so paste stays
   * deterministic even if the originals change afterwards.
   */
  wholeGroupIds?: string[];
}

export interface UseKeyboardShortcutsOptions {
  state: TracksState;
  dispatch: React.Dispatch<TracksAction>;
  handlePlay: (options?: { ignoreSelectionEnd?: boolean; snapToSelection?: boolean; keepCursorOnStop?: boolean }) => void;
  handleRecord: () => void;
  handleStopRecording: () => void;
  selectionAnchor: number | null;
  setSelectionAnchor: React.Dispatch<React.SetStateAction<number | null>>;
  selectionAnchorRef: React.MutableRefObject<number | null>;
  selectionEdgesRef: React.MutableRefObject<{ startTime: number; endTime: number } | null>;
  effectsPanel: EffectsPanelState | null;
  setEffectsPanel: React.Dispatch<React.SetStateAction<EffectsPanelState | null>>;
  clipboard: ClipboardState | null;
  setClipboard: React.Dispatch<React.SetStateAction<ClipboardState | null>>;
  isFlatNavigation: boolean;
  toggleLoopRegion: () => void;
  audioManagerRef: React.RefObject<AudioPlaybackManager>;
  /** Cmd/Ctrl+, opens the preferences modal. */
  onOpenPreferences?: () => void;
  /** Cmd/Ctrl+Shift+F fits all track heights to the canvas viewport. */
  onFitTracksToHeight?: () => void;
  /** Cmd/Ctrl+Shift+X restores every track to the default height. */
  onExpandAllTracks?: () => void;
  /** Cmd/Ctrl+Shift+C collapses every track to the minimum height. */
  onCollapseAllTracks?: () => void;
  /** Option+Cmd/Ctrl+Up/Down: the focused track taller / shorter by one
   *  step; with Shift, every track (2026-10-08 — the wheel's two forms
   *  on the keyboard; the real app has no incremental height command) */
  onTrackHeightStep?: (delta: number, scope: 'focused' | 'all') => void;
  /** Option+Cmd/Ctrl+C / X: collapse / expand the SELECTED tracks (or
   *  the track I'm on) — the one-track forms of ⌘⇧C / ⌘⇧X (2026-10-08) */
  onCollapseSelectedTracks?: () => void;
  onExpandSelectedTracks?: () => void;
  /** Option+Cmd/Ctrl+F: the selected tracks (or the track I'm on) share
   *  the viewport's height — the one-track form of ⌘⇧F (2026-10-08) */
  onFitSelectedTracksToHeight?: () => void;
  /** Option+Cmd/Ctrl+0: RESET the track I'm on to the default height;
   *  Shift = every track (2026-11-12, "perhaps we want a chord for
   *  reset to default height?" — 0 is "back to default" as browsers'
   *  ⌘0 is, and the key the blow-up's move to F freed) */
  onResetSelectedTrackHeights?: () => void;
  onResetAllTrackHeights?: () => void;
  /** G / Shift+G: collapse or expand the track I'm on / every track (2026-12-01) */
  onToggleSelectedTracks?: () => void;
  onToggleAllTracks?: () => void;
  /** Cmd/Ctrl+= and Cmd/Ctrl+-: horizontal zoom in / out (2026-10-12 —
   *  the real app's Ctrl+= / Ctrl+-; Cmd+1 / Cmd+3 were Audacity 3's) */
  /** ⌘P: the command palette (2026-10-13) */
  onCommandPalette?: () => void;
  /** M: the mixer panel on / off (2026-10-13) */
  onToggleMixer?: () => void;
  /** − / = : playback speed a tenth slower (−1) or faster (+1); with
   *  Shift (coarse) to the next round stop that way */
  onSpeedStep?: (notches: number, fine?: boolean) => void;
  /** 0 : playback speed 100% ↔ the last speed that was not 100% */
  onSpeedToggle?: () => void;
  onZoomIn?: () => void;
  onZoomOut?: () => void;
}

/**
 * Hook that manages global keyboard shortcuts for the application.
 * Routes key events to domain-specific handler modules.
 */
/** One keyboard step of track height — the wheel's per-event cap, so a
 *  press is one firm notch */
export const TRACK_HEIGHT_KEY_STEP = 24;

export function useKeyboardShortcuts(options: UseKeyboardShortcutsOptions): void {
  const { trackSelectionMode, pastingBehavior, pastingPushesBehavior, alwaysPasteAsNewClip } = useEditingBehaviorPrefs();
  const {
    state,
    dispatch,
    handlePlay,
    handleRecord,
    handleStopRecording,
    selectionAnchor,
    setSelectionAnchor,
    selectionAnchorRef,
    selectionEdgesRef,
    effectsPanel,
    setEffectsPanel,
    clipboard,
    setClipboard,
    isFlatNavigation,
    toggleLoopRegion,
    audioManagerRef,
    onOpenPreferences,
    onFitTracksToHeight,
    onExpandAllTracks,
    onCollapseAllTracks,
    onTrackHeightStep,
    onCollapseSelectedTracks,
    onExpandSelectedTracks,
    onFitSelectedTracksToHeight,
    onResetSelectedTrackHeights,
    onResetAllTrackHeights,
    onToggleSelectedTracks,
    onToggleAllTracks,
    onCommandPalette,
    onToggleMixer,
    onSpeedStep,
    onSpeedToggle,
    onZoomIn,
    onZoomOut,
  } = options;

  // Track whether the user is navigating via keyboard or mouse.
  const isKeyboardNavigatingRef = useRef(false);

  // Remembered focus origin from the last E-key open of the effects
  // panel — restored when the next E-key press closes it. Persisted
  // outside React state so it survives re-renders without spam.
  const effectsPanelFocusOriginRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    const handleMouseDown = () => { isKeyboardNavigatingRef.current = false; };
    document.addEventListener('mousedown', handleMouseDown, true);
    return () => document.removeEventListener('mousedown', handleMouseDown, true);
  }, []);


  useEffect(() => {
    const transportDeps = { state, handlePlay, handleRecord, handleStopRecording, setEffectsPanel, toggleLoopRegion };
    const navDeps = { state, dispatch, selectionAnchor, setSelectionAnchor, selectionAnchorRef, selectionEdgesRef, isFlatNavigation, scrollPlayheadIntoView, trackSelectionMode };
    const playheadDeps = {
      state, dispatch, selectionAnchorRef, selectionEdgesRef, scrollPlayheadIntoView,
      // The track of the clip or header with DOM focus, else the focused
      // track (App's resolveTracksImOn order) — for the bracket keys and
      // a Shift range, read at the press
      trackImOn: () => {
        const active = document.activeElement;
        const raw = active?.closest<HTMLElement>('[data-track-index]')?.getAttribute('data-track-index')
          ?? active?.closest<HTMLElement>('[data-track-panel-index]')?.getAttribute('data-track-panel-index');
        const n = raw != null ? Number(raw) : NaN;
        return Number.isFinite(n) ? n : (state.focusedTrackIndex ?? null);
      },
      // An edge jump made while playing seeks the audio (2026-11-05)
      playback: {
        position: () => {
          const manager = audioManagerRef.current;
          if (state.isRecording || !manager?.getIsPlaying?.()) return null;
          const live = manager.getCurrentPosition?.();
          return typeof live === 'number' && Number.isFinite(live) ? live : null;
        },
        seek: (time: number) => { audioManagerRef.current?.seek?.(time); },
      },
    };
    const clipboardDeps = {
      state, dispatch, clipboard, setClipboard, audioManagerRef,
      // The paste matrix's preferences (Preferences › Editing)
      pastePrefs: { mode: pastingBehavior, pushScope: pastingPushesBehavior, asNewClip: alwaysPasteAsNewClip },
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      // A dialog owns the keyboard while it is in use. FIRST, before
      // anything below: no key pressed in a dialog may reach the
      // project — the arrows were moving the playhead from the Edit
      // macro window's Close button.
      if (dialogOwnsKeyboard(e.target, document)) return;

      // --- Option+Cmd/Ctrl+Up/Down: track height steps (2026-10-08) ---
      // The wheel's two forms on the keyboard: the FOCUSED track by one
      // step, with Shift EVERY track by the same step. Option is in the
      // chord because Cmd+Up/Down moves a clip between tracks and
      // Shift+Up/Down extends the track selection. Placed ABOVE the
      // "skip if in an input field" guard: the Volume knob is a range
      // input, and the chord means nothing to any input — only a text
      // field keeps its arrows.
      if ((e.metaKey || e.ctrlKey) && e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown') && onTrackHeightStep) {
        const target = e.target as HTMLElement;
        // Text fields keep their arrows; a slider (the Volume knob is a
        // range input) does not — the chord works from anywhere else
        const isTextField = target.tagName === 'TEXTAREA'
          || (target.tagName === 'INPUT' && ['text', 'search', 'url', 'email', 'tel', 'password', 'number'].includes((target as HTMLInputElement).type))
          || target.isContentEditable;
        if (!isTextField) {
          e.preventDefault();
          // DOWN = TALLER (2026-10-08, "swapping the arrow keys… it's a
          // visual thing"): the track's bottom edge moves down as it
          // grows, as it does under a drag; it was Up = taller at first
          onTrackHeightStep(e.key === 'ArrowDown' ? TRACK_HEIGHT_KEY_STEP : -TRACK_HEIGHT_KEY_STEP, e.shiftKey ? 'all' : 'focused');
          return;
        }
      }

      // --- F6 / Shift+F6: next / previous section (every profile,
      // 2026-10-12; the real build's nav-next-section). ABOVE the input
      // guard: section navigation works from inside a text field too.
      if (e.key === 'F6' && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        handleF6(e, navDeps);
        return;
      }

      // --- G / H / N: TRACK HEIGHT on single keys (2026-12-01, "Idea B:
      //     single keys") — G collapse / expand, H fit, N reset ("normal"),
      //     on the track I'm on; Shift = every track. The ⌥⌘ family and
      //     Audacity 3's ⌘⇧ chords stay. A held key never repeats: G
      //     would flip the track open and shut. Above the input guard, as
      //     the ⌥⌘ arrows are: a click on the volume slider leaves the
      //     focus in a range input, which has no use for a letter.
      if (!e.metaKey && !e.ctrlKey && !e.altKey) {
        const letter = e.key.toLowerCase();
        const cb = letter === 'g' ? (e.shiftKey ? onToggleAllTracks : onToggleSelectedTracks)
          : letter === 'h' ? (e.shiftKey ? onFitTracksToHeight : onFitSelectedTracksToHeight)
            : letter === 'n' ? (e.shiftKey ? onResetAllTrackHeights : onResetSelectedTrackHeights) : undefined;
        if (cb) {
          const target = e.target as HTMLElement;
          const isTextField = target.tagName === 'TEXTAREA' || target.isContentEditable
            || target.getAttribute('contenteditable') === 'true' || target.getAttribute('role') === 'textbox'
            || (target.tagName === 'INPUT' && !['range', 'checkbox', 'radio', 'button'].includes((target as HTMLInputElement).type));
          if (!isTextField) {
            e.preventDefault();
            if (!e.repeat) cb();
            return;
          }
        }
      }

      // Navigation keys indicate keyboard navigation mode
      const navKeys = ['Tab', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Enter', 'Home', 'End'];
      if (navKeys.includes(e.key)) {
        isKeyboardNavigatingRef.current = true;
      }

      // Skip if in an input field
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) {
        return;
      }

      // --- Escape ---
      if (e.key === 'Escape') {
        // Highest priority: bail out of split mode if active.
        if (state.splitMode) {
          e.preventDefault();
          dispatch({ type: 'SET_SPLIT_MODE', payload: false });
          return;
        }
        // Next: clear the time selection and the selected clips — and
        // LEAVE THE TRACK SELECTION (user decision 2026-10-13, "pressing
        // esc should remove selection, but not deselect the track": the
        // track you are on stays yours, so the next Shift+bracket or
        // Shift+Arrow range lands there; until then Escape cleared all
        // three in one press, parity with a click on the empty space
        // below the tracks, which still clears the set). Neither the
        // range clear nor DESELECT_ALL_CLIPS touches selectedTrackIndices.
        const hasTimeSelection = !!state.timeSelection;
        const hasSelectedClips = state.tracks.some(
          (t) =>
            t.clips.some((c) => c.selected)
            || t.midiClips?.some((c) => c.selected),
        );
        if (hasTimeSelection || hasSelectedClips) {
          e.preventDefault();
          if (hasTimeSelection) handleEscape(playheadDeps);
          if (hasSelectedClips) dispatch({ type: 'DESELECT_ALL_CLIPS' });
          setSelectionAnchor(null);
          return;
        }
        // Progressive Escape:
        //   - DOM focus is on a track container (BW outline)
        //       → exit keyboard nav entirely. Blur, and the next Tab
        //         starts the user from a clean state.
        //   - DOM focus is on something inside a track (clip, handle,
        //     etc.) and a track is logically focused
        //       → anchor DOM focus to the focused-track container so
        //         the next Tab is deterministic (this case is mostly
        //         already handled by the clip's local Escape handler,
        //         but keep as a fallback for paths that don't have one).
        //   - Otherwise → blur whatever's focused.
        const active = document.activeElement as HTMLElement | null;
        if (
          state.focusedTrackIndex !== null
          && state.focusedTrackIndex !== undefined
          && active
          && active.classList.contains('track')
        ) {
          // Already on a track container — Escape exits.
          e.preventDefault();
          active.blur();
          isKeyboardNavigatingRef.current = false;
          return;
        }
        if (state.focusedTrackIndex !== null && state.focusedTrackIndex !== undefined) {
          const trackEl = document.querySelector(
            `.track-wrapper[data-track-index="${state.focusedTrackIndex}"] .track`,
          ) as HTMLElement | null;
          if (trackEl) {
            e.preventDefault();
            trackEl.focus();
            isKeyboardNavigatingRef.current = false;
            return;
          }
        }
        // No focused track to land on — fall back to clearing focus.
        if (active && active !== document.body && typeof active.blur === 'function') {
          e.preventDefault();
          active.blur();
          isKeyboardNavigatingRef.current = false;
          return;
        }
      }

      // --- Cmd/Ctrl+, : open Preferences ---
      if ((e.metaKey || e.ctrlKey) && e.key === ',') {
        if (onOpenPreferences) {
          e.preventDefault();
          onOpenPreferences();
          return;
        }
      }

      // --- Cmd/Ctrl+P : the COMMAND PALETTE (2026-10-13, "I want command
      // palette on cmd + p") — every named action by name, the chord
      // shown beside it. ⌘P was Go to… for an hour the same day; Go to…
      // is now Edit › Go to… and a palette command. ⌘P is free in the
      // real build and the Electron menu. Before the bare-P Pause
      // further down the chain.
      if ((e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey && (e.code === 'KeyP' || (!e.code && e.key.toLowerCase() === 'p')) && onCommandPalette) {
        e.preventDefault();
        onCommandPalette();
        return;
      }

      // --- Cmd/Ctrl+= / Cmd/Ctrl+- : zoom in / out (2026-10-12) ---
      // The real app's Ctrl+= / Ctrl+-. '+' is what Shift+= types, so a
      // "Cmd++" press zooms in too; the numpad's + and - join their keys.
      // Matched before the Shift block below so Cmd+Shift+= is not lost.
      if ((e.metaKey || e.ctrlKey) && !e.altKey) {
        const zoomInKey = e.key === '=' || e.key === '+' || e.code === 'Equal' || e.code === 'NumpadAdd';
        const zoomOutKey = e.key === '-' || e.key === '_' || e.code === 'Minus' || e.code === 'NumpadSubtract';
        if (zoomInKey && onZoomIn) {
          e.preventDefault();
          onZoomIn();
          return;
        }
        if (zoomOutKey && onZoomOut) {
          e.preventDefault();
          onZoomOut();
          return;
        }
      }

      // --- Cmd/Ctrl+Shift+F/X/C : track-size commands (AU3 heritage) ---
      // Fit to height / Expand all / Collapse all. Must precede the Cut
      // and Copy branches down the chain (those match lowercase-only keys,
      // but keep these together and early regardless).
      if ((e.metaKey || e.ctrlKey) && e.shiftKey && !e.altKey) {
        const key = e.key.toLowerCase();
        if (key === 'f' && onFitTracksToHeight) {
          e.preventDefault();
          onFitTracksToHeight();
          return;
        }
        if (key === 'x' && onExpandAllTracks) {
          e.preventDefault();
          onExpandAllTracks();
          return;
        }
        if (key === 'c' && onCollapseAllTracks) {
          e.preventDefault();
          onCollapseAllTracks();
          return;
        }
      }

      // --- Option+Cmd/Ctrl+C / X / 0: collapse / expand / fit the track you are on ---
      // FIT IS ⌥⌘0 (2026-10-13, the shortcut review: F belongs to the clip
      // family — F / ⌥F / ⌥⇧F are the fades — so fit left the letter; 0 is
      // "fit" the way ⌘0 is in browsers and Figma); ⌥⌘⇧0 fits all, and
      // ⌘⇧F stays as Audacity 3's chord for the same.
      // and with SHIFT every track (2026-10-08, "collapse just the
      // selected track", then "Shift is a great perform-this-to-all
      // modifier"): one family, base chord = the track you are on, Shift
      // = all. ⌘⇧C / ⌘⇧X above stay as Audacity 3's chords for the same
      // "all" commands. Matched on e.code: Option+C types "ç" and
      // Option+X "≈" on macOS, so e.key is useless here (the ⌥⌘I rule).
      // (A synthetic event with no code — the browser pane's key tool —
      // falls back to the key letter.)
      const letter = e.code === 'KeyC' || (!e.code && e.key.toLowerCase() === 'c') ? 'c'
        : e.code === 'KeyX' || (!e.code && e.key.toLowerCase() === 'x') ? 'x'
        // F since 2026-11-12 ("please can we use cmd + opt + f?" — back
        // to the 2026-10-08 chord; the 2026-10-13 move to 0 is undone
        // now that the blow-up IS the height family's F). ⌥⇧F (the
        // fades dialog) carries no meta, ⌥F no meta either — no clash.
        : e.code === 'KeyF' || (!e.code && e.key.toLowerCase() === 'f') ? 'f'
        // 0: RESET to the default height (2026-11-12) — the key F freed
        : e.code === 'Digit0' || e.code === 'Numpad0' || (!e.code && (e.key === '0' || e.key === ')')) ? '0' : null;
      if ((e.metaKey || e.ctrlKey) && e.altKey && letter) {
        // F: blow the track I'm on up; 0: reset it; Shift = all
        const cb = letter === 'c'
          ? (e.shiftKey ? onCollapseAllTracks : onCollapseSelectedTracks)
          : letter === 'x'
            ? (e.shiftKey ? onExpandAllTracks : onExpandSelectedTracks)
            : letter === '0'
              ? (e.shiftKey ? onResetAllTrackHeights : onResetSelectedTrackHeights)
              : (e.shiftKey ? onFitTracksToHeight : onFitSelectedTracksToHeight);
        if (cb) {
          e.preventDefault();
          cb();
          return;
        }
      }

      // --- Home/End ---
      // Playhead → project start / end. Skipped only when focus is
      // inside an actual toolbar or menubar (where the browser's
      // native Home/End walks between items). Track panels use
      // role="group" too, but we want the playhead shortcut to work
      // there — so `[role="group"]` is intentionally NOT in the
      // early-exit list.
      if (e.key === 'Home' || e.key === 'End') {
        const target = e.target as HTMLElement;
        if (target.closest('[role="toolbar"], [role="menubar"]')) {
          return;
        }
        e.preventDefault();
        handleHomeEnd(e, navDeps);
        return;
      }

      // --- Spacebar ---
      if (e.key === ' ') {
        const target = e.target as HTMLElement;
        const isTextField = target.tagName === 'TEXTAREA' ||
          (target.tagName === 'INPUT' && ['text', 'search', 'url', 'email', 'tel', 'password', 'number'].includes((target as HTMLInputElement).type)) ||
          target.isContentEditable;

        if (!isTextField) {
          e.preventDefault();
          // Shift+Space: play through — ignore the selection's end bound.
          handleSpacebar(transportDeps, { ignoreSelectionEnd: e.shiftKey });
          return;
        }
      }

      // --- W: Play Selection ---
      // Snaps the playhead to the selection start and plays the range,
      // wherever the playhead was; Shift+W plays through past the end.
      // Plain W only — Cmd/Ctrl+W stays close (handled further down).
      if ((e.key === 'w' || e.key === 'W') && !e.metaKey && !e.ctrlKey && !e.altKey) {
        const target = e.target as HTMLElement;
        const isTextField = target.tagName === 'TEXTAREA' ||
          (target.tagName === 'INPUT' && ['text', 'search', 'url', 'email', 'tel', 'password', 'number'].includes((target as HTMLInputElement).type)) ||
          target.isContentEditable;

        if (!isTextField) {
          e.preventDefault();
          handlePlaySelection(transportDeps, { ignoreSelectionEnd: e.shiftKey });
          return;
        }
      }

      // --- B: Play to Selection (AU3 heritage) --- plays between the
      // mouse pointer's timeline position and the cursor (up to the cursor
      // when the pointer is left of it), then returns the playhead to the
      // cursor. Needs the pointer over the canvas; plain B only.
      if ((e.key === 'b' || e.key === 'B') && !e.metaKey && !e.ctrlKey && !e.altKey && !e.shiftKey) {
        const target = e.target as HTMLElement;
        const isTextField = target.tagName === 'TEXTAREA' ||
          (target.tagName === 'INPUT' && ['text', 'search', 'url', 'email', 'tel', 'password', 'number'].includes((target as HTMLInputElement).type)) ||
          target.isContentEditable;

        if (!isTextField) {
          e.preventDefault();
          handlePlayToCursor(transportDeps);
          return;
        }
      }

      // --- X: Play/Stop and Set Cursor (Audacity heritage) ---
      // Like Space, but stopping leaves the playhead where playback
      // stopped instead of returning to the start marker. Plain X only —
      // Cmd/Ctrl+X stays Cut (handled further down the chain).
      if ((e.key === 'x' || e.key === 'X') && !e.metaKey && !e.ctrlKey && !e.altKey && !e.shiftKey) {
        const target = e.target as HTMLElement;
        const isTextField = target.tagName === 'TEXTAREA' ||
          (target.tagName === 'INPUT' && ['text', 'search', 'url', 'email', 'tel', 'password', 'number'].includes((target as HTMLInputElement).type)) ||
          target.isContentEditable;

        if (!isTextField) {
          e.preventDefault();
          handlePlayStopSetCursor(transportDeps);
          return;
        }
      }

      // --- R: Record ---
      if (e.key === 'r' || e.key === 'R') {
        const target = e.target as HTMLElement;
        const isTextInput = target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' ||
          target.getAttribute('role') === 'textbox' || target.isContentEditable;
        if (!isTextInput && !e.metaKey && !e.ctrlKey && !e.altKey) {
          e.preventDefault();
          handleRecordToggle(transportDeps);
          return;
        }
      }

      // --- E: Toggle effects panel ---
      // Panel closed → remember whatever the user was focused on, open
      //   the panel for the focused track, Add-effect button auto-
      //   focuses on mount.
      // Panel open  → close the panel and restore focus to whatever
      //   the user had before opening it (a clip, the track wrapper,
      //   a button — whatever).
      if (e.key === 'e' || e.key === 'E') {
        handleEffectsKey(e, { effectsPanel, setEffectsPanel, effectsPanelFocusOriginRef, transportDeps });
        return;
      }

      // --- C: Toggle the split tool (bare key, no modifiers) ---
      // "C for cut" (2026-10-12): it was S, the real build's split-tool
      // key, moved so S can focus a clip's STRETCH handles beside F (fade)
      // and T (trim). Shift+S stays Solo.
      if ((e.key === 'c' || e.key === 'C') && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
        const target = e.target as HTMLElement;
        const isTextInput = target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' ||
          target.getAttribute('role') === 'textbox' || target.getAttribute('contenteditable') === 'true';
        if (!isTextInput) {
          e.preventDefault();
          dispatch({ type: 'SET_SPLIT_MODE', payload: !state.splitMode });
          return;
        }
      }

      // --- P: PLAY / PAUSE (2026-10-13, "P needs to map to play/pause") ---
      // Play from the playhead; while playing, PAUSE — the cursor stays
      // where playback paused (X's behaviour, Audacity 3's "Play/Stop and
      // Set Cursor"), unlike Space, whose stop returns the playhead to
      // where the run began. The row said "Pause" and nothing was bound.
      if ((e.key === 'p' || e.key === 'P') && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
        const target = e.target as HTMLElement;
        const isTextInput = target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' ||
          target.getAttribute('role') === 'textbox' || target.getAttribute('contenteditable') === 'true';
        if (!isTextInput) {
          e.preventDefault();
          handlePlayStopSetCursor(transportDeps);
          return;
        }
      }

      // --- M: THE MIXER PANEL on / off (2026-10-13, "M will bring up the
      //     mixer") — the toolbar's Mixer button as a key; with E (the
      //     effects panel) the bare letters that open panels.
      if ((e.key === 'm' || e.key === 'M') && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey && onToggleMixer) {
        const target = e.target as HTMLElement;
        const isTextInput = target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' ||
          target.getAttribute('role') === 'textbox' || target.getAttribute('contenteditable') === 'true';
        if (!isTextInput) {
          e.preventDefault();
          onToggleMixer();
          return;
        }
      }

      // --- − / = / 0: PLAYBACK SPEED (2026-11-05, "add the three keys") —
      //     − slower, = faster (a tenth per press), 0 the A/B between 100%
      //     and the last speed. The unmodified forms of zoom's ⌘− / ⌘=,
      //     with 0 as "back to normal" the way ⌥⌘0 is fit; matched on the
      //     code so a non-US layout keeps the three keys side by side.
      //     Comma / period (YouTube's < >) are the playhead jumps and the
      //     brackets (VLC's) the clip edges; the real build's
      //     play-speed-inc / play-speed-dec ship unbound. A focused fade
      //     handle stops its own 0 (reset the curve) before it gets here.
      //     SINCE 2026-11-11 THE BARE KEYS JUMP to the next stop that way
      //     (25 · 50 · 100 · 200 · 300%) and SHIFT is the FINE step, a tenth
      //     ("can we make - and = shortcuts make bigger jumps? Like 2x and
      //     3x for = and 0.5 0.25 for -?"). Shift+0 is nothing.
      if (!e.metaKey && !e.ctrlKey && !e.altKey && (onSpeedStep || onSpeedToggle)) {
        const slower = e.code === 'Minus' || e.code === 'NumpadSubtract' || (!e.code && (e.key === '-' || e.key === '_'));
        const faster = e.code === 'Equal' || e.code === 'NumpadAdd' || (!e.code && (e.key === '=' || e.key === '+'));
        const toggle = !e.shiftKey && (e.code === 'Digit0' || e.code === 'Numpad0' || (!e.code && e.key === '0'));
        if (slower || faster || toggle) {
          const target = e.target as HTMLElement;
          const isTextInput = target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' ||
            target.getAttribute('role') === 'textbox' || target.getAttribute('contenteditable') === 'true';
          if (!isTextInput) {
            e.preventDefault();
            if (toggle) onSpeedToggle?.();
            else onSpeedStep?.(faster ? 1 : -1, e.shiftKey);
            return;
          }
        }
      }

      // --- Shift+S / Shift+U: Solo / Mute the focused track ---
      // Mirrors the M / S buttons in the track-control-panel header.
      // Falls back to the selection when the focused track is part of
      // it (Model 3): focused-in-selection toggles every selected
      // track in lock-step, otherwise just the focused one.
      if (
        e.shiftKey
        && !e.metaKey
        && !e.ctrlKey
        && !e.altKey
        && (e.key === 'S' || e.key === 's' || e.key === 'U' || e.key === 'u')
      ) {
        const target = e.target as HTMLElement;
        const tag = target.tagName;
        const isTextInput = tag === 'INPUT' || tag === 'TEXTAREA'
          || target.getAttribute('role') === 'textbox'
          || target.getAttribute('contenteditable') === 'true';
        if (isTextInput) return;
        const fti = state.focusedTrackIndex;
        if (fti === null || fti === undefined) return;
        e.preventDefault();
        const isSolo = e.key === 'S' || e.key === 's';
        const focusInSelection = (state.selectedTrackIndices || []).includes(fti);
        const trackIndices = focusInSelection
          ? state.selectedTrackIndices
          : [fti];
        for (const ti of trackIndices) {
          const t = state.tracks[ti];
          if (!t) continue;
          const newValue = isSolo ? !(t.soloed ?? false) : !(t.muted ?? false);
          dispatch({
            type: 'UPDATE_TRACK',
            payload: {
              index: ti,
              track: isSolo ? { soloed: newValue } : { muted: newValue },
            },
          });
          if (!isSolo) {
            if (newValue) {
              audioManagerRef.current?.setTrackMuted?.(ti, true);
            } else {
              audioManagerRef.current?.setTrackGain?.(ti, (t.gain ?? 75) as number);
            }
          }
        }
        // Announce so screen-reader users hear the toggle land.
        const action = isSolo ? 'Solo' : 'Mute';
        if (trackIndices.length === 1) {
          const t = state.tracks[trackIndices[0]];
          const newValue = isSolo ? !(t.soloed ?? false) : !(t.muted ?? false);
          announce(`${action} ${newValue ? 'on' : 'off'}`);
        } else {
          announce(`${action} toggled on ${trackIndices.length} tracks`);
        }
        return;
      }

      // --- L: Loop region (bare key, no Cmd/Ctrl — those are reserved for
      //     other shortcuts like Cmd+Shift+L for new label track) ---
      if ((e.key === 'l' || e.key === 'L') && !e.metaKey && !e.ctrlKey) {
        const target = e.target as HTMLElement;
        const isTextInput = target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' ||
          target.getAttribute('role') === 'textbox' || target.getAttribute('contenteditable') === 'true';
        if (!isTextInput) {
          e.preventDefault();
          handleLoopToggle(transportDeps);
          return;
        }
      }

      // --- ArrowUp/Down: Track focus ---
      if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
        const target = e.target as HTMLElement;
        if (target.hasAttribute('data-clip-id')) {
          return;
        }
        // Vertical rulers own their own ArrowUp/Down (step ruler-by-
        // ruler). Don't steal them via the single-item-group fall-
        // through logic below.
        if (target.hasAttribute('data-track-ruler-index')) {
          return;
        }
        // Focus inside the project toolbar or transport toolbar must
        // never leak into track-focus movement — arrows there belong
        // to the toolbar's own roving nav (or nothing at all).
        if (target.closest('.project-toolbar, .transport-toolbar')) {
          return;
        }
        // Add-new track button — arrows do nothing here.
        if (target.closest('.track-control-side-panel__add-group')) {
          return;
        }
        // If a clip is currently selected but doesn't have DOM focus
        // (typical after clicking a clip header or a Tab that moved
        // focus elsewhere), treat the selected clip's track as the
        // "current" track and step to the prev / next one. Beats
        // silently jumping to the first / last track via the
        // single-item-group fallback below.
        //
        // Skipped when:
        //   - Shift is held: Shift+Arrow is track-selection extend,
        //     handled by TrackNew.onKeyDown on the .track container.
        //     Stealing it here would collapse the selection to a
        //     single track on every press.
        //   - Focus is already on a .track container: TrackNew's own
        //     onKeyDown handles arrows and doesn't need this fallback.
        //   - Focus owns arrows for its own value adjustment
        //     (slider / knob / text input).
        {
          const tag = target.tagName;
          const isTrackContainer = target.classList?.contains('track');
          const ownsArrows = e.shiftKey
            || isTrackContainer
            || tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT'
            || target.getAttribute('role') === 'slider'
            || target.getAttribute('contenteditable') === 'true'
            || target.closest('.track-control-panel')
            // An open MENU owns its arrows — the ContextMenu walks its
            // items in the capture phase, and this fallback then moved
            // the TRACK focus out from under it (2026-10-12, "when we
            // opened the context menu and pressed down, it moved track
            // focus down instead of moving to the next menu item")
            || target.closest('[role="menu"], [role="menuitem"]');
          if (!ownsArrows) {
            let selectedClipTrack: number | null = null;
            outer: for (let ti = 0; ti < state.tracks.length; ti++) {
              const t = state.tracks[ti];
              for (const c of t.clips || []) {
                if (c.selected) { selectedClipTrack = ti; break outer; }
              }
              for (const c of t.midiClips || []) {
                if (c.selected) { selectedClipTrack = ti; break outer; }
              }
            }
            if (selectedClipTrack !== null) {
              const dir = e.key === 'ArrowDown' ? 1 : -1;
              const nextIndex = selectedClipTrack + dir;
              if (nextIndex >= 0 && nextIndex < state.tracks.length) {
                e.preventDefault();
                dispatch({ type: 'SET_FOCUSED_TRACK', payload: nextIndex });
                if (trackSelectionMode === 'follows-focus') {
                  dispatch({ type: 'SELECT_TRACK', payload: nextIndex });
                  setSelectionAnchor(nextIndex);
                }
                setTimeout(() => {
                  const trackEl = document.querySelector(
                    `.track-wrapper[data-track-index="${nextIndex}"] .track`,
                  ) as HTMLElement | null;
                  if (trackEl) {
                    trackEl.setAttribute('data-focus-from-nav', '1');
                    trackEl.focus();
                  }
                }, 0);
                return;
              }
              // At an edge — still preventDefault so the browser
              // doesn't scroll while we hold at the boundary.
              e.preventDefault();
              return;
            }
          }
        }
        const groupAncestor = target.closest(
          '[role="toolbar"], [role="group"], [role="menubar"], [role="region"], [role="menu"]',
        ) as HTMLElement | null;
        if (groupAncestor) {
          // Track-control-panel children (Pan / Volume slots, mute /
          // solo, etc.) live inside the panel's own arrow-nav scope
          // — the panel handles ArrowUp/Down to step between siblings
          // and ArrowLeft/Right to cycle. We must NOT steal those
          // arrows even when the immediate group only contains one
          // focusable (the Pan slot wraps a single Knob, but stepping
          // out of the slot should land on the next panel sibling,
          // not jump to a new track).
          if (target.closest('.track-control-panel')) {
            return;
          }
          // Multi-item tab groups own arrows for their internal nav —
          // we mustn't steal them. Single-item groups (e.g. the
          // "Add new" button, the timeline ruler) should fall through
          // and let the user arrow straight into the track list.
          const focusables = Array.from(
            groupAncestor.querySelectorAll<HTMLElement>(
              'button, input, select, textarea, a[href], [tabindex]:not([tabindex="-1"])',
            ),
          ).filter((el) => !el.hasAttribute('disabled') && el.offsetParent !== null);
          if (focusables.length > 1) {
            return;
          }
          // Single-item group → jump to the first / last track since
          // we're entering the track list from outside, not stepping
          // from an existing focused track.
          if (state.tracks.length === 0) return;
          e.preventDefault();
          const targetIndex = e.key === 'ArrowDown' ? 0 : state.tracks.length - 1;
          dispatch({ type: 'SET_FOCUSED_TRACK', payload: targetIndex });
          if (trackSelectionMode === 'follows-focus') {
            dispatch({ type: 'SELECT_TRACK', payload: targetIndex });
            setSelectionAnchor(targetIndex);
          }
          // Defer DOM focus so React renders the new focusedTrackIndex
          // first; otherwise the track wrapper's onFocus logic sees a
          // stale state.
          setTimeout(() => {
            const trackEl = document.querySelector(
              `.track-wrapper[data-track-index="${targetIndex}"] .track`,
            ) as HTMLElement | null;
            if (trackEl) {
              trackEl.setAttribute('data-focus-from-nav', '1');
              trackEl.focus();
            }
          }, 0);
          return;
        }
        e.preventDefault();
        handleTrackFocus(e, navDeps);
        return;
      }

      // --- [ / ] : the playhead to the previous / next CLIP EDGE on any
      // track; Shift+[ / ] grow the time selection edge by edge
      // (user decision 2026-10-13, "use [ and ] to jump between clip
      // edges and shift + [ / ] to select in between" — the bracket is
      // the edge: [ ] go to it, ⇧[ ] select to it, ⌥[ ] trim to it, the
      // last TrackNew's on a focused clip). J / K did the jump for the
      // focused track alone until then; unbound now ("just unlink j and
      // k for now"). Matched on the code: a layout may put another
      // character on the key. Option is left alone (TrackNew's trims).
      const bracket = e.code === 'BracketLeft' || e.key === '[' || e.key === '{' ? 'left'
        : e.code === 'BracketRight' || e.key === ']' || e.key === '}' ? 'right' : null;
      // (Cmd/Ctrl rides only WITH Shift — the shrink; a bare Cmd+bracket
      // is nothing here, and Option+bracket is TrackNew's trim.)
      if (bracket && !e.altKey && (e.shiftKey || (!e.metaKey && !e.ctrlKey))) {
        if (e.defaultPrevented) return;
        const target = e.target as HTMLElement;
        const isTextInput = target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' ||
          target.getAttribute('role') === 'textbox' || target.getAttribute('contenteditable') === 'true';
        if (isTextInput) return;
        e.preventDefault();
        handleBracketEdge(e, bracket === 'left', playheadDeps);
        return;
      }

      // --- ArrowLeft / ArrowRight: nudge the playhead ---
      // Plain arrow → 0.1 s playhead nudge.
      // Shift + arrow → extend the time selection by 0.1 s in that
      //                 direction (creates one at the playhead when
      //                 none exists).
      // Cmd/Ctrl + arrow → "move whatever's under the gesture":
      //   - a focused clip (handled by the clip's own keydown)
      //   - clips a time selection overlaps on the selected tracks
      //   - otherwise no-op so the gesture never silently turns into
      //     a playhead jump. , / . own the 1 s playhead jump.
      // Option + arrow → the playhead to the previous / next clip edge;
      //                  with Shift, the selection grows to it.
      // Cmd+Shift + arrow → shrink the time selection.
      //
      // Fires when nothing else has claimed the arrow:
      //   - Element-level handlers that own arrows (clip nav in non-
      //     flat mode, Knob / range slider) call preventDefault, and
      //     defaultPrevented short-circuits us out.
      //   - In flat-nav mode the clip / track wrappers don't intercept
      //     plain arrows so we naturally pick them up and move the
      //     playhead.
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        if (e.defaultPrevented) return;
        const target = e.target as HTMLElement;
        const tag = target.tagName;
        // Skip when the focused element owns arrow keys for its own
        // value adjustment / text editing.
        if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
        if (target.getAttribute('role') === 'slider') return;
        if (target.getAttribute('contenteditable') === 'true') return;
        // Focus inside the project toolbar or transport toolbar must
        // never nudge the playhead — arrows there belong to the
        // toolbar's own roving nav (or nothing at all).
        if (target.closest('.project-toolbar, .transport-toolbar')) return;
        // Add-new track button — arrows do nothing here.
        if (target.closest('.track-control-side-panel__add-group')) return;

        const isLeftward = e.key === 'ArrowLeft';
        const cmdHeld = e.metaKey || e.ctrlKey;

        // OPTION+ARROW IS THE CLIP EDGE, AS IT IS THE WORD IN TEXT
        // (user decision 2026-11-05, "option arrow might be a good
        // shortcut to jump cursor between clip edges, like with text
        // edit"): ⌥← / ⌥→ park the playhead on the previous / next clip
        // edge of the track you are on and ⌥⇧← / ⌥⇧→ grow the time
        // selection to it — the brackets' [ ] and ⇧[ ], a second
        // binding for the same command, on keys that sit in one place
        // on every layout. Option was the 1 s step here until then, an
        // unlisted double of comma / period, which keep it. With Cmd
        // the chord is still the clip move's 1 s (below).
        if (e.altKey && !cmdHeld) {
          e.preventDefault();
          handleBracketEdge(e, isLeftward, playheadDeps);
          return;
        }

        // Cmd+Arrow on a time selection that overlaps any clips:
        // move the clips together with the selection. Mirrors the
        // Cmd+Arrow-on-focused-clip behaviour so the gesture means
        // the same thing whether you're "on" a clip or "around" some
        // clips. We scope the search to the selected tracks (or the
        // focused track when nothing's selected) so a wide time
        // selection across the whole canvas doesn't accidentally
        // sweep up clips on tracks the user never targeted. When the
        // time selection doesn't touch any clip on the scoped tracks
        // we fall through to the playhead-jump path.
        if (
          cmdHeld
          && !e.shiftKey
          && state.timeSelection
          && !target.closest('[data-clip-id]')
        ) {
          const { startTime, endTime } = state.timeSelection;
          const EPS = 0.0001;
          // Scope chain matches DELETE_TIME_RANGE: the selection's own
          // tracks (the rows the user drew across) → legacy
          // selectedTrackIndices → focused track.
          const scopedTrackIndices = resolveTimeSelectionScope(
            state.timeSelection,
            state.selectedTrackIndices ?? [],
            state.focusedTrackIndex !== null && state.focusedTrackIndex !== undefined
              ? [state.focusedTrackIndex]
              : [],
          );
          type Overlap = { trackIndex: number; clipId: number };
          const overlapping: Overlap[] = [];
          for (const ti of scopedTrackIndices) {
            const t = state.tracks[ti];
            if (!t) continue;
            for (const c of t.clips) {
              if (c.start < endTime - EPS && c.start + c.duration > startTime + EPS) {
                overlapping.push({ trackIndex: ti, clipId: c.id });
              }
            }
          }
          if (overlapping.length > 0) {
            e.preventDefault();
            // Alt = fast (1s), plain = fine (0.1s). Matches the
            // playhead-nudge and focused-clip Cmd+Arrow conventions.
            const step = e.altKey ? 1.0 : 0.1;
            const delta = isLeftward ? -step : step;
            // Mirror the drag-into-time-selection behaviour: promote
            // every overlapping clip to selected and drop the time
            // selection, then move the group as one. Subsequent
            // Cmd+Arrow presses move the same group without needing
            // to re-find overlappers — the selection is now what
            // "the group" means.
            const anyUnselected = overlapping.some(({ trackIndex: ti, clipId }) => {
              const c = state.tracks[ti]?.clips.find((cc) => cc.id === clipId);
              return c && !c.selected;
            });
            if (anyUnselected) {
              dispatch({
                type: 'SELECT_CLIPS',
                payload: overlapping.map(({ trackIndex, clipId }) => ({
                  trackIndex,
                  clipId,
                })),
              });
              dispatch({ type: 'SET_TIME_SELECTION', payload: null });
            }
            dispatch({
              type: 'MOVE_SELECTED_CLIPS',
              payload: { deltaSeconds: delta },
            });
            // Signal Canvas's Cmd/Ctrl keyup handler to run
            // resolveOverlap once the modifier is released.
            pendingClipMoveResolution.current = true;
            return;
          }
        }

        // Cmd+Arrow is "move the thing under the gesture" — focused
        // clip, time-selection clips, or the current clip selection
        // (which is what a first-press-with-time-selection promoted
        // itself to). No fallback playhead jump; , / . own that. Skipped when Shift is also held so
        // Cmd+Shift+Arrow can reach the selection-reduce path in
        // handlePlayheadMove below.
        if (cmdHeld && !e.shiftKey) {
          const hasSelectedClip = state.tracks.some((t) =>
            t.clips.some((c) => c.selected)
            || (t.midiClips || []).some((c) => c.selected),
          );
          if (hasSelectedClip) {
            e.preventDefault();
            const step = e.altKey ? 1.0 : 0.1;
            const delta = isLeftward ? -step : step;
            dispatch({
              type: 'MOVE_SELECTED_CLIPS',
              payload: { deltaSeconds: delta },
            });
            pendingClipMoveResolution.current = true;
          }
          return;
        }
        e.preventDefault();
        // Plain = the 0.1 s playhead step. Option reaches here only
        // with Cmd+Shift (the selection shrink), where it is the 1 s
        // step; Option alone is the clip-edge jump above.
        const nudgeAmount = e.altKey ? 1.0 : 0.1;
        handlePlayheadMove(e, isLeftward, nudgeAmount, playheadDeps);
        return;
      }

      // Clear selection edges ref when not actively resizing
      if (selectionEdgesRef.current) {
        selectionEdgesRef.current = null;
      }

      // --- Enter: Clip/track selection ---
      if (e.key === 'Enter') {
        const target = e.target as HTMLElement;
        const interactiveElements = ['BUTTON', 'INPUT', 'TEXTAREA', 'SELECT', 'A'];
        const hasRole = target.getAttribute('role');
        // `.track` is intentionally NOT considered interactive here —
        // when keyboard focus lands on a track element we want Enter to
        // select / deselect it (handleEnterSelection toggles when the
        // focused track is already the sole selection).
        const isInteractive = interactiveElements.includes(target.tagName) ||
          hasRole === 'button' || hasRole === 'checkbox' ||
          hasRole === 'menuitem' || hasRole === 'menuitemcheckbox' || hasRole === 'menuitemradio' ||
          hasRole === 'group';
        if (isInteractive) return;

        e.preventDefault();
        handleEnterSelection(e, navDeps);
        return;
      }

      // --- Comma/Period: Large playhead jumps ---
      // Skip when Cmd/Ctrl is held — Cmd+, is reserved for opening
      // Preferences (handled higher up). Shift is still allowed
      // because handlePlayheadMove uses it to extend the selection.
      if ((e.key === ',' || e.key === '.' || e.key === '<' || e.key === '>')
          && !e.metaKey && !e.ctrlKey) {
        e.preventDefault();
        const isLeftward = e.key === ',' || e.key === '<';
        handlePlayheadMove(e, isLeftward, 1.0, playheadDeps);
        return;
      }

      // --- Ctrl+K: Delete time range ---
      if ((e.ctrlKey || e.metaKey) && e.key === 'k') {
        e.preventDefault();
        handleDeleteTimeRange(playheadDeps);
        return;
      }

      // --- Cmd/Ctrl+G / Cmd/Ctrl+Shift+G: group / ungroup the selected clips
      // (2026-12-01, the real build's group-clips) ---
      if ((e.metaKey || e.ctrlKey) && !e.altKey && (e.key === 'g' || e.key === 'G')) {
        e.preventDefault();
        (e.shiftKey ? handleUngroupClips : handleGroupClips)({ state, dispatch });
        return;
      }

      // --- Cmd/Ctrl+I: Split clip(s) at the playhead ---
      // Cmd+Shift+I (handled below) is the explicit "every track"
      // gesture and ignores selection entirely.
      if ((e.ctrlKey || e.metaKey) && (e.key === 'i' || e.key === 'I') && !e.shiftKey && !e.altKey) {
        handleSplitAtPlayhead(e, { state, dispatch });
        return;
      }

      // --- Cmd/Ctrl+Shift+I: Slice every track at the playhead ---
      // Keyboard equivalent of Shift+click in split mode: walk every
      // track and split whichever clip the playhead currently sits
      // inside. No-ops on tracks where the playhead doesn't intersect
      // any clip.
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && (e.key === 'i' || e.key === 'I') && !e.altKey) {
        handleSplitAllTracks(e, { state, dispatch });
        return;
      }

      // --- Ctrl+Z / Ctrl+Shift+Z: Undo / Redo (also Ctrl+Y as redo alias) ---
      if ((e.metaKey || e.ctrlKey) && (e.key === 'z' || e.key === 'Z')) {
        e.preventDefault();
        dispatch({ type: e.shiftKey ? 'REDO' : 'UNDO' });
        return;
      }
      if ((e.metaKey || e.ctrlKey) && (e.key === 'y' || e.key === 'Y')) {
        e.preventDefault();
        dispatch({ type: 'REDO' });
        return;
      }

      // --- Ctrl+C: Copy ---
      if ((e.metaKey || e.ctrlKey) && e.key === 'c') {
        e.preventDefault();
        handleCopy(clipboardDeps);
        return;
      }

      // --- Ctrl+X: Cut ---
      if ((e.metaKey || e.ctrlKey) && e.key === 'x') {
        e.preventDefault();
        handleCut(clipboardDeps);
        return;
      }

      // --- Ctrl+V: Paste ---
      if ((e.metaKey || e.ctrlKey) && e.key === 'v') {
        e.preventDefault();
        handlePaste(clipboardDeps);
        return;
      }

      // --- Ctrl+T / Ctrl+Shift+T / Ctrl+Shift+L: Create new tracks ---
      // Cmd+T  → new mono audio track
      // Cmd+Shift+T → new stereo audio track
      // Cmd+Shift+L → new label track
      // The outer guard matches exactly the keys handled by trackCreationHandlers:
      // t/T (any modifier combo) and l/L only when Shift is held (so plain Cmd+L
      // still falls through to later handlers as it did before).
      if ((e.metaKey || e.ctrlKey) && (e.key === 't' || e.key === 'T' || ((e.key === 'l' || e.key === 'L') && e.shiftKey))) {
        handleTrackCreation(e, { state, dispatch });
        return;
      }

      // --- Ctrl+D: Duplicate the focused clip(s) or track(s) ---
      if ((e.metaKey || e.ctrlKey) && (e.key === 'd' || e.key === 'D')) {
        handleDuplicate(e, { state, dispatch });
        return;
      }

      // --- Ctrl+W: Close (delete) focused track ---
      if ((e.metaKey || e.ctrlKey) && (e.key === 'w' || e.key === 'W')) {
        const focused = state.focusedTrackIndex;
        if (focused === null || focused === undefined) return;
        e.preventDefault();
        const t = state.tracks[focused];
        const hasContent = t
          && ((t.clips?.length ?? 0) > 0 || (t.midiClips?.length ?? 0) > 0);
        confirmTrackDelete(
          1,
          () => dispatch({ type: 'DELETE_TRACK', payload: focused }),
          { skipDialog: !hasContent },
        );
        return;
      }

      // --- Cmd/Ctrl+Delete: Always delete the focused clip ---
      // Skips the priority cascade (labels → time → clips → tracks). Useful
      // when, e.g., a track is the most-recently-selected thing but you
      // want to delete the clip you've actually got focused.
      if ((e.metaKey || e.ctrlKey) && (e.key === 'Delete' || e.key === 'Backspace')) {
        const activeElement = document.activeElement as HTMLElement | null;
        const clipIdStr = activeElement?.getAttribute('data-clip-id');
        const trackIndexStr = activeElement?.getAttribute('data-track-index');
        if (clipIdStr !== null && clipIdStr !== undefined && trackIndexStr !== null && trackIndexStr !== undefined) {
          e.preventDefault();
          const clipId = !isNaN(Number(clipIdStr)) ? Number(clipIdStr) : clipIdStr;
          dispatch({
            type: 'DELETE_CLIP',
            payload: { trackIndex: parseInt(trackIndexStr, 10), clipId: typeof clipId === 'string' ? Number(clipId) : clipId },
          });
          return;
        }
        // No focused clip — fall through to the normal priority cascade.
      }

      // --- Delete/Backspace ---
      if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        handleDelete({
          state,
          dispatch,
          selectionAnchorRef,
          selectionEdgesRef,
          isKeyboardNavigating: isKeyboardNavigatingRef.current,
        });
        return;
      }
    };

    // UP / DOWN AFTER A MOUSE CLICK ON A TOOLBAR BUTTON MOVE BETWEEN TRACKS
    // (2026-12-07): the click leaves the focus on the button, and the
    // toolbar's roving navigation would take the arrows — so this runs in
    // the CAPTURE phase, before it (the seek keys' way). A toolbar reached
    // by keyboard keeps them; `arrowLeavesToolbarForTracks` is the rule.
    const handleToolbarTrackArrows = (e: KeyboardEvent) => {
      if (!arrowLeavesToolbarForTracks(e, getInputMode())) return;
      if (dialogOwnsKeyboard(e.target, document)) return;
      e.preventDefault();
      e.stopPropagation();
      handleTrackFocus(e, navDeps);
    };

    document.addEventListener('keydown', handleKeyDown);
    document.addEventListener('keydown', handleToolbarTrackArrows, true);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('keydown', handleToolbarTrackArrows, true);
    };
  }, [
    state.tracks,
    state.focusedTrackIndex,
    state.playheadPosition,
    state.selectedTrackIndices,
    state.timeSelection,
    state.focusedTrackIndex,
    state.splitMode,
    dispatch,
    isFlatNavigation,
    toggleLoopRegion,
    trackSelectionMode,
    pastingBehavior,
    pastingPushesBehavior,
    alwaysPasteAsNewClip,
    effectsPanel,
  ]);
}
