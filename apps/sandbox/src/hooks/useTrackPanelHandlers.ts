import { useCallback, useState } from 'react';
import { computeGroupLayout, type GroupRowLayout } from '@audacity-ui/core';
import {
  folderDescendantIndices,
  isHiddenByCollapse,
  moveTrackWithFolders,
  normalizeFolders,
  resolveDropLanding,
  resolveInPlaceLanding,
  type MoveMembership,
} from '../utils/trackFolders';
import React from 'react';
import { flushSync } from 'react-dom';
import type { AudioPlaybackManager } from '@audacity-ui/audio';
import { type Track, type TimeSelection } from '../contexts/TracksContext';
import { useTracksDispatch } from '../contexts/useTracks';
import { trackAudioExtent } from '../utils/trackAudioExtent';
import { selectTrackExclusive, toggleTrackSelection } from '../utils/trackSelection';
import type { EffectsPanelState, TrackContextMenuState } from '../hooks/useContextMenuState';
import {
  findTrackControlPanelByIndex,
  findFirstClipInTrack,
  findTrackRulerByIndex,
  findTrackContainerByIndex,
  findAfterTracksFocusTarget,
  resolveTrackDropIndex,
} from '../utils/focusRouting';

export interface UseTrackPanelHandlersOptions {
  tracks: Track[];
  selectedTrackIndices: number[];
  timeSelection: TimeSelection | null;
  playheadPosition: number;
  showVerticalRulers: boolean;
  trackSelectionMode: 'classic' | 'follows-focus';
  selectionAnchor: number | null;
  setSelectionAnchor: (anchor: number | null) => void;
  setControlPanelHasFocus: (index: number | null) => void;
  /** Service ref (no state) — mute/solo exclusive paths push gain/mute directly to audio playback. */
  audioManagerRef: React.MutableRefObject<AudioPlaybackManager>;
  effectsPanel: EffectsPanelState | null;
  setEffectsPanel: React.Dispatch<React.SetStateAction<EffectsPanelState | null>>;
  /** Shared with AppContextMenus so it can restore focus to the button that opened the track menu. */
  trackMenuTriggerRef?: React.MutableRefObject<HTMLElement | null>;
  setTrackContextMenu: React.Dispatch<React.SetStateAction<TrackContextMenuState | null>>;
}

/** What the pointer is over, in terms the landing resolver takes.
 *  `self` = the dragged block's own rows: it stays where it is, and
 *  only its level can change. */
interface DragHit {
  target: number | 'end' | 'self';
  lowerHalf: boolean;
}

/** Horizontal pointer travel per level, at a slot with a choice. */
const DEPTH_STEP_PX = 24;

export interface TrackPanelDragPreview {
  /** Track indices in their PREVIEWED order */
  order: number[];
  /** The dragged rows — a folder drags its whole subtree */
  ghostIndices: number[];
  indented: boolean;
  fromIndex: number;
  toIndex: number;
  membership: MoveMembership;
  /** The previewed list's group layout, by ORIGINAL track index, so
   *  every column draws the landing's levels and floors — not the
   *  ones the rows had when the drag began. Rows the move dissolves
   *  have no entry. */
  layout: Array<GroupRowLayout | undefined>;
  /** Set when the landing is inside a COLLAPSED group: the header to
   *  mark, since the row itself can't be shown in there. */
  intoCollapsed: number | null;
  /** The pointer's last resolved target: held while it rests on the
   *  dragged rows themselves, so moving sideways there can still
   *  change the level. */
  hit: DragHit;
}

export interface UseTrackPanelHandlersReturn {
  /**
   * Cmd+Click / Cmd+Enter on a track panel row. With a scoped time
   * selection active, the gesture edits the SELECTION SCOPE — which rows
   * the time selection covers — and leaves the track selection alone (the
   * two axes are independent). Without one, it falls back to the classic
   * track-selection toggle. Single copy — consumed by both the
   * TrackControlPanel `onToggleSelection` wiring and Canvas's
   * `onContainerEnter` Cmd/Ctrl+Enter branch.
   */
  toggleScopeOrTrackSelection: (index: number) => void;
  onMuteToggle: (e: React.MouseEvent<HTMLButtonElement>, index: number, track: Track) => void;
  onSoloToggle: (e: React.MouseEvent<HTMLButtonElement>, index: number, track: Track) => void;
  onEffectsClick: (index: number) => void;
  onFocusChange: (hasFocus: boolean, index: number) => void;
  onDragReorderDrop: (clientY: number, index: number, clientX?: number, startX?: number) => void;
  /** Live preview while a reorder drag is in flight. The pointer's
   *  sideways travel (`clientX` from `startX`, where the press began)
   *  picks the level where a slot could belong to more than one group. */
  onDragReorderMove: (clientY: number, index: number, clientX?: number, startX?: number) => void;
  onDragReorderEnd: () => void;
  dragPreview: TrackPanelDragPreview | null;
  onReorderVertical: (direction: 'up' | 'down', index: number) => void;
  onNavigateVertical: (direction: 'up' | 'down', shiftKey: boolean | undefined, index: number) => void;
  onAddLabelClick: (index: number) => void;
  onMenuClick: (e: React.MouseEvent<HTMLButtonElement>, index: number) => void;
  onClick: (index: number) => void;
  /** A double-click on the header SELECTS ALL AUDIO IN THE TRACK (2026-10-14):
   *  a time selection over the track's whole extent, scoped to it, the
   *  playhead at its start — Audacity 3's double-click in the Track Control
   *  Panel. A track with no clips is just selected. */
  onDoubleClick: (index: number) => void;
  /** A triple-click on a header SELECTS EVERY TRACK (2026-10-14), any
   *  time range dropped (the plain click's rule) */
  onTripleClick: () => void;
  onRangeSelection: (index: number) => void;
  onTabOut: (index: number) => void;
  onShiftTabOut: (index: number) => void;
}

/**
 * Per-track control-panel handlers, factored out of EditorLayout's
 * `state.tracks.map(...)` render loop (block C). Each TrackControlPanel
 * instance wires its props to a thin arrow that supplies its own
 * `index`/`track` from the map closure:
 *
 *   onMuteToggle={(e) => onMuteToggle(e, index, track)}
 *
 * so the closures here read purely from the options object rather than
 * from JSX-loop scope — same pattern as useTrackKeyboardHandlers.
 */
export function useTrackPanelHandlers(
  options: UseTrackPanelHandlersOptions,
): UseTrackPanelHandlersReturn {
  // Live drag-reorder preview (track folders): where the dragged row
  // would land, and whether that lands it inside a folder.
  // Live reorder-drag preview: BOTH columns render the tracks in this
  // order with the dragged rows ghosted in their landing spot, so the
  // drag shows the actual result rather than a marker.
  const [dragPreview, setDragPreview] = useState<TrackPanelDragPreview | null>(null);

  // Ref-mirror (CLAUDE.md): the drag's document listeners read this
  // without re-binding on every preview update
  const dragPreviewRef = React.useRef(dragPreview);
  dragPreviewRef.current = dragPreview;

  const {
    tracks,
    selectedTrackIndices,
    timeSelection,
    playheadPosition,
    showVerticalRulers,
    trackSelectionMode,
    selectionAnchor,
    setSelectionAnchor,
    setControlPanelHasFocus,
    audioManagerRef,
    effectsPanel,
    setEffectsPanel,
    trackMenuTriggerRef,
    setTrackContextMenu,
  } = options;
  const dispatch = useTracksDispatch();

  // useCallback'd: consumed by EditorLayout's stabilized onContainerEnter,
  // which feeds CanvasTrack's React.memo — identity must survive playhead
  // ticks (every dep below is tick-stable).
  const toggleScopeOrTrackSelection = useCallback((index: number) => {
    const ts = timeSelection;
    if (ts) {
      // Time-selection mode: extend or contract the row scope. The
      // reducer mirrors the new scope into selectedTrackIndices, so the
      // spanned tracks read as selected. Cmd+clicking away the FINAL
      // spanned track clears the whole time selection — a range that
      // spans no tracks has nothing left to select.
      const currentScope = ts.tracks ?? selectedTrackIndices;
      const newScope = currentScope.includes(index)
        ? currentScope.filter((i) => i !== index)
        : [...currentScope, index].sort((a, b) => a - b);
      if (newScope.length === 0) {
        dispatch({ type: 'SET_TIME_SELECTION', payload: null });
        dispatch({ type: 'SET_SELECTED_TRACKS', payload: [] });
        setSelectionAnchor(index);
        return;
      }
      dispatch({
        type: 'SET_TIME_SELECTION',
        payload: { ...ts, tracks: newScope },
      });
    } else {
      // Track-selection mode: toggle the clicked track in/out of the selection set.
      toggleTrackSelection(index, selectedTrackIndices, dispatch);
    }
    setSelectionAnchor(index);
  }, [timeSelection, selectedTrackIndices, setSelectionAnchor, dispatch]);

  const onMuteToggle = (e: React.MouseEvent<HTMLButtonElement>, index: number, track: Track) => {
    // Cmd/Ctrl+click: exclusive mute — mute this track
    // (unconditionally), clear every other track's mute.
    if (e.metaKey || e.ctrlKey) {
      dispatch({ type: 'SET_TRACK_MUTED_EXCLUSIVE', payload: index });
      tracks.forEach((t, i) => {
        if (i === index) {
          audioManagerRef.current.setTrackMuted(i, true);
        } else {
          audioManagerRef.current.setTrackGain(i, t.gain ?? 75);
        }
      });
      return;
    }
    // Plain click: toggle this track's mute in place.
    const newMuted = !(track.muted ?? false);
    dispatch({ type: 'UPDATE_TRACK', payload: { index, track: { muted: newMuted } } });
    if (newMuted) {
      audioManagerRef.current.setTrackMuted(index, true);
    } else {
      audioManagerRef.current.setTrackGain(index, track.gain ?? 75);
    }
  };

  const onSoloToggle = (e: React.MouseEvent<HTMLButtonElement>, index: number, track: Track) => {
    // Cmd/Ctrl+click: exclusive solo — solo this track
    // (unconditionally), clear every other track's solo.
    if (e.metaKey || e.ctrlKey) {
      dispatch({ type: 'SET_TRACK_SOLOED_EXCLUSIVE', payload: index });
      return;
    }
    // Plain click: toggle this track's solo — adds/removes
    // it from the solo pool without touching other tracks.
    dispatch({ type: 'UPDATE_TRACK', payload: { index, track: { soloed: !(track.soloed ?? false) } } });
  };

  const onEffectsClick = (index: number) => {
    const isCurrentlyOpen = effectsPanel?.isOpen && effectsPanel.trackIndex === index;
    setEffectsPanel(isCurrentlyOpen ? null : {
      isOpen: true,
      trackIndex: index,
      left: 0,
      top: 0,
      height: 0,
      width: 0,
    });
  };

  const onFocusChange = (hasFocus: boolean, index: number) => {
    setControlPanelHasFocus(hasFocus ? index : null);
    if (hasFocus) {
      dispatch({ type: 'SET_FOCUSED_TRACK', payload: index });
    }
  };

  /** The dragged block: a folder takes its whole subtree. */
  const dragBlock = (index: number): number[] =>
    tracks[index]?.type === 'folder' ? [index, ...folderDescendantIndices(tracks, index)] : [index];

  /** What the pointer is over. Null = nothing resolvable. */
  const hitTest = (clientY: number, index: number): DragHit | null => {
    const block = dragBlock(index);
    const panels = [...document.querySelectorAll<HTMLElement>('[data-track-panel-index]')]
      .filter((el) => el.getBoundingClientRect().height > 0);
    const lastPanel = panels[panels.length - 1];
    if (lastPanel && clientY > lastPanel.getBoundingClientRect().bottom) {
      // Below everything: the bottom slot.
      const lastIndex = Number(lastPanel.dataset.trackPanelIndex);
      return block.includes(lastIndex) ? { target: 'self', lowerHalf: false } : { target: 'end', lowerHalf: true };
    }
    const target = resolveTrackDropIndex(document, clientY);
    if (target < 0) return null;
    if (block.includes(target)) return { target: 'self', lowerHalf: false };
    const rect = findTrackControlPanelByIndex(document, target)?.getBoundingClientRect();
    return { target, lowerHalf: rect ? clientY >= rect.top + rect.height / 2 : false };
  };

  /** Resolve a hit to the move it would commit. The preview and the
   *  drop BOTH go through this, so the preview can never show a
   *  landing the drop wouldn't produce.
   *
   *  A group's BOUNDARY is a drop zone, matching what its strip and
   *  floor draw (utils/trackFolders.ts → resolveDropLanding):
   *    - upper half of a group header  → above the group, OUTSIDE it
   *    - lower half of a group header  → first child (join)
   *    - lower half of a group's last visible row → after the group,
   *      ONE level out
   *    - anywhere else on a member     → inside, beside it
   *    - below the last visible row    → the bottom slot, outside all
   *  Groups nest, so a slot where groups end can belong to several:
   *  there `depthShift` (the pointer's sideways travel) steps the
   *  landing out (left) or in (right), one level per step. The same
   *  rules hold for a dragged GROUP — dropping it in another nests it. */
  const resolveLanding = (
    hit: DragHit,
    index: number,
    depthShift: number,
  ): { toIndex: number; parentId: number | null } | null => {
    if (hit.target !== 'self') {
      return resolveDropLanding(tracks, index, hit.target, hit.lowerHalf, depthShift, 114);
    }
    // In place: same slot, and whichever of its levels the pointer asks for.
    return resolveInPlaceLanding(tracks, index, depthShift);
  };

  const depthShiftAt = (clientX: number | undefined, startX: number | undefined): number => {
    if (clientX === undefined || startX === undefined) return 0;
    return Math.trunc((clientX - startX) / DEPTH_STEP_PX);
  };

  const onDragReorderMove = (clientY: number, index: number, clientX?: number, startX?: number) => {
    // Over the dragged rows' own ghost the LAST target holds: the ghost
    // sits in its landing spot, so re-resolving from it would send the
    // row back where it started and the list would oscillate under the
    // pointer. Sideways travel still counts there — that is where the
    // pointer is while choosing a level.
    const fresh = hitTest(clientY, index);
    const held = dragPreviewRef.current?.fromIndex === index ? dragPreviewRef.current.hit : null;
    const hit = fresh && fresh.target !== 'self' ? fresh : held ?? fresh ?? { target: 'self' as const, lowerHalf: false };
    const landing = resolveLanding(hit, index, depthShiftAt(clientX, startX))
      ?? { toIndex: index, parentId: tracks[index]?.folderId ?? null };
    const membership: MoveMembership = { parentId: landing.parentId };

    // normalizeFolders too, so the preview shows EVERYTHING the
    // commit does — including a folder dissolving as its last child
    // is dragged out
    const moved = moveTrackWithFolders(tracks, index, landing.toIndex, membership);
    const after = normalizeFolders(moved.tracks);
    const movedId = tracks[index]?.id;

    // A landing inside a COLLAPSED group has nowhere to be drawn. The
    // ghost stays on screen (it must stay MOUNTED — the dragged panel
    // owns the gesture's listeners), laid out just under that group as
    // if beside it, and the group's header is marked instead.
    const at = after.findIndex((t) => t.id === movedId);
    let shut = -1; // the OUTERMOST collapsed group holding the landing
    for (let id = after[at]?.folderId; id !== undefined;) {
      const wanted: number = id;
      const fi = after.findIndex((t) => t.type === 'folder' && t.id === wanted);
      if (fi < 0) break;
      if (after[fi].collapsed) shut = fi;
      id = after[fi].folderId;
    }
    const shown = shut < 0
      ? after
      : after.map((t, i) => {
          if (i !== at) return t;
          const { folderId: _inside, ...rest } = t;
          const outer = after[shut].folderId;
          return (outer === undefined ? rest : { ...rest, folderId: outer }) as Track;
        });
    const rows = computeGroupLayout(shown, 114);
    const originalIndex = new Map(tracks.map((t, i) => [t.id, i]));
    const layout: Array<GroupRowLayout | undefined> = new Array(tracks.length).fill(undefined);
    shown.forEach((t, i) => {
      const oi = originalIndex.get(t.id);
      if (oi !== undefined) layout[oi] = rows[i];
    });

    setDragPreview({
      order: after.map((t) => originalIndex.get(t.id) ?? -1).filter((i) => i >= 0),
      ghostIndices: dragBlock(index),
      indented: landing.parentId !== null,
      // The preview IS the pending move — the drop commits exactly
      // this, never a fresh hit-test (the ghost now sits under the
      // pointer, so re-resolving at mouseup would find the dragged
      // row itself and silently no-op).
      fromIndex: index,
      toIndex: landing.toIndex,
      membership,
      layout,
      intoCollapsed: shut < 0 ? null : originalIndex.get(after[shut].id) ?? null,
      hit,
    });
  };

  const onDragReorderEnd = () => setDragPreview(null);

  const onDragReorderDrop = (clientY: number, index: number, clientX?: number, startX?: number) => {
    // Commit the previewed move — what you saw is what lands. Falls
    // back to a fresh resolve only when no preview ran (a drag with
    // no intervening mousemove).
    const pending = dragPreviewRef.current;
    setDragPreview(null);
    let landing: { toIndex: number; parentId: number | null } | null = null;
    if (pending && pending.fromIndex === index && typeof pending.membership === 'object') {
      landing = { toIndex: pending.toIndex, parentId: pending.membership.parentId };
    } else {
      const hit = hitTest(clientY, index);
      landing = hit ? resolveLanding(hit, index, depthShiftAt(clientX, startX)) : null;
    }
    if (landing === null) return;
    // Same slot, same group: nothing moved. Same slot with a different
    // group IS a move — the row changes level where it stands.
    if (landing.toIndex === index && landing.parentId === (tracks[index]?.folderId ?? null)) return;
    // The reducer places focus itself, by id: the landing index can be
    // the append sentinel, and a group dissolving shifts the rows.
    dispatch({
      type: 'MOVE_TRACK',
      payload: { fromIndex: index, toIndex: landing.toIndex, membership: { parentId: landing.parentId } },
    });
  };

  const onReorderVertical = (direction: 'up' | 'down', index: number) => {
    // Cmd+Arrow on the track panel header: reorder
    // this track's row within the track list, using
    // the same MOVE_TRACK path the canvas .track
    // container uses. Aborts silently at the edges.
    const dir = direction === 'up' ? -1 : 1;
    // Folders v1: step over rows that render nowhere (children of a
    // collapsed folder) so the move lands somewhere the user can see
    let target = index + dir;
    while (target >= 0 && target < tracks.length && isHiddenByCollapse(tracks, target)) {
      target += dir;
    }
    if (target < 0 || target >= tracks.length) return;
    dispatch({
      type: 'MOVE_TRACK',
      payload: { fromIndex: index, toIndex: target },
    });
    // Focus follows the moved row so subsequent
    // Cmd+Arrows accumulate.
    dispatch({ type: 'SET_FOCUSED_TRACK', payload: target });
    // Move DOM focus to the newly positioned panel so
    // the next keydown fires from the right instance.
    requestAnimationFrame(() => {
      const moved = findTrackControlPanelByIndex(document, target);
      // A keyboard move: the header keeps the keyboard's outline
      moved?.setAttribute('data-focus-from-nav', '1');
      moved?.focus?.();
    });
  };

  const onNavigateVertical = (direction: 'up' | 'down', shiftKey: boolean | undefined, index: number) => {
    const step = direction === 'up' ? -1 : 1;
    // Folders v1: skip children hidden by a collapsed folder
    let nextIndex = index + step;
    while (nextIndex >= 0 && nextIndex < tracks.length && isHiddenByCollapse(tracks, nextIndex)) {
      nextIndex += step;
    }
    if (nextIndex >= 0 && nextIndex < tracks.length) {
      flushSync(() => {
        dispatch({ type: 'SET_FOCUSED_TRACK', payload: nextIndex });
      });

      if (shiftKey) {
        // Shift+Arrow: extend/contract track selection.
        // Anchor persists across the chain.
        const anchor = selectionAnchor ?? index;
        if (selectionAnchor === null) {
          setSelectionAnchor(index);
        }
        const start = Math.min(anchor, nextIndex);
        const end = Math.max(anchor, nextIndex);
        const newSelection: number[] = [];
        for (let i = start; i <= end; i++) newSelection.push(i);
        dispatch({ type: 'SET_SELECTED_TRACKS', payload: newSelection });
      }
      // Plain arrow-nav: intentionally NOT clearing the
      // anchor. A stale selectedTrackIndices[0] fallback
      // was the source of "Shift+Enter after nav selects
      // the wrong range". The anchor is now only reset
      // by explicit "reset intent" gestures (plain click,
      // plain Enter, exclusive-select), so a
      // just-established anchor survives the walk to
      // where the user wants to extend.

      const nextPanel = findTrackControlPanelByIndex(document, nextIndex);
      if (nextPanel) {
        // Arrowed to: the header shows the keyboard's outline whatever
        // the last pointer input was (TrackControlPanel reads the stamp)
        nextPanel.setAttribute('data-focus-from-nav', '1');
        nextPanel.focus();
        nextPanel.scrollIntoView({
          behavior: 'smooth',
          block: 'nearest',
        });
      }
    }
  };

  const onAddLabelClick = (index: number) => {
    const allLabels = tracks.flatMap((t) => t.labels || []);
    const nextLabelId = allLabels.length > 0
      ? Math.max(...allLabels.map((l) => l.id)) + 1
      : 1;

    const newLabel = {
      id: nextLabelId,
      trackIndex: index,
      text: '',
      startTime: timeSelection?.startTime ?? playheadPosition,
      endTime: timeSelection?.endTime ?? playheadPosition,
    };

    dispatch({
      type: 'ADD_LABEL',
      payload: { trackIndex: index, label: newLabel }
    });
  };

  const onMenuClick = (e: React.MouseEvent<HTMLButtonElement>, index: number) => {
    const button = e.currentTarget;
    if (trackMenuTriggerRef) {
      trackMenuTriggerRef.current = button as HTMLElement;
    }
    const rect = button.getBoundingClientRect();
    setTrackContextMenu({
      isOpen: true,
      x: rect.right - 20,
      y: rect.top + 10,
      trackIndex: index,
      openedViaKeyboard: true,
    });
  };

  const onTripleClick = () => {
    if (timeSelection) dispatch({ type: 'SET_TIME_SELECTION', payload: null });
    const all = tracks.map((_, i) => i).filter((i) => tracks[i].type !== 'folder');
    dispatch({ type: 'SET_SELECTED_TRACKS', payload: all });
  };

  const onDoubleClick = (index: number) => {
    const extent = tracks[index] ? trackAudioExtent(tracks[index]) : null;
    if (!extent) {
      selectTrackExclusive(index, dispatch);
      dispatch({ type: 'SET_FOCUSED_TRACK', payload: index });
      setSelectionAnchor(index);
      return;
    }
    // The payload's tracks mirror into the track selection (the reducer's rule)
    dispatch({ type: 'SET_TIME_SELECTION', payload: { startTime: extent.startTime, endTime: extent.endTime, tracks: [index] } });
    dispatch({ type: 'SET_FOCUSED_TRACK', payload: index });
    dispatch({ type: 'SET_PLAYHEAD_POSITION', payload: extent.startTime });
    setSelectionAnchor(index);
  };

  const onClick = (index: number) => {
    // A plain header click DROPS the time selection (2026-10-14, "if you
    // have a selection in a track and then you click a track header we
    // lose the in-track selection") — until then it transferred the
    // range to the clicked track. The click then selects the track, as
    // a lane click would.
    if (timeSelection) dispatch({ type: 'SET_TIME_SELECTION', payload: null });
    selectTrackExclusive(index, dispatch);
    dispatch({ type: 'SET_FOCUSED_TRACK', payload: index });
    // Anchor the just-clicked track so a subsequent
    // Shift+Enter from another track extends the range
    // from HERE — the user's most recent explicit
    // selection, not the app-init default of [0].
    setSelectionAnchor(index);
  };

  const onRangeSelection = (index: number) => {
    // Fallback to CURRENT focus rather than
    // selectedTrackIndices[0]. The old fallback picked
    // up the app-init `[0]` selection as an implicit
    // anchor, so Shift+Enter down to the bottom track
    // silently spanned from track 0 → last (i.e., "all
    // tracks selected") without the user ever having
    // established that anchor.
    const anchor = selectionAnchor ?? index;
    if (selectionAnchor === null) {
      setSelectionAnchor(anchor);
    }

    const start = Math.min(anchor, index);
    const end = Math.max(anchor, index);
    const newSelection: number[] = [];
    for (let i = start; i <= end; i++) {
      newSelection.push(i);
    }
    if (timeSelection) {
      // Active time range: extend the RANGE's row scope (the reducer
      // mirrors it into the track selection) — extending only the
      // track selection leaves the new rows selected-but-outside-the-
      // range, which renders the darker selected tint instead of the
      // regular time-selection overlay.
      dispatch({
        type: 'SET_TIME_SELECTION',
        payload: { ...timeSelection, tracks: newSelection },
      });
      return;
    }
    dispatch({ type: 'SET_SELECTED_TRACKS', payload: newSelection });
  };

  const onTabOut = (index: number) => {
    const firstClip = findFirstClipInTrack(document, index);
    if (firstClip) {
      firstClip.focus();
      return;
    }
    // No clips — skip to ruler or next track
    if (showVerticalRulers && tracks[index]?.type !== 'label' && tracks[index]?.type !== 'midi') {
      const rulerEl = findTrackRulerByIndex(document, index);
      if (rulerEl) {
        rulerEl.focus();
        return;
      }
    }
    const nextIndex = index + 1;
    if (nextIndex < tracks.length) {
      dispatch({ type: 'SET_FOCUSED_TRACK', payload: nextIndex });
      if (trackSelectionMode === 'follows-focus') {
        dispatch({ type: 'SELECT_TRACK', payload: nextIndex });
        setSelectionAnchor(nextIndex);
      }
      findTrackContainerByIndex(document, nextIndex)?.focus();
    } else {
      findAfterTracksFocusTarget(document)?.focus();
    }
  };

  const onShiftTabOut = (index: number) => {
    findTrackContainerByIndex(document, index)?.focus();
  };

  return {
    toggleScopeOrTrackSelection,
    onMuteToggle,
    onSoloToggle,
    onEffectsClick,
    onFocusChange,
    onDragReorderDrop,
    onDragReorderMove,
    onDragReorderEnd,
    dragPreview,
    onReorderVertical,
    onNavigateVertical,
    onAddLabelClick,
    onMenuClick,
    onClick,
    onDoubleClick,
    onTripleClick,
    onRangeSelection,
    onTabOut,
    onShiftTabOut,
  };
}
