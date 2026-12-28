import { computeGroupLayout, GROUP_END_PAD, FOLDER_ROW_HEIGHT, laneStackHeight, AUTOMATION_LANES_HEADING_HEIGHT } from '@audacity-ui/core';
import { LabeledCheckbox } from '@audacity-ui/components';
import { MasterLaneSlot, type MasterVolumeProps } from './master/MasterRowSlots';
import { MasterDark, MasterDivider, MasterHeader, masterToneVars } from './master/MasterHeader';
import React from 'react';
import * as Tone from 'tone';
import type { SpectralSelection } from '../contexts/SpectralSelectionContext';
import { Canvas } from './Canvas';
import type { AudioFileItem, DecodeCache } from '../files/decodeAudio';
import type { FilePlacement } from '../files/planPlacement';
import { MarketplaceModal, type MarketplaceEffect } from './MarketplaceModal';
import { EffectPickerMenu } from './EffectPickerMenu';
import { useMuseHub } from '../contexts/MuseHubContext';
import { TrackControlSidePanel, FOOTER_LANES_INDEX, TimelineRuler, PlayheadCursor, VerticalRulerPanel, CustomScrollbar, TrackType, ThemeProvider, RulerFlyout, useTabOrder, useAccessibilityProfile, useEditingBehaviorPrefs, useAppearancePrefs, useGeneralPrefs, DockPanel, ContextMenu, ContextMenuItem, type PanelHeaderTab } from '@audacity-ui/components';
import type { SpectrogramScale, WaveformRulerFormat, ThemeTokens } from '@audacity-ui/components';
import { trackColourEdge } from '../utils/trackColourEdge';
import type { EnvelopePointStyleKey } from '@audacity-ui/core';
import { useTracks } from '../contexts/useTracks';
import { useDialogs } from '../contexts/DialogContext';
import { useContextMenus } from '../contexts/ContextMenuContext';
import { useAudioEngine, MIDI_INSTRUMENTS } from '../contexts/AudioEngineContext';
import { selectTrackExclusive } from '../utils/trackSelection';
import { snapToGrid } from '../utils/snapToGrid';
import { scrollBufferFor } from '../utils/canvasLayout';
import { TRACK_GAP as CANVAS_TRACK_GAP } from '../constants/canvas';
import { confirmTrackDelete } from '../utils/confirmTrackDelete';
import { usePianoRollSmoothScroll } from '../hooks/usePianoRollSmoothScroll';
import { useMeasuredWidth } from '../hooks/useMeasuredWidth';
import { useRulerFlyout } from '../hooks/useRulerFlyout';
import { useTimelineRulerInteractions } from '../hooks/useTimelineRulerInteractions';
import { useAutoOpenPianoRoll } from '../hooks/useAutoOpenPianoRoll';
import { useDrawerTabAutoSwitch } from '../hooks/useDrawerTabAutoSwitch';
import { useTimeSelectionTabHandler } from '../hooks/useTimeSelectionTabHandler';
import { useFlatNavTabRouter } from '../hooks/useFlatNavTabRouter';
import { usePlayback } from '../contexts/PlaybackContext';
import { useLoopRegionContext } from '../contexts/LoopRegionContext';
import { buildNewTrack, buildDuplicatedTracks } from '../utils/trackManagement';
import { DockZoneOverlay, DOCK_ZONE_SIZE, sideBand } from './editor/DockZoneOverlay';
import { MeteredTrackControlPanel } from './editor/MeteredTrackControlPanel';
import { LoopRegionStalks } from './editor/LoopRegionStalks';
import { PunchPointIndicator } from './editor/PunchPointIndicator';
import { PlaybackStartIndicator } from './editor/PlaybackStartIndicator';
import { EditorBottomDrawer, type DrawerTabId } from './editor/EditorBottomDrawer';
import { DEFAULT_DRAWER_GROUPS, drawerDropAt, drawerMoveTargets, moveDrawerTab, reorderDrawerGroup, type DrawerDrop, type DrawerGroup, type DrawerTarget } from '../utils/drawerGroups';
import { TrackEffectsPanel } from './editor/TrackEffectsPanel';
import { MacrosDockPanel } from './editor/MacrosDockPanel';
import { MixerDockPanel } from './editor/MixerDockPanel';
import { ancestorFolders, effectiveTrackHeight, effectiveTrackStride, folderDescendantIndices } from '../utils/trackFolders';
import { PopoutPanel } from './editor/PopoutPanel';
import { useMacros } from '../contexts/MacrosContext';
import { useClipProperties } from '../contexts/ClipPropertiesContext';
import { ClipPropertiesDockPanel } from './editor/ClipPropertiesDockPanel';
import { useClipPropertiesHotkey } from '../hooks/useClipPropertiesHotkey';
import { useFadeDialogHotkey } from '../hooks/useFadeDialogHotkey';
import { usePlayheadClipHotkeys } from '../hooks/usePlayheadClipHotkeys';
import { RenameContext, useRenameShortcut } from '../hooks/useRenameShortcut';
import { type DockPanelId, type PanelSide, DOCK_PANEL_LABELS, WINDOWLESS_PANELS } from './editor/dockPanels';
import { useTrackPanelHandlers } from '../hooks/useTrackPanelHandlers';
import { buildLaneRows } from './automation/laneRows';
import { AUTOMATION_LANE_DEFAULT_HEIGHT, MASTER_LANES, automatedValue, automationParamOptions, laneParamInfo, selectedLaneOf, type LaneOwner } from '../utils/automationLanes';
import { MASTER_PANEL_DEFAULT_BODY, MASTER_PANEL_MAX_BODY, MASTER_PANEL_MIN_BODY, MASTER_TRACK_DEFAULT_HEIGHT, masterLaneAutomation, masterLanesViewHeight, masterParamOptions } from '../utils/masterTrack';

/** The side panel names the master's lanes by its footer's index */
const laneOwnerOf = (index: number): LaneOwner => (index === FOOTER_LANES_INDEX ? MASTER_LANES : index);
import { isSpectrumAnalyzerEffect } from './SpectrumAnalyzerWindow';
import {
  findTrackControlPanelByIndex,
  findFirstButtonInTrackControlPanel,
  findLastButtonInTrackControlPanel,
  findLastClipInTrack,
  findTrackRulerByIndex,
  findTrackContainerByIndex,
  findAfterTracksFocusTarget,
} from '../utils/focusRouting';

export interface EditorLayoutProps {
  /** The master volume and meter, for the master row's header (2026-12-15) */
  master?: MasterVolumeProps;
  /** The TOOLBAR DOCKS on the panel docks' inner edges, between each panel
   *  dock and the canvas (2026-11-10, "I should be able to put the vertical
   *  meters on the left of a panel"): the host's, drawn here so they sit
   *  inside the panels */
  innerLeftToolbarDock?: React.ReactNode;
  innerRightToolbarDock?: React.ReactNode;
  // Active menu
  activeMenuItem: 'home' | 'project' | 'export' | 'debug';

  // Captures the element that opened the track context menu so the
  // shell can restore focus there when the menu closes. Shared with
  // AppContextMenus.
  trackMenuTriggerRef?: React.MutableRefObject<HTMLElement | null>;

  // Scroll
  scrollX: number;
  scrollY: number;
  onScroll: (e: React.UIEvent<HTMLDivElement>) => void;
  onTrackHeaderScroll: (e: React.UIEvent<HTMLDivElement>) => void;
  // The row menu's single-track height items (App's memory + fit rules, by index)
  onCollapseTrack?: (trackIndex: number) => void;
  /** The track menu's Meters & monitoring ▸ — the mic's two settings, the
   *  preferences `showMicMetering` / `enableInputMonitoring` (2026-11-04) */
  micMetering?: boolean;
  onToggleMicMetering?: () => void;
  inputMonitoring?: boolean;
  onToggleInputMonitoring?: () => void;
  onExpandTrack?: (trackIndex: number) => void;
  onFitTrackToHeight?: (trackIndex: number) => void;
  onResetTrackHeight?: (trackIndex: number) => void;
  scrollContainerRef: React.RefObject<HTMLDivElement | null>;
  trackHeaderScrollRef: React.RefObject<HTMLDivElement | null>;

  // Timeline
  pixelsPerSecond: number;
  timelineWidth: number;
  timelineDuration: number;
  timelineFormat: 'minutes-seconds' | 'beats-measures';
  bpm: number;
  beatsPerMeasure: number;
  /** The time signature's lower number — the beat's note */
  noteValue: number;

  // Canvas options
  showRmsInWaveform: boolean;
  /** View > Show quick fade handles (curves stay visible) */
  showQuickFadeHandles: boolean;
  controlPointStyle: EnvelopePointStyleKey;
  spectrogramScale: SpectrogramScale;
  showVerticalRulers: boolean;
  setShowVerticalRulers: React.Dispatch<React.SetStateAction<boolean>>;

  // Playback
  isPlaying: boolean;
  setIsPlaying: React.Dispatch<React.SetStateAction<boolean>>;
  trackMeterLevels: Map<number, number>;
  /** The meters' held recent peaks (0–100), beside the levels (2026-11-04) */
  trackMeterPeaks: Map<number, number>;
  isMicMonitoring: boolean;
  recordingClipId: number | null;

  // Selection
  selectionAnchor: number | null;
  setSelectionAnchor: React.Dispatch<React.SetStateAction<number | null>>;
  setControlPanelHasFocus: React.Dispatch<React.SetStateAction<number | null>>;

  // Track container focus (which track has its .track container focused, if any)
  containerFocusedTrack: number | null;
  setContainerFocusedTrack: React.Dispatch<React.SetStateAction<number | null>>;

  // Mouse cursor
  mouseCursorPosition: number | undefined;
  setMouseCursorPosition: React.Dispatch<React.SetStateAction<number | undefined>>;
  mouseCursorY: number | undefined;
  setMouseCursorY: React.Dispatch<React.SetStateAction<number | undefined>>;
  isOverTrack: boolean;
  setIsOverTrack: React.Dispatch<React.SetStateAction<boolean>>;

  // Ruler time selection
  rulerTimeSelection: { startTime: number; endTime: number } | null | undefined;
  spectralSelection: SpectralSelection | null;

  // Theme
  theme: ThemeTokens;

  // Canvas height
  canvasHeight: number;
  setCanvasHeight: React.Dispatch<React.SetStateAction<number>>;

  // Click ruler to start playback
  clickRulerToStartPlayback: boolean;

  // Punch point (roll-in recording indicator)
  punchPointPosition?: number | null;

  // Snap to grid
  snapEnabled?: boolean;

  // Mixer panel
  showMixer?: boolean;

  /** THE CUSTOMISE TOOLBARS PANEL — the tool bank, docked (2026-11-18):
   *  App owns whether it is open and draws its content (the tiles drag into
   *  App's toolbars); the panel docks left, right or in the drawer here */
  toolBank?: {
    isOpen: boolean;
    render: (placement: 'side' | 'bottom') => React.ReactNode;
    onClose: () => void;
  };

  /** THE FILES PANEL (2026-11-30): App owns its state and its content; it
   *  docks left, right or in the drawer here. `onDrop` also takes files
   *  dropped from the desktop, so it is there with the panel closed. */
  files?: {
    isOpen: boolean;
    render: (placement: 'side' | 'bottom') => React.ReactNode;
    onClose: () => void;
    onDrop: (items: AudioFileItem[], at: FilePlacement) => void;
    cache: DecodeCache;
  };

  /** The selection measure's style (Debug › Selection, 2026-11-19) */
  selectionMeasureStyle?: 'line' | 'dimension';

  // MuseHub marketplace modal — lifted to App.tsx so the project toolbar
  // can trigger it from outside the track UI.
  marketplaceModal: {
    open: boolean;
    trackIndex?: number;
    anchorRect?: DOMRect | null;
    replaceIndex?: number;
  };
  setMarketplaceModal: React.Dispatch<React.SetStateAction<{
    open: boolean;
    trackIndex?: number;
    anchorRect?: DOMRect | null;
    replaceIndex?: number;
  }>>;
}

const STYLE_FLEX_ROW_OVERFLOW: React.CSSProperties = { display: 'flex', flex: 1, overflow: 'hidden' };
const STYLE_FLEX_COL_OVERFLOW: React.CSSProperties = { flex: 1, display: 'flex', flexDirection: 'column' as const, overflow: 'hidden' };
const STYLE_ROW_NO_SHRINK: React.CSSProperties = { display: 'flex', flexDirection: 'row' as const, flexShrink: 0 };
const STYLE_RELATIVE_FLEX_OVERFLOW: React.CSSProperties = { position: 'relative', flex: 1, overflow: 'hidden' };
const STYLE_FULL_WIDTH_RELATIVE: React.CSSProperties = { width: '100%', position: 'relative' };
const STYLE_FLEX_ROW_OVERFLOW_HIDDEN: React.CSSProperties = { flex: 1, display: 'flex', flexDirection: 'row' as const, overflow: 'hidden' };

function dockZoneAt(
  x: number,
  y: number,
  _panel: DockPanelId,
  rect: DOMRect,
): 'left' | 'right' | 'bottom' | null {
  // Over the open drawer itself: the bottom (its panels pick the spot)
  const drawer = typeof document === 'undefined' ? null : document.querySelector('[data-bottom-drawer]')?.getBoundingClientRect();
  if (drawer && drawer.height > 0 && y >= drawer.top && y <= drawer.bottom && x >= drawer.left && x <= drawer.right) return 'bottom';
  if (y < rect.top || y > rect.bottom || x < rect.left || x > rect.right) return null;
  if (x <= rect.left + DOCK_ZONE_SIZE) return 'left';
  if (x >= rect.right - DOCK_ZONE_SIZE) return 'right';
  if (y >= rect.bottom - DOCK_ZONE_SIZE) return 'bottom';
  return null;
}

export function EditorLayout(props: EditorLayoutProps) {
  const { state, dispatch } = useTracks();
  // The selected automation lane, where and if it counts (2026-12-16)
  const selectedLane = selectedLaneOf(state);
  const {
    innerLeftToolbarDock,
    innerRightToolbarDock,
    master,
    activeMenuItem,
    trackMenuTriggerRef,
    scrollX, scrollY, onScroll, onTrackHeaderScroll,
    onCollapseTrack, onExpandTrack, onFitTrackToHeight, onResetTrackHeight,
    micMetering, onToggleMicMetering, inputMonitoring, onToggleInputMonitoring,
    scrollContainerRef, trackHeaderScrollRef,
    pixelsPerSecond, timelineWidth, timelineDuration, timelineFormat, bpm, beatsPerMeasure, noteValue,
    showRmsInWaveform, showQuickFadeHandles, controlPointStyle, spectrogramScale, showVerticalRulers, setShowVerticalRulers,
    isPlaying, setIsPlaying, trackMeterLevels, trackMeterPeaks, isMicMonitoring, recordingClipId,
    selectionAnchor, setSelectionAnchor, setControlPanelHasFocus,
    containerFocusedTrack, setContainerFocusedTrack,
    mouseCursorPosition, setMouseCursorPosition, mouseCursorY, setMouseCursorY, isOverTrack, setIsOverTrack,
    rulerTimeSelection, spectralSelection,
    theme, canvasHeight, setCanvasHeight,
    clickRulerToStartPlayback, punchPointPosition, snapEnabled,
    showMixer,
    toolBank,
    files,
  } = props;

  const {
    loopRegionEnabled, setLoopRegionEnabled, loopRegionStart, setLoopRegionStart, loopRegionEnd, setLoopRegionEnd,
    loopRegionInteracting, setLoopRegionInteracting, loopRegionHovering, setLoopRegionHovering,
  } = useLoopRegionContext();

  const { audioManagerRef, playbackStartTime, setPlaybackStartTime } = usePlayback();
  const { trackSelectionMode } = useEditingBehaviorPrefs();
  // Label text size — surfaced in the label track's context menu (global
  // preference; all label tracks share it).
  const { labelTextSizePt, trackPanelWidth, leftDockWidth, rightDockWidth, clipStyle, updatePreference: updateAppearancePreference } = useAppearancePrefs();
  const { operatingSystem } = useGeneralPrefs();
  const { setIsSpectrogramSettingsOpen, setIsPluginManagerOpen } = useDialogs();
  const {
    effectsPanel, setEffectsPanel, setEffectDialog, setEffectSelectorMenu,
    setClipContextMenu, setFadeContextMenu, setCrossfadeContextMenu, setTimeSelectionContextMenu, setTrackContextMenu, setTimelineRulerContextMenu,
    setTrackPanelContextMenu, setCanvasContextMenu,
    contextMenuClosedTimeRef,
  } = useContextMenus();

  const { playMidiNote, midiInstrument } = useAudioEngine();
  const { marketplaceModal, setMarketplaceModal } = props;
  // Pull MuseHub state (wallet, library, plugin-manager flags) from the
  // shared context so the picker, slot caret menus and marketplace modal all
  // stay in sync without prop-drilling.
  const {
    signedIn: museHubSignedIn,
    purchasedEffects,
    installedEffects,
    uninstalledIds,
    installingIds,
    disabledPluginIds,
    addToLibrary,
    uninstallEffect,
    startDownload,
  } = useMuseHub();
  const purchasedIds = React.useMemo(
    () => new Set(purchasedEffects.map((e) => e.id)),
    [purchasedEffects]
  );
  // Picker menu shown when "Effects" / "+" button is clicked. Categories of
  // installed effects appear as submenus; "Get effects…" opens the marketplace.
  const [effectPicker, setEffectPicker] = React.useState<{
    open: boolean;
    x: number;
    y: number;
    trackIndex?: number;
    anchorRect: DOMRect | null;
  }>({ open: false, x: 0, y: 0, anchorRect: null });
  const [drawerHeight, setDrawerHeight] = React.useState(376);
  // THE DRAWER'S PANELS (2026-11-10, "let me put Mixer and Effects side
  // by side NOT in the same panel. Like in MuseScore"): groups side by
  // side, each its own tabs; a tab is ACTIVATED by stamping it, and each
  // panel shows its latest-stamped open tab (utils/drawerGroups.ts)
  const [drawerGroups, setDrawerGroups] = React.useState<DrawerGroup[]>(DEFAULT_DRAWER_GROUPS);
  const [drawerStamps, setDrawerStamps] = React.useState<Partial<Record<DrawerTabId, number>>>({ mixer: 1 });
  const drawerStampRef = React.useRef(1);
  const drawerActiveTab: DrawerTabId = (Object.entries(drawerStamps) as Array<[DrawerTabId, number]>)
    .reduce<[DrawerTabId, number]>((best, e) => (e[1] > best[1] ? e : best), ['mixer', 0])[0];
  // (the one-active-tab setter the drawer had, kept for its callers: it
  // activates the tab in whichever panel holds it)
  const setDrawerActiveTab = React.useCallback<React.Dispatch<React.SetStateAction<DrawerTabId>>>((next) => {
    setDrawerStamps((stamps) => {
      const current = (Object.entries(stamps) as Array<[DrawerTabId, number]>)
        .reduce<[DrawerTabId, number]>((best, e) => (e[1] > best[1] ? e : best), ['mixer', 0])[0];
      const tab = typeof next === 'function' ? next(current) : next;
      drawerStampRef.current += 1;
      return { ...stamps, [tab]: drawerStampRef.current };
    });
  }, []);

  // Side docks — the left dock hosts Effects and (optionally) Macros as
  // tabs. The Macros panel opens floating by default; its tab's kebab menu
  // moves it between floating and the left/right docks.
  const {
    isMacrosPanelOpen, setIsMacrosPanelOpen,
    macrosPanelSide, setMacrosPanelSide,
  } = useMacros();
  // The Clip properties panel takes the same placements as Macros (2026-10-02)
  const {
    isClipPropertiesOpen, setIsClipPropertiesOpen,
    clipPropertiesSide, setClipPropertiesSide,
  } = useClipProperties();
  // ⌥⌘I toggles the panel (2026-10-07) — here, inside the provider
  useClipPropertiesHotkey();
  // ⌥⇧F opens the fades dialog on the focused clip (2026-10-13)
  useFadeDialogHotkey();
  // ⌥F / ⌥T / ⌥S / ⌥Enter from a TRACK: the clip under the playhead (2026-10-13)
  usePlayheadClipHotkeys();
  // F2 renames the clip or track you are on, and every selected one (2026-12-28)
  const rename = useRenameShortcut();
  const [masterBodyCap, setMasterBodyCap] = React.useState(MASTER_PANEL_DEFAULT_BODY);
  const masterBodyRef = React.useRef<HTMLDivElement>(null);
  const masterHeaderBodyRef = React.useRef<HTMLDivElement>(null);
  const [leftDockActiveTab, setLeftDockActiveTab] = React.useState<DockPanelId>('effects');
  const [leftDockTabOrder, setLeftDockTabOrder] = React.useState<Array<DockPanelId>>(['files', 'effects', 'mixer', 'macros', 'clip-properties', 'toolbars']);
  // Effects panel placement — docked left (the classic position), docked
  // right, in the BOTTOM DRAWER (2026-11-10, its sections side by side), or
  // floating in its own OS window, moved via its tab's kebab menu or by
  // dragging its tab/header.
  const [effectsPanelSide, setEffectsPanelSide] = React.useState<PanelSide>('left');
  // The right dock hosts Effects and/or Macros as tabs, mirroring the left
  const [rightDockActiveTab, setRightDockActiveTab] = React.useState<DockPanelId>('macros');
  const [rightDockTabOrder, setRightDockTabOrder] = React.useState<Array<DockPanelId>>(['files', 'effects', 'mixer', 'macros', 'clip-properties', 'toolbars']);
  // The MIXER's placement (2026-11-10, "let me put the mixer on left or
  // right"): the bottom drawer (where it always was), a side dock, or its
  // own OS window — its open state is still App's (showMixer)
  const [mixerPanelSide, setMixerPanelSide] = React.useState<PanelSide>('bottom');
  // The CUSTOMISE TOOLBARS panel's placement (2026-11-18): the drawer
  // first (its tiles want the width), a side dock — never a window
  const [toolBankSide, setToolBankSide] = React.useState<Exclude<PanelSide, 'window'>>('bottom');
  const [filesSide, setFilesSide] = React.useState<Exclude<PanelSide, 'window'>>('left');
  // Which tab's kebab menu is open. Closing a panel lives in this menu —
  // panel headers deliberately have no close button (2026-09-10).
  const [dockMenu, setDockMenu] = React.useState<{ x: number; y: number; tab: DockPanelId } | null>(null);

  const effectsOpen = activeMenuItem !== 'export' && !!effectsPanel?.isOpen;
  const effectsDockedLeft = effectsOpen && effectsPanelSide === 'left';
  const effectsDockedRight = effectsOpen && effectsPanelSide === 'right';
  const effectsDockedBottom = effectsOpen && effectsPanelSide === 'bottom';
  const effectsInWindow = effectsOpen && effectsPanelSide === 'window';
  const macrosDockedLeft = activeMenuItem !== 'export' && isMacrosPanelOpen && macrosPanelSide === 'left';
  const macrosDockedRight = activeMenuItem !== 'export' && isMacrosPanelOpen && macrosPanelSide === 'right';
  const macrosDockedBottom = activeMenuItem !== 'export' && isMacrosPanelOpen && macrosPanelSide === 'bottom';
  const macrosInWindow = activeMenuItem !== 'export' && isMacrosPanelOpen && macrosPanelSide === 'window';
  const propsOpen = activeMenuItem !== 'export' && isClipPropertiesOpen;
  const propsDockedLeft = propsOpen && clipPropertiesSide === 'left';
  const propsDockedRight = propsOpen && clipPropertiesSide === 'right';
  const propsDockedBottom = propsOpen && clipPropertiesSide === 'bottom';
  const propsInWindow = propsOpen && clipPropertiesSide === 'window';
  const mixerOpen = !!showMixer && activeMenuItem !== 'export';
  const mixerDockedLeft = mixerOpen && mixerPanelSide === 'left';
  const mixerDockedRight = mixerOpen && mixerPanelSide === 'right';
  const mixerDockedBottom = mixerOpen && mixerPanelSide === 'bottom';
  const mixerInWindow = mixerOpen && mixerPanelSide === 'window';
  const bankOpen = activeMenuItem !== 'export' && !!toolBank?.isOpen;
  const bankDockedLeft = bankOpen && toolBankSide === 'left';
  const bankDockedRight = bankOpen && toolBankSide === 'right';
  const bankDockedBottom = bankOpen && toolBankSide === 'bottom';
  const filesOpen = activeMenuItem !== 'export' && !!files?.isOpen;
  const filesDockedLeft = filesOpen && filesSide === 'left';
  const filesDockedRight = filesOpen && filesSide === 'right';
  const filesDockedBottom = filesOpen && filesSide === 'bottom';
  // The mixer is closed through App's listener, as the drawer always did
  const closeMixer = React.useCallback(() => { window.dispatchEvent(new CustomEvent('close-mixer-panel')); }, []);
  // The drawer's open tabs — what its panels show
  const drawerOpenIds = React.useMemo(() => {
    const ids = new Set<DrawerTabId>();
    if (mixerDockedBottom) ids.add('mixer');
    if (state.pianoRollOpen && state.pianoRollTrackIndex !== null) ids.add('piano-roll');
    if (effectsDockedBottom && effectsPanel) ids.add('effects');
    if (macrosDockedBottom) ids.add('macros');
    if (propsDockedBottom) ids.add('clip-properties');
    if (bankDockedBottom) ids.add('toolbars');
    if (filesDockedBottom) ids.add('files');
    return ids;
  }, [mixerDockedBottom, state.pianoRollOpen, state.pianoRollTrackIndex, effectsDockedBottom, effectsPanel, macrosDockedBottom, propsDockedBottom, bankDockedBottom, filesDockedBottom]);
  const moveDrawerTabTo = React.useCallback((tab: DrawerTabId, target: DrawerTarget) => {
    setDrawerGroups((groups) => moveDrawerTab(groups, tab, target));
    setDrawerActiveTab(tab);
  }, [setDrawerActiveTab]);

  // Auto-activate a dock tab when its panel opens (mirrors the bottom
  // drawer's useDrawerTabAutoSwitch behavior).
  React.useEffect(() => {
    if (!mixerOpen) return;
    if (mixerPanelSide === 'left') setLeftDockActiveTab('mixer');
    if (mixerPanelSide === 'right') setRightDockActiveTab('mixer');
    if (mixerPanelSide === 'bottom') setDrawerActiveTab('mixer');
  }, [mixerOpen, mixerPanelSide]); // eslint-disable-line react-hooks/exhaustive-deps
  React.useEffect(() => {
    if (effectsPanel?.isOpen && effectsPanelSide === 'left') setLeftDockActiveTab('effects');
    if (effectsPanel?.isOpen && effectsPanelSide === 'right') setRightDockActiveTab('effects');
    if (effectsPanel?.isOpen && effectsPanelSide === 'bottom') setDrawerActiveTab('effects');
  }, [effectsPanel?.isOpen, effectsPanelSide]);
  React.useEffect(() => {
    if (isMacrosPanelOpen && macrosPanelSide === 'left') setLeftDockActiveTab('macros');
    if (isMacrosPanelOpen && macrosPanelSide === 'right') setRightDockActiveTab('macros');
    if (isMacrosPanelOpen && macrosPanelSide === 'bottom') setDrawerActiveTab('macros');
  }, [isMacrosPanelOpen, macrosPanelSide]);
  React.useEffect(() => {
    if (isClipPropertiesOpen && clipPropertiesSide === 'left') setLeftDockActiveTab('clip-properties');
    if (isClipPropertiesOpen && clipPropertiesSide === 'right') setRightDockActiveTab('clip-properties');
    if (isClipPropertiesOpen && clipPropertiesSide === 'bottom') setDrawerActiveTab('clip-properties');
  }, [isClipPropertiesOpen, clipPropertiesSide]);
  React.useEffect(() => {
    if (toolBank?.isOpen && toolBankSide === 'left') setLeftDockActiveTab('toolbars');
    if (toolBank?.isOpen && toolBankSide === 'right') setRightDockActiveTab('toolbars');
    if (toolBank?.isOpen && toolBankSide === 'bottom') setDrawerActiveTab('toolbars');
  }, [toolBank?.isOpen, toolBankSide]); // eslint-disable-line react-hooks/exhaustive-deps
  React.useEffect(() => {
    if (!files?.isOpen) return;
    if (filesSide === 'left') setLeftDockActiveTab('files');
    if (filesSide === 'right') setRightDockActiveTab('files');
    if (filesSide === 'bottom') setDrawerActiveTab('files');
  }, [files?.isOpen, filesSide]); // eslint-disable-line react-hooks/exhaustive-deps

  const macrosTabDef: PanelHeaderTab = { id: 'macros', label: 'Macro manager' };
  const leftDockTabDefs: Record<DockPanelId, PanelHeaderTab> = {
    effects: { id: 'effects', label: 'Effects' },
    macros: macrosTabDef,
    'clip-properties': { id: 'clip-properties', label: DOCK_PANEL_LABELS['clip-properties'] },
    mixer: { id: 'mixer', label: DOCK_PANEL_LABELS.mixer },
    toolbars: { id: 'toolbars', label: DOCK_PANEL_LABELS.toolbars },
    files: { id: 'files', label: DOCK_PANEL_LABELS.files },
  };
  const openLeftDockIds = new Set<string>();
  if (mixerDockedLeft) openLeftDockIds.add('mixer');
  if (effectsDockedLeft) openLeftDockIds.add('effects');
  if (macrosDockedLeft) openLeftDockIds.add('macros');
  if (propsDockedLeft) openLeftDockIds.add('clip-properties');
  if (bankDockedLeft) openLeftDockIds.add('toolbars');
  if (filesDockedLeft) openLeftDockIds.add('files');
  const leftDockTabs: PanelHeaderTab[] = leftDockTabOrder
    .filter((id) => openLeftDockIds.has(id))
    .map((id) => leftDockTabDefs[id]);
  const activeLeftDockTab = leftDockTabs.find((t) => t.id === leftDockActiveTab)
    ? leftDockActiveTab
    : (leftDockTabs[0]?.id as DockPanelId | undefined);

  const openRightDockIds = new Set<string>();
  if (mixerDockedRight) openRightDockIds.add('mixer');
  if (effectsDockedRight) openRightDockIds.add('effects');
  if (macrosDockedRight) openRightDockIds.add('macros');
  if (propsDockedRight) openRightDockIds.add('clip-properties');
  if (bankDockedRight) openRightDockIds.add('toolbars');
  if (filesDockedRight) openRightDockIds.add('files');
  const rightDockTabs: PanelHeaderTab[] = rightDockTabOrder
    .filter((id) => openRightDockIds.has(id))
    .map((id) => leftDockTabDefs[id]);
  const activeRightDockTab = rightDockTabs.find((t) => t.id === rightDockActiveTab)
    ? rightDockActiveTab
    : (rightDockTabs[0]?.id as DockPanelId | undefined);

  const openDockMenu = (e: React.MouseEvent<HTMLButtonElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    setDockMenu({ x: rect.right, y: rect.bottom, tab: 'macros' });
  };

  const openEffectsDockMenu = (e: React.MouseEvent<HTMLButtonElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    setDockMenu({ x: rect.right, y: rect.bottom, tab: 'effects' });
  };

  const openMixerDockMenu = (e: React.MouseEvent<HTMLButtonElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    setDockMenu({ x: rect.right, y: rect.bottom, tab: 'mixer' });
  };

  const openClipPropertiesDockMenu = (e: React.MouseEvent<HTMLButtonElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    setDockMenu({ x: rect.right, y: rect.bottom, tab: 'clip-properties' });
  };

  const openLeftDockMenu = (e: React.MouseEvent<HTMLButtonElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    setDockMenu({ x: rect.right, y: rect.bottom, tab: activeLeftDockTab ?? 'macros' });
  };

  const openRightDockMenu = (e: React.MouseEvent<HTMLButtonElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    setDockMenu({ x: rect.right, y: rect.bottom, tab: activeRightDockTab ?? 'macros' });
  };

  // ── Drag-to-dock ────────────────────────────────────────────────────
  // While a floating panel's header is dragged, the candidate dock
  // zones light up along the editor row's edges; releasing over one
  // docks the panel there. Effects docks left/right; Macros also bottom
  // (the drawer).
  const editorRowRef = React.useRef<HTMLDivElement>(null);
  const [panelDrag, setPanelDrag] = React.useState<{
    panel: DockPanelId;
    zone: 'left' | 'right' | 'bottom' | null;
    rowRect: DOMRect;
    /** Over the bottom band with the drawer open: which of its panels */
    drawer?: DrawerDrop | null;
  } | null>(null);

  const dockDragMove = React.useCallback((panel: DockPanelId, x: number, y: number) => {
    const rowRect = editorRowRef.current?.getBoundingClientRect();
    if (!rowRect) return;
    const zone = dockZoneAt(x, y, panel, rowRect);
    setPanelDrag({ panel, zone, rowRect, drawer: zone === 'bottom' ? drawerDropAt(x) : null });
  }, []);

  const dockDragEnd = React.useCallback((panel: DockPanelId, x: number, y: number) => {
    const rowRect = editorRowRef.current?.getBoundingClientRect();
    setPanelDrag(null);
    if (!rowRect) return;
    const zone = dockZoneAt(x, y, panel, rowRect);
    if (!zone) return;
    // Into the drawer: beside or into the panel under the pointer
    if (zone === 'bottom') {
      const drop = drawerDropAt(x);
      if (drop) moveDrawerTabTo(panel, drop.target);
    }
    if (panel === 'mixer') {
      setMixerPanelSide(zone);
    } else if (panel === 'toolbars') {
      setToolBankSide(zone);
    } else if (panel === 'files') {
      setFilesSide(zone);
    } else if (panel === 'effects') {
      setEffectsPanelSide(zone);
    } else if (panel === 'macros') {
      setMacrosPanelSide(zone);
    } else {
      setClipPropertiesSide(zone);
    }
  }, [setMacrosPanelSide, setClipPropertiesSide, moveDrawerTabTo]);

  const handlePanelDragMove = (panel: DockPanelId) => (x: number, y: number) =>
    dockDragMove(panel, x, y);

  // Tear-off: dragging a dock tab vertically out of its header pops the
  // panel into its OS window mid-gesture — the PopoutPanel opens under
  // the pointer (continueDragFrom) and the drag continues seamlessly
  // into the zone-highlight/dock flow. The kebab menu items stay as the
  // discoverable path; the drag is the direct one.
  const [panelTearDrag, setPanelTearDrag] = React.useState<{
    panel: DockPanelId;
    clientX: number;
    clientY: number;
    screenX: number;
    screenY: number;
  } | null>(null);

  const handleDockTabTearOff = (
    tabId: string,
    e: { clientX: number; clientY: number; screenX: number; screenY: number; pointerId: number },
  ) => {
    // THE CUSTOMISE TOOLBARS PANEL DRAGS IN THE WINDOW (2026-11-18, "why
    // can't I drag to move customise toolbar panel to top/left/bottom?"): it
    // has no OS window to tear into, so its tab pulled out of the header
    // starts an in-window drag instead — the drag-to-dock zones light, a chip
    // of its name follows the pointer, and the release docks it there
    // (the Files panel too, 2026-11-30 — every windowless panel)
    if (tabId === 'toolbars' || tabId === 'files') {
      const panel: DockPanelId = tabId;
      const move = (ev: PointerEvent) => { setBankDragAt({ x: ev.clientX, y: ev.clientY, panel }); dockDragMove(panel, ev.clientX, ev.clientY); };
      const up = (ev: PointerEvent) => {
        document.removeEventListener('pointermove', move);
        document.removeEventListener('pointerup', up);
        document.body.removeAttribute('data-panel-drag');
        setBankDragAt(null);
        dockDragEnd(panel, ev.clientX, ev.clientY);
      };
      document.addEventListener('pointermove', move);
      document.addEventListener('pointerup', up);
      document.body.setAttribute('data-panel-drag', '');
      setBankDragAt({ x: e.clientX, y: e.clientY, panel });
      dockDragMove(panel, e.clientX, e.clientY);
      return;
    }
    if (tabId !== 'effects' && tabId !== 'macros' && tabId !== 'clip-properties' && tabId !== 'mixer') return;
    // Keep pointer events flowing to this document even when the cursor
    // leaves the app window mid-drag (the torn panel is an OS window)
    try { document.body.setPointerCapture(e.pointerId); } catch { /* jsdom / no capture */ }
    if (tabId === 'mixer') setMixerPanelSide('window');
    else if (tabId === 'effects') setEffectsPanelSide('window');
    else if (tabId === 'macros') setMacrosPanelSide('window');
    else setClipPropertiesSide('window');
    setPanelTearDrag({ panel: tabId, clientX: e.clientX, clientY: e.clientY, screenX: e.screenX, screenY: e.screenY });
  };

  /** Where a windowless panel's chip is while its tab is dragged */
  const [bankDragAt, setBankDragAt] = React.useState<{ x: number; y: number; panel: DockPanelId } | null>(null);

  const handlePopoutDragEnd = (panel: DockPanelId) => (x: number, y: number) => {
    setPanelTearDrag(null);
    dockDragEnd(panel, x, y);
  };

  // OS-window popouts join drag-to-dock too: PopoutPanel implements a
  // JS pointer-capture drag in its own header (not a native app-region
  // drag, which would starve the page of mouse events) and reports
  // positions already translated into this window's viewport — the
  // same space as the floating-panel drags. Docking happens ONLY on
  // pointer release.
  const canvasContainerRef = React.useRef<HTMLDivElement>(null);
  const timelineRulerRef = React.useRef<HTMLDivElement>(null);

  // Measured viewport width of the ruler wrapper. Passed to TimelineRuler
  // as `viewportWidth` so its canvas stays sharp on HiDPI displays — the
  // project-sized `width` is kept only for legacy scroll-extent math.
  const rulerViewportWidth = useMeasuredWidth(timelineRulerRef);

  // Tab order for ruler focus
  const { activeProfile } = useAccessibilityProfile();
  const isFlatNavigation = activeProfile.config.tabNavigation === 'sequential';
  const trackBase = useTabOrder('tracks');

  // Calculate ruler tab indices — one per track, -1 for label tracks
  const rulerTabIndices = React.useMemo(() =>
    state.tracks.map((track, i: number) => {
      if (track.type === 'label' || track.type === 'midi') return -1;
      return isFlatNavigation ? 0 : (trackBase + 3 + i * 4);
    }),
    [state.tracks, isFlatNavigation, trackBase],
  );

  useTimeSelectionTabHandler({ state, showVerticalRulers });

  useFlatNavTabRouter({ isFlatNavigation });

  // Auto-switch drawer active tab when panels open/close
  useDrawerTabAutoSwitch({ showMixer: mixerDockedBottom, pianoRollOpen: state.pianoRollOpen, drawerActiveTab, setDrawerActiveTab });

  // Auto-open/switch piano roll when a MIDI track is focused
  useAutoOpenPianoRoll({ state, dispatch });

  // Smooth-scroll piano roll to the selected clip's boundary area
  const { skipPianoRollScrollRef } = usePianoRollSmoothScroll({ state, dispatch });

  const [hoveredMidiClipId, setHoveredMidiClipId] = React.useState<number | null>(null);

  // Ruler flyout state
  const {
    rulerFlyout, setRulerFlyout, rulerTriggerRef, halfWave, setHalfWave,
    handleRulerContextMenu, openRulerFlyoutForTrack,
  } = useRulerFlyout({ tracks: state.tracks, scrollY });

  // Timeline-ruler wrapper interactions: keyboard nudge/escape/context-menu,
  // mouse-cursor time tracking, click-to-play, right-click context menu.
  const {
    onKeyDown: onRulerKeyDown, onMouseMove: onRulerMouseMove, onMouseLeave: onRulerMouseLeave,
    onClick: onRulerClick, onContextMenu: onRulerContextMenu,
  } = useTimelineRulerInteractions({
    timelineRulerRef,
    playheadPosition: state.playheadPosition,
    canvasSnap: state.canvasSnap,
    snapEnabled,
    timelineFormat,
    bpm,
    beatsPerMeasure,
    noteValue,
    pixelsPerSecond,
    scrollX,
    clickRulerToStartPlayback,
    tracks: state.tracks,
    timeSelection: state.timeSelection,
    setPlaybackStartTime,
    audioManagerRef,
    setIsPlaying,
    setMouseCursorPosition,
    setTimelineRulerContextMenu,
    dispatch,
  });

  // Per-track control-panel handlers (mute/solo, focus/reorder/nav,
  // menu/click/selection, tab-out routing) — see useTrackPanelHandlers.
  // `toggleScopeOrTrackSelection` is the single copy consumed by both the
  // TrackControlPanel `onToggleSelection` wiring below and Canvas's
  // `onContainerEnter` Cmd/Ctrl+Enter branch further down this file.
  const {
    toggleScopeOrTrackSelection,
    onMuteToggle: onTrackMuteToggle,
    onSoloToggle: onTrackSoloToggle,
    onEffectsClick: onTrackEffectsClick,
    onFocusChange: onTrackPanelFocusChange,
    onDragReorderDrop: onTrackDragReorderDrop,
    onDragReorderMove: onTrackDragReorderMove,
    onDragReorderEnd: onTrackDragReorderEnd,
    dragPreview: trackDragPreview,
    onReorderVertical: onTrackReorderVertical,
    onNavigateVertical: onTrackPanelNavigateVertical,
    onAddLabelClick: onTrackAddLabelClick,
    onMenuClick: onTrackMenuClick,
    onClick: onTrackPanelClick,
    onDoubleClick: onTrackPanelDoubleClick,
    onTripleClick: onTrackPanelTripleClick,
    onRangeSelection: onTrackRangeSelection,
    onTabOut: onTrackPanelTabOut,
    onShiftTabOut: onTrackPanelShiftTabOut,
  } = useTrackPanelHandlers({
    tracks: state.tracks,
    selectedTrackIndices: state.selectedTrackIndices,
    timeSelection: state.timeSelection,
    playheadPosition: state.playheadPosition,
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
  });

  // Each row's place in its groups — ONE layout, read by the panel
  // column and the ruler column here and recomputed identically by the
  // canvas (CanvasTrackList), so no two columns can disagree about
  // where a group ends.
  const groupLayout = React.useMemo(() => computeGroupLayout(state.tracks, 114), [state.tracks]);
  // Groups as the row menu names them. Nested groups carry their path
  // ("Drums ▸ Kick"): two groups may share a name at different levels.
  const groupChoices = React.useMemo(
    () => state.tracks.flatMap((t, index) => (t.type !== 'folder'
      ? []
      : [{
          index,
          folderId: t.id,
          name: [...ancestorFolders(state.tracks, index)].reverse().map((a) => a.name).concat(t.name).join(' ▸ '),
        }])),
    [state.tracks],
  );

  // ---------------------------------------------------------------------
  // Canvas track-callback stabilization: these used to be inline JSX arrows
  // on <Canvas>, recreated on every EditorLayout render — which is every
  // playhead tick during playback, defeating CanvasTrack's React.memo for
  // every row at 60 fps. Bodies are verbatim; deps are all tick-stable
  // (state.tracks / selection slices keep identity across SET_PLAYHEAD_POSITION).
  const handleClipMenuClick = React.useCallback((clipId: number, trackIndex: number, x: number, y: number, openedViaKeyboard?: boolean) => {
    setClipContextMenu({ isOpen: true, x, y, clipId, trackIndex, openedViaKeyboard });
  }, [setClipContextMenu]);

  // A right-click on a quick fade's handle opens the fade's own menu
  const handleFadeContextMenu = React.useCallback((clipId: number, trackIndex: number, side: 'in' | 'out', x: number, y: number) => {
    setFadeContextMenu({ isOpen: true, x, y, clipId, trackIndex, side });
  }, [setFadeContextMenu]);

  // …and on a crossfade's node, the crossfade's
  const handleCrossfadeContextMenu = React.useCallback((outgoingClipId: number, incomingClipId: number, trackIndex: number, x: number, y: number) => {
    setCrossfadeContextMenu({ isOpen: true, x, y, trackIndex, outgoingClipId, incomingClipId });
  }, [setCrossfadeContextMenu]);

  const handleTrackFocusChange = React.useCallback((_trackIndex: number, _hasFocus: boolean) => {
    // Track focus no longer follows clip focus —
    // each focus state stands on its own. The
    // container-focus path (onTrackContainerFocusChange)
    // is the only thing that sets focusedTrackIndex
    // now, so keyboard nav landing on the track row
    // itself still updates the side panel / ruler,
    // while landing on a clip leaves the track focus
    // state where it was.
    setControlPanelHasFocus(null);
  }, [setControlPanelHasFocus]);

  const handleTrackContainerFocusChange = React.useCallback((trackIndex: number, hasFocus: boolean) => {
    setContainerFocusedTrack(hasFocus ? trackIndex : null);
    if (hasFocus) {
      dispatch({ type: 'SET_FOCUSED_TRACK', payload: trackIndex });
    }
  }, [setContainerFocusedTrack, dispatch]);

  const handleEnterTrackPanel = React.useCallback((trackIndex: number) => {
    findFirstButtonInTrackControlPanel(document, trackIndex)?.focus();
  }, []);

  const handleContainerEnter = React.useCallback((trackIndex: number, modifiers: { metaKey: boolean; ctrlKey: boolean; shiftKey: boolean }) => {
    if (modifiers.shiftKey && !modifiers.metaKey && !modifiers.ctrlKey) {
      // Shift+Enter: range-select from anchor to this track. With an
      // active time range, extend the RANGE's row scope instead (the
      // reducer mirrors it) so the new rows get the regular
      // time-selection overlay, not the selected-outside-range tint.
      const anchor = selectionAnchor ?? (state.selectedTrackIndices.length > 0 ? state.selectedTrackIndices[0] : trackIndex);
      if (selectionAnchor === null) setSelectionAnchor(anchor);
      const start = Math.min(anchor, trackIndex);
      const end = Math.max(anchor, trackIndex);
      const newSelection: number[] = [];
      for (let i = start; i <= end; i++) newSelection.push(i);
      if (state.timeSelection) {
        dispatch({
          type: 'SET_TIME_SELECTION',
          payload: { ...state.timeSelection, tracks: newSelection },
        });
      } else {
        dispatch({ type: 'SET_SELECTED_TRACKS', payload: newSelection });
      }
    } else if (modifiers.metaKey || modifiers.ctrlKey) {
      toggleScopeOrTrackSelection(trackIndex);
    } else if (state.timeSelection) {
      // Plain Enter with an active time range DROPS the range and selects
      // the focused track (2026-10-14, "move the focus up to another
      // track and press enter: select the track, lose the time selection
      // rather than transferring it") — the header click's rule. Until
      // then it transferred the range to the focused track.
      dispatch({ type: 'SET_TIME_SELECTION', payload: null });
      dispatch({ type: 'SELECT_TRACK', payload: trackIndex });
      setSelectionAnchor(trackIndex);
    } else {
      // Plain Enter: select the track, or deselect if it's
      // already the sole selection (toggle-off).
      const isOnlySelection =
        state.selectedTrackIndices.length === 1 &&
        state.selectedTrackIndices[0] === trackIndex;
      if (isOnlySelection) {
        dispatch({ type: 'SET_SELECTED_TRACKS', payload: [] });
        setSelectionAnchor(null);
      } else {
        selectTrackExclusive(trackIndex, dispatch);
      }
    }
  }, [selectionAnchor, state.selectedTrackIndices, state.timeSelection, setSelectionAnchor, dispatch, toggleScopeOrTrackSelection]);

  const handleShiftTabFromTrack = React.useCallback((trackIndex: number) => {
    const prevIndex = trackIndex - 1;
    if (prevIndex < 0) {
      // First track — focus the timeline ruler
      timelineRulerRef.current?.focus();
      return;
    }
    // If rulers are visible and previous track is audio, focus its ruler
    if (showVerticalRulers && state.tracks[prevIndex]?.type !== 'label' && state.tracks[prevIndex]?.type !== 'midi') {
      const rulerEl = findTrackRulerByIndex(document, prevIndex);
      if (rulerEl) {
        rulerEl.focus();
        return;
      }
    }
    // Try previous track's last clip
    const lastClip = findLastClipInTrack(document, prevIndex);
    if (lastClip) {
      lastClip.focus();
      return;
    }
    // No clips — focus last button in previous track's panel
    findLastButtonInTrackControlPanel(document, prevIndex)?.focus();
  }, [showVerticalRulers, state.tracks]);

  const handleTabFromLastClip = React.useCallback((trackIndex: number) => {
    // Tab off the last clip → focus THIS track's
    // vertical ruler as the next stop in the
    // per-track flow: [header] → clip 1 → … →
    // clip N → [ruler] → [next header]. The
    // ruler's own onTabFromRuler picks up from
    // here and moves to the next track's panel.
    if (showVerticalRulers && state.tracks[trackIndex]?.type !== 'label' && state.tracks[trackIndex]?.type !== 'midi') {
      const rulerEl = findTrackRulerByIndex(document, trackIndex);
      if (rulerEl) {
        rulerEl.focus();
        return;
      }
    }
    // No ruler (hidden, or label/midi track) —
    // skip straight to the next track's control
    // panel.
    const nextIndex = trackIndex + 1;
    if (nextIndex < state.tracks.length) {
      const nextPanel = findTrackControlPanelByIndex(document, nextIndex);
      if (nextPanel) {
        const firstButton = nextPanel.querySelector<HTMLElement>('button');
        firstButton?.focus();
        return;
      }
      // Fall back to focusing the track container
      // if the panel can't be found.
      dispatch({ type: 'SET_FOCUSED_TRACK', payload: nextIndex });
      if (trackSelectionMode === 'follows-focus') {
        dispatch({ type: 'SELECT_TRACK', payload: nextIndex });
        setSelectionAnchor(nextIndex);
      }
      findTrackContainerByIndex(document, nextIndex)?.focus();
    } else {
      // Last track — focus first focusable child in selection toolbar
      findAfterTracksFocusTarget(document)?.focus();
    }
  }, [showVerticalRulers, state.tracks, trackSelectionMode, dispatch, setSelectionAnchor]);


  // The project's rate, the Rate ▸ menu's reading for a track with none
  // of its own (the clip properties panel reads the same)
  const engineSampleRate = React.useMemo(() => Tone.getContext().sampleRate, []);

  // Buffer zone below tracks so user can scroll content further up the
  // screen — kept through a Fit to height (scrollBufferFor)
  const viewportH = scrollContainerRef.current?.clientHeight || 0;
  const scrollBuffer = scrollBufferFor(canvasHeight, viewportH, state.tracks.length, CANVAS_TRACK_GAP);

  // THE MASTER (2026-12-17): its header beside its volume line, then its
  // effects' lanes — `masterBodyCap` px of them at most, scrolling inside.
  // The two halves (the header column's rows, the canvas column's lanes)
  // take one height; the canvas half scrolls, the header half is kept in
  // step. THE DIVIDER above it resizes the lanes' room while it shows
  // lanes, and the master's own row while it shows none.
  const masterLanesHeight = state.showMasterTrack ? masterLanesViewHeight(state) : 0;
  const masterBodyHeight = Math.min(masterLanesHeight, masterBodyCap);
  const masterShowsLanes = masterLanesHeight > 0;
  const masterSize = masterShowsLanes ? masterBodyHeight : state.masterTrackHeight;
  const resizeMaster = (size: number) => {
    if (masterShowsLanes) setMasterBodyCap(Math.max(MASTER_PANEL_MIN_BODY, Math.min(MASTER_PANEL_MAX_BODY, size)));
    else dispatch({ type: 'SET_MASTER_TRACK_HEIGHT', payload: size });
  };
  const resetMasterSize = () => {
    if (masterShowsLanes) setMasterBodyCap(MASTER_PANEL_DEFAULT_BODY);
    else dispatch({ type: 'SET_MASTER_TRACK_HEIGHT', payload: MASTER_TRACK_DEFAULT_HEIGHT });
  };
  React.useLayoutEffect(() => {
    if (masterHeaderBodyRef.current && masterBodyRef.current) masterHeaderBodyRef.current.scrollTop = masterBodyRef.current.scrollTop;
  });
  React.useEffect(() => {
    const rows = masterHeaderBodyRef.current;
    if (!rows) return;
    // A wheel over the rows scrolls the panel (they have no scrollbar of their own)
    const onWheel = (e: WheelEvent) => {
      if (e.ctrlKey || e.metaKey || !masterBodyRef.current) return;
      masterBodyRef.current.scrollTop += e.deltaY;
    };
    rows.addEventListener('wheel', onWheel, { passive: true });
    return () => rows.removeEventListener('wheel', onWheel);
  }, [state.showMasterTrack]);

  return (
    <div style={{ flex: 1, display: 'flex', flexDirection: 'column' as const, overflow: 'hidden' }}>
    <div ref={editorRowRef} className="editor-main-row" style={STYLE_FLEX_ROW_OVERFLOW}>
      {/* Left dock — Effects and Macros as tabs. Hidden on export tab. */}
      {leftDockTabs.length > 0 && (
        <DockPanel
          position="left"
          width={leftDockWidth}
          defaultWidth={240}
          onResizeEnd={(w) => updateAppearancePreference('leftDockWidth', Math.round(w))}
          minWidth={220}
          // (640, not 400, since the mixer docks here too — 2026-11-10)
          maxWidth={640}
          tabs={leftDockTabs}
          activeTabId={activeLeftDockTab ?? leftDockTabs[0].id}
          onTabChange={(tabId) => setLeftDockActiveTab(tabId as DockPanelId)}
          onTabReorder={(newTabs) => setLeftDockTabOrder(newTabs.map((t) => t.id) as Array<DockPanelId>)}
          onMenuClick={openLeftDockMenu}
          onTabTearOff={handleDockTabTearOff}
        >
          {activeLeftDockTab === 'effects' && effectsDockedLeft && effectsPanel && (
            <TrackEffectsPanel
              effectsPanel={effectsPanel}
              tracks={state.tracks}
              masterEffects={state.masterEffects}
              masterEffectsEnabled={state.masterEffectsEnabled}
              museHubSignedIn={museHubSignedIn}
              installedEffects={installedEffects}
              disabledPluginIds={disabledPluginIds}
              setEffectPicker={setEffectPicker}
              setEffectDialog={setEffectDialog}
              setEffectsPanel={setEffectsPanel}
              setMarketplaceModal={setMarketplaceModal}
            />
          )}
          {activeLeftDockTab === 'mixer' && mixerDockedLeft && (
            <MixerDockPanel state={state} theme={theme} trackMeterLevels={trackMeterLevels} audioManagerRef={audioManagerRef} setEffectSelectorMenu={setEffectSelectorMenu} master={master} vertical />
          )}
          {activeLeftDockTab === 'macros' && macrosDockedLeft && <MacrosDockPanel placement="start" />}
          {activeLeftDockTab === 'clip-properties' && propsDockedLeft && <ClipPropertiesDockPanel placement="start" />}
          {activeLeftDockTab === 'toolbars' && bankDockedLeft && toolBank?.render('side')}
          {activeLeftDockTab === 'files' && filesDockedLeft && files?.render('side')}
        </DockPanel>
      )}
      {/* The toolbar dock on the left panels' inner edge (2026-11-10) */}
      {innerLeftToolbarDock}

      {/* Track Control Side Panel - Hidden on export tab */}
      {activeMenuItem !== 'export' && (
        <TrackControlSidePanel
          os={operatingSystem}
          renameRequest={rename.trackRequest}
          // Drag the panel's right edge to resize it; the committed
          // width persists (2026-11-10).
          resizable
          width={trackPanelWidth}
          defaultWidth={280}
          minWidth={200}
          maxWidth={480}
          onResizeEnd={(w) => updateAppearancePreference('trackPanelWidth', Math.round(w))}
          trackHeights={state.tracks.map((_t, i) => effectiveTrackHeight(state.tracks, i, 114))}
          // AUTOMATION LANES (2026-12-15): the track menu's Add automation lane
          // adds an EMPTY lane; its header picks the parameter
          automation={{
            onAdd: (i) => dispatch({ type: 'ADD_AUTOMATION_LANE', payload: { trackIndex: i } }),
            // Hide / Show automation lanes: the lanes' heading row as menu items
            lanes: state.tracks.map((t) => {
              const lanes = t.automationLanes ?? [];
              if (lanes.length === 0) return undefined;
              return { count: lanes.length, collapsed: !!t.automationLanesCollapsed, hidden: lanes.filter((l) => l.hidden).length };
            }),
            onLanesShown: (i, shown) => dispatch({ type: 'SET_AUTOMATION_LANES_COLLAPSED', payload: { trackIndex: i, collapsed: !shown } }),
          }}
          // AUTOMATION LANES (2026-12-15): THE EXTENDED TRACK HEADER — each
          // track's visible lanes are rows of its header's own card; the
          // panel draws the card, this gives each row its controls
          // EACH LANE RESIZES by its bottom edge (44–400, the reducer's
          // clamp); a double-click on the edge puts it back to 64. The
          // view: not on the undo chain.
          onLaneResize={(i, laneId, height) => dispatch({ type: 'SET_AUTOMATION_LANE_HEIGHT', payload: { trackIndex: laneOwnerOf(i), laneId: Number(laneId), height } })}
          onLaneResizeReset={(i, laneId) => dispatch({ type: 'SET_AUTOMATION_LANE_HEIGHT', payload: { trackIndex: laneOwnerOf(i), laneId: Number(laneId), height: AUTOMATION_LANE_DEFAULT_HEIGHT } })}
          // LANES REORDER (2026-12-15): a drag of a lane's row, live, within
          // its track — one undo step for the whole drag (the undo gesture)
          onLaneMove={(i, laneId, beforeLaneId) => dispatch({
            type: 'MOVE_AUTOMATION_LANE',
            payload: { trackIndex: laneOwnerOf(i), laneId: Number(laneId), beforeLaneId: beforeLaneId === null ? null : Number(beforeLaneId) },
          })}
          onLaneMoveStart={() => dispatch({ type: 'BEGIN_UNDO_GESTURE' })}
          onLaneMoveEnd={() => dispatch({ type: 'END_UNDO_GESTURE' })}
          // A LANE IS SELECTED BY A CLICK ON ITS ROW (2026-12-16): its track
          // is selected with it (the header's own click ran first)
          onLaneSelect={(i, laneId) => dispatch({ type: 'SELECT_AUTOMATION_LANE', payload: { trackIndex: laneOwnerOf(i), laneId: Number(laneId) } })}
          // The master's lane is the footer's to the panel
          selectedLane={selectedLane && { trackIndex: selectedLane.trackIndex === MASTER_LANES ? FOOTER_LANES_INDEX : selectedLane.trackIndex, laneId: selectedLane.laneId }}
          // THE MASTER'S LANES: under its header, in the same dark block —
          // its Volume and its effects' parameters, none until asked for;
          // no heading row (its menu folds them), their controls in the
          // design system's dark theme
          footerLanes={master && state.showMasterTrack ? {
            height: masterLanesHeight,
            rows: state.masterLanesCollapsed ? [] : buildLaneRows({
              owner: MASTER_LANES,
              lanes: state.masterLanes,
              lanesCollapsed: false,
              automation: masterLaneAutomation(state),
              options: masterParamOptions(state),
              stackHeight: 0,
              dispatch,
            }).rows.map((row) => ({ ...row, content: <MasterDark>{row.content}</MasterDark> })),
          } : undefined}
          trackLanes={state.tracks.map((t, i) => {
            const all = t.automationLanes ?? [];
            if (all.length === 0 || t.type === 'folder') return undefined;
            // The heading row and a row per shown lane (`buildLaneRows`,
            // shared with the master's lanes): Volume, Pan, then each of
            // this track's effects' parameters
            return buildLaneRows({
              owner: i,
              lanes: all,
              lanesCollapsed: !!t.automationLanesCollapsed,
              automation: t.automation,
              options: automationParamOptions(t),
              stackHeight: laneStackHeight(t),
              dispatch,
            });
          })}
          dragPreview={trackDragPreview}
          // While a reorder drag is live the panel draws the PREVIEWED
          // list's groups, as the canvas does — the landing's levels
          // and floors, not the ones the rows started with.
          groupLayout={trackDragPreview?.layout ?? groupLayout}
          groupMenu={{
            groups: groupChoices.map(({ folderId, name }) => ({ folderId, name })),
            // A group can't join itself or anything inside it, and
            // nothing is offered the group it is already in.
            joinableFor: (i) => {
              const row = state.tracks[i];
              if (!row) return [];
              const own = row.type === 'folder'
                ? new Set([i, ...folderDescendantIndices(state.tracks, i)])
                : null;
              return groupChoices
                .filter((g) => g.folderId !== row.folderId && !own?.has(g.index))
                .map(({ folderId, name }) => ({ folderId, name }));
            },
            groupOf: (i) => state.tracks[i]?.folderId,
            isFolderRow: (i) => state.tracks[i]?.type === 'folder',
            // "Create group" on a row that is part of the current track
            // selection groups the WHOLE selection (the DAW convention:
            // a row action on a selected row acts on the selection).
            // On an unselected row it groups just that row. Folder rows
            // can't be members, so they drop out of the set.
            onCreateGroup: (i) => {
              const selected = state.selectedTrackIndices.filter((t) => state.tracks[t]?.type !== 'folder');
              const trackIndices = selected.includes(i) ? selected : [i];
              dispatch({ type: 'GROUP_TRACKS', payload: { trackIndices } });
            },
            onDuplicateGroup: (i) =>
              dispatch({ type: 'DUPLICATE_FOLDER', payload: { trackIndex: i } }),
            onDeleteGroupAndTracks: (i) => {
              // Reuses the battle-tested multi-delete (index remapping
              // for selection + time-selection scope) rather than a
              // bespoke folder delete
              const folder = state.tracks[i];
              if (!folder) return;
              // The whole subtree: groups inside it go with it
              const family = [i, ...folderDescendantIndices(state.tracks, i)];
              dispatch({ type: 'DELETE_TRACKS', payload: family });
            },
            onAddToGroup: (i, folderId) =>
              dispatch({ type: 'ADD_TRACK_TO_FOLDER', payload: { trackIndex: i, folderId } }),
            onRemoveFromGroup: (i) =>
              dispatch({ type: 'REMOVE_TRACK_FROM_FOLDER', payload: { trackIndex: i } }),
            onUngroup: (i) => dispatch({ type: 'UNGROUP_FOLDER', payload: { trackIndex: i } }),
          }}
          trackViewModes={state.tracks.map((t) => t.viewMode)}
          focusedTrackIndex={state.focusedTrackIndex}
          scrollRef={trackHeaderScrollRef}
          onScroll={onTrackHeaderScroll}
          // THE MASTER (2026-12-17), pinned under the list: the divider,
          // its own header, then its lanes' rows in a viewport as tall as
          // the canvas half's, scrolled with it — all in its own dark tone
          footerStyle={masterToneVars(theme)}
          footerHeader={master && (
            <>
              {state.showMasterTrack && <MasterDivider size={masterSize} onResize={resizeMaster} onResizeReset={resetMasterSize} />}
              <MasterHeader
                master={master}
                onOpenEffects={() => setEffectsPanel({
                  isOpen: true,
                  trackIndex: state.focusedTrackIndex ?? state.selectedTrackIndices[0] ?? 0,
                  left: 0, top: 0, height: 600, width: 240,
                })}
              />
            </>
          )}
          footerBodyHeight={masterBodyHeight}
          footerBodyRef={masterHeaderBodyRef}
          addTrackFlyoutFooter={(
            <span data-show-master-track="">
              <LabeledCheckbox
                label="Show master track"
                checked={state.showMasterTrack}
                onChange={(checked: boolean) => dispatch({ type: 'SET_SHOW_MASTER_TRACK', payload: checked })}
              />
            </span>
          )}
          onPanelContextMenu={(x, y) => setTrackPanelContextMenu({ isOpen: true, x, y })}
          onCollapseTrack={onCollapseTrack}
          micMetering={micMetering}
          onToggleMicMetering={onToggleMicMetering ? () => onToggleMicMetering() : undefined}
          inputMonitoring={inputMonitoring}
          onToggleInputMonitoring={onToggleInputMonitoring ? () => onToggleInputMonitoring() : undefined}
          onExpandTrack={onExpandTrack}
          onFitTrackToHeight={onFitTrackToHeight}
          onResetTrackHeight={onResetTrackHeight}
          bufferSpace={scrollBuffer}
          onTrackResize={(trackIndex, height, source) => {
            // SHIFT IS "EVERY TRACK" IN EVERY FAMILY (user decision
            // 2026-10-08, "Shift is a great perform-this-to-all
            // modifier"): CMD/CTRL+SHIFT+WHEEL resizes every track by the
            // SAME STEP, so tracks of different heights keep their
            // differences (the canvas takes the same gesture; its plain
            // Cmd+wheel is the horizontal zoom); SHIFT+DRAG on an edge
            // sets every track to the dragged height (it was Alt,
            // Ableton-style, until then). Without Shift: the wheel is
            // THAT track alone; a drag is the edge's track, or every
            // selected track when that track is selected — panels follow
            // live via ResizablePanel's external-height sync.
            if (source === 'wheel-shift') {
              const delta = height - (state.tracks[trackIndex]?.height || 114);
              state.tracks.forEach((t, index) => {
                dispatch({ type: 'UPDATE_TRACK_HEIGHT', payload: { index, height: Math.max(44, (t.height || 114) + delta) } });
              });
              setRulerFlyout(null);
              return;
            }
            const targets = source === 'wheel'
              ? [trackIndex]
              : source === 'drag-shift'
                ? state.tracks.map((_, i) => i)
                : state.selectedTrackIndices.includes(trackIndex)
                  ? state.selectedTrackIndices
                  : [trackIndex];
            targets.forEach((index) => {
              dispatch({ type: 'UPDATE_TRACK_HEIGHT', payload: { index, height } });
            });
            setRulerFlyout(null);
          }}
          onAddTrackType={(type: TrackType) => {
            const newTrack = buildNewTrack(type, state.tracks);
            dispatch({ type: 'ADD_TRACK', payload: newTrack });
          }}
          showMidiOption={true}
          onDeleteTrack={(trackIndex) => {
            const t = state.tracks[trackIndex];
            const hasContent = t
              && ((t.clips?.length ?? 0) > 0 || (t.midiClips?.length ?? 0) > 0);
            confirmTrackDelete(
              1,
              () => dispatch({ type: 'DELETE_TRACK', payload: trackIndex }),
              { skipDialog: !hasContent },
            );
          }}
          onDuplicateTrack={(trackIndex) => {
            const trackIndices = state.selectedTrackIndices.includes(trackIndex)
              ? [...state.selectedTrackIndices]
              : [trackIndex];

            const duplicatedTracks = buildDuplicatedTracks(trackIndices, state.tracks);
            duplicatedTracks.forEach((duplicatedTrack) => {
              dispatch({
                type: 'ADD_TRACK',
                payload: duplicatedTrack,
              });
            });
          }}
          // THE TRACK MENU'S MOVES (2026-10-29; up / down were empty stubs
          // until then): up and down are the header's Cmd+Arrow reorder;
          // top and bottom move the row to the list's ends, out of any group
          onMoveTrackUp={(trackIndex) => onTrackReorderVertical('up', trackIndex)}
          onMoveTrackDown={(trackIndex) => onTrackReorderVertical('down', trackIndex)}
          onMoveTrackToTop={(trackIndex) => {
            dispatch({ type: 'MOVE_TRACK', payload: { fromIndex: trackIndex, toIndex: 0, membership: { parentId: null } } });
          }}
          onMoveTrackToBottom={(trackIndex) => {
            dispatch({ type: 'MOVE_TRACK', payload: { fromIndex: trackIndex, toIndex: state.tracks.length, membership: { parentId: null } } });
          }}
          showVerticalRulers={showVerticalRulers}
          onToggleVerticalRulers={() => setShowVerticalRulers((on) => !on)}
          halfWave={halfWave}
          onHalfWaveChange={setHalfWave}
          // Format ▸ and Rate ▸ store on the track (the clip properties
          // panel shows the rate); Other…, Resample, Make stereo and the
          // meters are not built — the menu dims them
          trackSampleFormats={state.tracks.map((t) => t.sampleFormat)}
          onTrackSampleFormatChange={(trackIndex, sampleFormat) => {
            dispatch({ type: 'UPDATE_TRACK', payload: { index: trackIndex, track: { sampleFormat } } });
          }}
          trackSampleRates={state.tracks.map((t) => t.sampleRate)}
          defaultSampleRate={engineSampleRate}
          onTrackSampleRateChange={(trackIndex, sampleRate) => {
            dispatch({ type: 'UPDATE_TRACK', payload: { index: trackIndex, track: { sampleRate } } });
          }}
          onTrackViewChange={(trackIndex, viewMode) => {
            dispatch({ type: 'UPDATE_TRACK_VIEW', payload: { index: trackIndex, viewMode } });
          }}
          // Prefer the track's own color when it's set — falling back
          // to the first clip's color keeps the swatch showing the
          // right hue for legacy state where a user-picked colour
          // never made it into track.color.
          trackColors={state.tracks.map((t) => t.color ?? t.clips[0]?.color)}
          onTrackColorChange={(trackIndex, color) => {
            // Update the track's own colour too — handlePaste reads
            // state.tracks[destTrackIndex].color to stamp pasted clips,
            // so a track whose colour lives only on its clips would
            // stamp pastes with the stale palette default.
            dispatch({
              type: 'UPDATE_TRACK',
              payload: { index: trackIndex, track: { color } },
            });
            const track = state.tracks[trackIndex];
            track?.clips.forEach((clip) => {
              dispatch({
                type: 'UPDATE_CLIP',
                payload: { trackIndex, clipId: clip.id, updates: { color } },
              });
            });
          }}
          onSpectrogramSettings={() => {
            setIsSpectrogramSettingsOpen(true);
          }}
          labelTextSizePt={labelTextSizePt}
          onLabelTextSizeChange={(pt) => updateAppearancePreference('labelTextSizePt', pt)}
        >
          {state.tracks.map((track, index: number) => {
            let trackType: 'mono' | 'stereo' | 'label' | 'midi' | 'folder' = 'mono';
            if (track.type === 'folder') {
              trackType = 'folder';
            } else if (track.type === 'label') {
              trackType = 'label';
            } else if (track.type === 'midi') {
              trackType = 'midi';
            } else if (track.channelSplitRatio !== undefined) {
              trackType = 'stereo';
            }

            const trackHeight = track.height || 114;
            const automatedPan = automatedValue(track, 'pan', state.playheadPosition);
            let heightState: 'default' | 'truncated' | 'collapsed';
            if (trackHeight <= 44) {
              heightState = 'collapsed';
            } else if (trackHeight <= 82) {
              heightState = 'truncated';
            } else {
              heightState = 'default';
            }

            return (
              <MeteredTrackControlPanel
                key={track.id}
                // No lanes chevron in the header since 2026-12-16 ("I don't
                // like the folding chevron at the top of the track header"):
                // the lanes' own heading row folds them, `trackLanes[i].heading`
                // above. `TrackControlPanel.automationLanes` stays for a revert.
                trackName={track.name}
                trackType={trackType}
                icon={track.icon as any} // justified: Track.icon is a loose string; TrackControlPanel narrows to IconName at render
                onIconChange={(nextIcon) => {
                  dispatch({ type: 'UPDATE_TRACK', payload: { index, track: { icon: nextIcon } } });
                }}
                onRename={(newName) => {
                  // An F2 rename names every target at its end, below
                  if (rename.isRenamingTrack(index)) return;
                  dispatch({ type: 'UPDATE_TRACK', payload: { index, track: { name: newName } } });
                }}
                onRenameEnd={(committed, how) => rename.onTrackRenameEnd(index, committed, how)}
                volume={track.gain ?? 75}
                // THE PAN KNOB FOLLOWS ITS AUTOMATION (2026-12-15, "I was
                // expecting the pan knob … to move"): while the Pan curve
                // has points the knob shows the curve's value at the
                // playhead and does not turn — the curve has the pan
                pan={automatedPan !== undefined ? Math.round(automatedPan) : track.pan ?? 0}
                onVolumeChange={(value) => {
                  dispatch({ type: 'UPDATE_TRACK', payload: { index, track: { gain: value } } });
                }}
                onPanChange={(value) => {
                  if (automatedPan !== undefined) return;
                  dispatch({ type: 'UPDATE_TRACK', payload: { index, track: { pan: value } } });
                }}
                isMuted={track.muted ?? false}
                isSolo={track.soloed ?? false}
                trackIndex={index}
                isCollapsed={track.collapsed ?? false}
                onToggleCollapse={() => dispatch({ type: 'TOGGLE_FOLDER_COLLAPSED', payload: { trackIndex: index } })}
                indentLevel={(trackDragPreview?.layout ?? groupLayout)[index]?.depth ?? 0}
                groupPosition={(() => {
                  // Where this row sits in its family, so the group can
                  // wear ONE recessed background rounded at its ends
                  if (track.type === 'folder') return 'header' as const;
                  if (track.folderId === undefined) return undefined;
                  const next = state.tracks[index + 1];
                  return next?.folderId === track.folderId
                    ? ('member' as const)
                    : ('last-member' as const);
                })()}
                isFocused={state.focusedTrackIndex === index}
                containerFocused={containerFocusedTrack === index}
                onContainerFocusChange={(hasFocus) => handleTrackContainerFocusChange(index, hasFocus)}
                // THE MIC'S METER COMES FROM ITS STORE, in the row that shows
                // it (2026-12-09): the recording track, or the focused track
                // while the mic is monitored. Every other row gets the
                // playback meter, as before.
                micMeter={
                  (state.isRecording && state.recordingTrackIndex === index)
                  || (isMicMonitoring && state.focusedTrackIndex === index)
                }
                meterLevel={isPlaying ? trackMeterLevels.get(index) || 0 : 0}
                meterLevelLeft={isPlaying ? trackMeterLevels.get(index) || 0 : 0}
                meterLevelRight={isPlaying ? trackMeterLevels.get(index) || 0 : 0}
                meterRecentPeak={isPlaying ? trackMeterPeaks.get(index) : undefined}
                meterStyle="default"
                onMuteToggle={(e) => onTrackMuteToggle(e, index, track)}
                onSoloToggle={(e) => onTrackSoloToggle(e, index, track)}
                onEffectsClick={() => onTrackEffectsClick(index)}
                instruments={track.type === 'midi' ? MIDI_INSTRUMENTS : undefined}
                instrument={track.instrument}
                onInstrumentChange={track.type === 'midi' ? (id: string) => {
                  dispatch({ type: 'UPDATE_TRACK', payload: { index, track: { instrument: id } } });
                } : undefined}
                tabIndex={-1}
                onFocusChange={(hasFocus) => onTrackPanelFocusChange(hasFocus, index)}
                onDragReorderDrop={(clientY, clientX, startX) => onTrackDragReorderDrop(clientY, index, clientX, startX)}
                onDragReorderMove={(clientY, clientX, startX) => onTrackDragReorderMove(clientY, index, clientX, startX)}
                onDragReorderEnd={onTrackDragReorderEnd}
                onReorderVertical={(direction) => onTrackReorderVertical(direction, index)}
                onNavigateVertical={(direction, shiftKey) => onTrackPanelNavigateVertical(direction, shiftKey, index)}
                onAddLabelClick={() => onTrackAddLabelClick(index)}
                onMenuClick={(e) => onTrackMenuClick(e, index)}
                state={state.selectedTrackIndices.includes(index) ? 'active' : 'idle'}
                trackColor={trackColourEdge(track, index, theme, clipStyle)}
                height={heightState}
                trackHeight={trackHeight}
                onClick={() => onTrackPanelClick(index)}
                onDoubleClick={() => onTrackPanelDoubleClick(index)}
                onTripleClick={onTrackPanelTripleClick}
                onToggleSelection={() => toggleScopeOrTrackSelection(index)}
                onRangeSelection={() => onTrackRangeSelection(index)}
                onTabOut={() => onTrackPanelTabOut(index)}
                onShiftTabOut={() => onTrackPanelShiftTabOut(index)}
              />
            );
          })}
        </TrackControlSidePanel>
      )}

      {/* Timeline Ruler + Canvas Area */}
      <div style={STYLE_FLEX_COL_OVERFLOW}>
        {/* Timeline Ruler Row (with fixed vertical ruler header) */}
        <div style={STYLE_ROW_NO_SHRINK}>
          {/* Timeline Ruler - Fixed at top */}
          <div
            ref={canvasContainerRef}
            style={STYLE_RELATIVE_FLEX_OVERFLOW}
          >
            <div
              ref={timelineRulerRef}
              tabIndex={useTabOrder('timeline-ruler')}
              role="region"
              aria-label="Timeline ruler"
              onKeyDown={onRulerKeyDown}
              style={STYLE_FULL_WIDTH_RELATIVE}
              onMouseMove={onRulerMouseMove}
              onMouseLeave={onRulerMouseLeave}
              onClick={onRulerClick}
              onContextMenu={onRulerContextMenu}
            >
              <TimelineRuler
                pixelsPerSecond={pixelsPerSecond}
                scrollX={scrollX}
                totalDuration={timelineDuration}
                width={timelineWidth}
                viewportWidth={rulerViewportWidth || undefined}
                height={40}
                timeSelection={rulerTimeSelection}
                spectralSelection={spectralSelection}
                selectionColor="rgba(112, 181, 255, 0.5)"
                cursorPosition={mouseCursorPosition}
                timeFormat={timelineFormat}
                bpm={bpm}
                beatsPerMeasure={beatsPerMeasure}
                noteValue={noteValue}
                loopRegionEnabled={loopRegionEnabled}
                loopRegionStart={loopRegionStart}
                loopRegionEnd={loopRegionEnd}
                onLoopRegionChange={(start, end) => {
                  setLoopRegionStart(start);
                  setLoopRegionEnd(end);
                }}
                onLoopRegionInteracting={setLoopRegionInteracting}
                onLoopRegionEnabledToggle={() => setLoopRegionEnabled(!loopRegionEnabled)}
                onLoopRegionHoverChange={setLoopRegionHovering}
              />
              {/* Loop region stalks in ruler */}
              {loopRegionStart !== null && loopRegionEnd !== null && (loopRegionInteracting || loopRegionHovering) && loopRegionEnabled && (
                <LoopRegionStalks
                  loopRegionStart={loopRegionStart}
                  loopRegionEnd={loopRegionEnd}
                  loopRegionEnabled={loopRegionEnabled}
                  pixelsPerSecond={pixelsPerSecond}
                  height="40px"
                  theme={theme}
                />
              )}
              {/* Punch point indicator in ruler */}
              {punchPointPosition != null && (
                <PunchPointIndicator
                  punchPointPosition={punchPointPosition}
                  pixelsPerSecond={pixelsPerSecond}
                  height="100%"
                />
              )}
              {/* Playhead icon only in ruler */}
              <PlayheadCursor
                position={state.playheadPosition}
                pixelsPerSecond={pixelsPerSecond}
                height={0}
                showTopIcon={true}
                iconTopOffset={24}
                scrollX={scrollX}
                onPositionChange={(newPosition) => {
                  let pos = newPosition;
                  if (snapEnabled) {
                    pos = snapToGrid(pos, {
                      timeFormat: timelineFormat,
                      bpm,
                      beatsPerMeasure,
                      noteValue,
                      snap: state.canvasSnap,
                      pixelsPerSecond,
                    });
                  }
                  dispatch({ type: 'SET_PLAYHEAD_POSITION', payload: pos });
                  const audioManager = audioManagerRef.current;
                  if (audioManager.getIsPaused()) {
                    audioManager.seek(pos);
                  }
                }}
                minPosition={0}
              />
            </div>
          </div>

          {/* Fixed Vertical Ruler Header (next to timeline ruler) —
              sits in the top-right corner where the timeline ruler
              meets the vertical amplitude ruler. Colour-matched to
              the timeline rail so the whole top strip reads as one
              continuous surface. */}
          {showVerticalRulers && (
            <div style={{
              width: '64px',
              height: '40px',
              flexShrink: 0,
              backgroundColor: theme.background.panel.timeline,
              borderLeft: `1px solid ${theme.border.onElevated}`,
              borderBottom: `1px solid ${theme.border.onElevated}`,
            }} />
          )}
        </div>

        {/* Canvas + Scrollable Vertical Rulers Row */}
        <div style={STYLE_FLEX_ROW_OVERFLOW_HIDDEN}>
          {/* Canvas wrapper for custom scrollbars */}
          <div style={STYLE_RELATIVE_FLEX_OVERFLOW}>
            {/* Scrollable Canvas area */}
            <div
              ref={scrollContainerRef}
              onScroll={onScroll}
              className="canvas-scroll-container"
              tabIndex={-1}
              style={{
                width: '100%',
                height: '100%',
                overflow: 'auto',
                backgroundColor: theme.background.canvas.default,
                cursor: 'text',
                scrollbarWidth: 'none',
                msOverflowStyle: 'none',
                overscrollBehavior: 'none',
              } as React.CSSProperties}
              onMouseMove={(e) => {
                if (scrollContainerRef.current) {
                  const rect = scrollContainerRef.current.getBoundingClientRect();
                  const x = e.clientX - rect.left + scrollX;
                  const y = e.clientY - rect.top + scrollY;
                  const CLIP_CONTENT_OFFSET = 12;
                  const timePosition = (x - CLIP_CONTENT_OFFSET) / 100;
                  setMouseCursorPosition(timePosition >= 0 ? timePosition : undefined);
                  setMouseCursorY(y >= 0 ? y : undefined);

                  const TRACK_GAP = 2;
                  const CLIP_HEADER_HEIGHT = 20;
                  let overTrack = false;
                  let currentY = 0;

                  for (let i = 0; i < state.tracks.length; i++) {
                    const trackHeight = effectiveTrackHeight(state.tracks, i, 114);
                    if (trackHeight === 0) continue;
                    if (
                      state.tracks[i].type !== 'folder'
                      && y >= currentY + CLIP_HEADER_HEIGHT && y < currentY + trackHeight
                    ) {
                      overTrack = true;
                      break;
                    }
                    currentY += trackHeight + TRACK_GAP;
                  }

                  setIsOverTrack(overTrack);
                }
              }}
              onMouseLeave={() => {
                setMouseCursorPosition(undefined);
                setMouseCursorY(undefined);
                setIsOverTrack(false);
              }}
            >
              {/* scrollBuffer now lives inside the Canvas component
                  (passed as bottomBuffer) so beat/measure gridlines
                  extend through that empty area below the last track
                  instead of stopping where the canvas-container ends. */}
              <div style={{ minWidth: `${timelineWidth}px`, position: 'relative', cursor: 'text' }}>
                <ThemeProvider theme={theme}>
                  <RenameContext.Provider value={rename.context}>
                  <Canvas
                    pixelsPerSecond={pixelsPerSecond}
                    width={timelineWidth}
                    leftPadding={12}
                    snap={state.canvasSnap}
                    snapEnabled={snapEnabled}
                    onFilesDrop={files?.onDrop}
                    fileDecodeCache={files?.cache}
                    showRmsInWaveform={showRmsInWaveform}
                    showQuickFadeHandles={showQuickFadeHandles}
                    trackDragPreview={trackDragPreview}
                    controlPointStyle={controlPointStyle}
                    viewportHeight={scrollContainerRef.current?.clientHeight || 0}
                    visibleLeft={scrollX}
                    selectionMeasureStyle={props.selectionMeasureStyle}
                    visibleWidth={rulerViewportWidth || scrollContainerRef.current?.clientWidth || 0}
                    bottomBuffer={scrollBuffer}
                    recordingClipId={recordingClipId}
                    selectionAnchor={selectionAnchor}
                    setSelectionAnchor={setSelectionAnchor}
                    bpm={bpm}
                    beatsPerMeasure={beatsPerMeasure}
                    noteValue={noteValue}
                    timeFormat={timelineFormat}
                    onClipMenuClick={handleClipMenuClick}
                    onFadeContextMenu={handleFadeContextMenu}
                    onCrossfadeContextMenu={handleCrossfadeContextMenu}
                    onTimeSelectionMenuClick={(x, y, trackIndex) => {
                      const timeSinceClosed = Date.now() - contextMenuClosedTimeRef.current;
                      if (timeSinceClosed > 300) {
                        const track = trackIndex !== undefined ? state.tracks[trackIndex] : undefined;
                        setTimeSelectionContextMenu({ isOpen: true, x, y, trackIndex, trackType: track?.type });
                      }
                    }}
                    onCanvasMenuClick={(x, y, trackIndex, time) => {
                      if (Date.now() - contextMenuClosedTimeRef.current > 300) {
                        setCanvasContextMenu({ isOpen: true, x, y, trackIndex, time });
                      }
                    }}
                    onTrackFocusChange={handleTrackFocusChange}
                    onTrackContainerFocusChange={handleTrackContainerFocusChange}
                containerFocusedTrack={containerFocusedTrack}
                    onEnterTrackPanel={handleEnterTrackPanel}
                    onContainerEnter={handleContainerEnter}
                    onShiftTabFromTrack={handleShiftTabFromTrack}
                    onTabFromLastClip={handleTabFromLastClip}
                    onMidiClipDoubleClick={(trackIndex, clipIndex) => {
                      dispatch({ type: 'SET_PIANO_ROLL_OPEN', payload: { open: true, trackIndex, clipIndex } });
                    }}
                    hoveredMidiClipId={hoveredMidiClipId}
                    onHoverMidiClip={setHoveredMidiClipId}
                    onHeightChange={setCanvasHeight}
                    spectrogramScale={spectrogramScale}
                  />
                  </RenameContext.Provider>
                </ThemeProvider>
                {/* Playhead stalk only (no icon) */}
                <PlayheadCursor
                  position={state.playheadPosition}
                  pixelsPerSecond={pixelsPerSecond}
                  height={Math.max(canvasHeight + scrollBuffer, viewportH)}
                  showTopIcon={false}
                />
                {/* Punch point indicator (roll-in recording) */}
                {punchPointPosition != null && (
                  <PunchPointIndicator
                    punchPointPosition={punchPointPosition}
                    pixelsPerSecond={pixelsPerSecond}
                    height={Math.max(canvasHeight + scrollBuffer, viewportH)}
                  />
                )}
                {/* Playback-start marker — ghost line at the position the
                    current playback run started from; Space returns here */}
                {playbackStartTime != null && (
                  <PlaybackStartIndicator
                    playbackStartTime={playbackStartTime}
                    pixelsPerSecond={pixelsPerSecond}
                    height={Math.max(canvasHeight + scrollBuffer, viewportH)}
                  />
                )}
                {/* Loop region stalks */}
                {loopRegionStart !== null && loopRegionEnd !== null && (loopRegionInteracting || loopRegionHovering) && loopRegionEnabled && (
                  <LoopRegionStalks
                    loopRegionStart={loopRegionStart}
                    loopRegionEnd={loopRegionEnd}
                    loopRegionEnabled={loopRegionEnabled}
                    pixelsPerSecond={pixelsPerSecond}
                    height={`${Math.max(canvasHeight + scrollBuffer, viewportH)}px`}
                    theme={theme}
                  />
                )}
              </div>
            </div>

            {/* Custom Scrollbars */}
            <CustomScrollbar
              contentRef={scrollContainerRef}
              orientation="horizontal"
              height={20}
              className="custom-scrollbar--canvas-horizontal"
            />
            <CustomScrollbar
              contentRef={scrollContainerRef}
              orientation="vertical"
              width={20}
              className="custom-scrollbar--canvas-vertical"
            />
          </div>

          {/* Vertical Amplitude Rulers */}
          {showVerticalRulers && (
            <div onContextMenu={handleRulerContextMenu} style={{ display: 'flex', flexShrink: 0 }}>
              <VerticalRulerPanel
                tracks={state.tracks.map((track, index: number) => ({
                  id: track.id.toString(),
                  height: effectiveTrackHeight(state.tracks, index, 114),
                  naturalHeight: track.type === 'folder' ? FOLDER_ROW_HEIGHT : (track.height || 114) + laneStackHeight(track),
                  // The lanes' heading row: a blank cell level with it
                  lanesHeading: track.type !== 'folder' && (track.automationLanes ?? []).length > 0 ? AUTOMATION_LANES_HEADING_HEIGHT : undefined,
                  lanes: track.type === 'folder' || track.automationLanesCollapsed ? undefined : (track.automationLanes ?? [])
                    .filter((l) => !l.hidden)
                    .map((l) => {
                      // An effect parameter's lane: its own range, the maximum at the top
                      const info = l.param ? laneParamInfo(track, l.param) : null;
                      return {
                        height: l.height || AUTOMATION_LANE_DEFAULT_HEIGHT,
                        selected: selectedLane?.trackIndex === index && selectedLane.laneId === l.id,
                        kind: info ? info.kind : 'none' as const,
                        ...(info?.kind === 'linear' ? { min: info.min, max: info.max } : {}),
                      };
                    }),
                  endPad: (groupLayout[index]?.closing ?? 0) * GROUP_END_PAD,
                  selected: state.selectedTrackIndices.includes(index),
                  focused: state.focusedTrackIndex === index,
                  containerFocused: containerFocusedTrack === index,
                  stereo: track.channelSplitRatio !== undefined,
                  viewMode: track.viewMode,
                  trackType: track.type,
                  channelSplitRatio: track.channelSplitRatio,
                  waveformRulerFormat: track.waveformRulerFormat,
                  spectrogramScale: track.spectrogramScale,
                  minFreq: track.spectrogramMinFreq,
                  maxFreq: track.spectrogramMaxFreq,
                }))}
                width={64}
                headerHeight={0}
                scrollY={scrollY}
                cursorY={isOverTrack ? mouseCursorY : undefined}
                rulerTabIndices={rulerTabIndices}
                onTabFromRuler={(trackIndex) => {
                  // Tab off the ruler → focus the NEXT track's
                  // container (.track div). The per-track flow is
                  // [header] → clips → [ruler] → [next track row],
                  // from which the user can then Tab into that
                  // track's own header / clips as they wish.
                  let nextIndex = trackIndex + 1;
                  // Skip label / midi tracks (they have no focusable ruler)
                  while (nextIndex < state.tracks.length && (state.tracks[nextIndex].type === 'label' || state.tracks[nextIndex].type === 'midi')) {
                    nextIndex++;
                  }
                  if (nextIndex < state.tracks.length) {
                    // Move all three focus signals to the next track:
                    // blue outline (focusedTrackIndex), selection
                    // (in follows-focus mode), and DOM focus.
                    dispatch({ type: 'SET_FOCUSED_TRACK', payload: nextIndex });
                    if (trackSelectionMode === 'follows-focus') {
                      dispatch({ type: 'SELECT_TRACK', payload: nextIndex });
                      setSelectionAnchor(nextIndex);
                    }
                    findTrackContainerByIndex(document, nextIndex)?.focus();
                  } else {
                    // Focus first focusable child in selection toolbar
                    findAfterTracksFocusTarget(document)?.focus();
                  }
                }}
                onShiftTabFromRuler={(trackIndex) => {
                  // Focus same track's last clip, or panel last button if no clips
                  const lastClip = findLastClipInTrack(document, trackIndex);
                  if (lastClip) {
                    lastClip.focus();
                    return;
                  }
                  // No clips — focus last button in this track's panel
                  findLastButtonInTrackControlPanel(document, trackIndex)?.focus();
                }}
                onRulerNavigateVertical={(trackIndex, direction) => {
                  // Find next audio track's ruler in the given direction (skip label tracks)
                  let target = trackIndex + direction;
                  while (target >= 0 && target < state.tracks.length) {
                    if (state.tracks[target].type !== 'label' && state.tracks[target].type !== 'midi') {
                      const rulerEl = findTrackRulerByIndex(document, target);
                      if (rulerEl) {
                        dispatch({ type: 'SET_FOCUSED_TRACK', payload: target });
                        // Focus the ruler with preventScroll — the ruler
                        // panel positions itself via CSS transform driven
                        // by scrollY, not native scrolling, so a default
                        // scroll-into-view would shift the ruler column
                        // out of alignment with the tracks. Instead we
                        // scroll the canvas container manually; its
                        // scrollY prop then flows back into the ruler
                        // transform on the next render.
                        rulerEl.focus({ preventScroll: true });
                        const scrollEl = scrollContainerRef.current;
                        if (scrollEl) {
                          const trackTop = state.tracks
                            .slice(0, target)
                            .reduce((sum, _t, i) => sum + effectiveTrackStride(state.tracks, i, 114, 2), 0);
                          const trackHeight = effectiveTrackHeight(state.tracks, target, 114);
                          const viewportTop = scrollEl.scrollTop;
                          const viewportBottom = viewportTop + scrollEl.clientHeight;
                          if (trackTop < viewportTop) {
                            scrollEl.scrollTop = Math.max(0, trackTop - 8);
                          } else if (trackTop + trackHeight > viewportBottom) {
                            scrollEl.scrollTop = trackTop + trackHeight - scrollEl.clientHeight + 8;
                          }
                        }
                        return;
                      }
                    }
                    target += direction;
                  }
                }}
                onRulerActivate={(trackIndex, rect) => {
                  openRulerFlyoutForTrack(trackIndex, rect);
                }}
                onRulerFocus={(trackIndex) => {
                  dispatch({ type: 'SET_FOCUSED_TRACK', payload: trackIndex });
                  setControlPanelHasFocus(null);
                  // Ruler lives outside .canvas-scroll-container, so
                  // scrollIntoViewIfNeeded can't find a scroll parent
                  // for it. Instead, scroll the canvas to the matching
                  // track row — the ruler translates with scrollY and
                  // follows along. Matches the wrapper's scroll feel:
                  // smooth, with the track top landing TOP_OFFSET below
                  // the viewport top in both directions.
                  if (isFlatNavigation) {
                    const scrollEl = scrollContainerRef.current;
                    if (scrollEl) {
                      const TOP_OFFSET = 80;
                      const BOTTOM_PAD = 24;
                      const trackTop = state.tracks
                        .slice(0, trackIndex)
                        .reduce((sum: number, t) => sum + ((t.height || 114) + 2), 0);
                      const trackHeight = state.tracks[trackIndex]?.height || 114;
                      const viewportTop = scrollEl.scrollTop;
                      const viewportBottom = viewportTop + scrollEl.clientHeight;
                      const isAboveBand = trackTop < viewportTop + TOP_OFFSET;
                      const isBelowBand = trackTop + trackHeight > viewportBottom - BOTTOM_PAD;
                      if (isAboveBand || isBelowBand) {
                        scrollEl.scrollTo({
                          top: Math.max(0, trackTop - TOP_OFFSET),
                          behavior: 'smooth',
                        });
                      }
                    }
                  }
                }}
              />
            </div>
          )}

          {/* Ruler Flyout */}
          {rulerFlyout && (
            <RulerFlyout
              isOpen={rulerFlyout.isOpen}
              onClose={() => setRulerFlyout(null)}
              triggerRef={rulerTriggerRef as React.RefObject<HTMLElement>}
              x={rulerFlyout.x}
              y={rulerFlyout.y}
              mode={rulerFlyout.mode}
              rulerFormat={state.tracks[rulerFlyout.trackIndex]?.waveformRulerFormat ?? 'linear-amp'}
              onRulerFormatChange={(format: WaveformRulerFormat) => {
                dispatch({ type: 'UPDATE_TRACK_RULER_FORMAT', payload: { index: rulerFlyout.trackIndex, format } });
              }}
              halfWave={halfWave}
              onHalfWaveChange={setHalfWave}
              spectrogramScale={state.tracks[rulerFlyout.trackIndex]?.spectrogramScale ?? spectrogramScale}
              onSpectrogramScaleChange={(scale: SpectrogramScale) => {
                dispatch({ type: 'UPDATE_TRACK_SPECTROGRAM_SCALE', payload: { index: rulerFlyout.trackIndex, scale } });
              }}
              minFreq={state.tracks[rulerFlyout.trackIndex]?.spectrogramMinFreq}
              onMinFreqChange={(freq: number) => {
                dispatch({ type: 'UPDATE_TRACK_SPECTROGRAM_FREQ', payload: { index: rulerFlyout.trackIndex, minFreq: freq } });
              }}
              maxFreq={state.tracks[rulerFlyout.trackIndex]?.spectrogramMaxFreq}
              onMaxFreqChange={(freq: number) => {
                dispatch({ type: 'UPDATE_TRACK_SPECTROGRAM_FREQ', payload: { index: rulerFlyout.trackIndex, maxFreq: freq } });
              }}
            />
          )}
        </div>
        {/* THE MASTER's other half, pinned under the canvas: its divider,
            its volume line and its effects' lanes */}
        <MasterLaneSlot
          pixelsPerSecond={pixelsPerSecond}
          contentWidth={timelineWidth}
          scrollLeft={scrollX}
          rulerWidth={showVerticalRulers ? 64 : 0}
          size={masterSize}
          bodyHeight={masterBodyHeight}
          bodyRef={masterBodyRef}
          // The header half's rows follow this half's scroll
          onBodyScroll={(top) => { if (masterHeaderBodyRef.current) masterHeaderBodyRef.current.scrollTop = top; }}
          onResize={resizeMaster}
          onResizeReset={resetMasterSize}
        />

      </div>

      {/* Right dock — Effects and Macros as tabs, mirroring the left.
          Hidden on export tab. */}
      {/* The toolbar dock on the right panels' inner edge (2026-11-10) */}
      {innerRightToolbarDock}
      {rightDockTabs.length > 0 && (
        <DockPanel
          position="right"
          width={rightDockWidth}
          defaultWidth={280}
          onResizeEnd={(w) => updateAppearancePreference('rightDockWidth', Math.round(w))}
          minWidth={220}
          maxWidth={640}
          tabs={rightDockTabs}
          activeTabId={activeRightDockTab ?? rightDockTabs[0].id}
          onTabChange={(tabId) => setRightDockActiveTab(tabId as DockPanelId)}
          onTabReorder={(newTabs) => setRightDockTabOrder(newTabs.map((t) => t.id) as Array<DockPanelId>)}
          onMenuClick={openRightDockMenu}
          onTabTearOff={handleDockTabTearOff}
        >
          {activeRightDockTab === 'effects' && effectsDockedRight && effectsPanel && (
            <TrackEffectsPanel
              effectsPanel={effectsPanel}
              tracks={state.tracks}
              masterEffects={state.masterEffects}
              masterEffectsEnabled={state.masterEffectsEnabled}
              museHubSignedIn={museHubSignedIn}
              installedEffects={installedEffects}
              disabledPluginIds={disabledPluginIds}
              setEffectPicker={setEffectPicker}
              setEffectDialog={setEffectDialog}
              setEffectsPanel={setEffectsPanel}
              setMarketplaceModal={setMarketplaceModal}
            />
          )}
          {activeRightDockTab === 'mixer' && mixerDockedRight && (
            <MixerDockPanel state={state} theme={theme} trackMeterLevels={trackMeterLevels} audioManagerRef={audioManagerRef} setEffectSelectorMenu={setEffectSelectorMenu} master={master} vertical />
          )}
          {activeRightDockTab === 'macros' && macrosDockedRight && <MacrosDockPanel placement="end" />}
          {activeRightDockTab === 'clip-properties' && propsDockedRight && <ClipPropertiesDockPanel placement="end" />}
          {activeRightDockTab === 'toolbars' && bankDockedRight && toolBank?.render('side')}
          {activeRightDockTab === 'files' && filesDockedRight && files?.render('side')}
        </DockPanel>
      )}
    </div>

    {/* Dock-zone highlights — visible while a floating panel is being
        dragged. Un-hovered zones show a subtle band affordance; the
        HOVERED zone previews the panel's actual docked footprint (full
        row height at the dock's width — per Alexander's build mockup),
        so "drop to dock here" also says exactly WHERE it will land. */}
    {bankDragAt && (
      <div
        aria-hidden="true"
        data-panel-drag-chip
        style={{
          position: 'fixed', left: bankDragAt.x + 12, top: bankDragAt.y + 12, zIndex: 9000, pointerEvents: 'none',
          padding: '4px 8px', borderRadius: 4, fontSize: 12, whiteSpace: 'nowrap',
          background: theme.background.menu.background, color: theme.foreground.text.primary,
          border: `1px solid ${theme.border.default}`, boxShadow: '0 6px 18px rgba(0, 0, 0, 0.25)',
        }}
      >
        {DOCK_PANEL_LABELS[bankDragAt.panel]}
      </div>
    )}
    {panelDrag && (() => {
      const r = panelDrag.rowRect;
      const inset = 4;
      const bandStyles: Record<'left' | 'right' | 'bottom', React.CSSProperties> = {
        left: sideBand(r, 'left', inset),
        right: sideBand(r, 'right', inset),
        bottom: { left: r.left + DOCK_ZONE_SIZE + inset, top: r.bottom - DOCK_ZONE_SIZE + inset, width: r.width - DOCK_ZONE_SIZE * 2 - inset * 2, height: DOCK_ZONE_SIZE - inset * 2 },
      };
      // The docked footprints: docks mount at their default widths
      // (left 240 / right 280); bottom is the drawer at its current height
      const bottomPreviewH = Math.min(drawerHeight, Math.round(r.height * 0.6));
      const previewStyles: Record<'left' | 'right' | 'bottom', React.CSSProperties> = {
        left: { left: r.left, top: r.top, width: 240, height: r.height },
        right: { left: r.right - 280, top: r.top, width: 280, height: r.height },
        bottom: panelDrag.drawer?.preview ?? { left: r.left, top: r.bottom - bottomPreviewH, width: r.width, height: bottomPreviewH },
      };
      const zones: Array<'left' | 'right' | 'bottom'> = ['left', 'right', 'bottom'];
      return (
        <DockZoneOverlay bands={zones.map((zone) => ({ zone, band: bandStyles[zone], preview: previewStyles[zone], active: panelDrag.zone === zone }))} />
      );
    })()}

    {/* Effects panel in its OWN OS window (Electron child window /
        browser popup). The React tree stays mounted here — PopoutPanel
        portals the DOM across. Closing the window docks it back left. */}
    {effectsInWindow && effectsPanel && (
      <PopoutPanel
        title="Effects"
        width={320}
        height={560}
        onClose={() => setEffectsPanelSide('left')}
        onDragMove={handlePanelDragMove('effects')}
        onDragEnd={handlePopoutDragEnd('effects')}
        continueDragFrom={panelTearDrag?.panel === 'effects' ? panelTearDrag : null}
        menuItems={[
          { label: 'Dock left', onClick: () => setEffectsPanelSide('left') },
          { label: 'Dock right', onClick: () => setEffectsPanelSide('right') },
          { label: 'Dock bottom', onClick: () => setEffectsPanelSide('bottom') },
          { label: '', isDivider: true },
          { label: 'Close', onClick: () => setEffectsPanel(null) },
        ]}
      >
        <TrackEffectsPanel
          effectsPanel={effectsPanel}
          tracks={state.tracks}
          masterEffects={state.masterEffects}
          masterEffectsEnabled={state.masterEffectsEnabled}
          museHubSignedIn={museHubSignedIn}
          installedEffects={installedEffects}
          disabledPluginIds={disabledPluginIds}
          setEffectPicker={setEffectPicker}
          setEffectDialog={setEffectDialog}
          setEffectsPanel={setEffectsPanel}
          setMarketplaceModal={setMarketplaceModal}
        />
      </PopoutPanel>
    )}

    {/* The mixer in its own OS window; closing docks it back in the drawer. */}
    {mixerInWindow && (
      <PopoutPanel
        title={DOCK_PANEL_LABELS.mixer}
        width={640}
        height={420}
        onClose={() => setMixerPanelSide('bottom')}
        onDragMove={handlePanelDragMove('mixer')}
        onDragEnd={handlePopoutDragEnd('mixer')}
        continueDragFrom={panelTearDrag?.panel === 'mixer' ? panelTearDrag : null}
        menuItems={[
          { label: 'Dock left', onClick: () => setMixerPanelSide('left') },
          { label: 'Dock right', onClick: () => setMixerPanelSide('right') },
          { label: 'Dock bottom', onClick: () => setMixerPanelSide('bottom') },
          { label: '', isDivider: true },
          { label: 'Close', onClick: closeMixer },
        ]}
      >
        <MixerDockPanel state={state} theme={theme} trackMeterLevels={trackMeterLevels} audioManagerRef={audioManagerRef} setEffectSelectorMenu={setEffectSelectorMenu} master={master} />
      </PopoutPanel>
    )}

    {/* Macros panel in its own OS window; closing docks it back right. */}
    {macrosInWindow && (
      <PopoutPanel
        title="Macro manager"
        width={320}
        height={480}
        onClose={() => setMacrosPanelSide('right')}
        onDragMove={handlePanelDragMove('macros')}
        onDragEnd={handlePopoutDragEnd('macros')}
        continueDragFrom={panelTearDrag?.panel === 'macros' ? panelTearDrag : null}
        menuItems={[
          { label: 'Dock left', onClick: () => setMacrosPanelSide('left') },
          { label: 'Dock right', onClick: () => setMacrosPanelSide('right') },
          { label: 'Dock bottom', onClick: () => setMacrosPanelSide('bottom') },
          { label: '', isDivider: true },
          { label: 'Close', onClick: () => setIsMacrosPanelOpen(false) },
        ]}
      >
        <MacrosDockPanel />
      </PopoutPanel>
    )}

    {/* Clip properties in its own OS window; closing docks it back right. */}
    {propsInWindow && (
      <PopoutPanel
        title={DOCK_PANEL_LABELS['clip-properties']}
        width={320}
        height={560}
        onClose={() => setClipPropertiesSide('right')}
        onDragMove={handlePanelDragMove('clip-properties')}
        onDragEnd={handlePopoutDragEnd('clip-properties')}
        continueDragFrom={panelTearDrag?.panel === 'clip-properties' ? panelTearDrag : null}
        menuItems={[
          { label: 'Dock left', onClick: () => setClipPropertiesSide('left') },
          { label: 'Dock right', onClick: () => setClipPropertiesSide('right') },
          { label: 'Dock bottom', onClick: () => setClipPropertiesSide('bottom') },
          { label: '', isDivider: true },
          { label: 'Close', onClick: () => setIsClipPropertiesOpen(false) },
        ]}
      >
        <ClipPropertiesDockPanel />
      </PopoutPanel>
    )}

    {/* Tab kebab menu — placement (Macros) and Close. Closing a panel
        lives HERE: panel headers have no close button (2026-09-10). */}
    <ContextMenu
      isOpen={dockMenu !== null}
      onClose={() => setDockMenu(null)}
      x={dockMenu?.x ?? 0}
      y={dockMenu?.y ?? 0}
    >
      {/* One generic menu for every dockable panel: the placements it
          is not already in, then Close (dockPanels.ts). */}
      {dockMenu && (() => {
        const tab = dockMenu.tab;
        const side: PanelSide = tab === 'mixer' ? mixerPanelSide : tab === 'toolbars' ? toolBankSide : tab === 'files' ? filesSide : tab === 'effects' ? effectsPanelSide : tab === 'macros' ? macrosPanelSide : clipPropertiesSide;
        const place = (next: PanelSide) => {
          if (tab === 'mixer') setMixerPanelSide(next);
          else if (tab === 'toolbars') { if (next !== 'window') setToolBankSide(next); }
          else if (tab === 'files') { if (next !== 'window') setFilesSide(next); }
          else if (tab === 'effects') setEffectsPanelSide(next);
          else if (tab === 'macros') setMacrosPanelSide(next);
          else setClipPropertiesSide(next);
          setDockMenu(null);
        };
        const close = () => {
          if (tab === 'mixer') closeMixer();
          else if (tab === 'toolbars') toolBank?.onClose();
          else if (tab === 'files') files?.onClose();
          else if (tab === 'effects') setEffectsPanel(null);
          else if (tab === 'macros') setIsMacrosPanelOpen(false);
          else setIsClipPropertiesOpen(false);
          setDockMenu(null);
        };
        return (
          <>
            {side !== 'left' && <ContextMenuItem label="Dock left" onClick={() => place('left')} />}
            {side !== 'right' && <ContextMenuItem label="Dock right" onClick={() => place('right')} />}
            {side !== 'bottom' && <ContextMenuItem label="Dock bottom" onClick={() => place('bottom')} />}
            {side !== 'window' && !WINDOWLESS_PANELS.has(tab) && <ContextMenuItem label="Open in window" onClick={() => place('window')} />}
            {/* In the drawer: its moves between the drawer's panels */}
            {side === 'bottom' && drawerMoveTargets(drawerGroups, drawerOpenIds, tab).length > 0 && <ContextMenuItem isDivider label="" />}
            {side === 'bottom' && drawerMoveTargets(drawerGroups, drawerOpenIds, tab).map((m) => (
              <ContextMenuItem key={m.label} label={m.label} onClick={() => { moveDrawerTabTo(tab, m.target); setDockMenu(null); }} />
            ))}
            <ContextMenuItem isDivider label="" />
            <ContextMenuItem label="Close" onClick={close} />
          </>
        );
      })()}
    </ContextMenu>

    {/* Bottom Drawer — unified tabbed panel for Mixer, Piano Roll and (when
        docked bottom) Macros */}
    <EditorBottomDrawer
      effects={effectsDockedBottom && effectsPanel ? (
        <TrackEffectsPanel
          effectsPanel={effectsPanel}
          tracks={state.tracks}
          masterEffects={state.masterEffects}
          masterEffectsEnabled={state.masterEffectsEnabled}
          museHubSignedIn={museHubSignedIn}
          installedEffects={installedEffects}
          disabledPluginIds={disabledPluginIds}
          setEffectPicker={setEffectPicker}
          setEffectDialog={setEffectDialog}
          setEffectsPanel={setEffectsPanel}
          setMarketplaceModal={setMarketplaceModal}
          layout="columns"
        />
      ) : null}
      onCloseEffects={() => setEffectsPanel(null)}
      onEffectsMenuClick={openEffectsDockMenu}
      macrosOpen={macrosDockedBottom}
      onCloseMacros={() => setIsMacrosPanelOpen(false)}
      onMacrosMenuClick={openDockMenu}
      clipPropertiesOpen={propsDockedBottom}
      onCloseClipProperties={() => setIsClipPropertiesOpen(false)}
      onClipPropertiesMenuClick={openClipPropertiesDockMenu}
      toolBank={bankDockedBottom ? toolBank?.render('bottom') : null}
      onCloseToolBank={toolBank?.onClose}
      onToolBankMenuClick={(e) => { const rect = e.currentTarget.getBoundingClientRect(); setDockMenu({ x: rect.right, y: rect.bottom, tab: 'toolbars' }); }}
      files={filesDockedBottom ? files?.render('bottom') : null}
      onCloseFiles={files?.onClose}
      onFilesMenuClick={(e) => { const rect = e.currentTarget.getBoundingClientRect(); setDockMenu({ x: rect.right, y: rect.bottom, tab: 'files' }); }}
      onTabTearOff={handleDockTabTearOff}
      state={state}
      theme={theme}
      activeMenuItem={activeMenuItem}
      showMixer={mixerDockedBottom}
      onMixerMenuClick={openMixerDockMenu}
      trackMeterLevels={trackMeterLevels}
      audioManagerRef={audioManagerRef}
      setEffectSelectorMenu={setEffectSelectorMenu}
      master={master}
      bpm={bpm}
      beatsPerMeasure={beatsPerMeasure}
      noteValue={noteValue}
      playMidiNote={playMidiNote}
      midiInstrument={midiInstrument}
      skipPianoRollScrollRef={skipPianoRollScrollRef}
      hoveredMidiClipId={hoveredMidiClipId}
      setHoveredMidiClipId={setHoveredMidiClipId}
      drawerHeight={drawerHeight}
      setDrawerHeight={setDrawerHeight}
      groups={drawerGroups}
      openIds={drawerOpenIds}
      activeStamps={drawerStamps}
      onActivateTab={setDrawerActiveTab}
      onReorderGroup={(groupId, order) => setDrawerGroups((groups) => reorderDrawerGroup(groups, groupId, order))}
      onGroupFlexChange={(flexById) => setDrawerGroups((groups) => groups.map((g) => (flexById[g.id] !== undefined ? { ...g, flex: flexById[g.id] } : g)))}
      moveTargets={(tab) => drawerMoveTargets(drawerGroups, drawerOpenIds, tab)}
      onMoveTab={moveDrawerTabTo}
    />

    <EffectPickerMenu
      isOpen={effectPicker.open}
      x={effectPicker.x}
      y={effectPicker.y}
      purchasedEffects={installedEffects}
      disabledPluginIds={disabledPluginIds}
      onClose={() => setEffectPicker((s) => ({ ...s, open: false }))}
      onPickEffect={(effect) => {
        const newEffect = { id: effect.id, name: effect.name, enabled: true };
        const effectIndex = effectPicker.trackIndex === undefined
          ? state.masterEffects.length
          : (state.tracks[effectPicker.trackIndex]?.effects?.length ?? 0);
        if (effectPicker.trackIndex === undefined) {
          dispatch({ type: 'ADD_MASTER_EFFECT', payload: newEffect });
        } else {
          dispatch({
            type: 'ADD_TRACK_EFFECT',
            payload: { trackIndex: effectPicker.trackIndex, effect: newEffect },
          });
        }
        // The analyzer is all window: adding it opens it, on this slot's
        // track (App takes the effect dialog's opening for it)
        if (isSpectrumAnalyzerEffect(newEffect)) {
          setEffectDialog({ isOpen: true, effectId: newEffect.id, effectName: newEffect.name, trackIndex: effectPicker.trackIndex, effectIndex });
        }
      }}
      onOpenMarketplace={() => {
        setMarketplaceModal({
          open: true,
          trackIndex: effectPicker.trackIndex,
          anchorRect: effectPicker.anchorRect,
        });
      }}
    />

    <MarketplaceModal
      open={marketplaceModal.open}
      anchorRect={marketplaceModal.anchorRect}
      mode={marketplaceModal.replaceIndex !== undefined ? 'replace' : 'add'}
      currentEffect={(() => {
        if (marketplaceModal.replaceIndex === undefined) return null;
        const list = marketplaceModal.trackIndex === undefined
          ? state.masterEffects
          : state.tracks[marketplaceModal.trackIndex!]?.effects ?? [];
        const e = list[marketplaceModal.replaceIndex];
        return e ? { id: e.id, name: e.name } : null;
      })()}
      destinationName={
        marketplaceModal.trackIndex === undefined
          ? 'Master track'
          : state.tracks[marketplaceModal.trackIndex!]?.name ?? 'Track'
      }
      onClose={() => setMarketplaceModal({ open: false })}
      onAddEffect={(effect: MarketplaceEffect) => {
        const newEffect = { id: effect.id, name: effect.name, enabled: true };
        const { trackIndex, replaceIndex } = marketplaceModal;
        if (replaceIndex !== undefined) {
          // Replace flow — update the existing slot in place.
          if (trackIndex === undefined) {
            dispatch({
              type: 'UPDATE_MASTER_EFFECT',
              payload: { effectIndex: replaceIndex, updates: { name: effect.name, id: effect.id } },
            });
          } else {
            dispatch({
              type: 'UPDATE_TRACK_EFFECT',
              payload: { trackIndex, effectIndex: replaceIndex, updates: { name: effect.name, id: effect.id } },
            });
          }
        } else if (trackIndex === undefined) {
          dispatch({ type: 'ADD_MASTER_EFFECT', payload: newEffect });
        } else {
          dispatch({
            type: 'ADD_TRACK_EFFECT',
            payload: { trackIndex, effect: newEffect },
          });
        }
        setMarketplaceModal({ open: false });
      }}
      purchasedIds={purchasedIds}
      uninstalledIds={uninstalledIds}
      installingIds={installingIds}
      onPurchase={async (effect) => {
        // Two-step: server-side purchase, then kick off the download phase.
        // The download progress shows in the marketplace footer; once it
        // finishes the footer surfaces a "Launch installer" button that
        // opens the actual installer wizard. If purchase rejects, the
        // download never starts.
        const purchased = {
          id: effect.id,
          name: effect.name,
          vendor: effect.vendor,
        };
        try {
          await addToLibrary(purchased);
        } catch {
          // addToLibrary surfaces its own toast on failure.
          return;
        }
        startDownload(purchased);
      }}
      onUninstallEffect={(effect) => {
        // Owned-view "Uninstall" — remove the local install so the effect
        // leaves the picker menus and the Plugin Manager dialog, but keep
        // the entitlement so the user can reinstall without paying again.
        uninstallEffect(effect.id);
      }}
      onReinstallEffect={(effect) => {
        // Reinstall mirrors the purchase flow — kick off the download in
        // the marketplace footer, the user launches the installer wizard
        // when it completes.
        startDownload({
          id: effect.id,
          name: effect.name,
          vendor: effect.vendor,
        });
      }}
      onOpenPluginManager={() => setIsPluginManagerOpen(true)}
    />
    </div>
  );
}
