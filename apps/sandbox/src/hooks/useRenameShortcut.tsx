/**
 * F2 RENAMES THE CLIP OR TRACK YOU ARE ON — and every selected one with
 * it (user decision 2026-12-28; the target rule and the numbering are
 * utils/renameTargets.ts). F2 opens the ANCHOR's own inline field — the
 * clip header's, the track header's — through their rename requests;
 * Enter gives the name to every target, numbered when it ends in a
 * number, as ONE undo step (the undo gesture bracket); Escape cancels for
 * all. Focus goes back to where F2 was pressed (or to the clip renamed).
 *
 * A document listener mounted by EditorLayout, beside the other hotkeys
 * that need the editor's state. Refused in a text field (F2 there is the
 * field's) and under a dialog that owns the keyboard; plain F2 only. The
 * canvas half (the clip's request and its end) reaches CanvasTrackList
 * through RenameContext.
 */
import React from 'react';
import { announce } from '@audacity-ui/components';
import { useTracks } from '../contexts/useTracks';
import { clipOfElement } from './useFocusedClip';
import { dialogOwnsKeyboard } from '../utils/focusRouting';
import { numberedNames, resolveRenameScope, type RenameScope } from '../utils/renameTargets';

type RenameEnd = 'enter' | 'escape' | 'blur';

export interface RenameContextValue {
  /** The clip F2 asked to rename */
  clipRequest: { trackIndex: number; clipId: number; n: number } | null;
  /** True while this clip's F2 rename is open: its own one-clip commit
   *  is left to `onClipRenameEnd`, which renames every target */
  isRenamingClip: (trackIndex: number, clipId: number) => boolean;
  onClipRenameEnd: (trackIndex: number, clipId: number, committed: string | null, how: RenameEnd) => void;
}

export const RenameContext = React.createContext<RenameContextValue | null>(null);
export const useRenameContext = () => React.useContext(RenameContext);

export function isRenameHotkey(e: KeyboardEvent): boolean {
  return e.key === 'F2' && !e.metaKey && !e.ctrlKey && !e.altKey && !e.shiftKey;
}

/** The track whose header or row holds the focus — not a clip in it */
function trackOfElement(el: Element | null): number | null {
  if (!el || clipOfElement(el)) return null;
  const host = el.closest<HTMLElement>('[data-track-panel-index], [data-track-index]');
  if (!host) return null;
  const raw = host.getAttribute('data-track-panel-index') ?? host.getAttribute('data-track-index');
  const n = Number(raw);
  return raw !== null && Number.isInteger(n) ? n : null;
}

export function useRenameShortcut() {
  const { state, dispatch } = useTracks();
  const stateRef = React.useRef(state);
  React.useEffect(() => { stateRef.current = state; }, [state]);

  const [clipRequest, setClipRequest] = React.useState<RenameContextValue['clipRequest']>(null);
  const [trackRequest, setTrackRequest] = React.useState<{ index: number; n: number } | null>(null);
  const counterRef = React.useRef(0);
  const scopeRef = React.useRef<(RenameScope & { origin: HTMLElement | null }) | null>(null);

  React.useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!isRenameHotkey(e)) return;
      if (dialogOwnsKeyboard(e.target, document)) return;
      const target = e.target instanceof Element ? e.target : null;
      if (target?.closest('input, textarea, select, [contenteditable="true"]')) return;
      const s = stateRef.current;
      const active = document.activeElement;
      // The DOM focus can stay on a header a lane click left behind (the
      // lane takes the click, not always the focus); the app's focused
      // track always follows the click, so it names the track you are on
      const domTrack = trackOfElement(active);
      const scope = resolveRenameScope(s.tracks, {
        focusedClip: clipOfElement(active),
        focusedTrackDom: domTrack === null ? null : (s.focusedTrackIndex ?? domTrack),
        focusedTrackIndex: s.focusedTrackIndex,
        selectedTrackIndices: s.selectedTrackIndices,
        lastSelectedClip: s.lastSelectedClip,
      });
      if (!scope) return;
      e.preventDefault();
      const origin = active instanceof HTMLElement && active !== document.body ? active : null;
      scopeRef.current = { ...scope, origin };
      const n = ++counterRef.current;
      const count = scope.targets.length;
      if (scope.kind === 'clip') {
        setClipRequest({ ...scope.anchor, n });
        if (count > 1) announce(`Renaming ${count} clips`);
      } else {
        setTrackRequest({ index: scope.anchor, n });
        if (count > 1) announce(`Renaming ${count} tracks`);
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, []);

  /** Close the open F2 rename: name every target, return the focus */
  const finish = React.useCallback((committed: string | null, how: RenameEnd, fallbackFocus: () => HTMLElement | null) => {
    const scope = scopeRef.current;
    scopeRef.current = null;
    if (!scope) return;
    if (committed) {
      const names = numberedNames(committed, scope.targets.length);
      const tracks = stateRef.current.tracks;
      dispatch({ type: 'BEGIN_UNDO_GESTURE' });
      if (scope.kind === 'clip') {
        scope.targets.forEach((t, i) => {
          const clip = tracks[t.trackIndex]?.clips.find((c) => c.id === t.clipId);
          if (!clip || clip.name === names[i]) return;
          dispatch({ type: 'UPDATE_CLIP', payload: { trackIndex: t.trackIndex, clipId: t.clipId, updates: { name: names[i] } } });
        });
      } else {
        scope.targets.forEach((index, i) => {
          const track = tracks[index];
          if (!track || track.name === names[i]) return;
          dispatch({ type: 'UPDATE_TRACK', payload: { index, track: { name: names[i] } } });
        });
      }
      dispatch({ type: 'END_UNDO_GESTURE' });
      if (scope.targets.length > 1) announce(`Renamed ${scope.targets.length} ${scope.kind === 'clip' ? 'clips' : 'tracks'}`);
    }
    // A click away keeps the focus where it went; Enter and Escape hand
    // it back — after the field's own focus return has run
    if (how === 'blur') return;
    window.setTimeout(() => {
      const el = scope.origin?.isConnected ? scope.origin : fallbackFocus();
      el?.focus();
    }, 0);
  }, [dispatch]);

  const isRenamingClip = React.useCallback((trackIndex: number, clipId: number) => {
    const scope = scopeRef.current;
    return scope?.kind === 'clip' && scope.anchor.trackIndex === trackIndex && scope.anchor.clipId === clipId;
  }, []);

  const onClipRenameEnd = React.useCallback((trackIndex: number, clipId: number, committed: string | null, how: RenameEnd) => {
    if (!isRenamingClip(trackIndex, clipId)) return;
    setClipRequest(null);
    finish(committed, how, () => document.querySelector<HTMLElement>(`[data-clip-id="${clipId}"][data-track-index="${trackIndex}"]`));
  }, [finish, isRenamingClip]);

  const isRenamingTrack = React.useCallback((index: number) => {
    const scope = scopeRef.current;
    return scope?.kind === 'track' && scope.anchor === index;
  }, []);

  const onTrackRenameEnd = React.useCallback((index: number, committed: string | null, how: RenameEnd) => {
    if (!isRenamingTrack(index)) return;
    // The header returns the focus to its own name; with no origin, keep it
    finish(committed, how, () => null);
  }, [finish, isRenamingTrack]);

  const context = React.useMemo<RenameContextValue>(
    () => ({ clipRequest, isRenamingClip, onClipRenameEnd }),
    [clipRequest, isRenamingClip, onClipRenameEnd],
  );

  return { context, trackRequest, isRenamingTrack, onTrackRenameEnd };
}
