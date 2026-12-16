import React, { useRef, useEffect, useMemo, useState } from 'react';
import { useAudioSelection, SpectralSelectionOverlay, SelectionMeasure, CLIP_CONTENT_OFFSET, useAccessibilityProfile, useTabOrder, useTheme } from '@audacity-ui/components';
import type { SpectrogramScale } from '@audacity-ui/components';
import { type EnvelopePointStyleKey, type SnapGrid, trackIndexToY, effectiveRowHeight } from '@audacity-ui/core';
import { type Track } from '../contexts/TracksContext';
import { useTracksState, useTracksDispatch } from '../contexts/useTracks';
import { useSpectralSelection } from '../contexts/SpectralSelectionContext';
import { useHandleHint } from '../contexts/HandleHintContext';
import { useEditingBehaviorPrefs, useAppearancePrefs } from '@audacity-ui/components';
import { useClipDragging } from '../hooks/useClipDragging';
import { useClipTrimming } from '../hooks/useClipTrimming';
import { useClipStretching } from '../hooks/useClipStretching';
import { useLabelDragging } from '../hooks/useLabelDragging';
import { useClipMouseDown } from '../hooks/useClipMouseDown';
import { useContainerClick } from '../hooks/useContainerClick';
import { isKeyboardReadyFocusAnchor } from '../utils/focusRouting';
import { selectedLaneOf } from '../utils/automationLanes';
import { useMarqueeSelection } from '../hooks/useMarqueeSelection';
import { useSplitTool } from '../hooks/useSplitTool';
import { useCmdArrowMove } from '../hooks/useCmdArrowMove';
import { useTrackKeyboardHandlers } from '../hooks/useTrackKeyboardHandlers';
import { useCanvasPointerHandlers } from '../hooks/useCanvasPointerHandlers';
import { CanvasTrackList } from './canvas/CanvasTrackList';
import { GridOverlay } from './GridOverlay';
import { SnapGuideline } from './canvas/SnapGuideline';
import { canvasCursor } from '../utils/canvasCursor';
import { SplitPreviewLine } from './canvas/SplitPreviewLine';
import { MarqueeRect } from './canvas/MarqueeRect';
import { computeCanvasHeights } from '../utils/canvasLayout';
import { resolveSnapGuideline } from '../utils/snapGuideline';
import { nearestFadeAlignment, nearestClipEdge, FADE_ALIGN_THRESHOLD_PX } from '../utils/fadeAlignment';
import { snapToGrid } from '../utils/snapToGrid';
import { useFileDrop } from '../files/useFileDrop';
import type { AudioFileItem, DecodeCache } from '../files/decodeAudio';
import type { FilePlacement } from '../files/planPlacement';
import { FileDropGhosts } from './canvas/FileDropGhosts';
import { deriveEnvelopePointSizes } from '../utils/envelopePointSizes';
import { useDragHighlightIds } from '../hooks/useDragHighlightIds';
import { effectiveTrackHeight } from '../utils/trackFolders';
import { TOP_GAP, TRACK_GAP, DEFAULT_TRACK_HEIGHT, CLIP_HEADER_HEIGHT } from '../constants/canvas';
import type { SnapOptions } from '../utils/snapToGrid';
import './Canvas.css';

// Cursor served from the sandbox `public/` so the URL is stable regardless
// of bundler asset hashing or package-export resolution quirks.
const splitCursorUrl = '/Split.png';

export interface CanvasProps {
  /**
   * Width of the canvas in pixels
   */
  width?: number;
  /**
   * Pixels per second - zoom level
   * @default 100
   */
  pixelsPerSecond?: number;
  /**
   * Background color of the canvas
   * @default theme.background.surface.default
   */
  backgroundColor?: string;
  /**
   * Left padding in pixels (for alignment with ruler)
   * @default 0
   */
  leftPadding?: number;
  /**
   * Callback when clip menu button is clicked
   */
  onClipMenuClick?: (clipId: number, trackIndex: number, x: number, y: number, openedViaKeyboard?: boolean) => void;
  /** Right-click on a quick fade's handle: open the fade menu */
  onFadeContextMenu?: (clipId: number, trackIndex: number, side: 'in' | 'out', x: number, y: number) => void;
  /** Right-click on a crossfade's node: open the crossfade menu */
  onCrossfadeContextMenu?: (outgoingClipId: number, incomingClipId: number, trackIndex: number, x: number, y: number) => void;
  /**
   * Callback when time selection context menu is requested
   */
  onTimeSelectionMenuClick?: (x: number, y: number, trackIndex?: number) => void;
  /**
   * A right-click on the canvas with NO time selection: the canvas menu
   * (paste here, add a track…) at that point — the track under it, if
   * any, and the timeline time (2026-10-22).
   */
  onCanvasMenuClick?: (x: number, y: number, trackIndex: number | undefined, time: number) => void;
  /**
   * Callback when track keyboard focus changes
   */
  onTrackFocusChange?: (trackIndex: number, hasFocus: boolean) => void;
  /**
   * Callback when the track container itself gains/loses keyboard focus
   */
  onTrackContainerFocusChange?: (trackIndex: number, hasFocus: boolean) => void;
  /** The track whose row or header holds KEYBOARD focus (App state), so
   *  both columns show the black-and-white bars together (2026-10-12) */
  containerFocusedTrack?: number | null;
  /**
   * Callback when canvas height changes
   */
  onHeightChange?: (height: number) => void;
  /**
   * Whether to show RMS waveform overlay
   * @default true
   */
  showRmsInWaveform?: boolean;
  /** View > Show quick fade handles (curves stay visible) */
  showQuickFadeHandles?: boolean;
  /** Live track reorder-drag preview, so the canvas parts in step
   *  with the track control panel */
  trackDragPreview?: import('./canvas/CanvasTrackList').TrackDragPreview | null;
  /**
   * Control point style for envelope points
   * @default 'default'
   */
  controlPointStyle?: EnvelopePointStyleKey;
  /**
   * Viewport height for calculating buffer space below last track
   * @default 0
   */
  viewportHeight?: number;
  /** The view's horizontal scroll and width, px — the selection measure keeps
   *  its length label over the visible part of the selection (2026-11-19) */
  visibleLeft?: number;
  visibleWidth?: number;
  /** The selection measure's style: 'line' (the edge times beside the length,
   *  the dragged edge lit; the default) or 'dimension' (the measuring
   *  bracket) — Debug › Selection (2026-11-19) */
  selectionMeasureStyle?: 'line' | 'dimension';
  /**
   * Extra vertical space rendered below the last track. Used to let
   * the user scroll content into the upper part of the viewport.
   * The beat / measure gridlines and measure bands extend through
   * this space so the canvas looks continuous, not cut-off.
   * @default 0
   */
  bottomBuffer?: number;
  /**
   * ID of the clip currently being recorded (shows recording state)
   */
  recordingClipId?: number | null;
  /**
   * Selection anchor for Shift+Click/Arrow range selection
   */
  selectionAnchor?: number | null;
  /**
   * Setter for selection anchor
   */
  setSelectionAnchor?: (anchor: number | null) => void;
  /**
   * Beats per minute for beat/measure grid lines
   * @default 120
   */
  bpm?: number;
  /**
   * Beats per measure for grid lines
   * @default 4
   */
  beatsPerMeasure?: number;
  /**
   * The time signature's lower number — the beat's note
   * @default 4
   */
  noteValue?: number;
  /**
   * Time format — controls whether grid lines use beats/measures or minutes/seconds
   * @default 'beats-measures'
   */
  timeFormat?: 'minutes-seconds' | 'beats-measures';
  /**
   * Snap grid subdivision for beats-measures mode (independent from piano roll)
   * @default { subdivision: 1 }
   */
  snap?: SnapGrid;
  /**
   * Whether snapping to grid divisions is enabled
   * @default false
   */
  snapEnabled?: boolean;
  /** Audio files dropped on the canvas, from the Files panel or the desktop (2026-11-30) */
  onFilesDrop?: (items: AudioFileItem[], at: FilePlacement) => void;
  fileDecodeCache?: DecodeCache;
  /**
   * Frequency scale for spectrogram rendering and ruler
   * @default 'mel'
   */
  spectrogramScale?: SpectrogramScale;
  /**
   * Callback when Tab is pressed on the track container to enter panel controls
   */
  onEnterTrackPanel?: (trackIndex: number) => void;
  /**
   * Callback when Shift+Tab is pressed on the track container to go to the previous track
   */
  onShiftTabFromTrack?: (trackIndex: number) => void;
  /**
   * Callback when Enter is pressed on the track container
   */
  onContainerEnter?: (trackIndex: number, modifiers: { metaKey: boolean; ctrlKey: boolean; shiftKey: boolean }) => void;
  /**
   * Callback when Tab is pressed on the last clip of a track (to navigate to ruler)
   */
  onTabFromLastClip?: (trackIndex: number) => void;
  /**
   * Callback when a MIDI clip is double-clicked
   */
  onMidiClipDoubleClick?: (trackIndex: number, clipIndex: number) => void;
  /**
   * ID of the MIDI clip currently being hovered (for cross-component highlight with piano roll)
   */
  hoveredMidiClipId?: number | null;
  /**
   * Called when mouse enters/leaves a MIDI clip
   */
  onHoverMidiClip?: (clipId: number | null) => void;
}

/**
 * Canvas component for rendering audio tracks and clips
 * - Displays tracks with their clips using Track components
 * - Handles track and clip selection
 * - Supports scrolling and zooming
 */
export function Canvas({
  width = 5000,
  pixelsPerSecond = 100,
  backgroundColor,
  leftPadding = 0,
  onHeightChange,
  onClipMenuClick,
  onFadeContextMenu,
  onCrossfadeContextMenu,
  onTimeSelectionMenuClick,
  onCanvasMenuClick,
  onTrackFocusChange,
  onTrackContainerFocusChange,
  containerFocusedTrack = null,
  showRmsInWaveform = true,
  showQuickFadeHandles = true,
  trackDragPreview = null,
  controlPointStyle = 'default',
  viewportHeight = 0,
  visibleLeft = 0,
  visibleWidth = 0,
  selectionMeasureStyle = 'line',
  bottomBuffer = 0,
  recordingClipId = null,
  selectionAnchor = null,
  setSelectionAnchor,
  bpm = 120,
  beatsPerMeasure = 4,
  noteValue = 4,
  timeFormat = 'beats-measures',
  snap = { subdivision: 1 },
  snapEnabled = false,
  onFilesDrop,
  fileDecodeCache,
  spectrogramScale = 'mel',
  onEnterTrackPanel,
  onShiftTabFromTrack,
  onContainerEnter,
  onTabFromLastClip,
  onMidiClipDoubleClick,
  hoveredMidiClipId,
  onHoverMidiClip,
}: CanvasProps) {
  const { theme } = useTheme();
  const { trackSelectionMode, laneClickBehavior } = useEditingBehaviorPrefs();
  const { clipStyle } = useAppearancePrefs();
  const { tracks, selectedTrackIndices, selectedLabelIds, timeSelection, spectrogramMode, envelopeMode, focusedTrackIndex, splitMode, playheadPosition, enteredGroupId, selectedLane: selectedLaneRaw } = useTracksState();
  // The selected automation lane, where and if it counts (2026-12-16) — as
  // two numbers, so the memoised track list sees a value, not an object
  const selectedLane = selectedLaneOf({ tracks, selectedTrackIndices, selectedLane: selectedLaneRaw });
  // The playhead for the track list's keyboard trim-to-playhead, as a
  // ref: the list is memoised against playback ticks
  const playheadRef = React.useRef(playheadPosition);
  playheadRef.current = playheadPosition;
  const { spectralSelection, setSpectralSelection } = useSpectralSelection();
  const dispatch = useTracksDispatch();
  const containerRef = useRef<HTMLDivElement>(null);
  const lastMouseButtonRef = useRef<number>(0);
  const { activeProfile } = useAccessibilityProfile();
  const isFlatNavigation = activeProfile.config.tabNavigation === 'sequential';
  const trackBase = useTabOrder('tracks');

  // Use theme token as default if not provided
  const bgColor = backgroundColor ?? theme.background.canvas.default;

  // Get envelope control point sizes from the selected profile
  const envelopePointSizes = React.useMemo(
    () => deriveEnvelopePointSizes(controlPointStyle),
    [controlPointStyle]
  );


  // Track hovered ear for hover effects
  const [hoveredEar, setHoveredEar] = useState<string | null>(null);

  // Track hovered label banner for hover effects
  const [hoveredBanner, setHoveredBanner] = useState<string | null>(null);

  // RAF batching for spectral selection updates (performance optimization)
  const spectralSelectionRAFRef = useRef<number | null>(null);
  const pendingSpectralSelectionRef = useRef<typeof spectralSelection>(null);

  // Track if we just selected a clip on mouse down to prevent immediate deselection on click
  const justSelectedOnMouseDownRef = useRef(false);

  // Ref-mirror of focusedTrackIndex for the post-drag focus parking in
  // onTimeSelectionFinalized. onFocusedTrackChange also writes it
  // synchronously at mouseup so the same-tick parking sees the track
  // the drag released on, not the stale pre-drag closure value.
  const parkTrackIndexRef = useRef<number | null>(focusedTrackIndex ?? null);
  useEffect(() => {
    parkTrackIndexRef.current = focusedTrackIndex ?? null;
  }, [focusedTrackIndex]);

  // Cmd/Ctrl-release overlap resolution for Cmd+Arrow clip moves — see
  // useCmdArrowMove for the ref-mirror + keyup listener details.
  // isCmdArrowMoving mirrors the module-scoped pendingClipMoveResolution
  // ref so React can lift the moving clip's z-index while the Cmd hold
  // is in progress; beginCmdMove flips it on at the call sites below.
  const { isCmdArrowMoving, beginCmdMove } = useCmdArrowMove({ tracks });

  // Factory that builds a new track template when a clip is dropped below
  // all tracks (mouse drag) or when Cmd+Down overflows the last track
  // (keyboard path). Extracted so both useClipDragging and
  // useTrackKeyboardHandlers can reference the same function. useCallback'd
  // on `tracks` (tick-stable) so CanvasTrack's React.memo survives playback.
  const buildTrackForDrop = React.useCallback((indexAmongNew: number, sourceTrackIndex: number): Track => {
    const source = tracks[sourceTrackIndex];
    const sourceIsMidi = source?.type === 'midi'
      || (source?.midiClips?.length ?? 0) > 0;
    const type = sourceIsMidi ? 'midi' : 'audio';
    const prefix = sourceIsMidi ? 'MIDI' : 'Track';
    const namePattern = new RegExp(`^${prefix} (\\d+)$`);
    const usedNumbers = tracks
      .map((t) => {
        const m = namePattern.exec(t.name ?? '');
        return m ? parseInt(m[1], 10) : NaN;
      })
      .filter((n: number) => !isNaN(n));
    // + indexAmongNew so a multi-clip drop that needs several new
    // tracks in the same dispatch batch gets distinct numbers.
    const nextNameNumber = (usedNumbers.length === 0 ? 0 : Math.max(...usedNumbers)) + 1 + indexAmongNew;
    const nextId = Math.max(...tracks.map((t) => t.id), 0) + 1 + indexAmongNew;
    return {
      id: nextId,
      name: `${prefix} ${nextNameNumber}`,
      type,
      height: source && source.type !== 'folder' ? (source.height ?? 114) : 114,
      // Inherit the source's view so a spectrogram clip lands on a
      // spectrogram-configured row and looks right immediately.
      ...(source?.viewMode ? { viewMode: source.viewMode } : {}),
      ...(source?.channelSplitRatio !== undefined ? { channelSplitRatio: source.channelSplitRatio } : {}),
      clips: [],
      ...(type === 'midi' ? { midiClips: [] } : {}),
    };
  }, [tracks]);

  // Track-level keyboard navigation (Arrow/Shift+Arrow) and reorder
  // (Cmd+Arrow) handlers — extracted so the per-track render loop below
  // just wires each TrackNew's trackIndex through a thin arrow.
  const { onTrackNavigateVertical, onTrackReorder, onClipNavigateVertical } = useTrackKeyboardHandlers({
    tracks,
    enteredGroupId,
    selectedTrackIndices,
    focusedTrackIndex,
    timeSelection,
    selectionAnchor,
    setSelectionAnchor,
    trackSelectionMode,
    onTrackContainerFocusChange,
    beginCmdMove,
    buildTrackForDrop,
  });

  // Snap options for grid snapping. Built whether or not snapping is
  // ON: every drag gates on `snapEnabled` itself, and a clip drag can
  // INVERT it (Shift, 2026-09-30) — snapping while the switch is off
  // needs the grid to snap to.
  const snapOptions: SnapOptions = {
    timeFormat,
    bpm,
    beatsPerMeasure,
    noteValue,
    snap,
    pixelsPerSecond,
  };

  const [isDraggingClips, setIsDraggingClips] = useState(false);

  // Clip dragging - extracted to custom hook
  const {
    clipDragStateRef,
    didDragRef,
    snapGuidelineTime: dragSnapGuidelineTime,
    snapGuidelineKind: dragSnapGuidelineKind,
  } = useClipDragging({
    containerRef,
    tracks,
    pixelsPerSecond,
    clipContentOffset: CLIP_CONTENT_OFFSET,
    topGap: TOP_GAP,
    trackGap: TRACK_GAP,
    defaultTrackHeight: DEFAULT_TRACK_HEIGHT,
    onDragStatusChange: (isDragging) => {
      setIsDraggingClips(isDragging);
      // Exit split mode the moment a clip drag starts. Split's job is to
      // cut; once you're moving a clip the tool should be done.
      if (isDragging && splitMode) {
        dispatch({ type: 'SET_SPLIT_MODE', payload: false });
      }
    },
    // Dropping a clip into the empty space below all tracks appends a
    // fresh track and lands the clip on it. We mirror the source
    // track's type / view / channel mode so an audio clip lands on a
    // matching audio row, a MIDI clip on a MIDI row, and so on.
    buildTrackForDrop,
    snapEnabled,
    snapOptions,
  });

  // draggingClipIds (mouse-drag ghosting) + raisedClipIds (Cmd+Arrow
  // keyboard nudge z-index lift) — extracted to a hook. See
  // useDragHighlightIds for the note on the ref-in-memo pattern
  // (clipDragStateRef.current is read inside draggingClipIds but is
  // intentionally not a memo dependency).
  const { draggingClipIds, raisedClipIds } = useDragHighlightIds({
    isDraggingClips,
    clipDragStateRef,
    isCmdArrowMoving,
    tracks,
  });

  // Clip trimming - extracted to custom hook
  const {
    clipTrimStateRef,
    wasJustTrimming,
    snapGuidelineTime: trimSnapGuidelineTime,
    snapGuidelineKind: trimSnapGuidelineKind,
  } = useClipTrimming({
    containerRef,
    tracks,
    pixelsPerSecond,
    clipContentOffset: CLIP_CONTENT_OFFSET,
    snapEnabled,
    snapOptions,
  });

  // Clip time-stretching - visual only (mirrors trimming).
  const {
    clipStretchStateRef,
    startClipStretch,
    wasJustStretching,
    snapGuidelineTime: stretchSnapGuidelineTime,
    snapGuidelineKind: stretchSnapGuidelineKind,
  } = useClipStretching({
    containerRef,
    tracks,
    pixelsPerSecond,
    clipContentOffset: CLIP_CONTENT_OFFSET,
    snapEnabled,
    snapOptions,
  });

  // A fade handle drag snaps its boundary too (the drag itself lives in
  // TrackNew; it reports where it snapped to and to what — the grid, or
  // a clip edge on another track — and null when it has not or has
  // ended). Same grid and same alignment rule as the other drags.
  const [fadeSnapGuideline, setFadeSnapGuideline] = useState<{ time: number; kind: 'grid' | 'alignment' } | null>(null);
  const onFadeSnapGuideline = useMemo(
    () => (time: number | null, kind: 'grid' | 'alignment' | null) => setFadeSnapGuideline(time === null || kind === null ? null : { time, kind }),
    [],
  );
  // …and the PLAYHEAD (2026-10-13, "fade to snap to the cursor"), read
  // live from its ref: the cursor the user just parked is a target
  const alignFadeBoundary = useMemo(
    () => (time: number, trackIndex: number) => nearestFadeAlignment(tracks, trackIndex, time, FADE_ALIGN_THRESHOLD_PX / pixelsPerSecond, playheadRef.current),
    [tracks, pixelsPerSecond],
  );
  // The cursor's clip-edge magnet (2026-10-07): a plain click and a
  // selection drag's edges meet the nearest clip start or end on any
  // track within the clip drag's 6px
  const alignTime = useMemo(
    () => (time: number) => nearestClipEdge(tracks, time, FADE_ALIGN_THRESHOLD_PX / pixelsPerSecond),
    [tracks, pixelsPerSecond],
  );
  const [selectionSnapGuideline, setSelectionSnapGuideline] = useState<{ time: number; kind: 'grid' | 'alignment' } | null>(null);
  // The HOVER PREVIEW of that magnet (2026-10-07, "a line and a bit of
  // snapping on hover"): while the pointer rests within reach of a clip
  // edge, with no button down, the yellow guideline stands on the edge
  // the click or drag would snap to
  const [hoverSnapTime, setHoverSnapTime] = useState<number | null>(null);
  // The clip whose fade is in hand, on whichever track: TrackNew reports
  // it and every track gets it back, so a fade drag on one track hides
  // the other clips' handles on all of them (2026-10-01)
  const [fadeInHandClipId, setFadeInHandClipId] = useState<string | number | null>(null);
  // Handles follow the pointer — except that ONE selected clip keeps
  // its trim/stretch handles (2026-10-01); counted across the project
  // The handle under the pointer goes to the status bar (HandleHintContext)
  const { setHint: setHandleHint } = useHandleHint();
  // (Keyed on the settings, not on `snapOptions` — that object is
  // rebuilt every render, and a fresh function each time would re-render
  // every memoised track row.)
  // The grid itself, whether or not snapping is on: the fade handle
  // drag reads the switch separately (snapEnabled) because Shift
  // inverts it, as a clip drag's Shift does (2026-10-01)
  const snapTime = useMemo(
    () => (time: number) => snapToGrid(time, { timeFormat, bpm, beatsPerMeasure, noteValue, snap, pixelsPerSecond }),
    [timeFormat, bpm, beatsPerMeasure, noteValue, snap, pixelsPerSecond],
  );

  // FILES DROPPED HERE (2026-11-30), from the Files panel or the desktop
  const fileDrop = useFileDrop({
    containerRef, tracks, pixelsPerSecond, leftPadding, topGap: TOP_GAP, trackGap: TRACK_GAP, defaultTrackHeight: DEFAULT_TRACK_HEIGHT,
    snapEnabled, snapTime, alignTime, cache: fileDecodeCache, onDrop: onFilesDrop,
  });

  // Whichever drag is active reports its snap target; we render at
  // most one guideline. Cyan for grid snap, yellow for alignment snap.
  const { time: snapGuidelineTime, kind: snapGuidelineKind } = resolveSnapGuideline(
    { time: dragSnapGuidelineTime, kind: dragSnapGuidelineKind },
    { time: trimSnapGuidelineTime, kind: trimSnapGuidelineKind },
    { time: stretchSnapGuidelineTime, kind: stretchSnapGuidelineKind },
    { time: fadeSnapGuideline?.time ?? null, kind: fadeSnapGuideline?.kind ?? null },
    { time: selectionSnapGuideline?.time ?? null, kind: selectionSnapGuideline?.kind ?? null },
    { time: fileDrop.preview?.alignedTime ?? hoverSnapTime, kind: (fileDrop.preview?.alignedTime ?? hoverSnapTime) !== null ? 'alignment' : null },
  );
  const snapGuidelineColor = snapGuidelineKind === 'grid' ? '#22D3EE' : '#FFD60A';
  const snapGuidelineShadow = snapGuidelineKind === 'grid'
    ? '0 0 4px rgba(34, 211, 238, 0.6)'
    : '0 0 4px rgba(255, 214, 10, 0.6)';

  // Right-drag marquee: draws a rectangle over the canvas and selects
  // every clip it touches on mouseup. Sits alongside the other
  // selection hooks so the container's other mouse handlers stay
  // unchanged.
  const marquee = useMarqueeSelection({
    containerRef,
    tracks,
    pixelsPerSecond,
    clipContentOffset: CLIP_CONTENT_OFFSET,
    topGap: TOP_GAP,
    trackGap: TRACK_GAP,
    defaultTrackHeight: DEFAULT_TRACK_HEIGHT,
    // Starting a marquee drops the existing clip selection (user
    // decision 2026-09-24): the rectangle is a new selection from the
    // first pixel, so nothing outside it stays selected — or keeps its
    // selection-gated handles — while you draw. Shift keeps it, since
    // Shift-drag adds to what's there.
    onMarqueeStart: (modifiers) => {
      if (!modifiers.shiftKey) dispatch({ type: 'DESELECT_ALL_CLIPS' });
    },
    onSelectionCommit: (picks, modifiers) => {
      // Shift-right-drag adds to the current selection; plain
      // right-drag replaces it. Empty marquee (dragged over blank
      // canvas) clears the clip selection unless Shift is held.
      if (picks.length === 0) {
        if (!modifiers.shiftKey) {
          dispatch({ type: 'DESELECT_ALL_CLIPS' });
        }
        return;
      }
      if (modifiers.shiftKey) {
        // Union with the current selection. SELECT_CLIPS is
        // exclusive so we have to hand it the combined list.
        const combined = new Map<string, { trackIndex: number; clipId: number }>();
        for (const p of picks) combined.set(`${p.trackIndex}:${p.clipId}`, p);
        tracks.forEach((t, tIndex) => {
          t.clips.forEach((c) => {
            if (c.selected) combined.set(`${tIndex}:${c.id}`, { trackIndex: tIndex, clipId: c.id });
          });
          (t.midiClips || []).forEach((c) => {
            if (c.selected) combined.set(`${tIndex}:${c.id}`, { trackIndex: tIndex, clipId: c.id });
          });
        });
        dispatch({ type: 'SELECT_CLIPS', payload: [...combined.values()] });
      } else {
        dispatch({ type: 'SELECT_CLIPS', payload: picks });
      }
    },
  });

  // The selection the marquee WOULD commit right now, shaped for
  // rendering. Clips inside the rectangle draw as selected; with no
  // Shift held, selected clips outside it drop back to idle — the
  // canvas previews the replacement, not just the additions. Mirrors
  // onSelectionCommit above; both read the same picks.
  const marqueePreview = useMemo(() => {
    const picks = marquee.marqueePicks;
    if (!picks) return null;
    const byTrack = new Map<number, Set<number>>();
    picks.forEach((clipIds, trackIndex) => byTrack.set(trackIndex, new Set(clipIds)));
    if (marquee.marqueeModifiers?.shiftKey) {
      tracks.forEach((t, tIndex) => {
        const keep = (c: { id: number; selected?: boolean }) => {
          if (!c.selected) return;
          const set = byTrack.get(tIndex);
          if (set) set.add(c.id);
          else byTrack.set(tIndex, new Set([c.id]));
        };
        t.clips.forEach(keep);
        (t.midiClips || []).forEach(keep);
      });
    }
    return byTrack as ReadonlyMap<number, ReadonlySet<number>>;
  }, [marquee.marqueePicks, marquee.marqueeModifiers, tracks]);

  // Label dragging - extracted to custom hook (handles mouseup internally)
  useLabelDragging({
    containerRef,
    pixelsPerSecond,
    clipContentOffset: CLIP_CONTENT_OFFSET,
    snapEnabled,
    snapOptions,
  });

  // Calculate total height based on all tracks + 2px gaps (top + between tracks)
  // Height of the canvas-container element, including the empty
  // bottom buffer so gridlines extend through the scroll-buffer
  // area below the last track. minHeight still pins to the viewport
  // when there are very few tracks.
  const { totalHeight, containerHeight } = computeCanvasHeights(tracks, {
    topGap: TOP_GAP,
    trackGap: TRACK_GAP,
    defaultTrackHeight: DEFAULT_TRACK_HEIGHT,
    bottomBuffer,
  });

  // --- Split tool (state + effects + handlers extracted to useSplitTool) ---
  // splitTool is wired into the container event handlers below.
  // The hook owns splitHover state, lastMouseRef, the Shift key sync effect,
  // and the on-enable hover-compute effect.

  // Notify parent when height changes
  useEffect(() => {
    onHeightChange?.(totalHeight);
  }, [totalHeight, onHeightChange]);

  // Check if any track has spectrogram or split view enabled
  const hasSpectralView = spectrogramMode || tracks.some(track =>
    track.viewMode === 'spectrogram' || track.viewMode === 'split'
  );

  // Setup audio selection (composite hook for time, track, clip, and spectral selection)
  const selection = useAudioSelection(
    {
      containerRef,
      currentTimeSelection: timeSelection,
      currentSelectedTracks: selectedTrackIndices,
      currentSpectralSelection: spectralSelection,
      spectrogramMode: hasSpectralView,
      clipHeaderHeight: 20,
      pixelsPerSecond,
      leftPadding,  // Use leftPadding for alignment with playhead
      tracks: tracks,
      defaultTrackHeight: DEFAULT_TRACK_HEIGHT,
      trackGap: TRACK_GAP,
      initialGap: TOP_GAP,
      // A selection drag snaps its moving edge when snapping is on;
      // Shift inverts, as everywhere else (2026-10-01)
      snapTime,
      alignTime,
      snapEnabled,
      onSnapGuideline: (time, kind) => setSelectionSnapGuideline(time === null ? null : { time, kind: kind ?? 'grid' }),
    },
    {
      onTimeSelectionChange: (sel) => {
        dispatch({ type: 'SET_TIME_SELECTION', payload: sel });
        // Deselect all clips when making a time selection
        if (sel) {
          dispatch({ type: 'DESELECT_ALL_CLIPS' });
        }
      },
      onTimeSelectionFinalized: (sel) => {
        if (sel) {
          // The playhead goes to the selection's start, always (2026-10-07;
          // from 2026-07-09 a playhead parked inside the drawn range had
          // stayed put — a spot the user can re-park with one click inside
          // the selection's rows, so the exception bought nothing)
          dispatch({ type: 'SET_PLAYHEAD_POSITION', payload: sel.startTime });
          // Park DOM focus on the focused track's .track container so
          // subsequent Tab / Shift+Tab / ArrowUp/Down presses hit that
          // track's own routing instead of starting from wherever the
          // pointer left focus — commonly body or a clip. Reads the
          // REF, not the closure: onFocusedTrackChange writes the
          // released track into the ref synchronously at mouseup,
          // while the closure's focusedTrackIndex is still the
          // pre-drag value (its dispatch hasn't re-rendered yet) —
          // parking on the closure made arrows step from the
          // previously-focused track ("strange ordering").
          requestAnimationFrame(() => {
            const parkIndex = parkTrackIndexRef.current;
            if (parkIndex === null) return;
            const active = document.activeElement as HTMLElement | null;
            // A clip, or the WRONG track's container (a multi-row
            // drag's mousedown focuses the row it STARTED on), is not
            // a keyboard-ready anchor — re-park on the released row's
            // container. See isKeyboardReadyFocusAnchor.
            if (isKeyboardReadyFocusAnchor(active, parkIndex)) return;
            const trackEl = document.querySelector<HTMLElement>(
              `.track-wrapper[data-track-index="${parkIndex}"] .track`,
            );
            trackEl?.focus({ preventScroll: true });
          });
        }
      },
      // Time-selection drags no longer touch `selectedTrackIndices`.
      // The drag's vertical scope is carried on the timeSelection
      // object itself (`tracks`), so operations and rendering can act
      // on the rows the drag crossed while leaving the track
      // selection alone. Track selection stays an explicit gesture.
      onSelectedTracksChange: () => {},
      onFocusedTrackChange: (trackIndex) => {
        // Don't clear focus when clicking empty space - maintain current focus
        if (trackIndex !== null) {
          // Written BEFORE the dispatch so the same-tick
          // onTimeSelectionFinalized parking sees the released track
          // (the dispatched state won't have re-rendered yet).
          parkTrackIndexRef.current = trackIndex;
          dispatch({ type: 'SET_FOCUSED_TRACK', payload: trackIndex });
          onTrackFocusChange?.(trackIndex, true); // Update keyboard focus state in App.tsx
          // Track selection intentionally left untouched. Canvas
          // gestures move focus only; explicit gestures (side panel
          // click, Shift+Click, Cmd+click) are what change the track
          // selection set.
        }
        // If trackIndex is null (clicked empty space), do nothing - keep current focus
      },
      onSpectralSelectionChange: (sel) => {
        // Batch updates using requestAnimationFrame to reduce re-renders during drag
        pendingSpectralSelectionRef.current = sel;

        if (spectralSelectionRAFRef.current === null) {
          spectralSelectionRAFRef.current = requestAnimationFrame(() => {
            setSpectralSelection(pendingSpectralSelectionRef.current);
            spectralSelectionRAFRef.current = null;
          });
        }
      },
      onSpectralSelectionFinalized: (sel) => {
        // Cancel any pending RAF and immediately flush the final state
        if (spectralSelectionRAFRef.current !== null) {
          cancelAnimationFrame(spectralSelectionRAFRef.current);
          spectralSelectionRAFRef.current = null;
        }
        setSpectralSelection(pendingSpectralSelectionRef.current ?? sel);
        pendingSpectralSelectionRef.current = null;

        if (sel) {
          // Same rule as time-selection finalize: to the start, always
          dispatch({ type: 'SET_PLAYHEAD_POSITION', payload: sel.startTime });
        }
      },
      // Track selection is now decoupled from click gestures — a track
      // click only moves focus. Any future wiring of useAudioSelection's
      // getTrackProps().onTrackClick will inherit that model.
      onTrackSelect: (trackIndex) => dispatch({ type: 'SET_FOCUSED_TRACK', payload: trackIndex }),
      onClipSelect: (trackIndex, clipId) => dispatch({ type: 'SELECT_CLIP', payload: { trackIndex, clipId: clipId as number } }),
    }
  );

  const containerProps = selection.containerProps;

  // Container click handler - extracted to custom hook
  const handleContainerClick = useContainerClick({
    containerRef,
    tracks,
    containerPropsOnClick: containerProps.onClick,
    selectionWasJustDragging: selection.selection.wasJustDragging,
    pixelsPerSecond,
    dispatch,
    onTrackFocusChange,
    TOP_GAP,
    TRACK_GAP,
    DEFAULT_TRACK_HEIGHT,
    selectedTrackIndices,
    selectionAnchor,
    setSelectionAnchor,
    timeSelection,
    laneClickBehavior,
    alignTime,
  });

  // Clip and label mouse down handler - extracted to custom hook
  const handleClipMouseDown = useClipMouseDown({
    containerRef,
    tracks,
    enteredGroupId,
    selectedLabelIds,
    spectralSelection,
    hasSpectralView,
    selectionIsPositionOnSpectralClip: selection.selection.isPositionOnSpectralClip,
    containerPropsOnMouseDown: containerProps.onMouseDown,
    clipDragStateRef,
    didDragRef,
    justSelectedOnMouseDownRef,
    pixelsPerSecond,
    dispatch,
    setSpectralSelection,
    timeSelection,
    selectedTrackIndices,
    TOP_GAP,
    TRACK_GAP,
    DEFAULT_TRACK_HEIGHT,
    CLIP_HEADER_HEIGHT,
    onDragStart: () => {
      setIsDraggingClips(true);
      // Exit split mode the moment a header drag begins — once you're
      // moving a clip the scissor tool's job is over.
      if (splitMode) dispatch({ type: 'SET_SPLIT_MODE', payload: false });
    },
  });

  const splitTool = useSplitTool({
    tracks,
    pixelsPerSecond,
    leftPadding,
    splitMode,
    dispatch,
    handleClipMouseDown,
  });
  const { splitHover } = splitTool;

  // Container mouse/drag handler bundle — extracted to a custom hook.
  // Owns lastMouseButtonRef (nothing outside these nine handlers reads
  // or writes it) and closes over the pieces the handlers need from
  // render scope. See useCanvasPointerHandlers.ts for the cross-handler
  // ordering hazards these bodies rely on.
  const pointerHandlers = useCanvasPointerHandlers({
    lastMouseButtonRef,
    splitTool,
    splitMode,
    marquee,
    containerProps,
    selection: selection.selection,
    handleClipMouseDown,
    handleContainerClick,
    onTimeSelectionMenuClick,
    onCanvasMenuClick,
    onMidiClipDoubleClick,
    tracks,
    pixelsPerSecond,
    leftPadding,
    playheadPosition,
    focusedTrackIndex,
    timeSelection,
  });

  // The pointer handlers, with the hover preview folded into the
  // canvas's own mouse move/leave (chained, never replaced)
  const canvasHandlers = {
    ...pointerHandlers,
    onMouseMove: (e: React.MouseEvent<HTMLDivElement>) => {
      pointerHandlers.onMouseMove(e);
      if (e.buttons !== 0) { setHoverSnapTime(null); return; }
      const rect = e.currentTarget.getBoundingClientRect();
      setHoverSnapTime(alignTime((e.clientX - rect.left - leftPadding) / pixelsPerSecond));
    },
    onMouseLeave: (e: React.MouseEvent<HTMLDivElement>) => {
      pointerHandlers.onMouseLeave(e);
      setHoverSnapTime(null);
    },
  };

  return (
    <div className={`canvas-container${splitMode && splitHover ? ' canvas-container--split-mode' : ''}`} style={{ backgroundColor: bgColor, height: `${containerHeight}px`, minHeight: `${viewportHeight}px`, overflow: 'clip', overflowClipMargin: '2px', cursor: splitMode && splitHover ? `url(${splitCursorUrl}) 14 10, crosshair` : 'text' } as React.CSSProperties}>
      {/* Snap guideline — a 1px yellow vertical line at the snap target
          of an in-progress trim or stretch. Spans the full canvas
          height so the user can see which grid line each edge is
          locking to. */}
      {snapGuidelineTime !== null && (
        <SnapGuideline
          snapGuidelineTime={snapGuidelineTime}
          pixelsPerSecond={pixelsPerSecond}
          color={snapGuidelineColor}
          shadow={snapGuidelineShadow}
        />
      )}

      {/* THE SELECTION MEASURE (2026-11-19, D2): a dimension line under the
          time selection's lowest track — its length on the line, each edge's
          time under its tick; the status bar's selection timecodes are off
          by default */}
      {(() => {
        if (!timeSelection || timeSelection.endTime === timeSelection.startTime) return null;
        const scope = timeSelection.tracks && timeSelection.tracks.length > 0 ? timeSelection.tracks : tracks.map((_, i) => i);
        const shown = scope.filter((i) => i < tracks.length && effectiveRowHeight(tracks, i, DEFAULT_TRACK_HEIGHT) > 0);
        if (shown.length === 0) return null;
        const lowest = Math.max(...shown);
        const top = trackIndexToY(lowest, tracks, TOP_GAP, TRACK_GAP, DEFAULT_TRACK_HEIGHT) + effectiveRowHeight(tracks, lowest, DEFAULT_TRACK_HEIGHT) + 2;
        return (
          <SelectionMeasure
            startTime={timeSelection.startTime}
            endTime={timeSelection.endTime}
            pixelsPerSecond={pixelsPerSecond}
            top={top}
            visibleLeft={visibleLeft}
            visibleWidth={visibleWidth || width}
            leftOffset={leftPadding}
            timeFormat={timeFormat}
            bpm={bpm}
            beatsPerMeasure={beatsPerMeasure}
            noteValue={noteValue}
            variant={selectionMeasureStyle}
            activeEdge={selection.selection.dragEdge}
          />
        );
      })()}

      {/* Split-tool preview line. Bare hover shows it spanning just the
          hovered track; Shift held extends it across all tracks. */}
      {splitMode && splitHover && (
        <SplitPreviewLine splitHover={splitHover} tracks={tracks} focusColor={theme.border.focus} />
      )}
      {/* Beat/measure grid — rendered behind tracks. Spans the full
          canvas-container so gridlines also fill the empty scroll-
          buffer space below the last track. */}
      <GridOverlay
        bpm={bpm}
        beatsPerMeasure={beatsPerMeasure}
        noteValue={noteValue}
        timeFormat={timeFormat}
        pixelsPerSecond={pixelsPerSecond}
        width={width}
        containerHeight={containerHeight}
        viewportHeight={viewportHeight}
      />
      <div
        ref={containerRef}
        {...canvasHandlers}
        {...fileDrop.handlers}
        // Extend the inner (event-attached) container all the way to
        // the bottom of the visible canvas — including the scroll
        // buffer below the last track and the viewport minHeight.
        // Otherwise mousedown in the empty area below the tracks hits
        // the outer .canvas-container instead of this div, so
        // useAudioSelection never sees the event and the "drag from
        // below to select every track" flow can't start.
        // For the status bar's info line (2026-11-05): this is the canvas,
        // and which edge of the time selection the pointer rests on
        data-canvas-pointer
        data-selection-edge={selection.selection.hoverEdge ?? undefined}
        style={{ ...containerProps.style, height: `${Math.max(containerHeight, viewportHeight)}px`, userSelect: 'none', cursor: canvasCursor(containerProps.style.cursor) } as React.CSSProperties}
      >
        <CanvasTrackList
          dragPreview={trackDragPreview}
          tracks={tracks}
          enteredGroupId={enteredGroupId}
          // A track's lane only: the master's is drawn by its own row
          selectedLaneTrackIndex={typeof selectedLane?.trackIndex === 'number' ? selectedLane.trackIndex : null}
          selectedLaneId={selectedLane?.laneId ?? null}
          selectedTrackIndices={selectedTrackIndices}
          focusedTrackIndex={focusedTrackIndex}
          containerFocusedTrack={containerFocusedTrack}
          playheadRef={playheadRef}
          selectedLabelIds={selectedLabelIds}
          width={width}
          pixelsPerSecond={pixelsPerSecond}
          envelopeMode={envelopeMode}
          isFlatNavigation={isFlatNavigation}
          trackBase={trackBase}
          timeSelection={timeSelection}
          isTimeSelectionDragging={selection.selection.isDragging}
          clipStyle={clipStyle}
          recordingClipId={recordingClipId}
          showRmsInWaveform={showRmsInWaveform}
          showQuickFadeHandles={showQuickFadeHandles}
          snapTime={snapTime}
          snapEnabled={snapEnabled}
          alignFadeBoundary={alignFadeBoundary}
          onFadeSnapGuideline={onFadeSnapGuideline}
          fadeInHandClipId={fadeInHandClipId}
          onFadeDragChange={setFadeInHandClipId}
          onHandleHint={setHandleHint}
          onFadeContextMenu={onFadeContextMenu}
          onCrossfadeContextMenu={onCrossfadeContextMenu}
          draggingClipIds={draggingClipIds}
          raisedClipIds={raisedClipIds}
          marqueePreview={marqueePreview}
          hoveredMidiClipId={hoveredMidiClipId}
          onHoverMidiClip={onHoverMidiClip}
          onTrackFocusChange={onTrackFocusChange}
          onTrackContainerFocusChange={onTrackContainerFocusChange}
          onEnterTrackPanel={onEnterTrackPanel}
          onShiftTabFromTrack={onShiftTabFromTrack}
          onContainerEnter={onContainerEnter}
          onTabFromLastClip={onTabFromLastClip}
          envelopePointSizes={envelopePointSizes}
          spectrogramScale={spectrogramScale}
          hoveredEar={hoveredEar}
          hoveredBanner={hoveredBanner}
          setHoveredEar={setHoveredEar}
          setHoveredBanner={setHoveredBanner}
          selectionAnchor={selectionAnchor}
          setSelectionAnchor={setSelectionAnchor}
          wasJustDragging={selection.selection.wasJustDragging}
          wasJustTrimming={wasJustTrimming}
          wasMarqueeing={marquee.wasMarqueeing}
          wasJustStretching={wasJustStretching}
          onTrackNavigateVertical={onTrackNavigateVertical}
          onClipNavigateVertical={onClipNavigateVertical}
          onTrackReorder={onTrackReorder}
          onClipMenuClick={onClipMenuClick}
          didDragRef={didDragRef}
          justSelectedOnMouseDownRef={justSelectedOnMouseDownRef}
          clipTrimStateRef={clipTrimStateRef}
          clipStretchStateRef={clipStretchStateRef}
          startClipStretch={startClipStretch}
          beginCmdMove={beginCmdMove}
          buildTrackForDrop={buildTrackForDrop}
        />

        {fileDrop.preview && <FileDropGhosts ghosts={fileDrop.preview.ghosts} color={theme.accent.primary} />}

        {/* Right-drag marquee rectangle. Rendered above tracks but
            below any UI chrome. Skipped when null so the DOM stays
            clean for normal interactions. */}
        {marquee.marqueeRect && (
          <MarqueeRect marqueeRect={marquee.marqueeRect} focusColor={theme.border.focus} />
        )}

        {/* Spectral Selection Overlay */}
        <SpectralSelectionOverlay
          spectralSelection={spectralSelection}
          pixelsPerSecond={pixelsPerSecond}
          trackHeights={tracks.map((_t, i) => effectiveTrackHeight(tracks, i, DEFAULT_TRACK_HEIGHT))}
          trackGap={TRACK_GAP}
          initialGap={TOP_GAP}
          clipHeaderHeight={20}
          tracks={tracks}
          isDragging={selection.selection.isDragging}
          isCreating={selection.selection.isCreating}
        />
      </div>

    </div>
  );
}
