import { movingTrackSpan } from '../../utils/groupMoves';
import React from 'react';
import { TrackNew, CLIP_CONTENT_OFFSET, scrollIntoViewIfNeeded, announce, useCollapseTransition, type SpectrogramScale, type ClipHandleHint } from '@audacity-ui/components';
import { GROUP_COLLAPSE_MS, GROUP_COLLAPSE_EASING, computeGroupLayout, groupLabelIndent, laneStackHeight, AUTOMATION_LANES_HEADING_HEIGHT, type GroupRowLayout } from '@audacity-ui/core';
import { type Clip, type Track, type TimeSelection, type TracksAction } from '../../contexts/TracksContext';
import { useTracksDispatch } from '../../contexts/useTracks';
import { buildTrimParticipants } from '../../utils/trimParticipants';
import { keyboardEditTargets } from '../../utils/keyboardEditTargets';
import { fadeTargets, clampFadeSeconds } from '../../utils/fadeTargets';
import { countSelectedClips } from '../../utils/clipSelectionCount';
import { groupMateIds, plainClipClick } from '../../utils/groupClickSelection';
import { fadeShapePresetActions } from '../../utils/fadeShapePresetActions';
import { computeFadeToTime, fadeSideForTime } from '../../utils/fadeToPlayhead';
import { computeKeyboardTrimToTimeBatch, computeKeyboardTrimToTimeAnnouncement } from '../../utils/clipKeyboardEdit';
import { FADE_SHAPE_PRESETS } from '../../utils/fadeShapePresets';
import type { EnvelopePointSizes } from '../../utils/envelopePointSizes';
import type { ClipTrimState } from '../../hooks/useClipTrimming';
import type { ClipStretchState } from '../../hooks/useClipStretching';
import {
  computeKeyboardTrimBatch,
  computeKeyboardTrimAnnouncement,
  computeKeyboardStretch,
  computeKeyboardStretchAnnouncement,
  computeKeyboardStretchToTimeBatch,
  computeKeyboardStretchToTimeAnnouncement,
  nearerEdgeForTime,
} from '../../utils/clipKeyboardEdit';
import { pendingClipMoveResolution } from '../../utils/pendingClipMoveResolution';
import { provisionalKeyboardTrackIds } from '../../utils/provisionalKeyboardTrackIds';
import {
  FOLDER_ROW_HEIGHT,
  GROUP_END_PAD,
  effectiveTrackMuted,
  effectiveTrackSoloed,
  folderDescendantIndices,
  isHiddenByCollapse,
} from '../../utils/trackFolders';
import { TOP_GAP, TRACK_GAP, DEFAULT_TRACK_HEIGHT } from '../../constants/canvas';
import { LabelRenderer } from '../LabelRenderer';
import { useRenameContext } from '../../hooks/useRenameShortcut';
import { AutomationLanesCanvas } from '../automation/AutomationLaneCanvas';

/** Live reorder-drag preview, mirrored from the track control panel
 *  so both columns show the same result (folders v1). */
export interface TrackDragPreview {
  /** Track indices in their PREVIEWED order */
  order: number[];
  /** The dragged rows — drawn ghosted in their landing spot */
  ghostIndices: number[];
  /** Whether the landing puts the block inside a folder */
  indented: boolean;
  /** The PREVIEWED list's group layout, by original track index — the
   *  same one the panel column draws from (see useTrackPanelHandlers) */
  layout?: Array<GroupRowLayout | undefined>;
}

export interface CanvasTrackListProps {
  /** Live reorder-drag preview (see TrackDragPreview) */
  dragPreview?: TrackDragPreview | null;
  tracks: Track[];
  /** The group the user has entered (2026-12-09): inside it a ⌘-arrow
   *  moves the selected clips alone */
  enteredGroupId?: string | null;
  /** THE SELECTED AUTOMATION LANE (2026-12-16): its track's row and its id,
   *  as two values (null = none) */
  selectedLaneTrackIndex?: number | null;
  selectedLaneId?: number | null;
  selectedTrackIndices: number[];
  focusedTrackIndex: number | null;
  /** The track whose row or header holds keyboard focus (2026-10-12) */
  containerFocusedTrack: number | null;
  /** The playhead, read at the keypress (a ref — playback ticks must not
   *  re-render the list): Option+[ / ] trim the focused clip to it */
  playheadRef: { readonly current: number };
  selectedLabelIds: string[];
  width: number;
  pixelsPerSecond: number;
  envelopeMode: boolean;
  isFlatNavigation: boolean;
  trackBase: number;
  timeSelection: TimeSelection | null;
  isTimeSelectionDragging: boolean;
  clipStyle: 'classic' | 'colourful';
  recordingClipId: number | null;
  showRmsInWaveform: boolean;
  /** View > Show quick fade handles — gates the fade drag controls
   *  (handles + shape dots); the curves themselves always render */
  showQuickFadeHandles: boolean;
  /** Grid snap for the fade handle drags (undefined = snapping off) and
   *  where such a drag has snapped to, for the canvas's guideline */
  snapTime?: (time: number) => number;
  snapEnabled?: boolean;
  /** Clip-edge alignment for a fade boundary when the grid is not in
   *  play (utils/fadeAlignment.ts) */
  alignFadeBoundary?: (time: number, trackIndex: number) => number | null;
  onFadeSnapGuideline?: (time: number | null, kind: 'grid' | 'alignment' | null) => void;
  /** The clip whose fade is in hand on ANY track (TrackNew reports it;
   *  every track gets it back so all hide their other clips' handles) */
  fadeInHandClipId: string | number | null;
  onFadeDragChange: (clipId: string | number | null) => void;
  /** The project's selection is exactly one clip: it keeps its trim and
   *  stretch handles without the pointer (2026-10-01) */
  /** The clip handle under the pointer, for the status bar */
  onHandleHint: (hint: ClipHandleHint | null) => void;
  /** Right-click on a quick fade's handle: open the fade menu */
  onFadeContextMenu?: (clipId: number, trackIndex: number, side: 'in' | 'out', x: number, y: number) => void;
  /** Right-click on a crossfade's node: open the crossfade menu */
  onCrossfadeContextMenu?: (outgoingClipId: number, incomingClipId: number, trackIndex: number, x: number, y: number) => void;
  draggingClipIds: Set<number>;
  raisedClipIds: Set<number>;
  /** Live right-drag marquee preview, trackIndex -> covered clip ids.
   *  Null when no marquee is in flight; when set, it drives the clips'
   *  SELECTED LOOK so the user sees the pending selection before
   *  releasing. A track absent from the map previews as "nothing
   *  selected here". */
  marqueePreview: ReadonlyMap<number, ReadonlySet<number>> | null;
  hoveredMidiClipId?: number | null;
  onHoverMidiClip?: (clipId: number | null) => void;
  onTrackFocusChange?: (trackIndex: number, hasFocus: boolean) => void;
  onTrackContainerFocusChange?: (trackIndex: number, hasFocus: boolean) => void;
  onEnterTrackPanel?: (trackIndex: number) => void;
  onShiftTabFromTrack?: (trackIndex: number) => void;
  onContainerEnter?: (trackIndex: number, modifiers: { metaKey: boolean; ctrlKey: boolean; shiftKey: boolean }) => void;
  onTabFromLastClip?: (trackIndex: number) => void;
  /** Canvas prop, forwarded straight through to the per-clip menu-click wrapper below. */
  onClipMenuClick?: (clipId: number, trackIndex: number, x: number, y: number, openedViaKeyboard?: boolean) => void;
  envelopePointSizes: EnvelopePointSizes;
  spectrogramScale: SpectrogramScale;
  hoveredEar: string | null;
  hoveredBanner: string | null;
  setHoveredEar: (id: string | null) => void;
  setHoveredBanner: (id: string | null) => void;
  selectionAnchor: number | null;
  setSelectionAnchor?: (anchor: number | null) => void;
  /** Guards read by the empty-background click handler below — all three
   *  hooks report "the mouseup that just fired was actually a drag/trim/
   *  stretch, not a click", so this handler can bail rather than
   *  deselecting the clip the user just edited. */
  wasJustDragging: () => boolean;
  wasJustTrimming: () => boolean;
  /** A marquee just committed — the click the browser fires after it
   *  (on a clip, when the drag began and ended over one) is not a
   *  click on that clip */
  wasMarqueeing?: () => boolean;
  wasJustStretching: () => boolean;
  /** Track-level keyboard nav/reorder — from useTrackKeyboardHandlers (Task 5.7). */
  onTrackNavigateVertical: (trackIndex: number, direction: 1 | -1, shiftKey?: boolean, decouple?: boolean) => void;
  onClipNavigateVertical: (trackIndex: number, clipId: number, direction: 1 | -1) => boolean;
  onTrackReorder: (trackIndex: number, direction: 1 | -1, wasContainerFocused: boolean) => void;
  /**
   * Cross-hook ref contracts, threaded in verbatim from Canvas so the
   * clip callbacks below (moved here character-for-character from
   * Canvas.tsx's old per-track render loop) keep mutating exactly the
   * refs the sibling drag/trim/stretch hooks read: onClipClick resets
   * didDragRef/justSelectedOnMouseDownRef, onClipTrimEdge seeds
   * clipTrimStateRef.current, onClipStretchEdge calls startClipStretch.
   */
  didDragRef: React.MutableRefObject<boolean>;
  justSelectedOnMouseDownRef: React.MutableRefObject<boolean>;
  clipTrimStateRef: React.MutableRefObject<ClipTrimState | null>;
  clipStretchStateRef: React.MutableRefObject<ClipStretchState | null>;
  startClipStretch: (stretchState: ClipStretchState) => void;
  beginCmdMove: () => void;
  /** Factory that builds a new track template for keyboard drop-below.
   *  Signature matches useClipDragging's buildTrackForDrop. */
  buildTrackForDrop?: (indexAmongNew: number, sourceTrackIndex: number) => Track;
}

/**
 * Renders the per-track tree: one memoized `CanvasTrack` per track, each an
 * absolutely-positioned wrapper `<div>` containing a `TrackNew` plus (for
 * label tracks) a `LabelRenderer` overlay. The clip/track callback bodies
 * live inside `CanvasTrack` and close over its `track`/`trackIndex` props —
 * verbatim moves of Canvas.tsx's original per-track render loop. DOM
 * structure (element order, z-index/overflow contracts) is unchanged.
 *
 * PERF CONTRACT: `CanvasTrack` is React.memo'd, two ways:
 * - Playhead ticks (SET_PLAYHEAD_POSITION keeps `state.tracks` and every
 *   prop identity-stable) skip reconciling every track/clip at 60 fps.
 * - Track EDITS re-render only the affected row: the whole `tracks` array
 *   is deliberately NOT a CanvasTrack prop — handlers read it through
 *   `tracksRef` at event time, and the render-time derivations that
 *   depend on other tracks (yOffset, trackCount, anySoloed) are computed
 *   in the parent and passed as cheap value props.
 * Anything added to CanvasTrackListProps must stay reference-stable across
 * playhead ticks (useCallback/useMemo/refs at the source), and anything a
 * row RENDERS from must be a value prop (never tracksRef) or the row won't
 * repaint when it changes.
 */
/** Shared empty set so tracks the marquee isn't touching keep a
 *  stable prop identity and stay memo-skipped for the whole drag. */
const NO_MARQUEE_CLIPS: ReadonlySet<number> = new Set<number>();
/** …and the same for tracks holding none of a part-selected group */
const NO_GROUP_MATES: ReadonlySet<number> = new Set<number>();


/**
 * AN EDIT ON ANOTHER CLIP DROPS THE SELECTION (user decision 2026-10-13,
 * "interacting with another clip doesn't need to select the other clip,
 * but it should deselect the selected clip", replacing the same day's
 * select-on-edit): a fade, trim or stretch on an UNSELECTED clip clears
 * whatever was selected and selects nothing — the edit acts on the clip
 * you touched, alone, and the stale selection stops shadowing it. A clip
 * that is already selected is left as it is, and its edit takes every
 * selected clip, as before. Called BEFORE the edit: the targets are then
 * still computed from the clip as it was (unselected → alone). Moves
 * still select on the press; ⌥Enter still selects — those are the
 * selecting gestures. Until 2026-10-13 edits never touched the
 * selection at all (2026-09-29 / 09-30).
 */
function dropSelectionForEdit(
  tracksRef: { readonly current: ReadonlyArray<Track> },
  dispatch: React.Dispatch<TracksAction>,
  trackIndex: number,
  clipId: number | string,
): void {
  const t = tracksRef.current[trackIndex];
  const c = t?.clips.find((x) => x.id === clipId) ?? t?.midiClips?.find((x) => x.id === clipId);
  if (!c || c.selected) return;
  const anySelected = tracksRef.current.some((tr) => tr.clips.some((x) => x.selected) || (tr.midiClips ?? []).some((x) => x.selected));
  if (anySelected) dispatch({ type: 'DESELECT_ALL_CLIPS' });
}

export function CanvasTrackList(props: CanvasTrackListProps) {
  // marqueePreview is pulled OUT of the spread: each row gets only its
  // own slice, so sweeping the rectangle re-renders the rows whose
  // membership changed rather than the whole canvas.
  const { tracks, marqueePreview, ...rest } = props;

  // Ref-mirror (see CLAUDE.md): CanvasTrack's HANDLERS need the full tracks
  // array (cross-track keyboard move/trim/stretch scans), but taking it as
  // a memo prop would re-render EVERY row on ANY track edit. Handlers read
  // the live array through this ref at event time instead; render-time
  // derivations that genuinely depend on other tracks (yOffset, count,
  // anySoloed) are computed here and passed as cheap value props.
  const tracksRef = React.useRef(tracks);
  tracksRef.current = tracks;

  // Solo overrides per-track mute visuals: when any track is soloed,
  // every non-soloed track reads as effectively muted (matches the audio
  // behaviour). Computed once per render. Folder solo counts through
  // its children (cascade), never through the folder row itself.
  // One selected clip in the whole project wears all its handles;
  // several show theirs on hover (2026-10-29) — TrackNew sees one track
  const singleSelection = React.useMemo(() => countSelectedClips(tracks) === 1, [tracks]);
  // The rest of a group one of whose clips is selected without them
  const groupMates = React.useMemo(() => groupMateIds(tracks), [tracks]);
  const anySoloed = tracks.some((t, i) => t.type !== 'folder' && effectiveTrackSoloed(tracks, i));

  // Collapse/expand tween — the same hook the panel column runs, fed the
  // same flags, so both columns start and end on the same commit.
  const collapse = useCollapseTransition(
    tracks.map((_t, i) => isHiddenByCollapse(tracks, i)),
    tracks.map((t) => t.id),
  );
  const TWEEN = `${GROUP_COLLAPSE_MS}ms ${GROUP_COLLAPSE_EASING}`;
  // ONE walk lays out every row and every group's field, from the same
  // group layout the panel column draws from (core's computeGroupLayout;
  // while a reorder drag is live, the PREVIEWED list's, in previewed
  // order). Memoized on the tracks' identity, which playhead ticks keep.
  const ownLayout = React.useMemo(() => computeGroupLayout(tracks, DEFAULT_TRACK_HEIGHT), [tracks]);
  const previewLayout = props.dragPreview?.layout;
  const previewOrder = props.dragPreview?.order;
  const layout: ReadonlyArray<GroupRowLayout | undefined> = previewLayout ?? ownLayout;
  const { tops, fieldBottoms } = React.useMemo(() => {
    const order = previewOrder ?? layout.map((_row, i) => i);
    const tops = new Map<number, number>();
    const fieldBottoms = new Map<number, number>();
    // Open groups the walk is currently inside, outermost first
    const open: Array<{ index: number; depth: number }> = [];
    let y = TOP_GAP;
    for (const ti of order) {
      const row = layout[ti];
      if (!row) continue;
      tops.set(ti, y); // a hidden row's top is where it would appear
      if (row.height === 0) continue;
      while (open.length > 0 && open[open.length - 1].depth >= row.depth) open.pop();
      const bottom = y + row.height;
      // Every group this row is in reaches at least to here — and, if
      // it ENDS here, on past the floors of the groups inside it
      // (floors stack innermost first) to its own.
      for (const group of open) {
        fieldBottoms.set(group.index, bottom + GROUP_END_PAD * (row.depth - group.depth));
      }
      if (row.isHeader && !row.collapsed) open.push({ index: ti, depth: row.depth });
      y = bottom + TRACK_GAP + row.closing * GROUP_END_PAD;
    }
    return { tops, fieldBottoms };
  }, [layout, previewOrder]);

  // Where a revealed row grows from: just under the header of the group
  // that OPENED — the nearest group around it whose own header was
  // already on screen (an inner header that is itself being revealed
  // is part of what is unfolding, not where it unfolds from).
  const revealTopOf = (index: number): number => {
    const ancestors = ownLayout[index]?.ancestors ?? [];
    for (let k = ancestors.length - 1; k >= 0; k--) {
      if (!collapse.revealing.has(ancestors[k])) {
        return (tops.get(ancestors[k]) ?? 0) + FOLDER_ROW_HEIGHT + TRACK_GAP;
      }
    }
    return 0;
  };
  const collapseStyle = (index: number): React.CSSProperties => {
    if (collapse.hiding.has(index)) {
      return { height: 0, overflow: 'hidden', transition: `top ${TWEEN}, height ${TWEEN}` };
    }
    if (collapse.revealing.has(index)) {
      return {
        overflow: 'hidden',
        animation: `canvas-row-expand ${TWEEN}`,
        ['--row-from-top' as string]: `${revealTopOf(index)}px`,
      } as React.CSSProperties;
    }
    // Everything else slides to its new place while a group is moving.
    return collapse.animating ? { transition: `top ${TWEEN}` } : {};
  };

  return (
    <>
      {tracks.map((track, trackIndex) => {
        // Rows inside a collapsed group render nowhere (still fully
        // functional) — except mid-tween, when a row that just hid
        // stays mounted so it can shrink away. A row with no layout is
        // one the previewed move dissolves.
        const row = layout[trackIndex];
        if (!row) return null;
        if (row.hidden && isHiddenByCollapse(tracks, trackIndex) && !collapse.hiding.has(trackIndex)) return null;
        // A reorder drag lays the canvas out in the PREVIEWED order,
        // with the dragged rows ghosted in their landing spot — the
        // same thing the track control panel shows.
        const preview = props.dragPreview;
        const yOffset = tops.get(trackIndex) ?? 0;
        const ghosted = preview?.ghostIndices.includes(trackIndex) ?? false;
        if (track.type === 'folder') {
          // Tracks, not rows: a group holding a group of three holds
          // three tracks.
          const childCount = folderDescendantIndices(tracks, trackIndex)
            .filter((i) => tracks[i].type !== 'folder').length;
          // The band is the whole family's FIELD, as the panel's is: from
          // the header down to the floor under its last visible row. The
          // lanes are opaque and sit on top, so the group colour shows
          // through the gaps between them and in the floor — the canvas
          // twin of the cards sitting on the strip. A nested group's
          // field lies on its parent's, which carries on past it to its
          // own floor. Collapsed, it is the header strip alone. Always
          // mounted, so a collapse/expand tweens its height with the rows.
          const familyHeight = (fieldBottoms.get(trackIndex) ?? yOffset + FOLDER_ROW_HEIGHT) - yOffset;
          return (
            <div
              key={track.id}
              data-track-index={trackIndex}
              data-folder-row
              style={{
                position: 'absolute',
                top: yOffset,
                left: 0,
                right: 0,
                height: familyHeight,
                display: 'flex',
                alignItems: 'flex-start',
                gap: 8,
                padding: '0 12px',
                // The group header is ONE band running the full width
                // of the editor: the panel draws the same strip at the
                // same height, so the two columns read as a single row
                // across the seam. Darker than the lanes it caps —
                // it is chrome, not content.
                // No edges, expanded or collapsed: the tone change is
                // the divider. Outlined, the band read as a boxed
                // control sitting in the canvas rather than a strip of
                // it (user decision 2026-09-23).
                // A nested group's field LIGHTENS its parent's, as its
                // strip does in the panel: each level has to separate
                // from the one around it.
                background: row.depth === 0 ? 'rgba(0, 0, 0, 0.28)' : 'rgba(255, 255, 255, 0.07)',
                color: 'rgba(255, 255, 255, 0.75)',
                fontSize: 12,
                fontFamily: 'Inter, sans-serif',
                pointerEvents: 'none',
                opacity: ghosted ? 0.55 : undefined,
                ...collapseStyle(trackIndex),
                // The field's height moves with the family, on the same
                // clock as the rows.
                ...(collapse.animating ? { transition: `top ${TWEEN}, height ${TWEEN}` } : null),
              }}
            >
              {/* Sticky so the group's name stays readable however far
                  the canvas is scrolled — the band runs the whole
                  timeline, and a label pinned to its far-left start
                  scrolls out of sight exactly when a long project most
                  needs to say which group a lane belongs to. Shown
                  collapsed as well as expanded: a collapsed group used
                  to swap the name for squashed outlines of its
                  children's clips, which said less than the name. */}
              <span
                data-folder-label
                style={{
                  position: 'sticky',
                  // 12 = the band's own left padding, so the label
                  // holds the SAME inset when pinned as it has at
                  // scroll 0 and never visibly jumps. A nested group's
                  // label steps in as its panel row's does, and keeps
                  // that step when pinned.
                  left: 12 + groupLabelIndent(row.depth),
                  marginLeft: groupLabelIndent(row.depth),
                  // The header strip's height: the label lives in the
                  // top of the field, not centred in the whole family.
                  height: FOLDER_ROW_HEIGHT,
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                  whiteSpace: 'nowrap',
                }}
              >
                <span style={{ fontWeight: 600 }}>{track.name}</span>
                <span style={{ opacity: 0.6 }}>
                  {childCount} track{childCount === 1 ? '' : 's'}
                </span>
              </span>
            </div>
          );
        }
        return (
          <CanvasTrack
            key={track.id}
            {...rest}
            track={track}
            trackIndex={trackIndex}
            anySoloed={anySoloed}
            singleSelection={singleSelection}
            tracksRef={tracksRef}
            yOffset={yOffset}
            ghosted={ghosted}
            trackCount={tracks.length}
            collapseStyle={collapseStyle(trackIndex)}
            marqueePreviewClipIds={
              marqueePreview ? marqueePreview.get(trackIndex) ?? NO_MARQUEE_CLIPS : null
            }
            groupMateKey={track.clips.filter((c) => groupMates.has(c.id)).map((c) => c.id).join(',')}
          />
        );
      })}
    </>
  );
}

interface CanvasTrackProps extends Omit<CanvasTrackListProps, 'tracks' | 'marqueePreview'> {
  track: Track;
  trackIndex: number;
  /** This row's slice of the marquee preview (see marqueePreview on
   *  the list props). Null when no marquee is in flight. */
  marqueePreviewClipIds: ReadonlySet<number> | null;
  anySoloed: boolean;
  /** This row's clips that are the REST OF A GROUP one of whose clips is
   *  selected without them (2026-12-09), as their ids joined by commas —
   *  a value, so a row repaints only when its own answer changes */
  groupMateKey: string;
  /** Exactly one clip selected in the whole project (2026-10-29) */
  singleSelection: boolean;
  /** Live tracks array for event-time reads only — never render from it
   *  (a memo-skipped row would hold no stale data, but renders must come
   *  from the value props above so rows repaint when they change). */
  tracksRef: React.MutableRefObject<Track[]>;
  yOffset: number;
  /** Drawn translucent while this row is the one being dragged (it
   *  already sits in its previewed landing spot) */
  ghosted?: boolean;
  trackCount: number;
  /** This row's part in a running collapse/expand tween — see the
   *  parent's collapseStyle. Empty object when nothing is moving. */
  collapseStyle: React.CSSProperties;
}

const CanvasTrack = React.memo(function CanvasTrack({
  ghosted,
  enteredGroupId,
  selectedLaneTrackIndex,
  selectedLaneId,
  groupMateKey,
  singleSelection,
  collapseStyle,
  selectedTrackIndices,
  focusedTrackIndex,
  containerFocusedTrack,
  playheadRef,
  selectedLabelIds,
  width,
  pixelsPerSecond,
  envelopeMode,
  isFlatNavigation,
  trackBase,
  timeSelection,
  isTimeSelectionDragging,
  clipStyle,
  recordingClipId,
  showRmsInWaveform,
  showQuickFadeHandles,
  snapTime,
  snapEnabled,
  alignFadeBoundary,
  onFadeSnapGuideline,
  fadeInHandClipId,
  onFadeDragChange,
  onHandleHint,
  onFadeContextMenu,
  onCrossfadeContextMenu,
  draggingClipIds,
  raisedClipIds,
  marqueePreviewClipIds,
  hoveredMidiClipId,
  onHoverMidiClip,
  onTrackFocusChange,
  onTrackContainerFocusChange,
  onEnterTrackPanel,
  onShiftTabFromTrack,
  onContainerEnter,
  onTabFromLastClip,
  onClipMenuClick,
  envelopePointSizes,
  spectrogramScale,
  hoveredEar,
  hoveredBanner,
  setHoveredEar,
  setHoveredBanner,
  selectionAnchor,
  setSelectionAnchor,
  wasJustDragging,
  wasJustTrimming,
  wasMarqueeing,
  wasJustStretching,
  onTrackNavigateVertical,
  onClipNavigateVertical,
  onTrackReorder,
  didDragRef,
  justSelectedOnMouseDownRef,
  clipTrimStateRef,
  clipStretchStateRef,
  startClipStretch,
  beginCmdMove,
  buildTrackForDrop,
  track,
  trackIndex,
  anySoloed,
  tracksRef,
  yOffset,
  trackCount,
}: CanvasTrackProps) {
  // F2's clip rename (useRenameShortcut): the request and its end
  const rename = useRenameContext();
  const dispatch = useTracksDispatch();

  // Memoized so playhead ticks (which keep track/clips identity) hand
  // TrackNew the same clips array — its React.memo depends on it. The
  // RMS-stripping map used to run inline on every render, minting fresh
  // clip objects 60x/sec during playback.
  const trackClips = React.useMemo(() => (
    track.type === 'midi'
      ? (track.midiClips || []).map((mc) => ({
          id: mc.id, name: mc.name, start: mc.start,
          duration: mc.duration, trimStart: mc.trimStart ?? 0,
          envelopePoints: [],
          selected: mc.selected, color: mc.color || track.color,
          midiNotes: mc.notes,
        }))
      : showRmsInWaveform ? track.clips : track.clips.map((clip) => ({
          ...clip,
          waveformRms: undefined,
          waveformLeftRms: undefined,
          waveformRightRms: undefined,
        }))
  ), [track.type, track.midiClips, track.clips, track.color, showRmsInWaveform]);

  const groupMateClipIds = React.useMemo<ReadonlySet<number>>(
    () => (groupMateKey ? new Set(groupMateKey.split(',').map(Number)) : NO_GROUP_MATES),
    [groupMateKey],
  );

  const trackHeight = track.height || DEFAULT_TRACK_HEIGHT;
  const isSelected = selectedTrackIndices.includes(trackIndex);
  const isFocused = focusedTrackIndex === trackIndex;
  const lanesHeight = laneStackHeight(track);
  const effectivelyMuted =
    effectiveTrackMuted(tracksRef.current, trackIndex)
    || (anySoloed && !effectiveTrackSoloed(tracksRef.current, trackIndex));

  return (
    <div
      key={track.id}
      style={{
        position: 'absolute',
        top: `${yOffset}px`,
        left: 0,
        width: `${width}px`,
        height: `${trackHeight}px`,
        overflow: 'visible', // Allow focus outline to show
        // The focused track's bottom bar sits UNDER its automation lanes
        // (the extended track header: lanes are part of the track) — read
        // by .track-wrapper--focused::after in Track.css
        ...(lanesHeight > 0 ? { ['--track-lanes-height' as string]: `${lanesHeight}px` } : {}),
        // Ghosted while this row is the one being dragged — it already
        // sits in its previewed landing spot
        opacity: ghosted ? 0.55 : undefined,
        // Last, so a tween can override height/overflow for its duration
        ...collapseStyle,
      }}
      onClick={(e) => {
        // Only handle clicks on empty space (not on clips or labels)
        // Check if click was on TrackNew background or wrapper
        const target = e.target as HTMLElement;
        const isTrackBackground = target.classList?.contains('track') || e.target === e.currentTarget;

        if (isTrackBackground) {
          // Handle Shift+Click for range selection FIRST (before drag check)
          // This allows Shift+Click to work even after setting playhead
          if (e.shiftKey) {
            // Deselect all clips
            dispatch({ type: 'DESELECT_ALL_CLIPS' });

            // Use the first selected track as anchor if no anchor is set
            const anchor = selectionAnchor ?? (selectedTrackIndices.length > 0 ? selectedTrackIndices[0] : trackIndex);
            if (selectionAnchor === null && setSelectionAnchor) {
              setSelectionAnchor(anchor);
            }

            // Calculate range selection from anchor to clicked track
            const start = Math.min(anchor, trackIndex);
            const end = Math.max(anchor, trackIndex);
            const newSelection: number[] = [];
            for (let i = start; i <= end; i++) {
              newSelection.push(i);
            }
            dispatch({ type: 'SET_SELECTED_TRACKS', payload: newSelection });

            // Set this track as focused
            dispatch({ type: 'SET_FOCUSED_TRACK', payload: trackIndex });
            // Clear label selections
            dispatch({ type: 'SET_SELECTED_LABELS', payload: [] });
            return; // Done with Shift+Click handling
          }

          // Don't handle regular clicks if we just finished dragging (creating time selection),
          // trimming, or stretching — all three synthesise a click on the track LCA at
          // mouseup, and dispatching DESELECT_ALL_CLIPS here would clear the just-edited clip.
          if (wasJustDragging() || wasJustTrimming() || wasJustStretching()) {
            return;
          }

          // Regular click on empty track background:
          //  - Clear clip selection (canvas clicks outside a
          //    clip drop clip focus).
          //  - Move focus to the clicked track (blue outline
          //    follows the click).
          //  - Clear label selection.
          //  - Track selection itself is NOT touched — it's
          //    an explicit gesture (side panel, Shift+Click,
          //    Cmd+click).
          dispatch({ type: 'DESELECT_ALL_CLIPS' });
          dispatch({ type: 'SET_FOCUSED_TRACK', payload: trackIndex });
          dispatch({ type: 'SET_SELECTED_LABELS', payload: [] });
        }
      }}
    >
      <TrackNew
        clips={trackClips}
        groupMateClipIds={groupMateClipIds}
        height={trackHeight}
        trackIndex={trackIndex}
        spectrogramMode={track.viewMode === 'spectrogram'}
        splitView={track.viewMode === 'split'}
        envelopeMode={envelopeMode}
        isSelected={isSelected}
        isFocused={isFocused}
        containerFocused={containerFocusedTrack === trackIndex}
        isMuted={effectivelyMuted}
        isLabelTrack={track.type === 'label'}
        isMidiTrack={track.type === 'midi'}
        pixelsPerSecond={pixelsPerSecond}
        width={width}
        tabIndex={isFlatNavigation ? 0 : (trackBase + 2 + trackIndex * 4)}
        trackTabIndex={isFlatNavigation ? 0 : (trackBase + trackIndex * 4)}
        trackName={track.name}
        onTrackNavigateVertical={(direction, shiftKey, decouple) =>
          onTrackNavigateVertical(trackIndex, direction, shiftKey, decouple)
        }
        onClipNavigateVertical={(clipId, direction) => onClipNavigateVertical(trackIndex, clipId as number, direction)}
        onClipEditBegin={(clipId) => dropSelectionForEdit(tracksRef, dispatch, trackIndex, clipId)}
        onTrackReorder={(direction, wasContainerFocused) =>
          onTrackReorder(trackIndex, direction, wasContainerFocused)
        }

        timeSelection={timeSelection && (timeSelection.renderOnCanvas !== false) ? timeSelection : null}
        isTimeSelectionDragging={isTimeSelectionDragging}
        clipStyle={clipStyle}
        color={track.color}
        recordingClipId={recordingClipId}
        onFocusChange={(hasFocus) => onTrackFocusChange?.(trackIndex, hasFocus)}
        onContainerFocusChange={(hasFocus) => onTrackContainerFocusChange?.(trackIndex, hasFocus)}
        onEnterPanel={() => onEnterTrackPanel?.(trackIndex)}
        onShiftTabOut={() => onShiftTabFromTrack?.(trackIndex)}
        onContainerEnter={(modifiers) => onContainerEnter?.(trackIndex, modifiers)}
        onTabFromLastClip={() => onTabFromLastClip?.(trackIndex)}
        hoveredClipId={track.type === 'midi' ? hoveredMidiClipId : undefined}
        onHoverClip={track.type === 'midi' ? onHoverMidiClip : undefined}
        draggingClipIds={draggingClipIds}
        raisedClipIds={raisedClipIds}
        marqueePreviewClipIds={marqueePreviewClipIds}
        onClipMove={(clipId, deltaSeconds) => {
          const clip = track.clips.find(c => c.id === clipId) || (track.midiClips || []).find(c => c.id === clipId);
          if (!clip) return;
          // Ensure the focused clip is selected so it moves with the group
          if (!clip.selected) {
            dispatch({
              type: 'SELECT_CLIP',
              payload: { trackIndex, clipId: clipId as number },
            });
          }
          dispatch({
            type: 'MOVE_SELECTED_CLIPS',
            payload: { deltaSeconds },
          });
          // Defer overlap resolution to when the user releases
          // Cmd/Ctrl — otherwise a Cmd+Arrow nudge across
          // several clips would leave a trail of eaten
          // neighbors between the start and end position.
          pendingClipMoveResolution.current = true;
          beginCmdMove();

          // Scroll focused clip into view
          requestAnimationFrame(() => {
            requestAnimationFrame(() => {
              const clipEl = document.querySelector(`[data-clip-id="${clipId}"]`) as HTMLElement;
              if (clipEl) scrollIntoViewIfNeeded(clipEl);
            });
          });
        }}
        onClipMoveToTrack={(clipId, direction) => {
          const clip = track.clips.find(c => c.id === clipId) || (track.midiClips || []).find(c => c.id === clipId);
          if (!clip) return;
          // Ensure the focused clip is selected so it moves with the group
          if (!clip.selected) {
            dispatch({
              type: 'SELECT_CLIP',
              payload: { trackIndex, clipId: clipId as number },
            });
          }
          // Detect whether the move would push the bottommost selected clip
          // past the last track. If so, and we have the factory, dispatch the
          // combined create-and-move action for single-step undo.
          // The moving clips' rows, their groups' included (utils/groupMoves.ts)
          const { min: minSelectedTrackIndex, max: maxSelectedTrackIndex } = movingTrackSpan(tracksRef.current, enteredGroupId) ?? { min: Infinity, max: -1 };
          const wouldOverflow = direction === 1 && maxSelectedTrackIndex + 1 >= tracksRef.current.length;
          // Top clip already at track 0 — nothing to do, keep focus where it is.
          if (direction === -1 && minSelectedTrackIndex === 0) return;

          if (wouldOverflow && buildTrackForDrop) {
            const template = buildTrackForDrop(0, trackIndex);
            dispatch({
              type: 'MOVE_SELECTED_CLIPS_TO_NEW_TRACK',
              payload: { newTrack: template },
            });
            provisionalKeyboardTrackIds.current.add(template.id);
          } else {
            dispatch({
              type: 'MOVE_SELECTED_CLIPS_TO_TRACK',
              payload: { direction: direction as 1 | -1 },
            });
          }
          // Follow the initiating clip: it moves from trackIndex to
          // trackIndex+direction. For overflow the new track isn't in
          // `tracks` yet, so skip the upper-bound guard in that case.
          const newTrackIndex = trackIndex + direction;
          if (newTrackIndex >= 0 && (wouldOverflow || newTrackIndex < tracksRef.current.length)) {
            dispatch({ type: 'SET_FOCUSED_TRACK', payload: newTrackIndex });
          }
          // Defer overlap resolution to Cmd/Ctrl release — see
          // onClipMove above for the same rationale.
          pendingClipMoveResolution.current = true;
          beginCmdMove();
          // Always follow the initiating clip to its new DOM position.
          requestAnimationFrame(() => {
            requestAnimationFrame(() => {
              const movedClip = document.querySelector(`[data-clip-id="${clipId}"]`) as HTMLElement;
              if (movedClip) {
                movedClip.focus({ preventScroll: true });
                scrollIntoViewIfNeeded(movedClip);
              }
            });
          });
        }}
        onClipTrim={(clipId, edge, deltaSeconds) => {
          dropSelectionForEdit(tracksRef, dispatch, trackIndex, clipId);
          // The FOCUSED clip's edit, by the mouse trim's rule
          // (utils/keyboardEditTargets.ts, 2026-10-01): a selected
          // focused clip trims with every selected clip; an unselected
          // one trims alone, and the selection is left as it was. (It
          // used to trim every selected clip PLUS the focused one, then
          // select the focused clip — so with one clip selected and the
          // focus on another, [ trimmed both.) The same canvas-time
          // delta is applied to each clip independently, with per-clip
          // bounds checks against its own source duration.
          const uniqueTargets = keyboardEditTargets(tracksRef.current, trackIndex, clipId);

          // Per-clip trim math is pure — computed in clipKeyboardEdit.ts
          // and unit-tested there. Overlap is legal (2026-09-21): a trim
          // that extends across a neighbour overlaps it, same as the
          // mouse-trim path — no neighbour is eaten.
          const { updates } = computeKeyboardTrimBatch(uniqueTargets, edge, deltaSeconds);

          for (const update of updates) {
            dispatch({
              type: 'TRIM_CLIP',
              payload: {
                trackIndex: update.trackIndex,
                clipId: update.clipId,
                newTrimStart: update.newTrimStart,
                newDuration: update.newDuration,
                newStart: update.newStart,
              },
            });
          }

          // Screen-reader announcement of the resulting duration.
          // The focused clip's aria-label updates with the new
          // duration on re-render but VoiceOver doesn't re-read
          // the focused element's label automatically — push it
          // through the live region so each keyboard trim is
          // audible. Use the originating clip's new duration.
          const focused = uniqueTargets.find(
            (t) => t.trackIndex === trackIndex && t.clip.id === clipId,
          ) ?? uniqueTargets[0];
          if (focused) {
            announce(computeKeyboardTrimAnnouncement(focused.clip, deltaSeconds));
          }
        }}
        onClipFadeToPlayhead={(clipId, requested) => {
          dropSelectionForEdit(tracksRef, dispatch, trackIndex, clipId);
          // A FADE TO THE PLAYHEAD (⌥F, 2026-10-13): the fade rule's
          // targets, each boundary to the SAME playhead; from the clip the
          // SIDE is inferred from where the playhead sits in the FOCUSED
          // clip (its first half = the fade-in), from a handle it is that
          // handle's; a playhead outside a clip is refused for it
          // (utils/fadeToPlayhead.ts)
          const tracksNow = tracksRef.current;
          const focusedClip = tracksNow[trackIndex]?.clips.find((c) => c.id === clipId);
          if (!focusedClip) return false;
          const side: 'in' | 'out' = requested === 'auto' ? fadeSideForTime(focusedClip, playheadRef.current) : requested;
          const targets = fadeTargets(tracksNow, trackIndex, clipId as number)
            .map((t) => ({ ...t, clip: tracksNow[t.trackIndex]?.clips.find((c) => c.id === t.clipId) }))
            .filter((t) => !!t.clip)
            .map((t) => ({ trackIndex: t.trackIndex, clipId: t.clipId, start: t.clip!.start, duration: t.clip!.duration }));
          const updates = computeFadeToTime(targets, side, playheadRef.current);
          for (const u of updates) {
            dispatch({ type: 'SET_CLIP_FADE', payload: { trackIndex: u.trackIndex, clipId: u.clipId, side, seconds: u.seconds } });
          }
          if (updates.length > 0) announce(`${side === 'in' ? 'Fade-in' : 'Fade-out'} ${updates[0].seconds.toFixed(2)} seconds, to the playhead`);
          return updates.length > 0;
        }}
        onClipTrimToPlayhead={(clipId, requested) => {
          dropSelectionForEdit(tracksRef, dispatch, trackIndex, clipId);
          // TRIM TO THE PLAYHEAD (Option+[ / ], 2026-10-12; ⌥T with the
          // edge 'auto', 2026-10-13 — the NEARER edge of the focused
          // clip, first half = the start): the trim's targets
          // (utils/keyboardEditTargets.ts — the focused clip with every
          // selected clip if it is selected, alone if not), each edge to
          // the SAME playhead by its own delta, the nudge's clamps
          const uniqueTargets = keyboardEditTargets(tracksRef.current, trackIndex, clipId);
          const own0 = uniqueTargets.find((t) => t.trackIndex === trackIndex && t.clip.id === clipId);
          if (!own0) return false;
          const edge: 'left' | 'right' = requested === 'auto' ? nearerEdgeForTime(own0.clip, playheadRef.current) : requested;
          const { updates } = computeKeyboardTrimToTimeBatch(uniqueTargets, edge, playheadRef.current);
          for (const update of updates) {
            dispatch({
              type: 'TRIM_CLIP',
              payload: {
                trackIndex: update.trackIndex,
                clipId: update.clipId,
                newTrimStart: update.newTrimStart,
                newDuration: update.newDuration,
                newStart: update.newStart,
              },
            });
          }
          const own = updates.find((u) => u.trackIndex === trackIndex && u.clipId === clipId);
          if (own) announce(computeKeyboardTrimToTimeAnnouncement(own.newDuration));
          return updates.length > 0;
        }}
        getPlayheadTime={() => playheadRef.current}
        onClipStretchToPlayhead={(clipId, requested) => {
          dropSelectionForEdit(tracksRef, dispatch, trackIndex, clipId);
          // ⌥S: STRETCH TO THE PLAYHEAD (2026-10-13, "can we have that to
          // trim and stretch too?"): the trim's targets, each edge to the
          // same playhead; 'auto' = the focused clip's nearer edge
          const uniqueTargets = keyboardEditTargets(tracksRef.current, trackIndex, clipId);
          const own0 = uniqueTargets.find((t) => t.trackIndex === trackIndex && t.clip.id === clipId);
          if (!own0) return false;
          const edge: 'left' | 'right' = requested === 'auto' ? nearerEdgeForTime(own0.clip, playheadRef.current) : requested;
          const { updates } = computeKeyboardStretchToTimeBatch(uniqueTargets, edge, playheadRef.current);
          for (const u of updates) {
            dispatch({
              type: 'STRETCH_CLIP',
              payload: { trackIndex: u.trackIndex, clipId: u.clipId, newDuration: u.newDuration, newStretchFactor: u.newStretchFactor, newStart: u.newStart },
            });
          }
          const own = updates.find((u) => u.trackIndex === trackIndex && u.clipId === clipId);
          if (own) announce(computeKeyboardStretchToTimeAnnouncement(own.newDuration));
          return updates.length > 0;
        }}
        onClipStretch={(clipId, edge, deltaSeconds) => {
          dropSelectionForEdit(tracksRef, dispatch, trackIndex, clipId);
          // Keyboard time-stretch (Cmd+[ ]). Sign convention
          // matches onClipTrim: positive delta shrinks the clip
          // from `edge`, negative grows it. The targets are the
          // trim's (utils/keyboardEditTargets.ts): the focused clip
          // with every selected clip if it is selected, alone if not.
          const uniqueTargets = keyboardEditTargets(tracksRef.current, trackIndex, clipId);

          // Time-stretch is audio-only — stretchFactor never
          // applies to MidiClip (the STRETCH_CLIP reducer only
          // touches track.clips). MidiClip targets are skipped.
          for (const { trackIndex: ti, clip } of uniqueTargets) {
            if ('notes' in clip) continue; // MidiClip — stretch doesn't apply
            const result = computeKeyboardStretch({ clip, edge, deltaSeconds });
            if (!result) continue;
            dispatch({
              type: 'STRETCH_CLIP',
              payload: {
                trackIndex: ti,
                clipId: clip.id,
                newDuration: result.newDuration,
                newStretchFactor: result.newStretchFactor,
                newStart: result.newStart,
              },
            });
          }
          // Announce the resulting duration of the originating
          // clip — VoiceOver won't re-read the focused element's
          // label on its own after the stretch reducer runs.
          const focused = uniqueTargets.find(
            (t) => t.trackIndex === trackIndex && t.clip.id === clipId,
          ) ?? uniqueTargets[0];
          if (focused) {
            announce(computeKeyboardStretchAnnouncement(focused.clip, deltaSeconds));
          }
        }}
        onEnvelopePointsChange={(clipId, points) => {
          dispatch({
            type: 'UPDATE_CLIP_ENVELOPE_POINTS',
            payload: { trackIndex, clipId: clipId as number, envelopePoints: points },
          });
        }}
        onClipMenuClick={(clipId, x, y, openedViaKeyboard) => {
          onClipMenuClick?.(clipId as number, trackIndex, x, y, openedViaKeyboard);
        }}
        onClipContextMenu={(clipId, x, y) => {
          // A right-DRAG is the marquee; only a right-CLICK opens the menu
          if (wasMarqueeing?.()) return;
          onClipMenuClick?.(clipId as number, trackIndex, x, y, false);
        }}
        onClipRename={(clipId, newName) => {
          // An F2 rename names every target at its end (useRenameShortcut)
          if (rename?.isRenamingClip(trackIndex, clipId as number)) return;
          dispatch({
            type: 'UPDATE_CLIP',
            payload: {
              trackIndex,
              clipId: clipId as number,
              updates: { name: newName },
            },
          });
        }}
        clipRenameRequest={rename?.clipRequest?.trackIndex === trackIndex ? { clipId: rename.clipRequest.clipId, n: rename.clipRequest.n } : null}
        onClipRenameEnd={(clipId, committed, how) => rename?.onClipRenameEnd(trackIndex, clipId as number, committed, how)}
        onPlayheadToClipEdge={(clipId, edge) => {
          // ⌘[ / ⌘] on a focused clip (2026-10-13): the playhead to its
          // start / end — audio or MIDI
          const t = tracksRef.current[trackIndex];
          const c = t?.clips.find((x) => x.id === clipId) ?? t?.midiClips?.find((x) => x.id === clipId);
          if (!c) return;
          const time = edge === 'start' ? c.start : c.start + c.duration;
          dispatch({ type: 'SET_PLAYHEAD_POSITION', payload: time });
          announce(`Playhead at clip ${edge}, ${time.toFixed(2)} seconds`);
        }}
        onPlayheadToClipStart={(clipId) => {
          // Enter on a selected clip (2026-10-13): the playhead to its
          // start — audio or MIDI clip, whichever this track's is
          const t = tracksRef.current[trackIndex];
          const c = t?.clips.find((x) => x.id === clipId) ?? t?.midiClips?.find((x) => x.id === clipId);
          if (!c) return;
          dispatch({ type: 'SET_PLAYHEAD_POSITION', payload: c.start });
          announce(`Playhead at clip start, ${c.start.toFixed(2)} seconds`);
        }}
        onClipClick={(clipId, shiftKey, metaKey) => {
          // Don't change selection if we just finished dragging
          if (didDragRef.current) {
            didDragRef.current = false; // Reset immediately after blocking one click
            return;
          }
          // …or a Cmd+drag marquee that began and ended on this clip
          if (wasMarqueeing?.()) return;

          // Don't deselect if we just selected this clip on mouse down
          if (justSelectedOnMouseDownRef.current) {
            justSelectedOnMouseDownRef.current = false; // Reset immediately after blocking one click
            return;
          }

          if (shiftKey) {
            // Shift+click: range selection (select all clips between last selected and this one)
            dispatch({
              type: 'SELECT_CLIP_RANGE',
              payload: { trackIndex, clipId: clipId as number },
            });
          } else if (metaKey) {
            // Cmd/Ctrl+click: toggle selection (add/remove from multi-selection)
            dispatch({
              type: 'TOGGLE_CLIP_SELECTION',
              payload: { trackIndex, clipId: clipId as number },
            });
            // Move track focus outline to this track
            dispatch({ type: 'SET_FOCUSED_TRACK', payload: trackIndex });
          } else {
            // Regular click/Enter: an unselected clip is selected (its
            // group with it); a selected one is left as it is — a click
            // on an already-selected clip's header shouldn't drop the
            // selection — EXCEPT IN A GROUP (2026-12-09, "click the
            // group and then click the header again"): a click on a
            // clip of a group that is selected whole, and nothing
            // else, selects THAT clip alone, and from there a click on
            // another clip of the group moves the selection to it
            // (utils/groupClickSelection.ts).
            const outcome = plainClipClick(tracksRef.current, trackIndex, clipId as number);
            if (outcome === 'select') {
              dispatch({
                type: 'SELECT_CLIP',
                payload: { trackIndex, clipId: clipId as number },
              });
            } else if (outcome === 'alone') {
              // …which ENTERS the group, as in Illustrator: a move now
              // takes the clip alone (utils/groupMoves.ts)
              const enterGroup = track.clips.find((c) => c.id === clipId)?.groupId;
              dispatch({ type: 'SELECT_CLIPS', payload: [{ trackIndex, clipId: clipId as number }], exact: true, enterGroup });
              dispatch({ type: 'SET_FOCUSED_TRACK', payload: trackIndex });
            }
          }
        }}
        onClipTrimEdge={(clipId, edge) => {
          // Find the clip being trimmed
          const clip = track.clips.find(c => c.id === clipId) || (track.midiClips || []).find(c => c.id === clipId);
          if (!clip) return;

          // Initialize trim state on first call
          if (!clipTrimStateRef.current) {
            dropSelectionForEdit(tracksRef, dispatch, trackIndex, clipId);
            // Trimming does NOT select (user decision 2026-09-29,
            // reversing the select-on-trim this seed used to do). A
            // selected clip — grabbed by its trim handle — trims with
            // every selected clip; an unselected one — grabbed by its
            // edge — trims alone. See utils/trimParticipants.ts.
            const allClipsInitialState = buildTrimParticipants(tracksRef.current, trackIndex, clipId as number);

            clipTrimStateRef.current = {
              trackIndex,
              clipId: clipId as number,
              edge,
              initialTrimStart: (clip as Clip).trimStart || 0,
              initialDuration: clip.duration,
              initialClipStart: clip.start,
              allClipsInitialState,
            };
          }

          // The actual trimming happens in the mousemove handler
        }}
        onClipFadeShapeChange={showQuickFadeHandles ? (clipId, side, shape) => {
          dropSelectionForEdit(tracksRef, dispatch, trackIndex, clipId);
          // A fade edit on a SELECTED clip applies to every selected
          // clip (utils/fadeTargets.ts, 2026-09-30) — shape included
          for (const target of fadeTargets(tracksRef.current, trackIndex, clipId as number)) {
            dispatch({
              type: 'SET_CLIP_FADE_SHAPE',
              payload: { trackIndex: target.trackIndex, clipId: target.clipId, side, shape },
            });
          }
        } : undefined}
        onCrossfadeShapeChange={(outgoingClipId, incomingClipId, outShape, inShape) => {
          dispatch({
            type: 'SET_CROSSFADE_SHAPE',
            payload: {
              trackIndex,
              outgoingClipId: outgoingClipId as number,
              incomingClipId: incomingClipId as number,
              outShape,
              inShape,
            },
          });
        }}
        onCrossfadeRoll={(outgoingClipId, incomingClipId, seamTime) => {
          dispatch({
            type: 'ROLL_CROSSFADE',
            payload: {
              trackIndex,
              outgoingClipId: outgoingClipId as number,
              incomingClipId: incomingClipId as number,
              seamTime,
            },
          });
        }}
        onClipFadeChange={showQuickFadeHandles ? (clipId, side, seconds) => {
          dropSelectionForEdit(tracksRef, dispatch, trackIndex, clipId);
          // A fade edit on a SELECTED clip applies to every selected
          // clip (utils/fadeTargets.ts, 2026-09-30), each held to the
          // room it has; the dragged clip's own value is already clamped
          for (const target of fadeTargets(tracksRef.current, trackIndex, clipId as number)) {
            const own = target.trackIndex === trackIndex && target.clipId === clipId;
            dispatch({
              type: 'SET_CLIP_FADE',
              payload: {
                trackIndex: target.trackIndex,
                clipId: target.clipId,
                side,
                seconds: own ? seconds : clampFadeSeconds(tracksRef.current, target, side, seconds),
              },
            });
          }
        } : undefined}
        snapTime={snapTime}
        snapEnabled={snapEnabled}
        alignFadeBoundary={alignFadeBoundary}
        onFadeSnapGuideline={onFadeSnapGuideline}
        fadeInHandClipId={fadeInHandClipId}
        singleSelection={singleSelection}
        onFadeDragChange={onFadeDragChange}
        onHandleHint={onHandleHint}
        onFadeContextMenu={onFadeContextMenu && showQuickFadeHandles
          ? (clipId, side, x, y) => onFadeContextMenu(clipId as number, trackIndex, side, x, y)
          : undefined}
        // THE FADE HANDLES' KEYS (2026-10-12): a number key is the fade
        // menu's preset at that place, by the fade-edit rule (a selected
        // clip's fade is every selected clip's) — and, as the menu's,
        // makes a fade where there is none (2026-10-29)
        onFadeShapePreset={showQuickFadeHandles ? (clipId, side, index) => {
          dropSelectionForEdit(tracksRef, dispatch, trackIndex, clipId);
          const preset = FADE_SHAPE_PRESETS[index];
          if (!preset) return;
          for (const action of fadeShapePresetActions(tracksRef.current, trackIndex, clipId as number, side, preset.shape)) dispatch(action);
        } : undefined}
        onCrossfadeContextMenu={onCrossfadeContextMenu
          ? (outId, inId, x, y) => onCrossfadeContextMenu(outId as number, inId as number, trackIndex, x, y)
          : undefined}
        onClipStretchEdge={(clipId, edge) => {
          // Only initialize once per drag — Clip.tsx calls back on every
          // mousemove. Subsequent mousemoves are handled inside the
          // stretch hook against the snapshot we capture here.
          if (clipStretchStateRef.current) return;
          const clip = track.clips.find(c => c.id === clipId);
          if (!clip) return;
          dropSelectionForEdit(tracksRef, dispatch, trackIndex, clipId);
          // Stretching does NOT select (2026-09-30, the trim rule —
          // reversing the select-on-stretch this seed used to do). A
          // SELECTED clip, grabbed by its stretch handle, stretches
          // with every selected clip; an UNSELECTED one — Option held
          // over its edge — stretches alone and stays unselected.
          const asGroup = !!clip.selected;
          // Snapshot initial state for every participating clip
          // (audio + MIDI) so the stretch hook can apply the
          // dragged clip's ratio across all of them.
          const allClipsInitialState: Array<{
            trackIndex: number;
            clipId: number;
            isMidi: boolean;
            initialDuration: number;
            initialStart: number;
            initialStretchFactor: number;
          }> = [];
          tracksRef.current.forEach((t, tIndex) => {
            t.clips.forEach((c) => {
              if (
                (asGroup && c.selected)
                || (tIndex === trackIndex && c.id === clipId)
              ) {
                allClipsInitialState.push({
                  trackIndex: tIndex,
                  clipId: c.id as number,
                  isMidi: false,
                  initialDuration: c.duration,
                  initialStart: c.start,
                  initialStretchFactor: (c as any).stretchFactor ?? 1, // justified: stretchFactor not on Clip type
                });
              }
            });
            (t.midiClips || []).forEach((c) => {
              if (asGroup && c.selected) {
                allClipsInitialState.push({
                  trackIndex: tIndex,
                  clipId: c.id,
                  isMidi: true,
                  initialDuration: c.duration,
                  initialStart: c.start,
                  initialStretchFactor: (c as any).stretchFactor ?? 1, // justified: stretchFactor not on MidiClip type
                });
              }
            });
          });
          startClipStretch({
            trackIndex,
            clipId: clipId as number,
            edge,
            initialDuration: clip.duration,
            initialStart: clip.start,
            initialStretchFactor: (clip as any).stretchFactor ?? 1, // justified: stretchFactor not on Clip type
            allClipsInitialState,
          });
        }}
        envelopePointSizes={envelopePointSizes}
        spectrogramScale={track.spectrogramScale ?? spectrogramScale}
        channelSplitRatio={track.channelSplitRatio}
        onChannelSplitRatioChange={(ratio) => {
          dispatch({
            type: 'UPDATE_CHANNEL_SPLIT_RATIO',
            payload: { index: trackIndex, ratio },
          });
        }}
        onTrackClick={(e) => {
          // Plain click: move focus only. Track selection is
          // now sticky — a canvas click doesn't collapse the
          // selection to the clicked row. Shift+Click still
          // extends a range from the anchor (explicit
          // gesture).
          dispatch({ type: 'SET_FOCUSED_TRACK', payload: trackIndex });

          if (e.shiftKey) {
            const anchor = selectionAnchor ?? (selectedTrackIndices.length > 0 ? selectedTrackIndices[0] : trackIndex);
            if (selectionAnchor === null && setSelectionAnchor) {
              setSelectionAnchor(anchor);
            }
            const start = Math.min(anchor, trackIndex);
            const end = Math.max(anchor, trackIndex);
            const newSelection: number[] = [];
            for (let i = start; i <= end; i++) {
              newSelection.push(i);
            }
            dispatch({ type: 'SET_SELECTED_TRACKS', payload: newSelection });
          }
        }}
      />

      {/* Render labels for label tracksRef.current */}
      {track.labels && (
        <div
          style={{
            position: 'absolute',
            top: 0,
            left: 0,
            width: '100%',
            height: '100%',
            overflow: 'hidden',
            pointerEvents: 'none', // Allow clicks to pass through to children
          }}
        >
          <div style={{ pointerEvents: 'auto' }}>
            <LabelRenderer
              labels={track.labels}
              trackColor={track.color}
              trackIndex={trackIndex}
              trackHeight={track.height || 114}
              pixelsPerSecond={pixelsPerSecond}
              clipContentOffset={CLIP_CONTENT_OFFSET}
              selectedLabelIds={selectedLabelIds}
              hoveredEar={hoveredEar}
              hoveredBanner={hoveredBanner}
              trackCount={trackCount}
              selectedTrackIndices={selectedTrackIndices}
              setHoveredEar={setHoveredEar}
              setHoveredBanner={setHoveredBanner}
              dispatch={dispatch}
            />
          </div>
        </div>
      )}

      {/* AUTOMATION LANES (2026-12-15): under the track, inside its row */}
      <AutomationLanesCanvas
        // Folded away: none drawn (they still play) — the blank strip level
        // with the lanes' heading row stays
        lanes={track.automationLanesCollapsed ? undefined : track.automationLanes}
        headingHeight={(track.automationLanes ?? []).length > 0 ? AUTOMATION_LANES_HEADING_HEIGHT : 0}
        selectedLaneId={selectedLaneTrackIndex === trackIndex && selectedLaneId != null ? selectedLaneId : undefined}
        automation={track.automation}
        trackIndex={trackIndex}
        top={trackHeight}
        pixelsPerSecond={pixelsPerSecond}
        width={width - CLIP_CONTENT_OFFSET}
        dispatch={dispatch}
        selected={isSelected}
        effects={track.effects}
        // Ghost clips behind each lane's line (the Appearance preference)
        clips={track.clips}
        trackColor={track.color}
      />
    </div>
  );
});
