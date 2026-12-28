import React, { useState, useRef, useEffect } from 'react';
import { isClipCollapsed, clipHandleRows } from '../utils/clipHandleRows';
import type { LocalFadeRegion } from '../utils/clipCrossfades';
import type { MidiNote } from '@audacity-ui/core';
import type { ClipColor } from '../types/clip';
import { ClipHeader } from '../ClipHeader/ClipHeader';
import { ClipBody, ClipBodyVariant, ClipBodyChannelMode } from '../ClipBody/ClipBody';
import type { SpectrogramScale } from '../ClipBody/ClipBody';
import { MidiClipBody } from '../MidiClipBody/MidiClipBody';
import type { EnvelopePointData } from '../utils/envelope';
import { useLeaveDelay } from '../hooks/useLeavingKeys';
import '../assets/fonts/musescore-icon.css';
import './Clip.css';

// ---- Handle icons ---------------------------------------------------------
// MusescoreIcon font glyphs. Codepoints come from design.

// Exported for TrackNew's buried-edge duplicates (a selected clip's
// edge hidden under a higher-z overlapping clip gets its handles
// re-rendered at track level, above the stack).
export const TrimLeftIcon = () => (
  <span className="musescore-icon" aria-hidden="true">{'\uF4B1'}</span>
);

export const TrimRightIcon = () => (
  <span className="musescore-icon" aria-hidden="true">{'\uF4B0'}</span>
);

export const StretchIcon = () => (
  <span className="musescore-icon" aria-hidden="true">{'\uF475'}</span>
);

const EMPTY_NUMBER_ARRAY: number[] = [];

export type ClipState = 'default' | 'headerHover';

// Minimum height before the header is hidden — the clip is COLLAPSED
// below it. Exported for TrackNew's edge trim zones, which (as the app's)
// take half of a collapsed clip and a third of one with its header.
/** The smallest a track (so a clip) gets — ResizablePanel's floor and
 *  Collapse all's height. NOT the collapse point: a clip collapses
 *  (header hidden until hovered) under CLIP_COLLAPSE_HEIGHT, 72, the
 *  real app's threshold — see utils/clipHandleRows.ts. */
export const MIN_CLIP_HEIGHT = 44;
const HEADER_HEIGHT = 20;

export interface ClipProps {
  /** Clip color from the 9-color palette */
  color?: ClipColor;
  /** Whether the clip is selected */
  selected?: boolean;
  /** Interaction state */
  state?: ClipState;
  /** Clip name to display in header */
  name?: string;
  /** Width in pixels */
  width?: number;
  /** Height in pixels */
  height?: number;
  /** Visualization type */
  variant?: ClipBodyVariant;
  /** Channel display mode */
  channelMode?: ClipBodyChannelMode;
  /** Waveform image URL (optional) */
  waveformSrc?: string;
  /** Waveform data array (normalized -1 to 1) - for mono */
  waveformData?: number[];
  /** RMS waveform data (normalized -1 to 1) - for mono */
  waveformDataRms?: number[];
  /** Left channel waveform data (for stereo) */
  waveformLeft?: number[];
  /** Right channel waveform data (for stereo) */
  waveformRight?: number[];
  /** Left channel RMS waveform data (for stereo) */
  waveformLeftRms?: number[];
  /** Right channel RMS waveform data (for stereo) */
  waveformRightRms?: number[];
  /** Split ratio for stereo channels (0-1, default 0.5 for 50/50) */
  channelSplitRatio?: number;
  /** Envelope points for automation curve */
  envelope?: EnvelopePointData[];
  /** Whether to show the envelope overlay */
  showEnvelope?: boolean;
  /** Clip duration in seconds (needed for envelope rendering) */
  clipDuration?: number;
  /** Trim start offset in seconds (for trimmed clips) */
  clipTrimStart?: number;
  /** Full duration of original audio before trimming */
  clipFullDuration?: number;
  /** Visual time-stretch factor (default 1). Forwarded to ClipBody so the
   *  waveform expands / compresses horizontally without changing trim. */
  clipStretchFactor?: number;
  /** Pitch shift in semitones (default 0 = none) — shown as the header's
   *  ♪ badge (2026-10-02, the Clip properties panel's Pitch field) */
  clipPitchSemitones?: number;
  /** Pixels per second (timeline zoom level) */
  pixelsPerSecond?: number;
  /** Points to hide during drag (eating behavior) */
  hiddenPointIndices?: number[];
  /** Fade regions in clip-local seconds — shades the waveform (ClipBody) */
  fadeRegions?: readonly LocalFadeRegion[];
  /** Indices of points being hovered (for hover visual feedback, can be multiple during segment drag) */
  hoveredPointIndices?: number[];
  /** Cursor position on envelope (for cursor follower dot) */
  cursorPosition?: { time: number; db: number } | null;
  /** Callback when clip header is clicked */
  onHeaderClick?: (shiftKey: boolean, metaKey: boolean) => void;
  /** Callback when the user commits a clip rename inline (header
   *  double-click → input → Enter / blur). */
  onRename?: (newName: string) => void;
  /** Start the header's inline rename (F2): each new value starts it once */
  renameRequest?: number;
  /** The header's rename ended (ClipHeader.onRenameEnd) */
  onRenameEnd?: (committed: string | null, how: 'enter' | 'escape' | 'blur') => void;
  /** Callback when clip menu button is clicked */
  onMenuClick?: (x: number, y: number) => void;
  /** Callback when dragging left or right edge to trim clip */
  onTrimEdge?: (params: { edge: 'left' | 'right'; clientX: number }) => void;
  /** Callback when dragging the time-stretch handle (the second handle that
   *  sits below the trim handle on either side of a selected clip). Wiring is
   *  optional — pass omit to render the handles but no-op the interaction. */
  onStretchEdge?: (params: { edge: 'left' | 'right'; clientX: number }) => void;
  /** Whether clip is within a time selection (for vibrant color rendering) */
  inTimeSelection?: boolean;
  /** Clip start time in seconds (for calculating time selection overlay position) */
  clipStartTime?: number;
  /** Time selection range (for calculating overlay position) */
  timeSelectionRange?: { startTime: number; endTime: number } | null;
  /** Envelope control point sizes (for MuseScore vs AU4 style) */
  envelopePointSizes?: {
    outerRadius: number;
    innerRadius: number;
    outerRadiusHover: number;
    innerRadiusHover: number;
    dualStrokeLine?: boolean;
    [key: string]: unknown;
  };
  /** Whether this clip is currently being recorded (shows menu, removes right border radius) */
  isRecording?: boolean;
  /** Hide the trim and stretch handles (a clip drag is in progress —
   *  no handle anywhere is grabbable while clips are moving). */
  handlesHidden?: boolean;
  /** Whether the trim and stretch handles are shown at all. The host
   *  decides — TrackNew shows them on the clip UNDER THE POINTER, not
   *  on selection (user decision 2026-10-01: six selected clips put
   *  forty icons on screen). Undefined = the old rule, `selected`. A
   *  handle in hand stays whatever this says. */
  handlesVisible?: boolean;
  /** Hide the trim and stretch handles of ONE edge — a crossfaded edge
   *  (user decision 2026-10-01): the crossfade's node owns it, and the
   *  track's edge zone still trims it. The other edge keeps its pair. */
  handlesHiddenAt?: { left?: boolean; right?: boolean };
  /** The pointer has entered (kind) or left (null) a trim or stretch
   *  handle — for the host's status-bar hint. */
  onHandleHover?: (kind: 'trim' | 'stretch' | null) => void;
  /** KEYBOARD (T / S on the focused clip, 2026-10-12): the handle to hold
   *  the focus on. Set, the handles are mounted whatever the pointer does
   *  and this one takes the focus; null = none. */
  keyboardHandle?: { kind: 'trim' | 'stretch'; edge: 'left' | 'right' } | null;
  /** A keyboard handle of ANOTHER family (a fade handle, F) is held on
   *  this clip: mount the four trim / stretch handles DIMMED and
   *  non-interactive where the pointer rule shows none, so the whole set
   *  is in view while the keyboard works one of it (2026-10-12). */
  ghostHandles?: boolean;
  /** Whether the header is UP. Unset, Clip decides for itself: always,
   *  or on hover when collapsed. TrackNew passes its own answer so the
   *  fade drawing it lays over the body moves with the header
   *  (2026-10-13). */
  headerShown?: boolean;
  /** A key on a handle holding keyboard focus — the host runs the gesture */
  onHandleKeyDown?: (kind: 'trim' | 'stretch', edge: 'left' | 'right', e: React.KeyboardEvent<HTMLButtonElement>) => void;
  /** A handle took the focus */
  onHandleFocus?: (kind: 'trim' | 'stretch', edge: 'left' | 'right') => void;
  /** A handle gave the focus up — to `to` (null when nowhere) */
  onHandleBlur?: (kind: 'trim' | 'stretch', edge: 'left' | 'right', to: Element | null) => void;
  /** Frequency scale for spectrogram rendering */
  spectrogramScale?: SpectrogramScale;
  /** MIDI notes for midi variant */
  midiNotes?: MidiNote[];
  /** Force header hover state (e.g. when hovering the corresponding clip strip in piano roll) */
  forceHeaderHover?: boolean;
  /** When set, briefly renders a shake bar on the given edge. Cleared
   *  by the caller after the animation duration; each transition
   *  from null → 'left' | 'right' restarts the animation. */
  shakeEdge?: 'left' | 'right' | null;
  /** Monotonically-increasing counter that bumps whenever the shake
   *  is retriggered — used as the shake element's React key so a
   *  fresh DOM node is created and the CSS animation restarts, even
   *  when the same edge is hit twice in quick succession. */
  shakeToken?: number;
}

/**
 * Clip - A visual representation of an audio clip
 *
 * This component displays a simplified clip with header and body areas,
 * using the Audacity 9-color clip palette. Composed of ClipHeader and ClipBody.
 *
 * When height ≤ 44px, enters "truncated" mode where header is hidden until hover.
 */
const ClipComponent: React.FC<ClipProps> = ({
  color = 'blue',
  selected = false,
  state = 'default',
  name = 'Clip',
  width = 224,
  height = 104,
  variant = 'waveform',
  channelMode = 'mono',
  waveformSrc,
  waveformData,
  waveformDataRms,
  waveformLeft,
  waveformRight,
  waveformLeftRms,
  waveformRightRms,
  channelSplitRatio = 0.5,
  envelope,
  showEnvelope = false,
  clipDuration,
  clipTrimStart = 0,
  clipFullDuration,
  clipStretchFactor = 1,
  clipPitchSemitones = 0,
  pixelsPerSecond = 100,
  hiddenPointIndices = EMPTY_NUMBER_ARRAY,
  fadeRegions,
  hoveredPointIndices = EMPTY_NUMBER_ARRAY,
  cursorPosition = null,
  onHeaderClick,
  onRename,
  renameRequest,
  onRenameEnd,
  onMenuClick,
  onTrimEdge,
  onStretchEdge,
  inTimeSelection = false,
  clipStartTime = 0,
  timeSelectionRange = null,
  envelopePointSizes,
  isRecording = false,
  handlesHidden = false,
  handlesVisible,
  handlesHiddenAt,
  keyboardHandle = null,
  ghostHandles = false,
  headerShown: headerShownProp,
  onHandleKeyDown,
  onHandleFocus,
  onHandleBlur,
  onHandleHover,
  spectrogramScale,
  midiNotes,
  forceHeaderHover = false,
  shakeEdge = null,
  shakeToken = 0,
}) => {
  const [isHovering, setIsHovering] = useState(false);
  const [isHeaderHovering, setIsHeaderHovering] = useState(false);
  const [trimEdge, setTrimEdge] = useState<'left' | 'right' | null>(null);
  const [stretchEdge, setStretchEdge] = useState<'left' | 'right' | null>(null);
  // The handles' tenure: shown while the host says so or one is in
  // hand, and kept a moment after that, fading (useLeaveDelay)
  // The POINTER's rule for the pair of pairs…
  const pointerHandles = !handlesHidden && ((handlesVisible ?? selected) || trimEdge !== null || stretchEdge !== null);
  // …or holding KEYBOARD focus (T / S), whatever the pointer does — or
  // a fade handle's (F, ghostHandles). Then, where the pointer rule
  // shows none, ALL FOUR are mounted but only THE PAIR IN HAND IS LIVE:
  // the other kind is DIMMED and takes no pointer (user decisions
  // 2026-10-12: "when the clip isn't selected perhaps we only show the
  // control the user pressed?", then "we can show both sides at the same
  // time", then "maybe we do show the other handles, but disabled
  // transparent" — the whole set in view says where T, S and F go,
  // without four live controls on an unselected clip). With a fade
  // handle held, both pairs are the dimmed ones.
  const handlesShown = pointerHandles || keyboardHandle !== null || ghostHandles;
  const { mounted: handlesMounted, leaving: handlesLeaving } = useLeaveDelay(handlesShown);
  // The dimmed state, per kind: never under the pointer rule, and never
  // for the kind in hand. Held across the leave tail — a dimmed handle
  // fades out from dim, not up to full first.
  const dimmedKindRef = useRef<'trim' | 'stretch' | 'both' | null>(null);
  if (pointerHandles) dimmedKindRef.current = null;
  else if (keyboardHandle) dimmedKindRef.current = keyboardHandle.kind === 'trim' ? 'stretch' : 'trim';
  else if (ghostHandles) dimmedKindRef.current = 'both';
  const dimmedAttr = (kind: 'trim' | 'stretch') =>
    (dimmedKindRef.current === 'both' || dimmedKindRef.current === kind) ? 'true' : undefined;
  const leavingAttr = handlesLeaving ? 'true' : undefined;
  // The handle buttons by kind and edge, for the keyboard focus
  const handleRefs = useRef(new Map<string, HTMLButtonElement | null>());
  const handleRef = (kind: 'trim' | 'stretch', edge: 'left' | 'right') => (el: HTMLButtonElement | null) => { handleRefs.current.set(`${kind}-${edge}`, el); };
  useEffect(() => {
    if (!keyboardHandle) return;
    const el = handleRefs.current.get(`${keyboardHandle.kind}-${keyboardHandle.edge}`);
    if (el && document.activeElement !== el) el.focus();
  }, [keyboardHandle, handlesMounted]);
  const handleKeyboardProps = (kind: 'trim' | 'stretch', edge: 'left' | 'right') => ({
    ref: handleRef(kind, edge),
    'data-handle-kind': kind,
    'data-handle-edge': edge,
    onKeyDown: (e: React.KeyboardEvent<HTMLButtonElement>) => onHandleKeyDown?.(kind, edge, e),
    onFocus: () => onHandleFocus?.(kind, edge),
    onBlur: (e: React.FocusEvent<HTMLButtonElement>) => onHandleBlur?.(kind, edge, e.relatedTarget instanceof Element ? e.relatedTarget : null),
  });
  const outerRef = React.useRef<HTMLDivElement>(null);

  // Restart the source-boundary shake animation on every trigger.
  // The CSS keyframes are wired via [data-shake-edge], but changing
  // an attribute doesn't restart a running animation. We disable the
  // animation inline, then re-enable on the next animation frame —
  // no synchronous reflow, so the keypress itself stays snappy.
  React.useEffect(() => {
    if (!shakeEdge || !outerRef.current) return;
    const el = outerRef.current;
    el.style.animation = 'none';
    const rafId = requestAnimationFrame(() => {
      el.style.animation = '';
    });
    return () => cancelAnimationFrame(rafId);
  }, [shakeEdge, shakeToken]);

  const isTruncated = isClipCollapsed(height);
  // The trim and stretch rows follow the clip's height by the real
  // app's rule (utils/clipHandleRows.ts); Clip.css reads these
  const handleRows = clipHandleRows(height);
  const showHeader = headerShownProp ?? (!isTruncated || isHovering);

  const className = [
    'clip-display',
    selected && 'clip-display--selected',
    isTruncated && 'clip-display--truncated',
    isTruncated && showHeader && 'clip-display--truncated-hover',
    isRecording && 'clip-display--recording',
  ]
    .filter(Boolean)
    .join(' ');

  // In truncated mode, body always takes full height
  // Header overlays on top when visible
  const bodyHeight = isTruncated ? height : height - HEADER_HEIGHT;

  // Trimming by the EDGE is the track's business (TrackNew draws the
  // hit zones, which straddle the edge and so cannot live inside the
  // clip). The clip itself neither handles an edge press nor turns the
  // cursor into a resize arrow near its edges — that cursor promised a
  // drag that was not there.

  // Handle global mouse move and up for trim.
  //
  // onTrimEdge / onStretchEdge get a fresh inline function every render
  // (TrackNew builds them per-clip), so listing them as effect deps
  // caused the listener to detach + re-attach on every mousemove during
  // a drag. That churn made it easy for a mouseup to slip through
  // between the removeEventListener and the following addEventListener,
  // leaving `trimEdge` set forever and every subsequent mousemove
  // re-triggering trim — the "sticky mouse" the user was hitting.
  // Stashing the callback in a ref lets the effect only re-run when the
  // drag actually starts or ends.
  const onTrimEdgeRef = React.useRef(onTrimEdge);
  React.useEffect(() => {
    onTrimEdgeRef.current = onTrimEdge;
  }, [onTrimEdge]);

  React.useEffect(() => {
    if (!trimEdge) return;

    const handleMouseMoveGlobal = (e: MouseEvent) => {
      onTrimEdgeRef.current?.({ edge: trimEdge, clientX: e.clientX });
    };

    const handleMouseUp = () => {
      setTrimEdge(null);
    };

    document.addEventListener('mousemove', handleMouseMoveGlobal);
    document.addEventListener('mouseup', handleMouseUp);

    return () => {
      document.removeEventListener('mousemove', handleMouseMoveGlobal);
      document.removeEventListener('mouseup', handleMouseUp);
    };
  }, [trimEdge]);

  // Visible handles (rendered when `selected`). Mouse-down on a handle starts
  // a drag — the same pattern as the invisible edge trim above. Stretch is
  // wired symmetrically; if `onStretchEdge` is absent the handles still
  // render but produce no edit, so the layout can be reviewed visually
  // before the audio side is hooked up.
  // A press NEVER FOCUSES a handle (2026-10-29, "it's showing the
  // stretch and trim icons but disabled, don't do that"): a focused
  // handle is the KEYBOARD's (T / S), which dims the clip's other
  // handles beside it — a mouse press, a right-click above all, must not
  // put the clip in that mode. Only the left button drags.
  const handleVisibleTrimMouseDown = (edge: 'left' | 'right') => (e: React.MouseEvent) => {
    e.preventDefault();
    if (!onTrimEdge || e.button !== 0) return;
    e.stopPropagation();
    setTrimEdge(edge);
  };
  const handleStretchMouseDown = (edge: 'left' | 'right') => (e: React.MouseEvent) => {
    e.preventDefault();
    if (e.button !== 0) return;
    e.stopPropagation();
    setStretchEdge(edge);
  };

  // Clip handles are mouse-only affordances; their trim/stretch
  // actions are reachable via dedicated keyboard shortcuts, so we
  // don't add a separate keyboard path through the buttons themselves.

  // Same rationale as onTrimEdgeRef above — onStretchEdge is inline
  // per render, so stash it in a ref to keep this effect from
  // re-registering listeners on every mousemove.
  const onStretchEdgeRef = React.useRef(onStretchEdge);
  React.useEffect(() => {
    onStretchEdgeRef.current = onStretchEdge;
  }, [onStretchEdge]);

  React.useEffect(() => {
    if (!stretchEdge) return;

    const onMove = (e: MouseEvent) => {
      onStretchEdgeRef.current?.({ edge: stretchEdge, clientX: e.clientX });
    };
    const onUp = () => setStretchEdge(null);

    document.addEventListener('mousemove', onMove);
    document.addEventListener('mouseup', onUp);
    return () => {
      document.removeEventListener('mousemove', onMove);
      document.removeEventListener('mouseup', onUp);
    };
  }, [stretchEdge]);

  return (
    <div
      ref={outerRef}
      className={className}
      style={{
        width: `${width}px`,
        height: `${height}px`,
        position: 'relative',
        '--clip-handle-top': `${handleRows.trimTop}px`,
        '--clip-handle-row': `${handleRows.rowHeight}px`,
      } as React.CSSProperties}
      data-color={color}
      data-state={state}
      data-selected={selected}
      data-shake-edge={shakeEdge || undefined}
      onMouseEnter={() => setIsHovering(true)}
      onMouseLeave={() => setIsHovering(false)}
    >
      <div className="clip-display__inner">
      {showHeader && (
        <div
          style={isTruncated ? { position: 'absolute', top: 0, left: 0, right: 0, zIndex: 10 } : undefined}
          onMouseEnter={() => setIsHeaderHovering(true)}
          onMouseLeave={() => setIsHeaderHovering(false)}
        >
          <ClipHeader
            color={color}
            selected={selected}
            inTimeSelection={inTimeSelection}
            state={isHeaderHovering || forceHeaderHover ? 'hover' : 'default'}
            name={name}
            onRename={onRename}
            renameRequest={renameRequest}
            onRenameEnd={onRenameEnd}
            width={width}
            showMenu={!isRecording}
            showStretch={clipStretchFactor !== 1}
            // The audio plays inversely proportional to the visible width —
            // 2× wider clip = 50% speed, half-width = 200% speed.
            stretchPercent={100 / clipStretchFactor}
            showPitch={clipPitchSemitones !== 0}
            pitchValue={`${clipPitchSemitones > 0 ? '+' : ''}${Number.isInteger(clipPitchSemitones) ? clipPitchSemitones : clipPitchSemitones.toFixed(2)}`}
            clipStartTime={clipStartTime}
            clipDuration={clipDuration}
            timeSelectionRange={timeSelectionRange}
            pixelsPerSecond={pixelsPerSecond}
            onClick={(e) => {
              // The clip header is the only surface that registers
              // selection clicks (plain, shift+range, cmd+toggle) —
              // body clicks with modifiers are intentionally no-ops
              // so the body stays a pure time-selection / pan surface.
              e.stopPropagation();
              onHeaderClick?.(e.shiftKey, e.metaKey || e.ctrlKey);
            }}
            onMenuClick={(e) => {
              e.stopPropagation();
              const rect = e.currentTarget.getBoundingClientRect();
              onMenuClick?.(rect.right, rect.bottom);
            }}
          />
        </div>
      )}
      {variant === 'midi' && midiNotes ? (
        <MidiClipBody
          notes={midiNotes}
          clipDuration={clipDuration || 1}
          trimStart={clipTrimStart}
          width={width}
          height={bodyHeight}
          color={color}
          selected={selected}
          inTimeSelection={inTimeSelection}
          clipStartTime={clipStartTime}
          timeSelectionRange={timeSelectionRange}
          pixelsPerSecond={pixelsPerSecond}
        />
      ) : (
        <ClipBody
          color={color}
          selected={selected}
          variant={variant === 'midi' ? 'waveform' : variant}
          channelMode={channelMode}
          width={width}
          height={bodyHeight}
          waveformSrc={waveformSrc}
          waveformData={waveformData}
          waveformDataRms={waveformDataRms}
          waveformLeft={waveformLeft}
          waveformRight={waveformRight}
          waveformLeftRms={waveformLeftRms}
          waveformRightRms={waveformRightRms}
          channelSplitRatio={channelSplitRatio}
          envelope={envelope}
          showEnvelope={showEnvelope}
          clipDuration={clipDuration}
          clipTrimStart={clipTrimStart}
          clipFullDuration={clipFullDuration}
          clipStretchFactor={clipStretchFactor}
          pixelsPerSecond={pixelsPerSecond}
          hiddenPointIndices={hiddenPointIndices}
          fadeRegions={fadeRegions}
          hoveredPointIndices={hoveredPointIndices}
          cursorPosition={cursorPosition}
          inTimeSelection={inTimeSelection}
          clipStartTime={clipStartTime}
          timeSelectionRange={timeSelectionRange}
          envelopePointSizes={envelopePointSizes}
          spectrogramScale={spectrogramScale}
        />
      )}

      </div>

      {/* Icon-button handles that sit just outside the clip's left/right
          edges when the clip is selected. Vertically anchored below the
          clip header — trim on top, stretch below. Each button shows its
          own inline-SVG glyph (brackets for trim, clock for stretch) and
          uses one of the PNG cursors from src/assets/cursors/ on hover so
          the cursor previews the action.
          Trim buttons render only when onTrimEdge is wired (matches the
          original contract); stretch buttons always render but no-op if
          onStretchEdge is absent. */}
      {handlesMounted && (
        <>
          {/* Mouse-only handles. tabIndex={-1} keeps them out of the
              main tab order; the equivalent actions are reachable via
              dedicated keyboard shortcuts. A crossfaded edge shows
              neither of its pair (handlesHiddenAt). On their way out
              they linger a moment with data-leaving, fading (Clip.css). */}
          {!handlesHiddenAt?.left && (
            <>
              {onTrimEdge && (
                <button
                  type="button"
                  tabIndex={-1}
                  className="clip-display__handle clip-display__handle--trim-left"
                  aria-label="Trim left edge"
                  {...handleKeyboardProps('trim', 'left')}
                  data-leaving={leavingAttr}
                  data-disabled={dimmedAttr('trim')}
                  aria-disabled={dimmedAttr('trim') ? true : undefined}
                  onMouseDown={handleVisibleTrimMouseDown('left')}
                  onMouseEnter={() => onHandleHover?.('trim')}
                  onMouseLeave={() => onHandleHover?.(null)}
                >
                  <TrimLeftIcon />
                </button>
              )}
              {(
              <button
                type="button"
                tabIndex={-1}
                className="clip-display__handle clip-display__handle--stretch-left"
                aria-label="Stretch left edge"
                {...handleKeyboardProps('stretch', 'left')}
                data-leaving={leavingAttr}
                data-disabled={dimmedAttr('stretch')}
                aria-disabled={dimmedAttr('stretch') ? true : undefined}
                onMouseDown={handleStretchMouseDown('left')}
                onMouseEnter={() => onHandleHover?.('stretch')}
                onMouseLeave={() => onHandleHover?.(null)}
              >
                <StretchIcon />
              </button>
              )}
            </>
          )}
          {!handlesHiddenAt?.right && (
            <>
              {onTrimEdge && (
                <button
                  type="button"
                  tabIndex={-1}
                  className="clip-display__handle clip-display__handle--trim-right"
                  aria-label="Trim right edge"
                  {...handleKeyboardProps('trim', 'right')}
                  data-leaving={leavingAttr}
                  data-disabled={dimmedAttr('trim')}
                  aria-disabled={dimmedAttr('trim') ? true : undefined}
                  onMouseDown={handleVisibleTrimMouseDown('right')}
                  onMouseEnter={() => onHandleHover?.('trim')}
                  onMouseLeave={() => onHandleHover?.(null)}
                >
                  <TrimRightIcon />
                </button>
              )}
              {(
              <button
                type="button"
                tabIndex={-1}
                className="clip-display__handle clip-display__handle--stretch-right"
                aria-label="Stretch right edge"
                {...handleKeyboardProps('stretch', 'right')}
                data-leaving={leavingAttr}
                data-disabled={dimmedAttr('stretch')}
                aria-disabled={dimmedAttr('stretch') ? true : undefined}
                onMouseDown={handleStretchMouseDown('right')}
                onMouseEnter={() => onHandleHover?.('stretch')}
                onMouseLeave={() => onHandleHover?.(null)}
              >
                <StretchIcon />
              </button>
              )}
            </>
          )}
        </>
      )}
    </div>
  );
};

export const Clip = React.memo(ClipComponent);

export default Clip;
