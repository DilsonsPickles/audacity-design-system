import React, { ReactElement, cloneElement, useState } from 'react';
import { formatPaletteShortcut } from '../CommandPalette/CommandPalette';
import { SidePanel } from '../SidePanel';
import { ResizablePanel, type ResizeSource } from '../ResizablePanel';
import { Button } from '../Button';
import { Icon } from '../Icon';
import { GhostButton } from '../GhostButton';
import { ContextMenu } from '../ContextMenu';
import { ContextMenuItem } from '../ContextMenuItem';
import { AddTrackFlyout, TrackType } from '../AddTrackFlyout';
import { GROUP_END_PAD, GROUP_COLLAPSE_MS, GROUP_COLLAPSE_EASING, AUTOMATION_LANE_SEAM } from '@audacity-ui/core';
import { useCollapseTransition } from '../hooks/useCollapseTransition';
import type { TrackControlPanelProps } from '../TrackControlPanel';
import { useTabOrder } from '../hooks/useTabOrder';
import { useTheme } from '../ThemeProvider';
import './TrackControlSidePanel.css';

/** What in a lane row is a control: a press or click on one is the
 *  control's, never the row's (select the track, reorder the lane) */
const LANE_CONTROLS = 'input, button, [role="slider"], [role="button"], [role="option"], [role="listbox"], [contenteditable="true"]';
/** A press on a lane row becomes a reorder drag after this much travel */
const LANE_DRAG_THRESHOLD_PX = 4;

/** The fields of core's GroupRowLayout the panel draws from. */
export interface TrackGroupRowLayout {
  depth: number;
  isHeader: boolean;
  collapsed: boolean;
  hidden: boolean;
  closing: number;
  opensBelow: boolean;
}

/** One card's lanes: a track's, or the pinned footer's */
export type TrackLanes = {
    height: number;
    /**
     * THE LANES' HEADING ROW (2026-12-16, a trial — "for organisation I'm
     * leaning towards C"): the first row of the lanes, drawn by this panel
     * — a chevron, "Automation" and the count ("2 lanes", or "1 of 2
     * lanes" while some are hidden one by one) — and the whole row folds
     * the lanes away and brings them back (`onToggle`); a + at its right
     * end adds a lane (`onAdd`; absent = none). It stays while the lanes
     * are folded (`rows` empty then): it is the way back. `height`
     * (above) includes it. Absent = no heading row.
     */
    heading?: { height: number; count: number; shown: number; collapsed: boolean; onToggle: () => void; onAdd?: () => void };
    rows: Array<{ id: string | number; height: number; content: React.ReactNode }>;
  };

/** The pinned footer's place in the lane callbacks, where a track's index goes */
export const FOOTER_LANES_INDEX = -1;

export interface TrackControlSidePanelProps {
  /** Track-folder items for the row's kebab menu (folders v1). The
   *  host supplies the model; this component only renders it. */
  groupMenu?: {
    /** Folders a track can be added to */
    groups: Array<{ folderId: number; name: string }>;
    /** Groups nest: which groups THIS row may be added to. A group row
     *  can't join itself or anything inside it, so the list depends on
     *  the row. Falls back to `groups` when absent. */
    joinableFor?: (trackIndex: number) => Array<{ folderId: number; name: string }>;
    /** The folder a track currently belongs to, if any */
    groupOf: (trackIndex: number) => number | undefined;
    /** True when the row is a folder header */
    isFolderRow: (trackIndex: number) => boolean;
    /** Wrap this one track in a brand-new group */
    onCreateGroup: (trackIndex: number) => void;
    /** Folder rows: copy the whole family below the original */
    onDuplicateGroup: (trackIndex: number) => void;
    /** Folder rows: delete the folder AND its tracks (destructive —
     *  Ungroup is the non-destructive alternative) */
    onDeleteGroupAndTracks: (trackIndex: number) => void;
    onAddToGroup: (trackIndex: number, folderId: number) => void;
    onRemoveFromGroup: (trackIndex: number) => void;
    onUngroup: (trackIndex: number) => void;
  };

  /** Live drag-reorder preview (track folders). The list renders in
   *  `order` (track indices in their PREVIEWED positions) with the
   *  dragged rows ghosted in place, so the column simply shows the
   *  result. The host computes it with the same move helper the
   *  commit uses, so the preview can't differ from the drop. */
  dragPreview?: {
    order: number[];
    ghostIndices: number[];
    indented: boolean;
    /** The landing is inside this COLLAPSED group: its header is marked */
    intoCollapsed?: number | null;
  } | null;

  /** Each row's place in its groups, by track index (core's
   *  `computeGroupLayout`; during a reorder drag, the PREVIEWED
   *  list's). The panel draws groups from this and nothing else, so
   *  it cannot disagree with the canvas about where a group ends. */
  groupLayout?: Array<TrackGroupRowLayout | undefined>;

  /**
   * TrackControlPanel components
   */
  children: ReactElement<TrackControlPanelProps> | ReactElement<TrackControlPanelProps>[];

  /**
   * Content pinned under the scrolling list, outside it — the master
   * row's header (2026-12-15). Not a track: it takes no track index.
   */
  footer?: React.ReactNode;

  /** Content for the Add new flyout's foot (the master row's checkbox) */
  addTrackFlyoutFooter?: React.ReactNode;

  /**
   * Whether the panel is resizable
   */
  resizable?: boolean;

  /**
   * Current width in px (controlled; e.g. a persisted value). Defaults
   * to 280 — the panel's fixed width when `resizable` is off.
   */
  width?: number;

  /**
   * Double-clicking the resize edge restores this width. Omit to disable.
   */
  defaultWidth?: number;

  /**
   * Minimum width when resizing (px)
   */
  minWidth?: number;

  /**
   * Maximum width when resizing (px)
   */
  maxWidth?: number;

  /**
   * Track heights in pixels - should match timeline track heights
   */
  trackHeights?: number[];

  /**
   * AUTOMATION LANES — THE EXTENDED TRACK HEADER (2026-12-15, "the
   * automation lane really ought to be PART of the track header. So it
   * becomes an EXTENDED track header"): per track, its visible lanes — a
   * row each, with the host's controls for it — and their total height.
   * `trackHeights` includes that height (core's row rule counts lanes in
   * the row). The track's header keeps the rest, with its own resize edge,
   * and the lanes are ROWS OF THE SAME CARD under it: this panel draws the
   * card (the seams, the cell under the meter strip, the track's colour
   * edge, tone and focus frame carried down); the host draws only what is
   * in each row.
   */
  trackLanes?: Array<TrackLanes | undefined>;
  /**
   * LANES UNDER THE PINNED FOOTER (2026-12-16, the master's): the footer
   * and these lanes are drawn as ONE card, as a track's header and its
   * lanes are — the same heading row and lane rows. Every lane callback
   * (`onLaneSelect`, `onLaneResize`, `onLaneMove`…) and `selectedLane`
   * name it by `FOOTER_LANES_INDEX` (-1) where a track's index goes; a
   * click on one of its rows selects the lane and no track. `colour` is
   * the card's colour edge, carried down the lanes. Absent = the footer as
   * it is.
   */
  footerLanes?: TrackLanes & { colour?: string };
  /**
   * THE MASTER PANEL (2026-12-16, "could it be in a panel?"): a header
   * drawn in the footer ABOVE its lanes and outside their viewport (the
   * panel's title bar), and the lanes' viewport — `footerBodyHeight` px
   * tall, clipped, with `footerBodyRef` on it so the host can scroll it in
   * step with its other half. No body height = the lanes at their own
   * height, unclipped.
   */
  footerHeader?: React.ReactNode;
  footerBodyHeight?: number;
  footerBodyRef?: React.Ref<HTMLDivElement>;
  /** The pinned block's own style (2026-12-17): the host's CSS variables,
   *  for a block drawn in its own tone — the master header's */
  footerStyle?: React.CSSProperties;

  /**
   * A LANE IS SELECTED BY A CLICK ON ITS ROW (2026-12-16, "fighting the urge
   * to click a lane to select it"): a PLAIN click on the row's bare space
   * (its grip, the cell under the meter strip — never one of its controls)
   * runs the track header's own click first (the track is selected, a time
   * selection dropped) and then reports the lane. Shift and Cmd / Ctrl
   * clicks stay the track's. `selectedLane` marks its row
   * (`data-lane-selected`, a tint over the card's tone). Absent = the
   * click selects the track alone, as before.
   */
  onLaneSelect?: (trackIndex: number, laneId: string | number) => void;
  selectedLane?: { trackIndex: number; laneId: string | number } | null;

  /**
   * EACH LANE RESIZES (2026-12-15, "Should I be able to resize each one?"):
   * a lane row's BOTTOM EDGE drags that lane's height — the height it had
   * at the press plus the pointer's travel, so past a limit and back is
   * where it began (the host clamps) — and a double-click on it resets the
   * lane. Absent = no edge. The header's own bottom edge still resizes the
   * TRACK.
   */
  onLaneResize?: (trackIndex: number, laneId: string | number, height: number) => void;
  onLaneResizeReset?: (trackIndex: number, laneId: string | number) => void;

  /**
   * LANES REORDER BY A DRAG (2026-12-15, "I should be able to reorder the
   * automation lanes"): a press on a lane row's BARE SPACE — its main
   * cell, the host's grip in it included; never one of its controls, its
   * resize edge, nor the cell under the meter strip — that travels 4px takes the row in
   * hand; the order then FOLLOWS THE POINTER LIVE — past a neighbour's
   * middle the lane lands on its far side — within its own track.
   * `onLaneMove(trackIndex, laneId, beforeLaneId)` asks for each step
   * (null = the end of the stack; the host applies it, and the rows come
   * back in the new order); Start / End bracket the drag, for one undo
   * step. The row in hand is ghosted as a dragged track is. Absent = no
   * drag. A track with one lane has nothing to reorder.
   */
  onLaneMove?: (trackIndex: number, laneId: string | number, beforeLaneId: string | number | null) => void;
  onLaneMoveStart?: () => void;
  onLaneMoveEnd?: () => void;

  /**
   * Index of the focused track (shows focus border)
   */
  focusedTrackIndex?: number | null;

  /**
   * Called continuously while the panel is dragged (live width)
   */
  onResize?: (width: number) => void;

  /**
   * Called once when the resize drag ends (committed width — persist here)
   */
  onResizeEnd?: (width: number) => void;

  /**
   * Called when a track is resized
   */
  /** A track's height changed — by the drag on its edge, the Cmd/Ctrl+
   *  wheel over it or the Cmd/Ctrl+Shift+wheel (`source`; a resize end
   *  reports 'drag') */
  onTrackResize?: (trackIndex: number, height: number, source: ResizeSource) => void;

  /**
   * Called when "Add new" button is clicked (deprecated - use onAddTrackType)
   */
  onAddTrack?: () => void;

  /**
   * Called when a track type is selected from the flyout
   */
  onAddTrackType?: (type: TrackType) => void;

  /**
   * Whether to show the MIDI option in the add track flyout
   */
  showMidiOption?: boolean;

  /**
   * Called when a track should be deleted
   */
  onDeleteTrack?: (trackIndex: number) => void;

  /**
   * Called when a track should be duplicated
   */
  onDuplicateTrack?: (trackIndex: number) => void;

  /**
   * Called when a track should move up
   */
  onMoveTrackUp?: (trackIndex: number) => void;

  /**
   * Called when a track should move down
   */
  onMoveTrackDown?: (trackIndex: number) => void;

  /**
   * Called when track view mode changes
   */
  onTrackViewChange?: (trackIndex: number, viewMode: 'waveform' | 'spectrogram' | 'split') => void;

  /**
   * Called when track colour changes
   */
  onTrackColorChange?: (trackIndex: number, color: 'cyan' | 'blue' | 'violet' | 'magenta' | 'red' | 'orange' | 'yellow' | 'green' | 'teal') => void;

  /**
   * Track view modes for each track
   */
  trackViewModes?: Array<'waveform' | 'spectrogram' | 'split' | undefined>;

  /**
   * Current colour for each track (from first clip)
   */
  trackColors?: Array<string | undefined>;

  /**
   * Additional CSS class
   */
  className?: string;

  /**
   * Ref for the scrollable track list container
   */
  scrollRef?: React.RefObject<HTMLDivElement>;

  /**
   * Called when the track list is scrolled
   */
  onScroll?: (e: React.UIEvent<HTMLDivElement>) => void;
  /**
   * Right-click on the panel itself — the list's BLANK area below or
   * between the rows (not a row: rows have their own menu), and the
   * HEADER strip ("Tracks" + Add new; the same day, "should the area
   * that contains the add new track button also be right clickable?" —
   * yes: it is the part of the panel a fit leaves, and the panel's own
   * noun). The host opens the all-tracks menu there (Add track ▸,
   * Collapse / Expand / Fit tracks to height, 2026-10-22, the design
   * brief's required placement).
   */
  onPanelContextMenu?: (x: number, y: number) => void;
  /**
   * THIS track's height, in the row's own menu (2026-10-22, the "Track
   * expand/collapse" design brief: "single-track height control belongs
   * in this menu"): collapse it to the floor, expand it back to its open
   * height, fit it to what the other rows leave of the view. Named for
   * ONE track, against the blank-area menu, which names ALL tracks.
   */
  onCollapseTrack?: (trackIndex: number) => void;
  /**
   * AUTOMATION LANES (2026-12-15): the track menu's *Add automation lane* —
   * one item that adds an EMPTY lane under the track, its parameter chosen
   * later in the lane's own header ("I want to add empty automation lanes").
   */
  automation?: {
    onAdd: (trackIndex: number) => void;
    /**
     * HIDE / SHOW A TRACK'S LANES (2026-12-15, "how can I collapse the
     * lanes to save height?"): per track, how many lanes it has, whether
     * they are folded away, and how many are hidden one by one (undefined
     * = a track with no lanes). The menu then offers *Hide automation
     * lanes* under Add automation lane, *Show automation lanes* while
     * folded, and *Show hidden automation lanes* for lanes hidden from
     * their own menus — the header's chevron as menu items, and the
     * keyboard's way to it.
     */
    lanes?: Array<{ count: number; collapsed: boolean; hidden?: number } | undefined>;
    onLanesShown?: (trackIndex: number, shown: boolean) => void;
  };

  onExpandTrack?: (trackIndex: number) => void;
  onFitTrackToHeight?: (trackIndex: number) => void;
  /** The OS whose glyphs the menu's shortcuts are written in (⌥⌘C /
   *  Ctrl+Alt+C), as the clip menu's are */
  os?: 'macos' | 'windows';
  /** Reset height (2026-10-29): back to the default, whatever it is —
   *  Track height ▸ Reset height, and a double-click on the row's
   *  resize edge */
  onResetTrackHeight?: (trackIndex: number) => void;

  /*
   * THE REAL BUILD'S TRACK MENU (2026-10-29, "can we make sure we have
   * all these items in the track context menu?" — trackcontextmenumodel.cpp:
   * Rename · Duplicate · Delete | Move track ▸ · Track visualization ▸ ·
   * Track color ▸ · Show vertical rulers · Meters & monitoring ▸ | Make
   * stereo track | Format ▸ · Rate ▸ · Resample track…). An item whose
   * handler the host does not pass is DIMMED (in the design, not built);
   * the stereo-only and label-only items, which the design's mono menu
   * does not show, appear only when the host passes them.
   */
  /** Move track ▸ Move track to top / to bottom */
  onMoveTrackToTop?: (trackIndex: number) => void;
  onMoveTrackToBottom?: (trackIndex: number) => void;
  /** Show vertical rulers — a project-wide toggle, checked while on */
  showVerticalRulers?: boolean;
  onToggleVerticalRulers?: () => void;
  /** Track visualization ▸ Half-wave — checked while on */
  halfWave?: boolean;
  onHalfWaveChange?: (on: boolean) => void;
  /** Meters & monitoring ▸ Show mic metering · Turn on input monitoring */
  micMetering?: boolean;
  onToggleMicMetering?: (trackIndex: number) => void;
  inputMonitoring?: boolean;
  onToggleInputMonitoring?: (trackIndex: number) => void;
  /** Make stereo track (a mono track with the mono track below it) */
  onMakeStereoTrack?: (trackIndex: number) => void;
  canMakeStereoTrack?: (trackIndex: number) => boolean;
  /** A STEREO track's own items, in place of Make stereo track */
  onSwapStereoChannels?: (trackIndex: number) => void;
  onSplitStereoToMono?: (trackIndex: number, mode: 'left-right' | 'center') => void;
  /** Format ▸ — the samples' format, "32-bit Float" when unset */
  trackSampleFormats?: Array<TrackSampleFormat | undefined>;
  onTrackSampleFormatChange?: (trackIndex: number, format: TrackSampleFormat) => void;
  /** Rate ▸ — the track's sample rate in Hz, `defaultSampleRate` when unset */
  trackSampleRates?: Array<number | undefined>;
  /** @default 44100 */
  defaultSampleRate?: number;
  onTrackSampleRateChange?: (trackIndex: number, rate: number) => void;
  /** Rate ▸ Other… */
  onCustomTrackSampleRate?: (trackIndex: number) => void;
  /** Resample track… */
  onResampleTrack?: (trackIndex: number) => void;
  /** A LABEL track's Export labels */
  onExportLabels?: (trackIndex: number) => void;

  /**
   * Buffer space below the last track (px)
   * @default 0
   */
  bufferSpace?: number;

  /**
   * Called when "Spectrogram settings" is clicked in the track menu
   */
  onSpectrogramSettings?: (trackIndex: number) => void;

  /**
   * Current label text size in points — with onLabelTextSizeChange, adds
   * a "Label text size" submenu to LABEL tracks' context menu. The
   * preference is global (all label tracks share it).
   */
  labelTextSizePt?: number;

  /**
   * A host's request to start a row's inline rename — F2 (2026-12-28).
   * Each new `n` starts the rename of the row at `index` once, through
   * the same row request the menu's Rename uses.
   */
  renameRequest?: { index: number; n: number } | null;

  /**
   * Called when a label text size is picked from the submenu
   */
  onLabelTextSizeChange?: (pt: number) => void;
}

/** A track's sample format (the real build's availableTrackFormats) */
export type TrackSampleFormat = 'int16' | 'int24' | 'float32';
export const TRACK_SAMPLE_FORMATS: ReadonlyArray<{ id: TrackSampleFormat; label: string }> = [
  { id: 'int16', label: '16-bit PCM' },
  { id: 'int24', label: '24-bit PCM' },
  { id: 'float32', label: '32-bit Float' },
];
/** The Rate ▸ list — Audacity's standard rates (AudioIOBase::StandardRates) */
export const TRACK_SAMPLE_RATES: readonly number[] = [
  8000, 11025, 16000, 22050, 32000, 44100, 48000, 88200, 96000, 176400, 192000, 352800, 384000,
];

export const TrackControlSidePanel: React.FC<TrackControlSidePanelProps> = ({
  footer,
  addTrackFlyoutFooter,
  children,
  dragPreview,
  groupLayout,
  groupMenu,
  resizable = false,
  width = 280,
  defaultWidth,
  minWidth = 280,
  maxWidth = 280,
  trackHeights = [],
  trackLanes,
  footerLanes,
  footerHeader,
  footerBodyHeight,
  footerBodyRef,
  footerStyle,
  onLaneSelect,
  selectedLane,
  onLaneResize,
  onLaneResizeReset,
  onLaneMove,
  onLaneMoveStart,
  onLaneMoveEnd,
  focusedTrackIndex = null,
  onResize,
  onResizeEnd,
  onTrackResize,
  onAddTrack,
  onAddTrackType,
  showMidiOption = false,
  onDeleteTrack,
  onDuplicateTrack,
  onMoveTrackUp,
  onMoveTrackDown,
  onTrackViewChange,
  onTrackColorChange,
  onSpectrogramSettings,
  labelTextSizePt,
  onLabelTextSizeChange,
  trackViewModes = [],
  trackColors = [],
  className = '',
  scrollRef,
  onScroll,
  onPanelContextMenu,
  onCollapseTrack,
  automation,
  onExpandTrack,
  onFitTrackToHeight,
  onResetTrackHeight,
  os = 'macos',
  onMoveTrackToTop,
  onMoveTrackToBottom,
  showVerticalRulers,
  onToggleVerticalRulers,
  halfWave,
  onHalfWaveChange,
  micMetering,
  onToggleMicMetering,
  inputMonitoring,
  onToggleInputMonitoring,
  onMakeStereoTrack,
  canMakeStereoTrack,
  onSwapStereoChannels,
  onSplitStereoToMono,
  trackSampleFormats = [],
  onTrackSampleFormatChange,
  trackSampleRates = [],
  defaultSampleRate = 44100,
  onTrackSampleRateChange,
  onCustomTrackSampleRate,
  onResampleTrack,
  onExportLabels,
  bufferSpace = 0,
  renameRequest: hostRenameRequest,
}) => {
  const { theme } = useTheme();
  const childArray = React.Children.toArray(children) as ReactElement<TrackControlPanelProps>[];
  // Collapse/expand tween (see useCollapseTransition). Rows that just hid
  // stay mounted and shrink; rows that just appeared grow from zero.
  const collapse = useCollapseTransition(
    trackHeights.map((h) => h === 0),
    childArray.map((c) => c.key),
  );
  const TWEEN = `${GROUP_COLLAPSE_MS}ms ${GROUP_COLLAPSE_EASING}`;
  const collapseStyle = (index: number): React.CSSProperties | null => {
    if (collapse.hiding.has(index)) {
      // Shrink to nothing. The negative margin swallows the flex gap
      // too, so the row's whole footprint reaches zero — otherwise the
      // gap would linger until the placeholder takes over and the
      // column would end the tween 2px taller than the canvas.
      return {
        height: 0,
        marginBottom: 'calc(-1 * var(--tcsp-list-gap, 2px))',
        overflow: 'hidden',
        boxShadow: 'none',
        transition: `height ${TWEEN}, margin-bottom ${TWEEN}`,
      };
    }
    if (collapse.revealing.has(index)) {
      return { overflow: 'hidden', animation: `tcsp-row-expand ${TWEEN}` };
    }
    return null;
  };
  const [menuState, setMenuState] = useState<{ isOpen: boolean; trackIndex: number; x: number; y: number }>({
    isOpen: false,
    trackIndex: -1,
    x: 0,
    y: 0,
  });
  // Rename from the menu: the row's own name editor, asked for by a
  // counter the row watches (TrackControlPanel.renameRequest)
  const [renameRequest, setRenameRequest] = useState<{ index: number; n: number }>({ index: -1, n: 0 });
  // The host's request (F2) goes through the same counter, so the two
  // ways in never hand a row the same value twice
  const lastHostRenameRef = React.useRef(hostRenameRequest?.n);
  React.useEffect(() => {
    if (!hostRenameRequest || hostRenameRequest.n === lastHostRenameRef.current) return;
    lastHostRenameRef.current = hostRenameRequest.n;
    setRenameRequest((r) => ({ index: hostRenameRequest.index, n: r.n + 1 }));
  }, [hostRenameRequest]);
  const [addTrackFlyoutOpen, setAddTrackFlyoutOpen] = useState(false);
  const [addTrackFlyoutPosition, setAddTrackFlyoutPosition] = useState({ x: 0, y: 0 });
  const [addTrackFlyoutAutoFocus, setAddTrackFlyoutAutoFocus] = useState(false);
  const addButtonRef = React.useRef<HTMLDivElement>(null);
  const addButtonElementRef = React.useRef<HTMLButtonElement>(null);
  // The per-panel Cmd/Ctrl+wheel resize (ResizablePanel wheelResize)
  // preventDefaults over the panels themselves, but wheel events landing
  // on the gaps/padding between and below panels would still scroll this
  // list mid-gesture. Suppress ALL zoom-modifier wheel scrolling over the
  // list (native non-passive listener — React's onWheel is passive).
  const listRef = React.useRef<HTMLDivElement | null>(null);
  const setListRef = (node: HTMLDivElement | null) => {
    listRef.current = node;
    if (scrollRef) {
      (scrollRef as React.MutableRefObject<HTMLDivElement | null>).current = node;
    }
  };
  // THE WHEEL'S TARGET IS LOCKED FOR THE GESTURE (user decision
  // 2026-10-08, "if I'm scrolling to make the track header smaller and
  // it causes my cursor to be over another track header, the original
  // track header should scroll — if the cursor doesn't move, don't
  // change the target"): the first Cmd/Ctrl+wheel locks onto the panel
  // under it, and every further wheel event goes to THAT panel until the
  // pointer actually moves (a mousemove — content shifting under a still
  // pointer fires none) or the wheel rests for WHEEL_LOCK_REST_MS. A
  // locked event aimed at another panel is stopped here, in the capture
  // phase above the panels, and re-dispatched on the locked one.
  const wheelLockRef = React.useRef<{ el: HTMLElement; at: number } | null>(null);
  React.useEffect(() => {
    const el = listRef.current;
    if (!el) return;
    const WHEEL_LOCK_REST_MS = 300;
    const panelOf = (target: EventTarget | null) =>
      (target instanceof Element ? target.closest<HTMLElement>('.track-control-side-panel__track') : null);
    const onWheelCapture = (e: WheelEvent) => {
      if (!e.metaKey && !e.ctrlKey) return;
      // Suppress the list's own scrolling (and Electron's page zoom) for
      // every zoom-modifier wheel, over the panels and the gaps alike —
      // but only the RESIZE chords lock and redirect: Cmd/Ctrl+Option
      // (this track) and Cmd/Ctrl+Shift (every track); a plain
      // Cmd/Ctrl+wheel resizes nothing here (2026-10-08)
      e.preventDefault();
      if (!e.altKey && !e.shiftKey) return;
      if ((e as WheelEvent & { __redirected?: boolean }).__redirected) return;
      const now = Date.now();
      const lock = wheelLockRef.current;
      const live = lock && lock.el.isConnected && now - lock.at <= WHEEL_LOCK_REST_MS ? lock : null;
      const under = panelOf(e.target);
      const target = live ? live.el : under;
      if (!target) return;
      wheelLockRef.current = { el: target, at: now };
      if (target === under || (under && target.contains(under))) return; // the panel under it handles it
      e.stopPropagation();
      const copy = new WheelEvent('wheel', {
        deltaX: e.deltaX, deltaY: e.deltaY, deltaZ: e.deltaZ, deltaMode: e.deltaMode,
        clientX: e.clientX, clientY: e.clientY,
        ctrlKey: e.ctrlKey, metaKey: e.metaKey, shiftKey: e.shiftKey, altKey: e.altKey,
        bubbles: true, cancelable: true,
      }) as WheelEvent & { __redirected?: boolean };
      copy.__redirected = true;
      target.dispatchEvent(copy);
    };
    // The pointer moving — for real — releases the lock
    const onMouseMove = () => { wheelLockRef.current = null; };
    el.addEventListener('wheel', onWheelCapture, { passive: false, capture: true });
    el.addEventListener('mousemove', onMouseMove);
    return () => {
      el.removeEventListener('wheel', onWheelCapture, { capture: true });
      el.removeEventListener('mousemove', onMouseMove);
    };
  }, []);
  // Captures the panel's menu button that opened the side-panel
  // context menu so focus can return there when the menu closes —
  // including after an item (e.g. Track color) is picked.
  const menuTriggerRef = React.useRef<HTMLElement | null>(null);
  // Remembered track index for the fallback path when the original
  // trigger no longer exists (e.g. user picked "Delete").
  const menuTrackIndexRef = React.useRef<number>(-1);

  const addButtonTabIndex = useTabOrder('add-track');

  const style = {
    '--tcsp-bg': theme.background.trackHeader.parent,
    '--tcsp-header-bg': theme.background.trackHeader.parent,
    '--tcsp-title-color': theme.foreground.text.primary,
    '--tcsp-secondary-color': theme.foreground.text.secondary,
    // The selected lane's tint, over the card's own tone
    '--tcsp-accent': theme.accent.primary,
    '--tcsp-list-bg': theme.background.trackHeader.parent,
    // The side panel sits on the recessed rail, not the default app
    // surface, so we source its outline from `onElevated` (which
    // moved alongside the darker rail) rather than `onSurface`
    // (which is calibrated for the light toolbar background).
    '--tcsp-border': theme.border.onElevated,
    '--tcsp-focus-outline': theme.border.focus,
    // The track header card's own tones, for the lane rows that extend it
    '--tcsp-card-idle': theme.background.trackHeader.idle,
    '--tcsp-card-hover': theme.background.trackHeader.hover,
    '--tcsp-card-active': theme.background.trackHeader.selected,
    // Feeds the scoped !important override in TrackControlSidePanel.css —
    // without these the CSS falls back to light-mode hexes in every theme.
    '--tcsp-add-btn-bg-idle': theme.background.trackHeader.addButton.idle,
    '--tcsp-add-btn-bg-hover': theme.background.trackHeader.addButton.hover,
    '--tcsp-add-btn-bg-active': theme.background.trackHeader.addButton.active,
  } as React.CSSProperties;

  const handleMenuClick = (trackIndex: number, event?: React.MouseEvent) => {
    menuTrackIndexRef.current = trackIndex;
    // If event is provided, use the button's position
    if (event) {
      const button = event.currentTarget as HTMLElement;
      menuTriggerRef.current = button;
      const rect = button.getBoundingClientRect();
      setMenuState({
        isOpen: true,
        trackIndex,
        x: rect.left, // Align to left of button
        y: rect.bottom + 1, // 1px below the button
      });
    } else {
      // Fallback: Get the track control panel element to position menu
      const trackElement = document.querySelector(`.track-control-side-panel__track:nth-child(${trackIndex + 1})`);
      if (trackElement) {
        // Best-effort: capture the menu button inside the panel so we
        // can still restore focus when the user opened the menu via
        // keyboard rather than a mouse click.
        menuTriggerRef.current = trackElement.querySelector<HTMLElement>(
          '[aria-label="Track menu"]',
        );
        const rect = trackElement.getBoundingClientRect();
        setMenuState({
          isOpen: true,
          trackIndex,
          x: rect.right + 4,
          y: rect.top + 40,
        });
      }
    }
  };

  // Restores focus to the panel button that opened the side-panel
  // context menu. If that button is gone (e.g. the user just deleted
  // the track), falls back to the next nearest panel's menu button,
  // and finally to the side-panel header's "Add new" button.
  //
  // handleMenuClose tends to fire twice in a row — once from the
  // action handler (e.g. swatch onClick) and once from the
  // ContextMenu's own close mechanism. Bailing here when the trigger
  // and fallback are both gone prevents the second call from
  // overriding the first restore with the "Add new" last-resort
  // fallback.
  /** Right-click anywhere on a row opens the same menu the kebab does,
   *  at the pointer. Editable fields keep the browser's own menu (a
   *  rename in progress wants cut/copy/paste), and a menu already open
   *  is left alone. Focus returns to the row's kebab on close, as it
   *  does for a kebab-opened menu. */
  const handleRowContextMenu = (trackIndex: number, event: React.MouseEvent) => {
    const target = event.target as HTMLElement | null;
    if (target?.closest('input, textarea, [contenteditable]:not([contenteditable="false"])')) return;
    event.preventDefault();
    event.stopPropagation();
    const row = event.currentTarget as HTMLElement;
    menuTriggerRef.current = row.querySelector<HTMLElement>('[aria-label="Track menu"]') ?? row;
    menuTrackIndexRef.current = trackIndex;
    setMenuState({ isOpen: true, trackIndex, x: event.clientX, y: event.clientY });
  };

  const restoreMenuTriggerFocus = () => {
    const trigger = menuTriggerRef.current;
    const fallbackIndex = menuTrackIndexRef.current;
    if (!trigger && fallbackIndex < 0) return;
    menuTriggerRef.current = null;
    menuTrackIndexRef.current = -1;
    setTimeout(() => {
      if (trigger && document.contains(trigger)) {
        trigger.focus();
        return;
      }
      const panels = document.querySelectorAll<HTMLElement>('.track-control-panel');
      if (panels.length > 0 && fallbackIndex >= 0) {
        const targetIdx = Math.max(0, Math.min(panels.length - 1, fallbackIndex));
        const candidate = panels[targetIdx].querySelector<HTMLElement>(
          '[aria-label="Track menu"]',
        );
        if (candidate) {
          candidate.focus();
          return;
        }
      }
      addButtonElementRef.current?.focus();
    }, 0);
  };

// A LANE'S RESIZE DRAG: self-cleaning document listeners (attached at the
  // press, removed at the release), the height measured from the press
  const laneResizedRef = React.useRef(false);
  const beginLaneResize = (e: React.MouseEvent<HTMLElement>, trackIndex: number, laneId: string | number, startHeight: number) => {
    if (e.button !== 0 || !onLaneResize) return;
    e.preventDefault();
    e.stopPropagation();
    const doc = e.currentTarget.ownerDocument;
    const startY = e.clientY;
    let moved = false;
    const wasCursor = doc.body.style.cursor;
    doc.body.style.cursor = 'ns-resize';
    const onMove = (ev: MouseEvent) => {
      moved = true;
      onLaneResize(trackIndex, laneId, Math.max(1, Math.round(startHeight + ev.clientY - startY)));
    };
    const onUp = () => {
      doc.removeEventListener('mousemove', onMove);
      doc.removeEventListener('mouseup', onUp);
      doc.body.style.cursor = wasCursor;
      if (!moved) return;
      // The browser's click after the release lands on the row
      laneResizedRef.current = true;
      window.setTimeout(() => { laneResizedRef.current = false; }, 0);
    };
    doc.addEventListener('mousemove', onMove);
    doc.addEventListener('mouseup', onUp);
  };

  // A LANE'S REORDER DRAG: self-cleaning document listeners; the rows are
  // read from the DOM on every move (they come back re-ordered after each
  // step, keyed by id, so the row in hand stays mounted)
  const [laneInHand, setLaneInHand] = React.useState<{ trackIndex: number; laneId: string | number } | null>(null);
  const trackLanesRef = React.useRef(trackLanes);
  React.useEffect(() => { trackLanesRef.current = trackLanes; }, [trackLanes]);
  const footerLanesRef = React.useRef(footerLanes);
  React.useEffect(() => { footerLanesRef.current = footerLanes; }, [footerLanes]);
  const beginLaneMove = (e: React.MouseEvent<HTMLElement>, trackIndex: number, laneId: string | number) => {
    if (e.button !== 0 || !onLaneMove) return;
    const row = e.currentTarget;
    const target = e.target as HTMLElement;
    if (!row.contains(target)) return;
    // Never from a control, the resize edge, or THE CELL UNDER THE METER
    // STRIP (2026-12-16, "I don't want to drag the lane using the empty
    // meter space… Drag should happen in empty space. OR in grip icon"):
    // that cell is the absence of the meter, not a handle
    if (target.closest(`${LANE_CONTROLS}, [data-track-lane-resize], [data-track-lane-strip]`)) return;
    const stack = row.parentElement;
    const rowsNow = () => (stack ? Array.from(stack.children).filter((c): c is HTMLElement => c instanceof HTMLElement && c.hasAttribute('data-track-lane-row')) : []);
    if (rowsNow().length < 2) return;
    const doc = row.ownerDocument;
    const startY = e.clientY;
    let dragging = false;
    const wasCursor = doc.body.style.cursor;
    const wasSelect = doc.body.style.userSelect;
    const onMove = (ev: MouseEvent) => {
      if (!dragging) {
        if (Math.abs(ev.clientY - startY) < LANE_DRAG_THRESHOLD_PX) return;
        dragging = true;
        doc.body.style.cursor = 'grabbing';
        doc.body.style.userSelect = 'none';
        setLaneInHand({ trackIndex, laneId });
        onLaneMoveStart?.();
      }
      const rows = rowsNow();
      const at = rows.findIndex((r) => r.getAttribute('data-track-lane-id') === String(laneId));
      if (at < 0) return;
      const others = rows.filter((_r, i) => i !== at);
      // Where it lands: after every other lane whose middle the pointer has passed
      let to = 0;
      for (const other of others) {
        const box = other.getBoundingClientRect();
        if ((box.top + box.bottom) / 2 < ev.clientY) to += 1;
      }
      if (to === at) return;
      const beforeKey = to >= others.length ? null : others[to].getAttribute('data-track-lane-id');
      const before = beforeKey === null
        ? null
        : (trackIndex === FOOTER_LANES_INDEX ? footerLanesRef.current : trackLanesRef.current?.[trackIndex])?.rows.find((r) => String(r.id) === beforeKey)?.id ?? beforeKey;
      onLaneMove(trackIndex, laneId, before);
    };
    const onUp = () => {
      doc.removeEventListener('mousemove', onMove);
      doc.removeEventListener('mouseup', onUp);
      if (!dragging) return;
      doc.body.style.cursor = wasCursor;
      doc.body.style.userSelect = wasSelect;
      setLaneInHand(null);
      onLaneMoveEnd?.();
      // The browser's click after the release lands on the row
      laneResizedRef.current = true;
      window.setTimeout(() => { laneResizedRef.current = false; }, 0);
    };
    doc.addEventListener('mousemove', onMove);
    doc.addEventListener('mouseup', onUp);
  };

  // THE LANES OF ONE CARD — the heading row, a row per lane, the colour
  // edge — for a track's row and for the pinned footer's (the master's,
  // 2026-12-16), which is `FOOTER_LANES_INDEX` to every lane callback
  const renderLanes = (
    index: number,
    lanes: TrackLanes,
    laneHeight: number,
    onLaneRowClick: (e: React.MouseEvent<HTMLElement>, laneId: string | number) => void,
    trackColour: string | undefined,
    trackActive: boolean,
  ) => (
    <div data-track-lane-headers="" className="track-control-side-panel__lanes" style={{ height: laneHeight }}>
      {lanes.heading && (() => {
        const heading = lanes.heading;
        const lanesWord = heading.count === 1 ? 'lane' : 'lanes';
        return (
          <div
            data-track-lanes-heading=""
            data-collapsed={heading.collapsed ? '' : undefined}
            className="track-control-side-panel__lane-row track-control-side-panel__lanes-heading"
            style={{ height: heading.height, paddingTop: AUTOMATION_LANE_SEAM }}
            // The whole row folds and unfolds — its + is its own
            onClick={(e) => {
              if ((e.target as HTMLElement).closest('[data-track-lanes-add]')) return;
              heading.onToggle();
            }}
          >
            <div
              data-track-lanes-heading-main=""
              className={`track-control-side-panel__lane-main track-control-side-panel__lanes-heading-main${lanes.rows.length === 0 ? ' track-control-side-panel__lane-main--last' : ''}`}
            >
              <button
                type="button"
                data-track-lanes-toggle=""
                className="track-control-side-panel__lanes-toggle"
                aria-expanded={!heading.collapsed}
                aria-label={heading.collapsed ? `Show ${heading.count} automation ${lanesWord}` : 'Hide automation lanes'}
                tabIndex={-1}
              >
                <svg className="track-control-side-panel__lanes-toggle-chevron" width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
                  <path d="M1 3 L5 7 L9 3" fill="none" stroke="currentColor" strokeWidth="1.5" />
                </svg>
                <span className="track-control-side-panel__lanes-toggle-name">Automation</span>
                <span className="track-control-side-panel__lanes-toggle-count">
                  {heading.shown < heading.count && !heading.collapsed ? `${heading.shown} of ${heading.count} ${lanesWord}` : `${heading.count} ${lanesWord}`}
                </span>
              </button>
              {heading.onAdd && (
                <span data-track-lanes-add="" className="track-control-side-panel__lanes-add">
                  <GhostButton icon="plus" size="small" ariaLabel="Add automation lane" tabIndex={-1} onClick={() => heading.onAdd?.()} />
                </span>
              )}
            </div>
            {/* Under the meter strip: empty, as every lane row's */}
            <div data-track-lane-strip="" className="track-control-side-panel__lane-strip" />
          </div>
        );
      })()}
      {lanes.rows.map((row, ri) => (
        <div
          key={row.id}
          data-track-lane-row=""
          data-track-lane-id={row.id}
          data-lane-dragging={laneInHand && laneInHand.trackIndex === index && laneInHand.laneId === row.id ? '' : undefined}
          data-lane-selected={selectedLane && selectedLane.trackIndex === index && selectedLane.laneId === row.id ? '' : undefined}
          className="track-control-side-panel__lane-row"
          style={{ height: row.height, paddingTop: AUTOMATION_LANE_SEAM }}
          onClick={(e) => onLaneRowClick(e, row.id)}
          onMouseDown={onLaneMove ? (e) => beginLaneMove(e, index, row.id) : undefined}
        >
          <div
            data-track-lane-main=""
            className={`track-control-side-panel__lane-main${ri === lanes.rows.length - 1 ? ' track-control-side-panel__lane-main--last' : ''}`}
          >
            {row.content}
          </div>
          {/* The cell under the meter strip stays EMPTY and is no
              handle (2026-12-16, "we're misappropriating that gap
              left by the absence of the track meter. I don't want
              to fill it" — a grip stood here for a day; the grip
              is the host's, left of its dropdown) */}
          <div data-track-lane-strip="" className="track-control-side-panel__lane-strip" />
          {onLaneResize && (
            <div
              data-track-lane-resize=""
              className="track-control-side-panel__lane-resize"
              onMouseDown={(e) => beginLaneResize(e, index, row.id, row.height)}
              onDoubleClick={(e) => { e.stopPropagation(); onLaneResizeReset?.(index, row.id); }}
              onClick={(e) => e.stopPropagation()}
            />
          )}
        </div>
      ))}
      {trackColour && (
        <div
          className="track-control-side-panel__lane-colour-edge"
          data-track-lane-colour-edge={trackActive ? 'bright' : 'muted'}
          style={{ ['--tcsp-lane-colour' as string]: trackColour }}
        />
      )}
    </div>
  );

  // A FOOTER LANE ROW'S CLICK: the footer is no track, so it selects the
  // lane and nothing else — never from one of the lane's controls
  const onFooterLaneRowClick = (e: React.MouseEvent<HTMLElement>, laneId: string | number) => {
    const target = e.target as HTMLElement;
    if (!e.currentTarget.contains(target)) return;
    if (laneResizedRef.current) return;
    if (target.closest(LANE_CONTROLS)) return;
    if (e.shiftKey || e.metaKey || e.ctrlKey || e.altKey) return;
    onLaneSelect?.(FOOTER_LANES_INDEX, laneId);
  };

    const handleMenuClose = () => {
    setMenuState({ isOpen: false, trackIndex: -1, x: 0, y: 0 });
    restoreMenuTriggerFocus();
  };


  // A track group is drawn as a BOX BEHIND its rows: a band across the
  // header, a strip down the gutter beside every member, a floor under
  // the last one. The rows sit on it untouched — grouping must never
  // resize a track (user decision 2026-09-23); membership is a
  // relationship, not a size change.
  //
  // Groups NEST (2026-09-28), so there is one box per LEVEL, each
  // starting one strip further right than the level around it:
  //
  //   x = inset                      level 1 (outermost)
  //   x = inset + STRIP              level 2
  //   x = inset + STRIP × (k − 1)    level k
  //   x = gutter                     the rows — every row, grouped or not
  //
  // The gutter is as wide as the DEEPEST nesting in the project needs,
  // for every row alike: rows all start on one line, whatever they are
  // in. Each row paints its own slice of every box it is inside, and
  // the slices meet because each reaches down to the next row.
  const STRIP = GROUP_END_PAD; // side strip = floor: a group is wrapped evenly
  const GROUP_LEFT_INSET = 8; // the band stops short of the panel edge
  const LIST_GAP = 2; // mirrors --tcsp-list-gap
  const levelsInUse = (groupLayout ?? []).reduce(
    (max, row) => (row ? Math.max(max, row.depth + (row.isHeader ? 1 : 0)) : max),
    0,
  );
  const listGutter = GROUP_LEFT_INSET + STRIP * Math.max(1, levelsInUse);
  const GROUP_OUTDENT = listGutter - GROUP_LEFT_INSET;
  // Level colours step from the group tone toward the card tone: each
  // level must separate from the one around it AND from the cards on
  // it. Deeper than three they hold — the strips still count the depth.
  const levelColor = (level: number): string => {
    const towardCard = level <= 1 ? 0 : level === 2 ? 35 : 60;
    return towardCard === 0
      ? theme.background.trackHeader.group
      : `color-mix(in srgb, ${theme.background.trackHeader.group}, ${theme.background.trackHeader.idle} ${towardCard}%)`;
  };
  const isGrouped = (index: number): boolean => {
    const row = groupLayout?.[index];
    return !!row && (row.depth > 0 || row.isHeader);
  };
  /** Layout for a grouped row's wrapper. It outdents to where the
   *  outermost box starts and pads the same back, so its CONTENT is
   *  exactly where an ungrouped row's is — and its own box covers the
   *  strips, which keeps them painted while a collapse tween clips it. */
  const groupWellStyle = (index: number): React.CSSProperties | null => {
    const row = groupLayout?.[index];
    if (!row || !isGrouped(index)) return null;
    return {
      boxSizing: 'border-box',
      position: 'relative',
      // Its own stacking context, so the boxes (z-index −1) sit above
      // the rail and below this row's content, and nowhere else.
      isolation: 'isolate',
      marginLeft: -GROUP_OUTDENT,
      paddingLeft: GROUP_OUTDENT,
      // Floors under the row: MARGIN, never padding — padding on a
      // border-box row would eat the last track's content height. The
      // canvas adds the identical space through core's rowGapAfter; if
      // the two ever disagree the columns drift by this much per group.
      ...(row.closing > 0 && !row.hidden ? { marginBottom: row.closing * GROUP_END_PAD } : null),
    };
  };
  /** The row's slice of every box it is inside, outermost first (so
   *  inner levels paint over outer ones). */
  const groupUnderlay = (index: number): React.ReactNode => {
    const row = groupLayout?.[index];
    if (!row || !isGrouped(index)) return null;
    const R = 4; // LEFT corners only: the right edge meets the canvas seam
    // A group that just collapsed keeps its open shape until its rows
    // have finished shrinking away beneath it.
    const stillClosing = row.isHeader && collapse.hiding.has(index + 1);
    const boxes: React.ReactNode[] = [];
    for (let level = 1; level <= row.depth; level++) {
      // The innermost `closing` of the groups around this row end here.
      const closes = !row.hidden && level > row.depth - row.closing;
      // Floors stack innermost first, so an outer level reaches past
      // every floor inside it. A level that carries on reaches the
      // next row: past the floors that end here, and the row gap.
      const reach = row.hidden
        ? 0
        : closes
          ? GROUP_END_PAD * (row.depth - level + 1)
          : GROUP_END_PAD * row.closing + LIST_GAP;
      boxes.push(
        <div
          key={level}
          data-group-level={level}
          style={{
            position: 'absolute',
            left: STRIP * (level - 1),
            right: 0,
            top: 0,
            bottom: -reach,
            background: levelColor(level),
            ...(closes ? { borderBottomLeftRadius: R } : null),
          }}
        />,
      );
    }
    if (row.isHeader) {
      const level = row.depth + 1;
      const open = !row.hidden && (row.opensBelow || stillClosing);
      boxes.push(
        <div
          key={level}
          data-group-level={level}
          data-group-header-box
          style={{
            position: 'absolute',
            left: STRIP * (level - 1),
            right: 0,
            top: 0,
            // Open, the band runs on into its first row. Closed, the
            // header is the whole shape: no floor — a collapsed group
            // takes no more room than its own row.
            bottom: open ? -LIST_GAP : 0,
            background: levelColor(level),
            borderTopLeftRadius: R,
            ...(open ? null : { borderBottomLeftRadius: R }),
            // Edges are INSET SHADOWS, never borders: a border is part
            // of the box, and would resize the row when it appears.
            boxShadow: dragPreview?.intoCollapsed === index
              ? `inset 0 0 0 2px ${theme.border.focus}`
              : `inset 0 1px 0 ${theme.border.default}`,
          }}
        />,
      );
    }
    return (
      <div
        aria-hidden
        data-group-underlay
        style={{ position: 'absolute', inset: 0, zIndex: -1, pointerEvents: 'none' }}
      >
        {boxes}
      </div>
    );
  };

  return (
    <SidePanel
      position="left"
      width={width}
      resizable={resizable}
      minWidth={minWidth}
      maxWidth={maxWidth}
      onResize={onResize}
      onResizeEnd={onResizeEnd}
      defaultWidth={defaultWidth}
      className={`track-control-side-panel ${className}`}
      style={style}
    >
      {/* Header — right-click here is the panel's menu too */}
      <div
        className="track-control-side-panel__header"
        onContextMenu={(e) => {
          if (!onPanelContextMenu) return;
          e.preventDefault();
          onPanelContextMenu(e.clientX, e.clientY);
        }}
      >
        <h2 className="track-control-side-panel__title">Tracks</h2>
        {/* role="group" marks this as an island tab stop so the global
            ArrowUp/Down track-focus handler doesn't steal arrow keys
            pressed while the Add-new button has focus. The class is
            what the global shortcut handler keys on to no-op every
            arrow key from within this group. */}
        <div
          ref={addButtonRef}
          role="group"
          aria-label="Add track"
          className="track-control-side-panel__add-group"
        >

          <Button
            ref={addButtonElementRef}
            variant="secondary"
            size="default"
            onClick={(e) => {
              // If using new onAddTrackType callback, show flyout
              if (onAddTrackType && addButtonRef.current) {
                const rect = addButtonRef.current.getBoundingClientRect();
                setAddTrackFlyoutPosition({
                  x: rect.left + rect.width / 2 - 96, // Center the flyout (192px / 2 = 96)
                  y: rect.bottom + 8, // 8px gap below button
                });

                // Check if this was triggered by keyboard (Enter/Space)
                // React synthetic events don't expose nativeEvent.detail, so we check if it's a MouseEvent
                const isKeyboard = e && (e as any).nativeEvent && (e as any).nativeEvent.detail === 0; // justified: nativeEvent.detail not on React.MouseEvent type — pending components sweep
                setAddTrackFlyoutAutoFocus(isKeyboard);
                setAddTrackFlyoutOpen(!addTrackFlyoutOpen);
              } else if (onAddTrack) {
                // Fallback to old callback for backward compatibility
                onAddTrack();
              }
            }}
            showIcon={true}
            icon={<Icon name="plus" size={16} />}
            tabIndex={addButtonTabIndex}
          >
            Add new
          </Button>
        </div>
      </div>

      {/* Track list */}
      <div
        className="track-control-side-panel__list"
        ref={setListRef}
        onScroll={onScroll}
        // A row's own right-click never reaches here (handleRowContextMenu
        // stops it), so anything that does is the blank area's
        onContextMenu={(e) => {
          if (!onPanelContextMenu) return;
          e.preventDefault();
          onPanelContextMenu(e.clientX, e.clientY);
        }}
        style={{
          paddingBottom: `${bufferSpace}px`,
          // Read by the list's own padding rule (TrackControlSidePanel.css)
          ['--tcsp-list-gutter' as string]: `${listGutter}px`,
        } as React.CSSProperties}
        tabIndex={-1}
      >
        {(dragPreview?.order ?? childArray.map((_c, i) => i)).map((index, displayPos) => {
          // During a drag the list renders in PREVIEWED order: the
          // dragged rows sit in their landing spot, ghosted. React
          // keys are stable, so moving a row reorders its DOM node
          // WITHOUT unmounting the panel — which matters because the
          // dragged panel owns the gesture's document listeners.
          const child = childArray[index];
          if (!child) return null;
          const ghosted = dragPreview?.ghostIndices.includes(index) ?? false;
          // Ghosted rows fade, and that is all: they keep their exact
          // footprint. The old 14px indent for a landing inside a
          // group made the dragged row narrower mid-flight — and the
          // group's strip and field already show where it would land.
          const ghostStyle = ghosted ? { opacity: 0.55 } : null;
          // Folders v1: a height of 0 = child of a collapsed folder —
          // keep the node in the DOM (panel ordinals must stay aligned
          // with track indices for focus/drag routing) but render
          // nothing. Folder rows are slim and NOT resizable.
          const rawHeight = trackHeights[index];
          if (rawHeight === 0 && !collapse.hiding.has(index)) {
            return <div key={child.key || index} style={{ display: 'none' }} data-hidden-track-row />;
          }
          if ((child.props as { trackType?: string }).trackType === 'folder') {
            const isFocusedFolder = focusedTrackIndex === index;
            return (
              <div
                key={child.key || index}
                className={`track-control-side-panel__track ${isFocusedFolder ? 'track-control-side-panel__track--focused' : ''}`}
                onContextMenu={(e) => handleRowContextMenu(index, e)}
                style={{ height: rawHeight || 28, flexShrink: 0, ...groupWellStyle(index), ...ghostStyle, ...collapseStyle(index) }}
              >
                {groupUnderlay(index)}
                {cloneElement(child, {
                  ...child.props,
                  isMenuOpen: menuState.isOpen && menuState.trackIndex === index,
                  onMenuClick: (event: React.MouseEvent<HTMLButtonElement>) => handleMenuClick(index, event),
                  trackHeight: rawHeight || 28,
                })}
              </div>
            );
          }
          // A row mid-tween has an effective height of 0; its NATURAL
          // height (what it grows to / shrinks from) is the panel's own.
          const rowHeight = rawHeight || child.props.trackHeight || 114;
          // The track's lanes take their room at the row's foot; the
          // header, its resize edge and everything it is told are the
          // track's own height
          const lanes = trackLanes?.[index];
          const laneHeight = lanes && lanes.height > 0 ? lanes.height : 0;
          const height = Math.max(0, rowHeight - laneHeight);
          const rowStyle = { ...groupWellStyle(index), ...ghostStyle, ...collapseStyle(index) };
          // Use child's isFocused prop if provided, otherwise calculate from focusedTrackIndex
          const isFocused = child.props.isFocused !== undefined
            ? child.props.isFocused
            : focusedTrackIndex === index;
          const isContainerFocused = (child.props as any).containerFocused || false; // justified: containerFocused is a non-standard extension on child props — pending components sweep
          const panel = (
            <ResizablePanel
              key={child.key || index}
              initialHeight={height}
              minHeight={44}
              className={`track-control-side-panel__track ${isFocused ? 'track-control-side-panel__track--focused' : ''}`}
              onContextMenu={(e) => handleRowContextMenu(index, e)}
              style={laneHeight > 0 ? undefined : rowStyle}
              underlay={laneHeight > 0 ? undefined : groupUnderlay(index)}
              isFirstPanel={displayPos === 0}
              wheelResize
              onHeightChange={(newHeight, source) => onTrackResize?.(index, newHeight, source)}
              onResizeEnd={(finalHeight, source) => onTrackResize?.(index, finalHeight, source)}
              onResetHeight={onResetTrackHeight && (() => onResetTrackHeight(index))}
            >
              {cloneElement(child, {
                ...child.props,
                // Only override isFocused if not already provided by parent
                ...(child.props.isFocused === undefined && { isFocused }),
                isMenuOpen: menuState.isOpen && menuState.trackIndex === index,
                ...(renameRequest.index === index && { renameRequest: renameRequest.n }),
                onMenuClick: (event: React.MouseEvent<HTMLButtonElement>) => handleMenuClick(index, event),
                trackHeight: height,
              })}
            </ResizablePanel>
          );
          if (laneHeight === 0) return panel;
          // THE EXTENDED TRACK HEADER: the header and its lanes are ONE
          // card. The header keeps its own height and resize edge; each
          // lane is a row under it — a 1px seam (the card's own, as between
          // its controls and its meter strip), a main cell and a cell under
          // the meter strip. The track's colour edge, its tone (idle /
          // hover / selected, by :has() on the header's own state class)
          // and its focus frame all run the card's full height.
          const trackColour = (child.props as { trackColor?: string }).trackColor;
          const trackActive = (child.props as { state?: string }).state === 'active';
          // A LANE ROW IS PART OF THE HEADER: a click on it is the header's
          // click (2026-12-15, "Clicking on a automation lane track header
          // ought to select the parent track header") — plain selects the
          // track, Shift is the range, Cmd / Ctrl the toggle, as
          // TrackControlPanel's own handleClick. Never from one of the
          // lane's controls, nor from a menu or list they opened (those are
          // portalled out of the row, and React still bubbles them here).
          const headerClicks = child.props as { onClick?: () => void; onRangeSelection?: () => void; onToggleSelection?: () => void };
          const onLaneRowClick = (e: React.MouseEvent<HTMLElement>, laneId: string | number) => {
            const target = e.target as HTMLElement;
            if (!e.currentTarget.contains(target)) return;
            // The click that ends a resize drag let go off its edge
            if (laneResizedRef.current) return;
            if (target.closest(LANE_CONTROLS)) return;
            if (e.shiftKey && !e.metaKey && !e.ctrlKey && !e.altKey) headerClicks.onRangeSelection?.();
            else if (e.metaKey || e.ctrlKey) headerClicks.onToggleSelection?.();
            else {
              // The track's click, then THE LANE (2026-12-16): the lane is
              // what was clicked, and its track is selected with it
              headerClicks.onClick?.();
              onLaneSelect?.(index, laneId);
            }
          };
          return (
            <div
              key={child.key || index}
              data-track-row-with-lanes={index}
              className={`track-control-side-panel__extended${isFocused ? ' track-control-side-panel__extended--focused' : ''}${isContainerFocused ? ' track-control-side-panel__extended--container-focused' : ''}`}
              style={{
                position: 'relative',
                height: rowHeight,
                flexShrink: 0,
                display: 'flex',
                flexDirection: 'column',
                ...rowStyle,
              }}
            >
              {groupUnderlay(index)}
              {panel}
              {renderLanes(index, lanes!, laneHeight, onLaneRowClick, trackColour, trackActive)}
            </div>
          );
        })}
      </div>

      {/* Context Menu */}
      <ContextMenu
        isOpen={menuState.isOpen}
        x={menuState.x}
        y={menuState.y}
        onClose={handleMenuClose}
      >
        {!(groupMenu?.isFolderRow(menuState.trackIndex)) && (
          <>
            <ContextMenuItem
              label="Rename"
              shortcut="F2"
              disabled={!childArray[menuState.trackIndex]?.props?.onRename}
              onClick={() => {
                const index = menuState.trackIndex;
                handleMenuClose();
                setRenameRequest((r) => ({ index, n: r.n + 1 }));
              }}
            />
            <ContextMenuItem
              label="Duplicate"
              onClick={() => {
                onDuplicateTrack?.(menuState.trackIndex);
                handleMenuClose();
              }}
            />
            <ContextMenuItem
              label="Delete"
              onClick={() => {
                onDeleteTrack?.(menuState.trackIndex);
                handleMenuClose();
              }}
            />
          </>
        )}
        {groupMenu && (() => {
          const idx = menuState.trackIndex;
          if (groupMenu.isFolderRow(idx)) {
            // A group's own CRUD: rename lives on the row (click the
            // name, same as a track); the rest are here. Ungroup keeps
            // the tracks, Delete takes them with it.
            return (
              <>
                <ContextMenuItem
                  label="Duplicate group"
                  onClick={() => {
                    groupMenu.onDuplicateGroup(idx);
                    handleMenuClose();
                  }}
                />
                {(groupMenu.joinableFor?.(idx) ?? []).map((g) => (
                  <ContextMenuItem
                    key={`add-to-${g.folderId}`}
                    label={`Add to ${g.name}`}
                    onClick={() => {
                      groupMenu.onAddToGroup(idx, g.folderId);
                      handleMenuClose();
                    }}
                  />
                ))}
                {groupMenu.groupOf(idx) !== undefined && (
                  <ContextMenuItem
                    label="Remove from group"
                    onClick={() => {
                      groupMenu.onRemoveFromGroup(idx);
                      handleMenuClose();
                    }}
                  />
                )}
                <ContextMenuItem
                  label="Ungroup"
                  onClick={() => {
                    groupMenu.onUngroup(idx);
                    handleMenuClose();
                  }}
                />
                <ContextMenuItem
                  label="Delete group and tracks"
                  onClick={() => {
                    groupMenu.onDeleteGroupAndTracks(idx);
                    handleMenuClose();
                  }}
                />
              </>
            );
          }
          const current = groupMenu.groupOf(idx);
          const joinable = (groupMenu.joinableFor?.(idx) ?? groupMenu.groups).filter((g) => g.folderId !== current);
          return (
            <>
              <ContextMenuItem
                label="Create group"
                onClick={() => {
                  groupMenu.onCreateGroup(idx);
                  handleMenuClose();
                }}
              />
              {joinable.map((g) => (
                <ContextMenuItem
                  key={`add-to-${g.folderId}`}
                  label={`Add to ${g.name}`}
                  onClick={() => {
                    groupMenu.onAddToGroup(idx, g.folderId);
                    handleMenuClose();
                  }}
                />
              ))}
              {current !== undefined && (
                <ContextMenuItem
                  label="Remove from group"
                  onClick={() => {
                    groupMenu.onRemoveFromGroup(idx);
                    handleMenuClose();
                  }}
                />
              )}
            </>
          );
        })()}
        <ContextMenuItem isDivider label="" />
        {/* THE REAL BUILD'S MIDDLE SECTION (2026-10-29): Move track ▸,
            Track visualization ▸, Track color ▸, Show vertical rulers,
            Meters & monitoring ▸ — with our Label text size and Track
            height ▸ beside the colour (the track's look kept together,
            2026-10-26). Then the audio-only foot: Make stereo track, and
            Format ▸ · Rate ▸ · Resample track…. MIDI tracks get the move
            and the height; LABEL tracks the colour and text size; group
            rows keep what they had. */}
        {(() => {
          const index = menuState.trackIndex;
          const lastIndex = childArray.length - 1;
          const trackChild = childArray[index];
          const trackType = trackChild?.props?.trackType;
          const isLabelTrack = trackType === 'label';
          const isMidiTrack = trackType === 'midi';
          const isStereoTrack = trackType === 'stereo';
          const isFolderRow = !!groupMenu?.isFolderRow(index);
          const isAudioTrack = !isLabelTrack && !isMidiTrack && !isFolderRow;
          /** Runs an index handler and closes the menu; dimmed without one */
          const act = (handler: ((i: number) => void) | undefined) => ({
            disabled: !handler,
            onClick: () => { handler?.(index); handleMenuClose(); },
            onClose: handleMenuClose,
          });
          // Each with the key that does the same to the track you are on
          // (2026-10-29; the single keys since 2026-12-01 — G is whichever
          // of Collapse and Expand would do anything)
          const heightItems = ([
            ['Collapse', onCollapseTrack, 'G'],
            ['Expand', onExpandTrack, 'G'],
            ['Fit to height', onFitTrackToHeight, 'H'],
            ['Reset height', onResetTrackHeight, 'N'],
          ] as const).flatMap(([label, handler, chord]) => (handler ? [[label, handler, chord] as const] : []));
          const format = trackSampleFormats[index] ?? 'float32';
          const formatLabel = TRACK_SAMPLE_FORMATS.find((f) => f.id === format)?.label ?? '32-bit Float';
          const rate = trackSampleRates[index] ?? defaultSampleRate;
          return (
            <>
              <ContextMenuItem label="Move track" onClose={handleMenuClose}>
                {/* ⌘↑ / ⌘↓ on a focused track (useTrackKeyboardHandlers' reorder); top and bottom have no chord */}
                <ContextMenuItem label="Move track up" shortcut={formatPaletteShortcut('Ctrl+↑', os)} {...act(onMoveTrackUp)} disabled={!onMoveTrackUp || index === 0} />
                <ContextMenuItem label="Move track down" shortcut={formatPaletteShortcut('Ctrl+↓', os)} {...act(onMoveTrackDown)} disabled={!onMoveTrackDown || index === lastIndex} />
                <div className="context-menu-separator" />
                <ContextMenuItem label="Move track to top" {...act(onMoveTrackToTop)} disabled={!onMoveTrackToTop || index === 0} />
                <ContextMenuItem label="Move track to bottom" {...act(onMoveTrackToBottom)} disabled={!onMoveTrackToBottom || index === lastIndex} />
              </ContextMenuItem>
              {!isLabelTrack && !isMidiTrack && (
              <ContextMenuItem
                label="Track visualization"
                hasSubmenu={true}
                onClose={handleMenuClose}
              >
                <ContextMenuItem
                  label="Waveform"
                  checked={trackViewModes[index] === 'waveform' || trackViewModes[index] === undefined}
                  onClick={() => {
                    onTrackViewChange?.(index, 'waveform');
                  }}
                />
                <ContextMenuItem
                  label="Spectrogram"
                  checked={trackViewModes[index] === 'spectrogram'}
                  onClick={() => {
                    onTrackViewChange?.(index, 'spectrogram');
                  }}
                />
                <ContextMenuItem
                  label="Split view"
                  checked={trackViewModes[index] === 'split'}
                  onClick={() => {
                    onTrackViewChange?.(index, 'split');
                  }}
                />
                {onHalfWaveChange && (
                  <ContextMenuItem
                    label="Half-wave"
                    checked={!!halfWave}
                    onClick={() => { onHalfWaveChange(!halfWave); handleMenuClose(); }}
                    onClose={handleMenuClose}
                  />
                )}
                {onSpectrogramSettings && (
                  <>
                    <div className="context-menu-separator" />
                    <ContextMenuItem
                      label="Spectrogram settings..."
                      onClick={() => {
                        onSpectrogramSettings(index);
                        handleMenuClose();
                      }}
                      onClose={handleMenuClose}
                    />
                  </>
                )}
              </ContextMenuItem>
              )}
              {/* Track color submenu */}
              {!isMidiTrack && (
              <ContextMenuItem label="Track color" onClose={handleMenuClose}>
                {(['cyan', 'blue', 'violet', 'magenta', 'red', 'orange', 'yellow', 'green', 'teal'] as const).map((color) => {
                  const isActive = trackColors[index] === color;
                  return (
                    <ContextMenuItem
                      key={color}
                      label={color.charAt(0).toUpperCase() + color.slice(1)}
                      checked={isActive}
                      icon={
                        <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                          <span style={{
                            display: 'inline-block',
                            width: 12,
                            height: 12,
                            borderRadius: '50%',
                            backgroundColor: `var(--clip-${color}-body)`,
                            border: '1px solid rgba(0,0,0,0.2)',
                            flexShrink: 0,
                          }} />
                        </span>
                      }
                      onClick={() => { onTrackColorChange?.(index, color); handleMenuClose(); }}
                      onClose={handleMenuClose}
                    />
                  );
                })}
              </ContextMenuItem>
              )}
              {isLabelTrack && labelTextSizePt !== undefined && onLabelTextSizeChange && (
                <ContextMenuItem label="Label text size" onClose={handleMenuClose}>
                  {/* Keep in sync with AppearancePage's LABEL_TEXT_SIZE_OPTIONS */}
                  {([9, 10, 12, 14, 18, 24, 36, 48] as const).map((pt) => (
                    <ContextMenuItem
                      key={pt}
                      label={`${pt} pt`}
                      checked={labelTextSizePt === pt}
                      onClick={() => {
                        onLabelTextSizeChange(pt);
                        handleMenuClose();
                      }}
                      onClose={handleMenuClose}
                    />
                  ))}
                </ContextMenuItem>
              )}
              {/* This track's height — a PARENT item, as Track color and
                  Track visualization are ("those need to go into a parent
                  menu item", 2026-10-22); one track, as the parent says */}
              {automation && isAudioTrack && (
                <ContextMenuItem
                  label="Add automation lane"
                  onClick={() => {
                    automation.onAdd(index);
                    handleMenuClose();
                  }}
                  onClose={handleMenuClose}
                />
              )}
              {(() => {
                const lanes = isAudioTrack ? automation?.lanes?.[index] : undefined;
                const set = automation?.onLanesShown;
                if (!lanes || !set) return null;
                const anyShown = !lanes.collapsed && lanes.count > (lanes.hidden ?? 0);
                return (
                  <>
                    {anyShown && (
                      <ContextMenuItem
                        label="Hide automation lanes"
                        onClick={() => { set(index, false); handleMenuClose(); }}
                        onClose={handleMenuClose}
                      />
                    )}
                    {!anyShown && (
                      <ContextMenuItem
                        label="Show automation lanes"
                        onClick={() => { set(index, true); handleMenuClose(); }}
                        onClose={handleMenuClose}
                      />
                    )}
                    {anyShown && (lanes.hidden ?? 0) > 0 && (
                      <ContextMenuItem
                        label="Show hidden automation lanes"
                        onClick={() => { set(index, true); handleMenuClose(); }}
                        onClose={handleMenuClose}
                      />
                    )}
                  </>
                );
              })()}
              {heightItems.length > 0 && (
                <div data-track-height-items="">
                  <ContextMenuItem label="Track height" onClose={handleMenuClose}>
                    {/* Reset sits apart, below a divider (2026-10-29):
                        the other three change a height, Reset undoes it */}
                    {heightItems.map(([label, handler, chord]) => (
                      <React.Fragment key={label}>
                        {label === 'Reset height' && heightItems.length > 1 && (
                          <div className="context-menu-separator" />
                        )}
                        <ContextMenuItem
                          label={label}
                          shortcut={chord && formatPaletteShortcut(chord, os)}
                          onClick={() => {
                            handler(index);
                            handleMenuClose();
                          }}
                          onClose={handleMenuClose}
                        />
                      </React.Fragment>
                    ))}
                  </ContextMenuItem>
                </div>
              )}
              {isAudioTrack && (
                <>
                  <ContextMenuItem
                    label="Show vertical rulers"
                    checked={!!showVerticalRulers}
                    disabled={!onToggleVerticalRulers}
                    onClick={() => { onToggleVerticalRulers?.(); handleMenuClose(); }}
                    onClose={handleMenuClose}
                  />
                  <ContextMenuItem label="Meters & monitoring" onClose={handleMenuClose}>
                    <ContextMenuItem label="Show mic metering" checked={!!micMetering} {...act(onToggleMicMetering)} />
                    <div className="context-menu-separator" />
                    <ContextMenuItem label="Turn on input monitoring" checked={!!inputMonitoring} {...act(onToggleInputMonitoring)} />
                  </ContextMenuItem>
                  <div className="context-menu-separator" />
                  {isStereoTrack ? (
                    <>
                      {onSwapStereoChannels && <ContextMenuItem label="Swap stereo channels" {...act(onSwapStereoChannels)} />}
                      {onSplitStereoToMono && (
                        <>
                          <ContextMenuItem label="Split stereo to L/R mono" {...act((i) => onSplitStereoToMono(i, 'left-right'))} />
                          <ContextMenuItem label="Split stereo to center mono" {...act((i) => onSplitStereoToMono(i, 'center'))} />
                        </>
                      )}
                    </>
                  ) : (
                    <ContextMenuItem
                      label="Make stereo track"
                      {...act(onMakeStereoTrack)}
                      disabled={!onMakeStereoTrack || (canMakeStereoTrack ? !canMakeStereoTrack(index) : false)}
                    />
                  )}
                  {(!isStereoTrack || onSwapStereoChannels || onSplitStereoToMono) && <div className="context-menu-separator" />}
                  <ContextMenuItem label={`Format: ${formatLabel}`} onClose={handleMenuClose}>
                    {TRACK_SAMPLE_FORMATS.map((f) => (
                      <ContextMenuItem
                        key={f.id}
                        label={f.label}
                        checked={f.id === format}
                        {...act(onTrackSampleFormatChange ? (i) => onTrackSampleFormatChange(i, f.id) : undefined)}
                      />
                    ))}
                  </ContextMenuItem>
                  <ContextMenuItem label={`Rate: ${rate} Hz`} onClose={handleMenuClose}>
                    {TRACK_SAMPLE_RATES.map((r) => (
                      <ContextMenuItem
                        key={r}
                        label={`${r} Hz`}
                        checked={r === rate}
                        {...act(onTrackSampleRateChange ? (i) => onTrackSampleRateChange(i, r) : undefined)}
                      />
                    ))}
                    <div className="context-menu-separator" />
                    <ContextMenuItem
                      label="Other…"
                      checked={!TRACK_SAMPLE_RATES.includes(rate)}
                      {...act(onCustomTrackSampleRate)}
                    />
                  </ContextMenuItem>
                  <ContextMenuItem label="Resample track…" {...act(onResampleTrack)} />
                </>
              )}
              {isLabelTrack && onExportLabels && (
                <>
                  <div className="context-menu-separator" />
                  <ContextMenuItem label="Export labels" {...act(onExportLabels)} />
                </>
              )}
            </>
          );
        })()}
      </ContextMenu>

      {(footer || footerHeader || footerLanes) && (
        <div className="track-control-side-panel__footer" style={footerStyle}>
          {footerHeader}
          {footerLanes ? (
            // The lanes' viewport: the host's height, clipped, scrolled by the host
            <div
              ref={footerBodyRef}
              data-footer-lanes-viewport=""
              style={footerBodyHeight === undefined ? undefined : { height: footerBodyHeight, overflow: 'hidden' }}
            >
              {/* The footer's header and its lanes: one card */}
              <div data-track-row-with-lanes="footer" className="track-control-side-panel__extended track-control-side-panel__extended--footer">
                {footer}
                {renderLanes(FOOTER_LANES_INDEX, footerLanes, footerLanes.height, onFooterLaneRowClick, footerLanes.colour, false)}
              </div>
            </div>
          ) : footer}
        </div>
      )}

      {/* Add Track Flyout */}
      <AddTrackFlyout
        isOpen={addTrackFlyoutOpen}
        x={addTrackFlyoutPosition.x}
        y={addTrackFlyoutPosition.y}
        showMidiOption={showMidiOption}
        autoFocus={addTrackFlyoutAutoFocus}
        triggerRef={addButtonElementRef}
        footer={addTrackFlyoutFooter}
        onSelectTrackType={(type: TrackType) => {
          onAddTrackType?.(type);
          // Don't close flyout - let user click outside or press Escape
        }}
        onClose={() => setAddTrackFlyoutOpen(false)}
      />
    </SidePanel>
  );
};

export default TrackControlSidePanel;
