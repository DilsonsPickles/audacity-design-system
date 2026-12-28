import { getInputMode } from '../utils/inputMode';
import React, { useState } from 'react';
import { groupLabelIndent } from '@audacity-ui/core';
import { useTheme } from '../ThemeProvider';
import { useValueContextMenu } from '../hooks/useValueContextMenu';
import { ManualValueDialog } from '../ManualValueDialog/ManualValueDialog';
import { useAccessibilityProfile } from '../contexts/AccessibilityProfileContext';
import { Button } from '../Button';
import { GhostButton } from '../GhostButton';
import { Icon, type IconName } from '../Icon';
import { PanKnob } from '../PanKnob';
import { Slider } from '../Slider';
import { ToggleButton } from '../ToggleButton';
import { Dropdown } from '../Dropdown';
import { TrackMeter } from '../TrackMeter';
import './TrackControlPanel.css';

export interface TrackControlPanelProps {
  trackName: string;
  trackType?: 'mono' | 'stereo' | 'label' | 'midi' | 'folder';
  volume?: number; // 0-100
  pan?: number; // -100 to 100
  isMuted?: boolean;
  isSolo?: boolean;
  isFocused?: boolean;
  isMenuOpen?: boolean;
  onVolumeChange?: (volume: number) => void;
  onPanChange?: (pan: number) => void;
  /** Called when the user clicks the M button. Receives the mouse
   *  event so the host can distinguish plain click (toggle this
   *  track) from cmd/ctrl+click (exclusive mute — set this track,
   *  clear all others). */
  onMuteToggle?: (event: React.MouseEvent<HTMLButtonElement>) => void;
  /** Called when the user clicks the S button. Receives the mouse
   *  event so the host can distinguish plain click (toggle this
   *  track's solo) from cmd/ctrl+click (exclusive solo — set this
   *  track, clear all others). */
  onSoloToggle?: (event: React.MouseEvent<HTMLButtonElement>) => void;
  onEffectsClick?: () => void;
  /** THE MASTER ROW'S OPTIONS (2026-12-15) — false leaves out the S button
      (the master is the sum: nothing to solo it against). Default true */
  showSolo?: boolean;
  /** false leaves out the pan knob. Default true */
  showPan?: boolean;
  /** An "fx" button beside M in the header row, at every height, in place
      of the Effects row. Default false */
  headerEffects?: boolean;
  onAddLabelClick?: () => void;
  /** Called when the user commits a new track name. Enter / F2 /
   * double-click on the name text starts the inline edit; Enter
   * commits, Escape cancels. */
  onRename?: (newName: string) => void;
  /** A host's request to start the inline rename — the track menu's
   *  Rename (2026-10-29). Each new value starts it once. */
  renameRequest?: number;
  /** The rename ended: `committed` is the trimmed name (null on Escape or
   *  an empty field), `how` the way it ended. Called after `onRename`, and
   *  for an unchanged name too, so a host renaming SEVERAL tracks from
   *  this one's field (F2, 2026-12-28) can apply the name to the rest. */
  onRenameEnd?: (committed: string | null, how: 'enter' | 'escape' | 'blur') => void;
  /** Available MIDI instruments (shown for MIDI tracks) */
  instruments?: Array<{ id: string; label: string }>;
  /** Currently selected instrument id */
  instrument?: string;
  /** Called when user changes the instrument */
  onInstrumentChange?: (id: string) => void;
  /** Explicit user-picked icon that overrides the trackType default.
   *  When omitted, the icon is derived from `trackType`. */
  icon?: IconName;
  /** Called with the user's new pick when they choose an icon from
   *  the header icon-button flyout. When omitted, the icon button
   *  stays inert (no flyout is offered). */
  onIconChange?: (icon: IconName) => void;
  onMenuClick?: (event: React.MouseEvent<HTMLButtonElement>) => void;
  /** Folder rows: collapsed state + chevron toggle (folders v1) */
  isCollapsed?: boolean;
  onToggleCollapse?: () => void;
  /**
   * THE AUTOMATION LANES CHEVRON (2026-12-15, "how can I collapse the lanes
   * to save height?"): a track with automation lanes leads its header row
   * with a chevron — a group row's own — that folds every lane away and
   * brings them back. `count` is the track's lanes, `collapsed` whether
   * none is showing. Absent = no lanes, no chevron. Not a tab stop: the
   * track menu's Hide / Show automation lanes is the keyboard's way.
   */
  automationLanes?: { count: number; collapsed: boolean; onToggle: () => void };
  /** How many groups contain this row. On a GROUP row it indents the
   *  label (chevron, icon, name) so group names read as a tree; the
   *  row's M/S and kebab stay in their column. Track rows ignore it —
   *  grouping never resizes or moves a track. The strips that count
   *  the levels are painted by the row wrapper (TrackControlSidePanel). */
  indentLevel?: number;
  /** Where this row sits in its track group, if any. Drives the
   *  group's shared background: the family reads as ONE recessed
   *  block (rounded at its ends) rather than rows wearing a rail. */
  groupPosition?: 'header' | 'member' | 'last-member';
  /** The panel's TRACK-ARRAY index, stamped as
   *  `data-track-panel-index`. Focus routing and drag-reorder resolve
   *  panels through this attribute, never through DOM ordinals —
   *  folder rows and collapsed children make the two diverge. */
  trackIndex?: number;
  onClick?: () => void;
  /** A double-click on the header's own surface — not the name (which
   *  renames) nor a control: the host selects all audio in the track
   *  (2026-10-14, Audacity 3's double-click in the Track Control Panel) */
  onDoubleClick?: () => void;
  /** A triple-click on the header's own surface: the host selects every
   *  track (2026-10-14, "triple click on TH should select all track headers") */
  onTripleClick?: () => void;
  onToggleSelection?: () => void; // Cmd/Ctrl+Click to toggle
  onRangeSelection?: () => void; // Shift+Click for range selection
  className?: string;
  state?: 'idle' | 'hover' | 'active';
  /** The track's colour (any CSS colour) — drawn as a strip on the header's
   *  left edge, muted while the track is not selected and bright while it is
   *  (2026-11-19); absent = no strip */
  trackColor?: string;
  height?: 'default' | 'truncated' | 'collapsed';
  trackHeight?: number; // Actual pixel height for fine-grained responsive behavior
  tabIndex?: number;
  onFocusChange?: (hasFocus: boolean) => void;
  /** The panel ITSELF took keyboard focus (Tab onto the header), or
   *  gave it up — the host mirrors it to both columns' bars (2026-10-12) */
  onContainerFocusChange?: (hasFocus: boolean) => void;
  onNavigateVertical?: (direction: 'up' | 'down', shiftKey?: boolean) => void;
  /** Cmd/Ctrl+ArrowUp/Down on the focused header — reorders this
   *  track's row in the track list rather than moving focus. Wired
   *  by the host (EditorLayout) to dispatch MOVE_TRACK. */
  onReorderVertical?: (direction: 'up' | 'down') => void;
  /** Fires on drag-and-drop of the header. `clientY` is the pointer
   *  Y at drop; the host uses that to locate the target row and
   *  dispatch MOVE_TRACK. Only fires when the drag crosses the
   *  threshold — plain clicks stay clicks. */
  /** `startX` is where the press began: sideways travel from there
   *  picks the level when a slot could belong to several groups. */
  onDragReorderDrop?: (clientY: number, clientX: number, startX: number) => void;
  /** Fired continuously while a reorder drag is active, so the host
   *  can preview where the row would land (and whether it would join
   *  or leave a folder). Cleared via onDragReorderEnd. */
  onDragReorderMove?: (clientY: number, clientX: number, startX: number) => void;
  /** Fired when the drag ends (drop or abort) — clear the preview. */
  onDragReorderEnd?: () => void;
  onTabOut?: () => void;
  /** Callback when Shift+Tab is pressed to return focus to the track container */
  onShiftTabOut?: () => void;
  /** Whether the track container (in the canvas) currently has keyboard focus */
  containerFocused?: boolean;
  // Meter props (for mono tracks, use meterLevel; for stereo, use meterLevelLeft/meterLevelRight)
  meterLevel?: number; // 0-100 - current meter level (mono)
  meterLevelLeft?: number; // 0-100 - left channel meter level (stereo)
  meterLevelRight?: number; // 0-100 - right channel meter level (stereo)
  meterClipped?: boolean; // Whether meter is clipping (mono)
  meterClippedLeft?: boolean; // Whether left channel is clipping (stereo)
  meterClippedRight?: boolean; // Whether right channel is clipping (stereo)
  meterStyle?: 'default' | 'rms'; // Meter display style
  meterRecentPeak?: number; // 0-100 - recent peak level (mono)
  meterRecentPeakLeft?: number; // 0-100 - left channel recent peak (stereo)
  meterRecentPeakRight?: number; // 0-100 - right channel recent peak (stereo)
  meterMaxPeak?: number; // 0-100 - max peak level (mono)
  meterMaxPeakLeft?: number; // 0-100 - left channel max peak (stereo)
  meterMaxPeakRight?: number; // 0-100 - right channel max peak (stereo)
}

export const TrackControlPanel: React.FC<TrackControlPanelProps> = ({
  trackName,
  trackType = 'mono',
  volume = 75,
  pan = 0,
  isMuted = false,
  isSolo = false,
  isFocused = false,
  isMenuOpen = false,
  onVolumeChange,
  onPanChange,
  onMuteToggle,
  onSoloToggle,
  onEffectsClick,
  showSolo = true,
  showPan = true,
  headerEffects = false,
  onAddLabelClick,
  onRename,
  renameRequest,
  onRenameEnd,
  instruments,
  instrument,
  onInstrumentChange,
  icon,
  onIconChange,
  onMenuClick,
  isCollapsed,
  onToggleCollapse,
  automationLanes,
  indentLevel = 0,
  groupPosition,
  trackIndex,
  onClick,
  onDoubleClick,
  onTripleClick,
  onToggleSelection,
  onRangeSelection,
  className = '',
  state = 'idle',
  trackColor,
  height = 'default',
  trackHeight,
  tabIndex,
  onFocusChange,
  onContainerFocusChange,
  onNavigateVertical,
  onReorderVertical,
  onDragReorderDrop,
  onDragReorderMove,
  onDragReorderEnd,
  onTabOut,
  onShiftTabOut,
  containerFocused = false,
  meterLevel = 0,
  meterLevelLeft,
  meterLevelRight,
  meterClipped = false,
  meterClippedLeft,
  meterClippedRight,
  meterStyle = 'default',
  meterRecentPeak,
  meterRecentPeakLeft,
  meterRecentPeakRight,
  meterMaxPeak,
  meterMaxPeakLeft,
  meterMaxPeakRight,
}) => {
  const [isHovered, setIsHovered] = useState(false);
  const focusFromMouseRef = React.useRef(false);

  // Flat-navigation mode: every control inside the panel gets its
  // own Tab stop and the panel-internal arrow nav + Pan/Volume slot
  // model are disabled, so a sequential keyboard user can reach
  // each interactive element directly.
  const { activeProfile } = useAccessibilityProfile();
  const isFlatNavigation = activeProfile.config.tabNavigation === 'sequential';
  const childTabIndex = isFlatNavigation ? 0 : -1;

  // Inline rename. Enter / double-click on the name text (or the host's
  // F2, through renameRequest) drops
  // an input in its place; Enter or blur commits, Escape cancels.
  const [isRenaming, setIsRenaming] = useState(false);
  const [renameDraft, setRenameDraft] = useState(trackName);
  const renameInputRef = React.useRef<HTMLInputElement>(null);
  const nameSpanRef = React.useRef<HTMLSpanElement>(null);
  // Set true when commit/cancel finishes, watched by an effect that
  // focuses the freshly-remounted name span. We can't focus the
  // pre-edit span DOM node directly — switching out of rename mode
  // unmounts that node, so React mounts a new one with a new ref,
  // and we have to wait for the post-render commit to focus it.
  const focusReturnRef = React.useRef(false);

  React.useEffect(() => {
    if (isRenaming) {
      // Focus + select on the next paint so React mounts the input
      // before the focus call.
      const t = window.setTimeout(() => {
        renameInputRef.current?.focus();
        renameInputRef.current?.select();
      }, 0);
      return () => window.clearTimeout(t);
    }
    if (focusReturnRef.current) {
      focusReturnRef.current = false;
      nameSpanRef.current?.focus();
    }
  }, [isRenaming]);

  React.useEffect(() => {
    if (!isRenaming) setRenameDraft(trackName);
  }, [trackName, isRenaming]);

  // One end per edit: Enter unmounts the field, and a focused field's
  // removal can also fire its blur
  const renamingRef = React.useRef(false);
  const startRename = () => {
    if (!onRename) return;
    setRenameDraft(trackName);
    renamingRef.current = true;
    setIsRenaming(true);
  };
  // The menu's Rename: a new request value starts the edit (the first
  // render's value does not — it is not a request)
  const lastRenameRequestRef = React.useRef(renameRequest);
  React.useEffect(() => {
    if (renameRequest === undefined || renameRequest === lastRenameRequestRef.current) return;
    lastRenameRequestRef.current = renameRequest;
    startRename();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [renameRequest]);

  const commitRename = (how: 'enter' | 'blur' = 'blur') => {
    if (!renamingRef.current) return;
    renamingRef.current = false;
    const next = renameDraft.trim();
    if (next && next !== trackName) onRename?.(next);
    // Enter hands the focus back to the name; a click away leaves it where
    // the click put it (2026-12-28: it pulled the focus back to this track
    // while the click had made another track the one you are on)
    if (how === 'enter') focusReturnRef.current = true;
    setIsRenaming(false);
    onRenameEnd?.(next || null, how);
  };

  // Drag-to-reorder gesture on the panel header. Cleanly excludes
  // interactive controls (knobs, sliders, buttons, inputs) so the
  // user can still adjust them without triggering a drag. On drop,
  // fires `onDragReorderDrop(clientY)` — the host resolves that Y
  // to a track index and dispatches MOVE_TRACK.
  const DRAG_REORDER_THRESHOLD = 6;
  const dragReorderStartRef = React.useRef<{ x: number; y: number; active: boolean } | null>(null);
  const justDragReorderedRef = React.useRef(false);
  const [isDragReordering, setIsDragReordering] = React.useState(false);

  const isInteractiveTarget = (el: EventTarget | null): boolean => {
    if (!(el instanceof HTMLElement)) return false;
    return !!el.closest(
      'button, input, select, textarea, [role="slider"], [role="button"], [role="menuitem"], [role="menuitemradio"], [role="menuitemcheckbox"]',
    );
  };

  const handleDragReorderMouseDown = (e: React.MouseEvent) => {
    if (e.button !== 0) return;
    if (!onDragReorderDrop) return;
    if (isInteractiveTarget(e.target)) return;
    dragReorderStartRef.current = { x: e.clientX, y: e.clientY, active: false };
  };

  React.useEffect(() => {
    const onMove = (e: MouseEvent) => {
      const start = dragReorderStartRef.current;
      if (!start) return;
      // Either axis starts it: sideways travel is how a row changes
      // LEVEL where it stands (nested groups), so a drag that never
      // moves vertically is still a drag.
      if (!start.active && Math.hypot(e.clientX - start.x, e.clientY - start.y) > DRAG_REORDER_THRESHOLD) {
        start.active = true;
        setIsDragReordering(true);
      }
      if (start.active) onDragReorderMove?.(e.clientY, e.clientX, start.x);
    };
    const onUp = (e: MouseEvent) => {
      const start = dragReorderStartRef.current;
      dragReorderStartRef.current = null;
      if (!start) return;
      if (start.active) {
        setIsDragReordering(false);
        justDragReorderedRef.current = true;
        setTimeout(() => { justDragReorderedRef.current = false; }, 0);
        onDragReorderDrop?.(e.clientY, e.clientX, start.x);
        onDragReorderEnd?.();
      }
    };
    document.addEventListener('mousemove', onMove);
    document.addEventListener('mouseup', onUp);
    return () => {
      document.removeEventListener('mousemove', onMove);
      document.removeEventListener('mouseup', onUp);
    };
  }, [onDragReorderDrop, onDragReorderMove, onDragReorderEnd]);

  const cancelRename = () => {
    if (!renamingRef.current) return;
    renamingRef.current = false;
    setRenameDraft(trackName);
    focusReturnRef.current = true;
    setIsRenaming(false);
    onRenameEnd?.(null, 'escape');
  };

  // Calculate volume slider position
  const volumePercent = volume;

  const actualState = state !== 'idle' ? state : (isHovered ? 'hover' : 'idle');

  // Determine track icon: explicit user pick wins, otherwise fall
  // back to the trackType default.
  const getTrackIcon = (): IconName => {
    if (icon) return icon;
    switch (trackType) {
      case 'label':
        return 'label';
      case 'midi':
        return 'midi';
      case 'stereo':
        return 'microphone';
      case 'mono':
      default:
        return 'microphone';
    }
  };

  // Icon picker flyout state. Anchored to the icon button and dismissed
  // on outside-click / Escape / selection. Curated to a small set of
  // sensible track-role icons rather than the full Icon library so
  // the grid stays scan-able.
  const [iconPickerOpen, setIconPickerOpen] = useState(false);
  const iconButtonRef = React.useRef<HTMLButtonElement>(null);
  const iconPickerRef = React.useRef<HTMLDivElement>(null);
  const ICON_CHOICES: IconName[] = [
    'microphone',
    'keyboard',
    'midi',
    'label',
    'metronome',
    'mixer',
    'waveform',
    'spectrogram',
    'automation',
    'volume',
    'plug',
    'cog',
  ];
  const ICON_PICKER_COLS = 4;
  // Cursor within the flyout grid — separate from the current
  // committed icon so the user can hover-preview with arrow keys
  // without dispatching an onIconChange until they hit Enter / Space.
  const [iconPickerCursor, setIconPickerCursor] = useState(0);
  const iconPickerItemRefs = React.useRef<Array<HTMLButtonElement | null>>([]);

  // When the flyout opens, seed the cursor to the currently-active
  // icon (or 0 when there is no match) and move DOM focus onto it
  // so arrow keys work from the first tick.
  React.useEffect(() => {
    if (!iconPickerOpen) return;
    const currentIdx = ICON_CHOICES.findIndex((c) => c === getTrackIcon());
    const startIdx = currentIdx >= 0 ? currentIdx : 0;
    setIconPickerCursor(startIdx);
    // Focus is asynchronous relative to setState — schedule after the
    // paint so the ref has actually been populated for the new item.
    requestAnimationFrame(() => {
      iconPickerItemRefs.current[startIdx]?.focus();
    });
    // Intentionally only re-run when the flyout toggles.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [iconPickerOpen]);

  React.useEffect(() => {
    if (!iconPickerOpen) return;
    const onDocMouseDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        iconPickerRef.current?.contains(target)
        || iconButtonRef.current?.contains(target)
      ) return;
      setIconPickerOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIconPickerOpen(false);
        iconButtonRef.current?.focus();
      }
    };
    document.addEventListener('mousedown', onDocMouseDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDocMouseDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [iconPickerOpen]);

  const isLabelTrack = trackType === 'label';
  const isMidiTrack = trackType === 'midi';

  // Determine if Effect button should be visible based on actual pixel height (>= 102px)
  // Audio tracks: show when height >= 102px
  // Label tracks: show when height >= 76px
  const showEffectButton = !headerEffects && (isLabelTrack
    ? (trackHeight ? trackHeight >= 76 : height === 'default')
    : (trackHeight ? trackHeight >= 102 : height === 'default'));

  // For label tracks < 76px, show small add button in header instead
  const showLabelHeaderButton = isLabelTrack && trackHeight && trackHeight < 76;

  const handleFocus = (e: React.FocusEvent) => {
    // Focus entered somewhere within the panel (could be panel itself or a child)
    onFocusChange?.(true);
    // The panel ITSELF, by keyboard (Tab onto the header): the track is
    // keyboard-focused and its bars turn black-and-white (2026-10-12,
    // "blue until it's focused from keyboard tabbing"). A child taking
    // the focus, or a mouse press, is not that.
    onContainerFocusChange?.(e.target === e.currentTarget && getInputMode() === 'keyboard');
  };

  const handleBlur = (e: React.FocusEvent) => {
    const relatedTarget = e.relatedTarget as HTMLElement | null;
    const panelElement = e.currentTarget;

    // Only notify blur if focus is moving completely outside the panel
    if (!relatedTarget || !panelElement.contains(relatedTarget)) {
      onFocusChange?.(false);
      onContainerFocusChange?.(false);
    } else if (e.target === panelElement) {
      // To one of its own controls: the panel is no longer the focus
      onContainerFocusChange?.(false);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    const panelElement = e.currentTarget as HTMLElement;
    const currentElement = document.activeElement;
    const isPanelFocused = currentElement === panelElement;

    // Slot-based focus model: Pan and Volume are wrapped in focusable
    // "slot" containers. Arrow nav lands on the slot (so the focus ring
    // wraps the whole control); Enter pushes DOM focus into the inner
    // knob/slider, and the inner control handles arrows directly.
    // Escape returns focus to the slot. Disabled in flat-nav mode,
    // where every control is a Tab stop and the inner knob/slider is
    // reached directly without going through the slot.
    if (!isFlatNavigation) {
      const isOnSlot = (currentElement as HTMLElement | null)?.hasAttribute('data-tcp-slot') ?? false;
      const slotAncestor = (currentElement as HTMLElement | null)?.closest('[data-tcp-slot]') as HTMLElement | null;
      const isInsideSlot = slotAncestor !== null && !isOnSlot;

      if (isOnSlot && e.key === 'Enter') {
        e.preventDefault();
        e.stopPropagation();
        const inner = (currentElement as HTMLElement).querySelector('button, input') as HTMLElement | null;
        inner?.focus();
        return;
      }

      if (isInsideSlot) {
        // Inside a control, let arrow keys flow to the control itself.
        // Escape pops focus back out to the slot. Enter does the same
        // — once the user is happy with the value they've dialed in,
        // a confirm gesture should return them to the slot so the
        // panel's arrow nav is usable again. Tab still leaves.
        if (e.key === 'Escape' || e.key === 'Enter') {
          e.preventDefault();
          e.stopPropagation();
          slotAncestor?.focus();
          return;
        }
        if (e.key === 'ArrowUp' || e.key === 'ArrowDown' || e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
          // Don't navigate siblings; the control's own keydown handles it.
          return;
        }
        // Fall through for Tab / Shift+Tab so user can exit.
      }
    }

    // Handle Enter key for track selection when panel is focused
    if (e.key === 'Enter' && isPanelFocused) {
      e.preventDefault();
      if (e.shiftKey && !e.metaKey && !e.ctrlKey) {
        // Shift+Enter: range-select from anchor to this track
        onRangeSelection?.();
      } else if (e.metaKey || e.ctrlKey) {
        // Cmd/Ctrl+Enter: toggle track in/out of multi-selection
        onToggleSelection?.();
      } else if (state === 'active') {
        // Plain Enter on an already-selected track: deselect it.
        // The panel's state prop is driven from selectedTrackIndices
        // so 'active' === "this track is currently selected".
        // Route through onToggleSelection because that's the only
        // callback that removes a track from selection without
        // touching the rest.
        onToggleSelection?.();
      } else {
        // Plain Enter on an unselected track: exclusively select.
        onClick?.();
      }
      return;
    }

    // Handle Shift+F10 or ContextMenu key to open track menu
    if ((e.shiftKey && e.key === 'F10') || e.key === 'ContextMenu') {
      e.preventDefault();
      e.stopPropagation();
      // Trigger menu click with a synthetic event
      if (onMenuClick) {
        const syntheticEvent = {
          currentTarget: panelElement.querySelector('[aria-label="Track menu"]') || panelElement,
          preventDefault: () => {},
          stopPropagation: () => {},
        } as unknown as React.MouseEvent<HTMLButtonElement>;
        onMenuClick(syntheticEvent);
      }
      return;
    }

    // Handle Escape key to return focus to panel itself
    if (e.key === 'Escape' && !isPanelFocused) {
      e.preventDefault();
      panelElement.focus();
      return;
    }

    // If a child has invisible focus (mouse click), Tab reveals the outline
    if (e.key === 'Tab' && !isPanelFocused && focusFromMouseRef.current) {
      e.preventDefault();
      focusFromMouseRef.current = false;
      // Re-focus to reset focus origin — triggers :focus-visible
      const el = currentElement as HTMLElement;
      el.blur();
      el.focus();
      return;
    }

    // Tab from the panel itself:
    //   • Shift+Tab → step out to the track container (existing
    //     behaviour, driven by onShiftTabOut).
    //   • Tab → step INTO the panel, landing on the icon button
    //     first (the track-icon flyout trigger). From there the
    //     browser walks the rest of the header controls naturally.
    // Skipped in flat-nav mode: every child has its own Tab stop
    // and we let the browser walk through them.
    if (!isFlatNavigation && e.key === 'Tab' && isPanelFocused) {
      if (e.shiftKey) {
        e.preventDefault();
        onShiftTabOut?.();
        return;
      }
      // Forward Tab: focus the icon button so the user lands on the
      // track-icon flyout trigger as the first internal stop.
      if (iconButtonRef.current) {
        e.preventDefault();
        // Clear the mouse-focus flag before landing on the icon,
        // otherwise the next Tab hits the "reveal outline" branch
        // above (which blurs + re-focuses to trigger :focus-visible)
        // and swallows the navigation — forcing the user to press
        // Tab a second time to actually move past the icon.
        focusFromMouseRef.current = false;
        iconButtonRef.current.focus();
        return;
      }
    }

    // Handle Tab key from a child — navigate out to clips. In flat-nav
    // mode, Tab is the navigation primitive between every focusable
    // control, so the panel must NOT intercept it here; otherwise the
    // browser never reaches the rest of the controls in the header.
    if (!isFlatNavigation && e.key === 'Tab' && !e.shiftKey && !isPanelFocused) {
      e.preventDefault();
      onTabOut?.();
      return;
    }

    // Handle Shift+Tab to return focus to the track container
    if (!isFlatNavigation && e.key === 'Tab' && e.shiftKey && !isPanelFocused) {
      e.preventDefault();
      onShiftTabOut?.();
      return;
    }

    // Arrow keys on the panel itself or on a child with invisible focus — navigate between tracks
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key) && (isPanelFocused || focusFromMouseRef.current)) {
      // Option+Cmd/Ctrl+Up/Down is the app's track-height step
      // (2026-10-08): not a navigation, not a reorder — leave it to
      // bubble untouched, or the header would move focus as a side
      // effect of every resize
      if (e.altKey && (e.metaKey || e.ctrlKey) && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) return;
      if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
        e.preventDefault();
        // Cmd/Ctrl+Arrow reorders THIS track's row instead of just
        // moving focus. Matches the canvas track container's
        // reorder shortcut so the gesture is available from either
        // side of the app.
        if ((e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey && onReorderVertical) {
          e.stopPropagation();
          onReorderVertical(e.key === 'ArrowUp' ? 'up' : 'down');
          return;
        }
        onNavigateVertical?.(e.key === 'ArrowUp' ? 'up' : 'down', e.shiftKey);
      }
      // ArrowLeft/Right with invisible focus: do nothing (don't cycle children)
      return;
    }

    // Only handle arrow keys for navigation
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight' && e.key !== 'ArrowUp' && e.key !== 'ArrowDown') {
      return;
    }

    // Flat-nav mode: Tab is the navigation primitive, so don't steal
    // arrow keys for sibling navigation — the focused control gets to
    // handle them (e.g. Knob's value adjustment).
    if (isFlatNavigation) {
      return;
    }

    // Handle arrow keys for internal navigation (all four directions)
    if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) {
      return;
    }

    // Find all focusable navigation targets within the panel. Slots
    // (Pan / Volume wrappers) are first-class targets; ordinary
    // buttons/inputs are too — but only when NOT inside a slot, since
    // those inner controls are reached via Enter on the slot.
    const allCandidates = panelElement.querySelectorAll(
      '[data-tcp-slot], button, input, .track-control-panel__track-name-text, [tabindex]:not([tabindex="-1"])'
    );
    const focusableElements = Array.from(allCandidates).filter((el) => {
      if (el.hasAttribute('data-tcp-slot')) return true;
      return el.closest('[data-tcp-slot]') === null;
    });

    if (focusableElements.length === 0) return;

    const currentIndex = focusableElements.indexOf(currentElement as HTMLElement);
    const isForward = e.key === 'ArrowRight' || e.key === 'ArrowDown';

    // If the panel itself is focused (currentIndex === -1)
    if (currentIndex === -1) {
      e.preventDefault();
      if (isForward) {
        // Go to first element
        (focusableElements[0] as HTMLElement).focus();
      } else {
        // Go to last element (cycle backwards)
        (focusableElements[focusableElements.length - 1] as HTMLElement).focus();
      }
      return;
    }

    e.preventDefault();

    if (isForward) {
      // Move to next element, wrap to first
      const nextIndex = (currentIndex + 1) % focusableElements.length;
      (focusableElements[nextIndex] as HTMLElement).focus();
    } else {
      // Move to previous element, wrap to last
      const nextIndex = (currentIndex - 1 + focusableElements.length) % focusableElements.length;
      (focusableElements[nextIndex] as HTMLElement).focus();
    }
  };

  const { theme } = useTheme();

  // A group is drawn by the ROW WRAPPER in TrackControlSidePanel, as
  // one box per level behind the rows — nested groups need real boxes
  // (each level has its own left edge, corners and floor), which a
  // background on this element can't give. So the header only gets out
  // of the way: clear, and as wide as its row. Members are left
  // completely alone — a grouped track is pixel-identical to an
  // ungrouped one.
  const groupContentStyle: React.CSSProperties | null =
    groupPosition === 'header'
      ? {
          background: 'transparent',
          // .track-control-panel is a fixed 268px; the row narrows as
          // the gutter widens for deeper nesting, so fill the row
          // rather than keeping a fixed width.
          width: '100%',
        }
      : null;

  const style = {
    '--tcp-bg-idle': theme.background.trackHeader.idle,
    '--tcp-bg-hover': theme.background.trackHeader.hover,
    '--tcp-bg-active': theme.background.trackHeader.selected,
    '--tcp-text-primary': theme.foreground.text.primary,
    '--tcp-icon-default': theme.foreground.icon.primary,
    '--tcp-focus-color': theme.border.focus,
  } as React.CSSProperties;

  // RIGHT-CLICK ON PAN OR VOLUME: "Enter value…" / "Reset to …" (2026-10-15,
  // "add right click menu to input controls … so the user can right click
  // and say 'enter manual value'"): the menu is useValueContextMenu's, the
  // entry ManualValueDialog's, the number applied through the control's
  // own onChange.
  const [manualValue, setManualValue] = React.useState<'pan' | 'volume' | null>(null);
  const panMenu = useValueContextMenu({
    onEnterValue: () => setManualValue('pan'),
    onReset: () => onPanChange?.(0),
    resetLabel: 'centre',
  });
  const volumeMenu = useValueContextMenu({
    onEnterValue: () => setManualValue('volume'),
    onReset: () => onVolumeChange?.(75),
  });

  const handleDoubleClick = (e: React.MouseEvent) => {
    if (!onDoubleClick) return;
    // The name renames on double-click; the controls (knob, slider, M/S,
    // Effects, the kebab) keep their own double-clicks
    if (isOnControl(e)) return;
    e.preventDefault();
    onDoubleClick();
  };

  // A click on one of the header's CONTROLS stays with the control
  // (2026-10-14, "should the selection be removed if the user interacts
  // with the volume slider, mute, effects…?" — no: mixing moves are not
  // selection gestures, and Audacity 3, Logic and Pro Tools keep the
  // selection through them). Mute and Solo already stopped their clicks;
  // the volume slider's bubbled up and selected the track (dropping the
  // range). One guard for all of them, the double-click's.
  const isOnControl = (e: React.MouseEvent) =>
    !!(e.target as HTMLElement).closest('input, button, [role="slider"], [role="button"], [contenteditable="true"], .track-control-panel__track-name-text');

  const handleClick = (e: React.MouseEvent) => {
    // A drag-reorder that just committed synthesises a click on the
    // panel — suppress it so the header isn't also treated as a
    // "select this track" click.
    if (justDragReorderedRef.current) {
      e.stopPropagation();
      e.preventDefault();
      return;
    }
    if (isOnControl(e)) return;
    // The third click of a triple (the browser's detail) is the host's
    // select-all — the second already ran the double-click's selection
    if (e.detail >= 3 && !e.shiftKey && !e.metaKey && !e.ctrlKey && !e.altKey && onTripleClick) {
      onTripleClick();
      return;
    }
    // Shift+Click: Range selection (select all tracks between last selected and clicked)
    if (e.shiftKey && !e.metaKey && !e.ctrlKey && !e.altKey) {
      onRangeSelection?.();
      return;
    }
    // Cmd/Ctrl+Click: Toggle individual track in/out of selection
    // (non-contiguous multi-select). Side panel only — the canvas
    // background reserves Cmd for grab-to-pan.
    if (e.metaKey || e.ctrlKey) {
      onToggleSelection?.();
      return;
    }
    // Regular click: Select only this track
    onClick?.();
  };


  // Folders v1: a folder renders as ONE slim row — chevron, name,
  // mute/solo (cascading to children), kebab. None of the audio-track
  // machinery below applies.
  if (trackType === 'folder') {
    return (
      <div
        // A folder header is NOT focusable (user decision 2026-09-23):
        // it names a family, it isn't a lane. No click-to-focus, no
        // focus classes — utils/trackFocus.ts (sandbox) keeps focus off
        // it from every other direction too. Its own controls (chevron,
        // name, M/S, kebab) still work.
        className="track-control-panel track-control-panel--folder"
        data-track-panel-index={trackIndex}
        aria-label={`${trackName} track controls`}
        // Drag-reorder, exactly as a track row: the host's handlers are
        // folder-aware (a folder drags its whole family, and the preview
        // ghosts every row in the block). isInteractiveTarget keeps the
        // chevron, name, M/S and kebab from starting a drag.
        onMouseDown={handleDragReorderMouseDown}
        style={{
          // The CSS-variable block the stylesheet reads — a folder row
          // is still a track-control-panel.
          ...style,
          display: 'flex',
          alignItems: 'center',
          gap: 6,
          height: '100%',
          // Left padding carries the label's indent. The controls are
          // pushed right by the name's flex: 1, so they don't move.
          padding: `0 6px 0 ${8 + groupLabelIndent(indentLevel)}px`,
          boxSizing: 'border-box',
          background: theme.background.surface.default,
          ...groupContentStyle,
          fontFamily: 'Inter, sans-serif',
          fontSize: 12,
          color: theme.foreground.text.primary,
          // Same in-flight feedback as a dragged track row
          ...(isDragReordering ? { opacity: 0.7, cursor: 'grabbing' } : null),
        }}
      >
        <button
          type="button"
          aria-label={isCollapsed ? 'Expand folder' : 'Collapse folder'}
          aria-expanded={!isCollapsed}
          data-folder-chevron
          onClick={onToggleCollapse}
          style={{
            border: 0,
            background: 'transparent',
            cursor: 'pointer',
            padding: 2,
            display: 'flex',
            alignItems: 'center',
            color: 'inherit',
            transform: isCollapsed ? 'rotate(-90deg)' : 'none',
            transition: 'transform 0.12s ease',
          }}
        >
          <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
            <path d="M1 3 L5 7 L9 3" fill="none" stroke="currentColor" strokeWidth="1.5" />
          </svg>
        </button>
        {/* Type marker, after the chevron: the chevron is the control
            (it collapses), the folder is what the row IS. Decorative —
            the row's accessible name already says "folder". */}
        <span style={{ display: 'flex', flexShrink: 0, opacity: 0.7 }}>
          <Icon name="folder" size={14} />
        </span>
        {isRenaming ? (
          <input
            ref={renameInputRef}
            className="track-control-panel__track-name-input"
            value={renameDraft}
            onChange={(e) => setRenameDraft(e.target.value)}
            onKeyDown={(e) => {
              e.stopPropagation();
              if (e.key === 'Enter') {
                e.preventDefault();
                commitRename('enter');
              } else if (e.key === 'Escape') {
                e.preventDefault();
                cancelRename();
              }
            }}
            onBlur={() => commitRename('blur')}
            aria-label="Group name"
            style={{ flex: 1, minWidth: 0, font: 'inherit' }}
          />
        ) : (
          <button
            type="button"
            onClick={startRename}
            aria-label={`Rename group: ${trackName}`}
            style={{
              flex: 1,
              minWidth: 0,
              textAlign: 'left',
              border: 0,
              background: 'transparent',
              padding: 0,
              font: 'inherit',
              fontWeight: 600,
              color: 'inherit',
              cursor: onRename ? 'text' : 'default',
              whiteSpace: 'nowrap',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
            }}
          >
            {trackName}
          </button>
        )}
        <button
          type="button"
          aria-label="Mute folder"
          aria-pressed={isMuted}
          onClick={(e) => onMuteToggle?.(e)}
          style={{
            border: `1px solid ${theme.border.default}`,
            borderRadius: 3,
            width: 18,
            height: 18,
            fontSize: 10,
            lineHeight: 1,
            cursor: 'pointer',
            background: isMuted ? '#677CE4' : 'transparent',
            color: isMuted ? '#FFFFFF' : 'inherit',
            padding: 0,
          }}
        >
          M
        </button>
        <button
          type="button"
          aria-label="Solo folder"
          aria-pressed={isSolo}
          onClick={(e) => onSoloToggle?.(e)}
          style={{
            border: `1px solid ${theme.border.default}`,
            borderRadius: 3,
            width: 18,
            height: 18,
            fontSize: 10,
            lineHeight: 1,
            cursor: 'pointer',
            background: isSolo ? '#677CE4' : 'transparent',
            color: isSolo ? '#FFFFFF' : 'inherit',
            padding: 0,
          }}
        >
          S
        </button>
        <button
          type="button"
          aria-label={`${trackName} menu`}
          onClick={(e) => onMenuClick?.(e)}
          style={{ border: 0, background: 'transparent', cursor: 'pointer', color: 'inherit', padding: 2 }}
        >
          ⋯
        </button>
      </div>
    );
  }

  return (
    <div
      className={`track-control-panel track-control-panel--${actualState} track-control-panel--${height} ${isFocused ? 'track-control-panel--focused' : ''} ${containerFocused ? 'track-control-panel--container-focused' : ''} ${isLabelTrack ? 'track-control-panel--label' : ''} ${className}`}
      onMouseDown={(e) => {
        focusFromMouseRef.current = true;
        handleDragReorderMouseDown(e);
      }}
      style={{
        // Members are cards nested in the group's well (the wrapper
        // supplies the well and the horizontal inset)
        ...groupContentStyle,
        ...style,
        ...(isDragReordering ? { opacity: 0.7, cursor: 'grabbing' } : null),
      }}
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
      onClick={handleClick}
      onDoubleClick={handleDoubleClick}
      tabIndex={tabIndex}
      role={tabIndex !== undefined ? "group" : undefined}
      aria-label={tabIndex !== undefined ? `${trackName} track controls` : undefined}
      data-track-panel-index={trackIndex}
      onFocus={handleFocus}
      onBlur={handleBlur}
      onKeyDown={handleKeyDown}
    >
      {/* THE TRACK'S COLOUR ON THE LEFT EDGE (2026-11-19, "Let's try adding
          the track colour on the left edge of the header. Make it muted if
          it's deselected and bright if it is selected") — the header reads
          as a track, not a toolbar card */}
      {trackColor && (
        <span
          aria-hidden="true"
          className="track-control-panel__colour-edge"
          data-track-colour-edge={state === 'active' ? 'bright' : 'muted'}
          style={{ '--tcp-colour-edge': trackColor } as React.CSSProperties}
        />
      )}
      <div className="track-control-panel__main">
        {/* Header */}
        <div className="track-control-panel__header">
          <div className="track-control-panel__track-name">
            {automationLanes && (
              <button
                type="button"
                className="track-control-panel__lanes-chevron"
                data-lanes-chevron
                data-collapsed={automationLanes.collapsed ? '' : undefined}
                aria-label={automationLanes.collapsed
                  ? `Show ${automationLanes.count} automation ${automationLanes.count === 1 ? 'lane' : 'lanes'}`
                  : 'Hide automation lanes'}
                aria-expanded={!automationLanes.collapsed}
                tabIndex={-1}
                onMouseDown={(e) => e.stopPropagation()}
                onDoubleClick={(e) => e.stopPropagation()}
                onClick={(e) => { e.stopPropagation(); automationLanes.onToggle(); }}
              >
                <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
                  <path d="M1 3 L5 7 L9 3" fill="none" stroke="currentColor" strokeWidth="1.5" />
                </svg>
              </button>
            )}
            <span style={{ position: 'relative' }}>
            <button
              ref={iconButtonRef}
              className="track-control-panel__icon-button"
              aria-label={onIconChange ? `Change ${trackName} icon` : `${trackName} track type`}
              aria-haspopup={onIconChange ? 'menu' : undefined}
              aria-expanded={onIconChange ? iconPickerOpen : undefined}
              tabIndex={childTabIndex}
              onClick={(e) => {
                if (!onIconChange) return;
                e.stopPropagation();
                setIconPickerOpen((v) => !v);
              }}
            >
              <Icon name={getTrackIcon()} size={16} className="track-control-panel__icon" />
            </button>
            {onIconChange && iconPickerOpen && (
              <div
                ref={iconPickerRef}
                role="menu"
                aria-label="Choose track icon"
                onMouseDown={(e) => e.stopPropagation()}
                style={{
                  position: 'absolute',
                  top: '100%',
                  left: 0,
                  marginTop: 4,
                  display: 'grid',
                  gridTemplateColumns: 'repeat(4, 28px)',
                  gap: 4,
                  padding: 8,
                  background: theme.background.surface.elevated,
                  border: `1px solid ${theme.border.default}`,
                  borderRadius: 6,
                  boxShadow: '0 4px 12px rgba(0, 0, 0, 0.3)',
                  zIndex: 500,
                }}
              >
                {ICON_CHOICES.map((choice, idx) => {
                  const active = getTrackIcon() === choice;
                  const focused = iconPickerCursor === idx;
                  const moveCursor = (nextIdx: number) => {
                    const clamped = Math.max(0, Math.min(ICON_CHOICES.length - 1, nextIdx));
                    setIconPickerCursor(clamped);
                    iconPickerItemRefs.current[clamped]?.focus();
                  };
                  return (
                    <button
                      key={choice}
                      ref={(el) => { iconPickerItemRefs.current[idx] = el; }}
                      type="button"
                      role="menuitemradio"
                      aria-checked={active}
                      aria-label={choice}
                      // Roving tabindex: only the cursor row is in the
                      // tab sequence so Shift+Tab out of the flyout
                      // lands back on the trigger cleanly.
                      tabIndex={focused ? 0 : -1}
                      onClick={(e) => {
                        e.stopPropagation();
                        onIconChange(choice);
                        setIconPickerOpen(false);
                        iconButtonRef.current?.focus();
                      }}
                      onKeyDown={(e) => {
                        // Grid navigation. Left/Right wrap within the
                        // list; Up/Down clamp so pressing Down on the
                        // last row stays put rather than jumping to
                        // the first row of a different column.
                        if (e.key === 'ArrowRight') {
                          e.preventDefault();
                          e.stopPropagation();
                          const next = idx + 1 >= ICON_CHOICES.length ? 0 : idx + 1;
                          moveCursor(next);
                          return;
                        }
                        if (e.key === 'ArrowLeft') {
                          e.preventDefault();
                          e.stopPropagation();
                          const next = idx - 1 < 0 ? ICON_CHOICES.length - 1 : idx - 1;
                          moveCursor(next);
                          return;
                        }
                        if (e.key === 'ArrowDown') {
                          e.preventDefault();
                          e.stopPropagation();
                          moveCursor(idx + ICON_PICKER_COLS);
                          return;
                        }
                        if (e.key === 'ArrowUp') {
                          e.preventDefault();
                          e.stopPropagation();
                          moveCursor(idx - ICON_PICKER_COLS);
                          return;
                        }
                        if (e.key === 'Home') {
                          e.preventDefault();
                          e.stopPropagation();
                          moveCursor(0);
                          return;
                        }
                        if (e.key === 'End') {
                          e.preventDefault();
                          e.stopPropagation();
                          moveCursor(ICON_CHOICES.length - 1);
                          return;
                        }
                        // Enter / Space activation is handled by
                        // native button semantics — the click handler
                        // above commits the pick.
                      }}
                      style={{
                        width: 28,
                        height: 28,
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        background: active ? theme.background.surface.hover : 'transparent',
                        border: active
                          ? `1px solid ${theme.border.focus}`
                          : `1px solid transparent`,
                        borderRadius: 4,
                        color: theme.foreground.text.primary,
                        cursor: 'pointer',
                        padding: 0,
                      }}
                    >
                      <Icon name={choice} size={16} />
                    </button>
                  );
                })}
              </div>
            )}
            </span>
            {isRenaming ? (
              <input
                ref={renameInputRef}
                className="track-control-panel__track-name-input"
                value={renameDraft}
                onChange={(e) => setRenameDraft(e.target.value)}
                onKeyDown={(e) => {
                  e.stopPropagation();
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    commitRename('enter');
                  } else if (e.key === 'Escape') {
                    e.preventDefault();
                    cancelRename();
                  }
                }}
                onBlur={() => commitRename('blur')}
                aria-label="Track name"
              />
            ) : (
              <span
                ref={nameSpanRef}
                className="track-control-panel__track-name-text"
                tabIndex={childTabIndex}
                role="button"
                aria-label={`Rename track: ${trackName}`}
                onKeyDown={(e) => {
                  // Enter only: F2 is the app's (it renames the track you
                  // are on, which a click elsewhere can make another track
                  // while the focus stays on this name — 2026-12-28)
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    e.stopPropagation();
                    startRename();
                  }
                }}
                onDoubleClick={() => startRename()}
              >
                {trackName}
              </span>
            )}
          </div>

          <div className="track-control-panel__header-right">
            {/* Small add label button for label tracks < 76px */}
            {showLabelHeaderButton && (
              <ToggleButton
                active={false}
                onClick={onAddLabelClick}
                ariaLabel="Add label"
                tabIndex={childTabIndex}
              >
                <Icon name="plus" size={16} />
              </ToggleButton>
            )}

            {/* Mute and Solo buttons in header for audio tracks <= 70px —
                and the master's fx, at every height */}
            {!isLabelTrack && ((trackHeight && trackHeight <= 70) || headerEffects) && (
              <div
                className="track-control-panel__button-group"
                onClick={(e) => e.stopPropagation()}
              >
                {trackHeight && trackHeight <= 70 && (
                  <ToggleButton
                    active={isMuted}
                    onClick={onMuteToggle}
                    ariaLabel="Mute"
                    tabIndex={childTabIndex}
                    size={20}
                  >
                    M
                  </ToggleButton>
                )}
                {trackHeight && trackHeight <= 70 && showSolo && (
                  <ToggleButton
                    active={isSolo}
                    onClick={onSoloToggle}
                    ariaLabel="Solo"
                    tabIndex={childTabIndex}
                    size={20}
                  >
                    S
                  </ToggleButton>
                )}
                {headerEffects && (
                  <ToggleButton
                    active={false}
                    onClick={() => onEffectsClick?.()}
                    ariaLabel="Effects"
                    tabIndex={childTabIndex}
                    size={20}
                  >
                    fx
                  </ToggleButton>
                )}
              </div>
            )}

            <GhostButton
              onClick={onMenuClick}
              active={isMenuOpen}
              ariaLabel="Track menu"
              tabIndex={childTabIndex}
            />
          </div>
        </div>

        {/* Controls Row - Hidden for label tracks and when audio track height <= 70px */}
        {!isLabelTrack && (!trackHeight || trackHeight > 70) && (
          <div className="track-control-panel__controls-row">
            {/* Pan Knob — wrapped in a focusable slot so the outline
                sits around the whole control; Enter on the slot
                pushes focus into the knob itself. */}
{showPan && (
            <div
              className="track-control-panel__slot track-control-panel__slot--pan"
              data-tcp-slot="pan"
              tabIndex={-1}
              role="group"
              aria-label="Pan"
              onContextMenu={panMenu.onContextMenu}
            >
              <PanKnob
                value={pan}
                onChange={onPanChange}
                tabIndex={childTabIndex}
              />
            </div>
            )}

            {/* Volume Slider — slot wrapper gives the slider a
                container-level focus ring. */}
            <div
              className="track-control-panel__slot track-control-panel__slot--volume"
              data-tcp-slot="volume"
              tabIndex={-1}
              role="group"
              aria-label="Volume"
              onContextMenu={volumeMenu.onContextMenu}
            >
              <Slider
                value={volume}
                onChange={onVolumeChange}
                ariaLabel="Volume"
                tabIndex={childTabIndex}
              />
            </div>

            {/* Mute and Solo Buttons */}
            <div
              className="track-control-panel__button-group"
              onClick={(e) => e.stopPropagation()}
            >
              <ToggleButton
                active={isMuted}
                onClick={onMuteToggle}
                ariaLabel="Mute"
                tabIndex={childTabIndex}
                size={20}
              >
                M
              </ToggleButton>
              {showSolo && (
                <ToggleButton
                  active={isSolo}
                  onClick={onSoloToggle}
                  ariaLabel="Solo"
                  tabIndex={childTabIndex}
                  size={20}
                >
                  S
                </ToggleButton>
              )}
            </div>
          </div>
        )}

        {/* Bottom row: Effects button + instrument dropdown (MIDI tracks) */}
        {/* Audio tracks: show Effect button when height >= 102px */}
        {/* Label tracks: show Add label button when height >= 76px */}
        {showEffectButton && (() => {
          const showInstrument = isMidiTrack && instruments && instruments.length > 0;
          return showInstrument ? (
            <div style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
              <Button
                variant="secondary"
                size="small"
                onClick={onEffectsClick}
                showIcon={false}
                tabIndex={childTabIndex}
              >
                Effects
              </Button>
              <div style={{ flex: 1, minWidth: 0 }}>
                <Dropdown
                  options={instruments!.map(i => ({ label: i.label, value: i.id }))}
                  value={instrument ?? instruments![0].id}
                  onChange={(val) => onInstrumentChange?.(val)}
                  width="100%"
                  tabIndex={childTabIndex}
                />
              </div>
            </div>
          ) : (
            <Button
              variant="secondary"
              size="small"
              onClick={isLabelTrack ? onAddLabelClick : onEffectsClick}
              showIcon={false}
              tabIndex={childTabIndex}
            >
              {isLabelTrack ? 'Add label' : 'Effects'}
            </Button>
          );
        })()}
      </div>

      {/* Volume Meter - Always visible (empty for label tracks to maintain alignment) */}
      <div className="track-control-panel__meter">
        {!isLabelTrack && (
          trackType === 'stereo' ? (
            <>
              {/* Left channel meter */}
              <TrackMeter
                variant="stereo"
                volume={meterLevelLeft ?? 0}
                clipped={meterClippedLeft ?? false}
                meterStyle={meterStyle}
                recentPeak={meterRecentPeakLeft}
                maxPeak={meterMaxPeakLeft}
              />
              {/* Right channel meter */}
              <TrackMeter
                variant="stereo"
                volume={meterLevelRight ?? 0}
                clipped={meterClippedRight ?? false}
                meterStyle={meterStyle}
                recentPeak={meterRecentPeakRight}
                maxPeak={meterMaxPeakRight}
              />
            </>
          ) : (
            /* Mono meter */
            <TrackMeter
              variant="mono"
              volume={meterLevel}
              clipped={meterClipped}
              meterStyle={meterStyle}
              recentPeak={meterRecentPeak}
              maxPeak={meterMaxPeak}
            />
          )
        )}
      </div>
      {panMenu.menu}
      {volumeMenu.menu}
      <ManualValueDialog
        isOpen={manualValue !== null}
        title={manualValue === 'pan' ? 'Pan' : 'Volume'}
        label={manualValue === 'pan' ? 'Pan (−100 left … 100 right)' : 'Volume'}
        value={manualValue === 'pan' ? pan : volume}
        unit={manualValue === 'pan' ? undefined : '%'}
        min={manualValue === 'pan' ? -100 : 0}
        max={100}
        step={1}
        onApply={(v) => (manualValue === 'pan' ? onPanChange?.(v) : onVolumeChange?.(v))}
        onClose={() => setManualValue(null)}
      />
    </div>
  );
};

export default TrackControlPanel;
