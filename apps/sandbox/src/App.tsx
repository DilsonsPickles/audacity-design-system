import React from 'react';
import { TracksProvider } from './contexts/TracksProvider';
import { SpectralSelectionProvider } from './contexts/SpectralSelectionContext';
import { ApplicationHeader, ToastContainer, toast, useSelectionToolbarStyle, HomeTab, AccessibilityProfileProvider, PreferencesProvider, useAccessibilityProfile, usePreferences, useAppearancePrefs, useWelcomeDialog, ThemeProvider, useTheme, lightTheme, darkTheme, ContextMenu, ContextMenuItem, Dialog, Button, Footer, ProgressBar, DEFAULT_PLAYBACK_METER_LOOK, DEFAULT_TOOLBAR_HIDDEN_TOOLS, type PlaybackMeterLook, type StoredProject } from '@audacity-ui/components';
import { ADIEU_BASE } from './lib/adieu-client';
import { type EnvelopePointStyleKey, yToTrackIndex } from '@audacity-ui/core';
import { createWheelTargetLock } from './utils/canvasWheelTarget';
import { countSelectedClips } from './utils/clipSelectionCount';
import type { SpectrogramScale } from '@audacity-ui/components';
import { saveProject, getProject, getProjects, updateProject, deleteProject } from './utils/projectDatabase';
import { projectFilesApi, displayPath } from './utils/projectFileStore';
import { useUnsavedProjects } from './hooks/useUnsavedProjects';
import { useAudioRecovery } from './hooks/useAudioRecovery';
import { forgetProjectAudio } from './utils/audioRecovery';
import { SaveChangesDialog, type SaveChangesChoice } from './components/SaveChangesDialog';
import { MissingProjectDialog, type MissingProjectChoice } from './components/MissingProjectDialog';
import { useMissingProjectFiles } from './hooks/useMissingProjectFiles';
// import { TimeSelectionContextMenu } from './components/TimeSelectionContextMenu';
import { useTracks } from './contexts/useTracks';
import { hasUnsavedChanges } from './contexts/TracksContext';
import { useSpectralSelection } from './contexts/SpectralSelectionContext';
import { AudioEngineProvider, useAudioEngine } from './contexts/AudioEngineContext';
import { AppContextMenus } from './components/AppContextMenus';
import { AppDialogs } from './components/AppDialogs';
import { DevInspector } from './components/DevInspector';
import { InstallerWizardDialog } from './components/InstallerWizardDialog';
import { setTrackDeleteConfirmHandler } from './utils/confirmTrackDelete';
import { EditorLayout } from './components/EditorLayout';
import { GoToDialog } from './components/GoToDialog';
import { SetSelectionDialog, selectionActionsFor } from './components/SetSelectionDialog';
import { rangeScopeFor } from './hooks/handlers/playheadSelectionHandlers';
import { TimerRecordDialog } from './components/TimerRecordDialog';
import { TimerRecordWaitDialog } from './components/TimerRecordWaitDialog';
import { CopyingProjectDialog } from './components/CopyingProjectDialog';
import { useTimerRecord } from './hooks/useTimerRecord';
import { downloadBlob, safeFileName } from './utils/downloadBlob';
import { CommandPaletteHost } from './components/CommandPaletteHost';
import { PlotSpectrumWindow, type PlotSpectrumSource } from './components/PlotSpectrumWindow';
import { SpectrumAnalyzerWindow, MASTER_SOURCE_ID, isSpectrumAnalyzerEffect, type SpectrumAnalyzerSource } from './components/SpectrumAnalyzerWindow';
import { resolveTimeSelectionScope } from './utils/timeSelectionScope';
import { KeyboardMap, SHORTCUT_ROWS, isLayoutItem, TITLE_BAR_ID, TITLE_BAR_ONLY, titleBarItems, removeTool, PROJECT_TAB_TOOL_ID, insertTool, insertSeparator, insertSpacer, addToolToNewBar } from '@audacity-ui/components';
import { ToolBank, BANK_SEPARATOR_ID, BANK_SPACER_ID, isBankLayoutItem } from './components/ToolBank';
import { toolName } from './components/toolCatalogue';
import { useHiddenTools } from './hooks/useHiddenTools';
import { dockShowsNothing } from './utils/toolbarDockDrop';
import { transportStatusText } from './utils/transportStatus';
import { useStatusInfo } from './hooks/useStatusInfo';
import { scrollPlayheadIntoView } from './utils/scrollPlayheadIntoView';
import { computeProjectEnd } from './hooks/handlers/navigationHandlers';
import { TransportToolbarContainer, type TransportToolbarContainerProps } from './components/TransportToolbarContainer';
import { ProjectToolbarContainer, useProjectNavigation } from './components/ProjectToolbarContainer';
import { ProjectTabs, renderProjectTool, projectToolMeta, type ProjectBarToolsDeps } from './components/ProjectBarTools';
const TokenReview = React.lazy(() =>
  import('./pages/TokenReview').then(m => ({ default: m.TokenReview }))
);

// In the Electron shell the native menu bar (set up in apps/desktop/src/main.cjs)
// already provides File/Edit/View/etc., so the in-app ApplicationHeader would
// be a duplicate. Browser builds keep it.
const IS_ELECTRON =
  typeof navigator !== 'undefined' && /Electron/i.test(navigator.userAgent);
const SpectralRulerDemo = React.lazy(() => import('./pages/SpectralRulerDemo'));
const OAuthCallback = React.lazy(() =>
  import('./components/OAuthCallback').then(m => ({ default: m.OAuthCallback }))
);
import { RecordingManager } from './utils/RecordingManager';
import { AppTitleBar, hasCustomTitleBar } from './components/AppTitleBar';
import { ToolbarBuilderDialog } from './components/ToolbarBuilderDialog';
import { ToolbarBarMenu, type ToolbarBarMenuState } from './components/ToolbarBarMenu';
import { ProjectTabRail } from './components/ProjectTabRail';
import { computeFitTrackHeight, buildNewTrack } from './utils/trackManagement';
import { handleCopy, handleCut, handlePaste } from './hooks/handlers/clipboardHandlers';
import { handleDelete } from './hooks/handlers/deleteHandlers';
import type { TrackType } from '@audacity-ui/components';
import { resolveTracksImOn as resolveTracksImOnRule } from './utils/tracksImOn';
import { collapseTracks, expandTracks, resetTracks, toggleTracks, isCollapsedHeight, type HeightMemory, type HeightUpdate } from './utils/trackHeightMemory';
import { effectiveTrackStride } from './utils/trackFolders';
import { TOP_GAP, TRACK_GAP, DEFAULT_TRACK_HEIGHT } from './constants/canvas';
import { MuseHubProvider, useMuseHub, useInstalledEffects } from './contexts/MuseHubContext';
import { AdieuProvider, useAdieu } from './contexts/AdieuContext';
import { MuseIdProvider } from './contexts/MuseIdContext';
import { useMuseId } from './contexts/useMuseId';
import { notifyPendingServiceAdoptFailure } from './lib/muse-id-client';
import { isOAuthCallbackPath } from './lib/appBase';
import { MuseHubHomeAccountCard } from './components/wallet/MuseHubHomeAccountCard';
import { AdieuHomeAccountCard } from './components/wallet/AdieuHomeAccountCard';
import { MuseIdHomeAccountCard } from './components/museid/MuseIdHomeAccountCard';
import { useZoomControls, DEFAULT_ZOOM } from './hooks/useZoomControls';
import { useCanvasScrollSync } from './hooks/useCanvasScrollSync';
import { usePlaybackControls } from './hooks/usePlaybackControls';
import { useRecording } from './hooks/useRecording';
import { useKeyboardShortcuts } from './hooks/useKeyboardShortcuts';
import { usePlaybackSeekKeys } from './hooks/usePlaybackSeekKeys';
import type { ClipboardState } from './hooks/useKeyboardShortcuts';
import { useGrabToPan } from './hooks/useGrabToPan';
import { useProjectManagement } from './hooks/useProjectManagement';
import { usePlugins } from './hooks/usePlugins';
import { DialogProvider, useDialogs } from './contexts/DialogContext';
import { MacrosProvider, useMacros } from './contexts/MacrosContext';
import { ClipPropertiesProvider } from './contexts/ClipPropertiesContext';
import { ContextMenuProvider, useContextMenus } from './contexts/ContextMenuContext';
import { useLoopRegion } from './hooks/useLoopRegion';
import { useMasterMeter } from './hooks/useMasterMeter';
import { useToolbarLayout, resolveToolbarLayout } from './hooks/useToolbarLayout';
import { useToolbarBarDrag } from './hooks/useToolbarBarDrag';
import { AppToolbarDock, type ToolbarDockDrag } from './components/AppToolbarDock';
import { useToolbarToolDrag } from './hooks/useToolbarToolDrag';
import { DockZoneOverlay, edgeBand, innerBand, panelDockRects, sideBand } from './components/editor/DockZoneOverlay';
import { renderStatusTool, statusToolMeta, type StatusBarToolsDeps } from './components/StatusBarTools';
import { findBar, findTool, transportToolMeta, type ToolbarOrientation, type ToolbarRegion } from '@audacity-ui/components';
import { useAudioDeviceMenu } from './hooks/useAudioDeviceMenu';
import { useFocusDebugger } from './hooks/useFocusDebugger';
import { HandleHintProvider, useHandleHint } from './contexts/HandleHintContext';
import { handleHintText } from './utils/handleHints';
import { useMixerPanelListener } from './hooks/useMixerPanelListener';
import { usePlotSpectrumListener } from './hooks/usePlotSpectrumListener';
import { useTimeCodeFormats } from './hooks/useTimeCodeFormats';
import { useLocalStorageBackedState } from './hooks/useLocalStorageBackedState';
import { useInitialTrackSelection } from './hooks/useInitialTrackSelection';
import { generateTone } from './utils/generateTone';
import { importAudio } from './utils/importAudio';
import { useFileImport } from './files/useFileImport';
import { FileBrowserProvider } from './files/FileBrowserContext';
import { useGuardStrayFileDrops } from './files/useFileDrop';
import { trackForAdding } from './files/planPlacement';
import type { AudioFileItem } from './files/decodeAudio';
import { FilesDockPanel } from './components/editor/FilesDockPanel';
import { saveCloudProject } from './utils/saveCloudProject';
import { useProjectAutoSave } from './hooks/useProjectAutoSave';
import { useCloudProjectCleanup } from './hooks/useCloudProjectCleanup';
import { PlaybackProvider } from './contexts/PlaybackContext';
import { LoopRegionProvider } from './contexts/LoopRegionContext';
import { cloudSummaryToStored, type CloudAudioFile } from './utils/cloudProjects';
import { useProjectLifecycle } from './hooks/useProjectLifecycle';
import { useProjectTabs } from './hooks/useProjectTabs';
import { useMenuDefinitions } from './hooks/useMenuDefinitions';
import { useElectronMenuBridge } from './hooks/useElectronMenuBridge';
import { MobileEditor } from './components/mobile/MobileEditor';
import { useMobileLayout } from './hooks/useMobileLayout';
import { WorkspaceNameDialog } from './components/WorkspaceNameDialog';
import { WORKSPACE_NAMES, isBuiltinWorkspace, activeWorkspaceId, hiddenToolsOf, workspaceResetState, sameWorkspaceState } from './utils/workspaces';
import { masterTrackOf } from './utils/masterTrack';

/** Never taken off the toolbars by a ⌘-drag: the tabs, the way back to Home */
const UNREMOVABLE_TOOLS: ReadonlySet<string> = new Set([PROJECT_TAB_TOOL_ID]);

type Workspace = 'classic' | 'spectral-editing' | 'modern' | 'music';

/** The toolbar editor's preview drags nothing: tools inert, no grip drag */
const TOOLBAR_PREVIEW_DRAG: ToolbarDockDrag = {
  draggingBarId: null, barTarget: null, onGripMouseDown: () => {},
  editing: true, draggingToolId: null, toolTarget: null, onToolMouseDown: () => {},
};

function CanvasDemoContent() {
  const { theme: baseTheme } = useTheme();
  const { state, dispatch } = useTracks();
  const { spectralSelection } = useSpectralSelection();
  const audioEngine = useAudioEngine();
  const { activeProfile, profiles, setProfile } = useAccessibilityProfile();
  const { preferences, updatePreference } = usePreferences();
  const isFlatNavigation = activeProfile.config.tabNavigation === 'sequential';
  const [scrollX, setScrollX] = React.useState(0);
  const [scrollY, setScrollY] = React.useState(0);
  const welcomeDialog = useWelcomeDialog();
  const [activeMenuItem, setActiveMenuItem] = React.useState<'home' | 'project' | 'export' | 'debug'>('home');
  // THE CARDS REST 12PX ABOVE THE BOTTOM TOOLBAR (2026-12-09, "Yes, 12px" —
  // the stylesheet's 56px left 23px over the 45px status bar): the stack's
  // foot is the window's foot less where the bottom dock starts, measured on
  // resize and as the dock changes; an empty dock (or none, on Home) is 0, and
  // the stack's own 12px padding is the gap.
  const [toastBottom, setToastBottom] = React.useState(0);
  React.useLayoutEffect(() => {
    const dock = document.querySelector<HTMLElement>('[data-toolbar-dock="bottom"]');
    const measure = () => {
      const r = dock?.getBoundingClientRect();
      setToastBottom(r && r.height > 0 ? Math.max(0, Math.round(window.innerHeight - r.top)) : 0);
    };
    measure();
    window.addEventListener('resize', measure);
    const ro = dock && typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measure) : null;
    if (dock) ro?.observe(dock);
    return () => { window.removeEventListener('resize', measure); ro?.disconnect(); };
  }, [activeMenuItem]);
  const [homeTabKey, setHomeTabKey] = React.useState(0);
  const [currentProjectId, setCurrentProjectId] = React.useState<string | null>(null);
  const [indexedDBProjects, setIndexedDBProjects] = React.useState<StoredProject[]>([]);
  // THE WORKSPACE IN USE (2026-11-17): a built-in or one of the user's own,
  // by id, kept in the preferences; `baseWorkspace` is the built-in at the
  // bottom of its chain — its seed layout and its behaviour
  const customWorkspaces = preferences.customWorkspaces ?? [];
  const workspace = activeWorkspaceId(preferences);
  const baseOf = (id: string): Workspace => (isBuiltinWorkspace(id) ? id : customWorkspaces.find((w) => w.id === id)?.base ?? 'classic');
  const baseWorkspace = baseOf(workspace);
  const workspaceName = (id: string) => (isBuiltinWorkspace(id) ? WORKSPACE_NAMES[id] : customWorkspaces.find((w) => w.id === id)?.name ?? id);
  const workspaceOptions = [
    ...Object.entries(WORKSPACE_NAMES).map(([value, label]) => ({ value, label })),
    ...customWorkspaces.map((w) => ({ value: w.id, label: w.name })),
  ];
  const {
    timeCodeFormat,
    setTimeCodeFormat,
    selectionTimeCodeFormat,
    setSelectionTimeCodeFormat,
    durationTimeCodeFormat,
    setDurationTimeCodeFormat,
  } = useTimeCodeFormats();
  // Dialog state (from context) — only destructure what App.tsx uses directly
  const {
    isSaveToCloudDialogOpen,
    setIsShareDialogOpen,
    setIsSaveProjectModalOpen, setIsPreferencesModalOpen,
    isGoToOpen, setIsGoToOpen,
    isSetSelectionOpen, setIsSetSelectionOpen,
    isTimerRecordOpen, setIsTimerRecordOpen,
    setIsCommandPaletteOpen,
    isKeyboardMapOpen, setIsKeyboardMapOpen,
    setIsDebugPanelOpen,
    setIsExportModalOpen, setIsLabelEditorOpen,
    setIsPluginManagerOpen,
    setAlertDialogOpen,
    showMissingPlugins,
  } = useDialogs();

  // MuseHub marketplace modal — lifted from EditorLayout so the project
  // toolbar's "Get effects" button can open it the same way the in-track
  // EffectPickerMenu's "Get effects…" entry does.
  const [marketplaceModal, setMarketplaceModal] = React.useState<{
    open: boolean;
    trackIndex?: number;
    anchorRect?: DOMRect | null;
    replaceIndex?: number;
  }>({ open: false });

  // Blocking modal shown while a cloud project is being fetched + hydrated.
  // Cloud loads pull the full payload (incl. audio buffers) from adieu, which
  // can take seconds — without a modal the user can interact with stale state
  // mid-hydration. Progress is phase-based (mirrors the save toast pattern):
  // each await in the load flow bumps the percentage and updates the message.
  const [cloudLoadProgress, setCloudLoadProgress] = React.useState<{
    progress: number;
    message: string;
  } | null>(null);
  // Cancel is cooperative: we set this ref, the in-flight load checks it
  // between awaits and bails before touching app state. The pending fetch
  // still resolves in the background (we don't have an AbortSignal plumbed
  // through adieu-client yet), but its result is discarded.
  const cloudLoadCancelledRef = React.useRef(false);

  const [isCloudProject, setIsCloudProject] = React.useState(false);
  const [cloudProjectName, setCloudProjectName] = React.useState('');
  const [projectName, setProjectName] = React.useState('');
  // Track-delete confirmation: shows the styled Dialog when a delete
  // is requested via confirmTrackDelete(). onConfirm runs the actual
  // dispatch, letting each call site stay decoupled from UI plumbing.
  const [trackDeleteConfirm, setTrackDeleteConfirm] = React.useState<
    { count: number; onConfirm: () => void } | null
  >(null);
  React.useEffect(() => {
    setTrackDeleteConfirmHandler((count, onConfirm) => {
      setTrackDeleteConfirm({ count, onConfirm });
    });
    return () => setTrackDeleteConfirmHandler(null);
  }, []);
  // Task 6.4 review Bug 1: surfaces the "couldn't connect: X" notice
  // OAuthCallback.tsx may have queued (sessionStorage-backed — see
  // setPendingServiceAdoptFailureNotice's doc comment) before its
  // window.location.replace('/') reload landed here. No-ops when nothing
  // is pending; mount-once is correct since the notice is one-shot.
  React.useEffect(() => {
    notifyPendingServiceAdoptFailure();
  }, []);
  const [cloudAudioFiles, setCloudAudioFiles] = useLocalStorageBackedState<CloudAudioFile[]>(
    'cloudAudioFiles',
    [],
    JSON.stringify,
    (raw) => { try { return JSON.parse(raw) as CloudAudioFile[]; } catch { return []; } },
  );
  const [dontShowSyncAgain, setDontShowSyncAgain] = React.useState(false);
  const [dontShowSaveModalAgain, setDontShowSaveModalAgain] = useLocalStorageBackedState<boolean>(
    'dontShowSaveModalAgain',
    false,
    String,
    (raw) => raw === 'true',
  );
  const [initialExportType, setInitialExportType] = React.useState<string>('full-project');
  const [alertDialogTitle, setAlertDialogTitle] = React.useState('');
  const [alertDialogMessage, setAlertDialogMessage] = React.useState('');
  const [showVendorUI, setShowVendorUI] = React.useState(true);

  useInitialTrackSelection({ state, dispatch });

  // Append currently-installed MuseHub plugins so they show up in the
  // Plugin Manager. Uninstalled-but-owned effects are not listed here —
  // they only live in the Owned view of the marketplace modal until the
  // user reinstalls them.
  const installedEffects = useInstalledEffects();

  // Mirror the plugins' enabled/disabled state into the MuseHub context so
  // the picker context menu and slot caret menus filter disabled plugins out.
  const { syncDisabledFromList, signedIn: museHubSignedIn } = useMuseHub();
  const {
    signedIn: museIdSignedIn,
    linkedServices: museIdLinkedServices,
    legacyAuthDialogsEnabled,
    openAuthDialog: openMuseIdAuthDialog,
  } = useMuseId();

  // Cloud projects from adieu (the separate cloud-storage service).
  // AdieuContext owns the fetch + visibility-refresh; we just adapt its
  // summaries into StoredProject shape for the HomeTab list.
  const {
    signedIn: adieuSignedIn,
    user: adieuUser,
    cloudProjects: adieuCloudProjects,
    cloudProjectsLoaded: adieuCloudProjectsLoaded,
    refreshProjects: adieuRefreshProjects,
    signIn: adieuSignIn,
    signOut: adieuSignOut,
  } = useAdieu();
  const cloudProjects = React.useMemo<StoredProject[]>(
    () => (adieuSignedIn ? adieuCloudProjects.map(cloudSummaryToStored) : []),
    [adieuSignedIn, adieuCloudProjects],
  );
  const cloudProjectIds = React.useMemo(
    () => new Set(cloudProjects.map((p) => p.id)),
    [cloudProjects],
  );

  useCloudProjectCleanup({
    adieuSignedIn,
    adieuCloudProjectsLoaded,
    adieuCloudProjects,
    indexedDBProjects,
    setIndexedDBProjects,
    currentProjectId,
    setCurrentProjectId,
    setIsCloudProject,
    dispatch,
  });

  const { allPlugins, setPluginsWithSync } = usePlugins({
    state,
    showMissingPlugins,
    syncDisabledFromList,
    installedEffects,
  });

  const [isCloudUploading, setIsCloudUploading] = React.useState(false);
  const [debugTrackCount, setDebugTrackCount] = React.useState(4);
  const [showFocusDebug, setShowFocusDebug] = React.useState(false);
  const focusedElement = useFocusDebugger({ showFocusDebug });
  // The clip handle under the pointer, for the selection toolbar's
  // instruction text (TrackNew reports it; Canvas writes it)
  const { hint: handleHint } = useHandleHint();
  // Debug: paint every clip handle's HIT element in place (Track.css,
  // `[data-debug-hit-areas]`) — the real boxes the pointer meets, not a
  // drawing of them. A document attribute, so the components' own CSS
  // can key off it without a prop reaching every handle.
  // Remembered across reloads (its own key, not the preferences blob —
  // it is a developer switch, not a user setting): a package rebuild
  // reloads the page, and the overlay must not vanish with it.
  const HIT_AREAS_KEY = 'audacity-debug-hit-areas';
  const [showHitAreas, setShowHitAreas] = React.useState(() => {
    try { return localStorage.getItem(HIT_AREAS_KEY) === '1'; } catch { return false; }
  });
  React.useEffect(() => {
    const root = document.documentElement;
    if (showHitAreas) root.setAttribute('data-debug-hit-areas', '');
    else root.removeAttribute('data-debug-hit-areas');
    try { localStorage.setItem(HIT_AREAS_KEY, showHitAreas ? '1' : '0'); } catch { /* storage unavailable: the switch just does not persist */ }
    return () => root.removeAttribute('data-debug-hit-areas');
  }, [showHitAreas]);
  // Debug: the Inspector — sizes, offsets and gaps of the clip control
  // under the pointer, drawn over the page (components/DevInspector).
  // Remembered across reloads like Hit Markers.
  const INSPECTOR_KEY = 'audacity-debug-inspector';
  const [showInspector, setShowInspector] = React.useState(() => {
    try { return localStorage.getItem(INSPECTOR_KEY) === '1'; } catch { return false; }
  });
  React.useEffect(() => {
    try { localStorage.setItem(INSPECTOR_KEY, showInspector ? '1' : '0'); } catch { /* storage unavailable: the switch just does not persist */ }
  }, [showInspector]);
  const controlPointStyle: EnvelopePointStyleKey = 'solidGreenSimple';
  const [spectrogramScale, setSpectrogramScale] = React.useState<SpectrogramScale>('mel');
  const [useSplitRecordButton, setUseSplitRecordButton] = React.useState(false);
  // Play-at-speed's slider form, behind a Debug toggle — the timecode form is the default (2026-11-11)
  const [useVarispeedSlider, setUseVarispeedSlider] = React.useState(false);
  // GROUPS AS ISLANDS (2026-11-18, "I wonder if we made the groups a bit
  // more contained. Like floating islands"): Debug › Toolbars switches back
  // to the flat groups with lines between them; session state, for comparing
  // Debug › Toolbars: how a group is drawn — flat lines, islands, or OPEN
  // (no container at rest, 2026-11-19). FLAT LINES BY DEFAULT since the same
  // day ("I think this is my preferred rendering. The island starts getting
  // a bit far away from Audacity"): a toolbar is one band split by dividers,
  // the editor flush to it; the island styles stay here to compare
  const [toolbarGroupStyle, setToolbarGroupStyle] = React.useState<'lines' | 'islands' | 'filled' | 'stroked' | 'open'>('lines');
  // THE EDITOR IS AN ISLAND TOO (2026-11-19, "a hard grey right angle edge
  // where the track header panel meets the toolbars... soften those hard
  // edges"): the toolbars are the frame, and the track panel and canvas sit
  // in it as one rounded card — the groups' 4px gap and rounded corners —
  // with no lines along the docks' edges. Debug › Toolbars switches it off
  const [editorIsland, setEditorIsland] = React.useState(false);
  // Debug › Toolbars: a group broken across lines reads as one — its pieces
  // but the last run to their line's end, the joins open (2026-11-19)
  const [joinBrokenGroups, setJoinBrokenGroups] = React.useState(true);
  // Debug › Toolbars › Group spacing (2026-11-19, "What if we tried 6 or 8px
  // spacing?"): the islands' gap between cards, round the toolbars' edges
  // and round the editor card — one CSS variable, --toolbar-island-gap
  const [toolbarIslandGap, setToolbarIslandGap] = React.useState<4 | 6 | 8>(4);
  // Debug › Toolbars › Fitted cards (2026-11-19, a trial after Figma's — on
  // while it is looked at): cards hugging their buttons, rounder buttons
  // (index.css, `data-toolbar-buttons`)
  const [figmaButtons, setFigmaButtons] = React.useState(false);
  // Debug › Selection: how the selection is measured under itself — one line
  // (the edge times beside the length, the dragged edge lit) or the
  // dimension line (2026-11-19, "let's try the way you liked" after D2)
  const [selectionMeasureStyle, setSelectionMeasureStyle] = React.useState<'line' | 'dimension'>('line');
  const [rollInTimeEnabled, setRollInTimeEnabled] = React.useState(false);
  const [snapEnabled, setSnapEnabled] = React.useState(false);
  const [snapMode, setSnapMode] = React.useState<import('@audacity-ui/components').SnapMode>('musical');
  const [showMixer, setShowMixer] = React.useState(true);
  const { mixerPanelOpen, setMixerPanelOpen } = useMixerPanelListener();
  const { setIsMacrosPanelOpen } = useMacros();

  // View options
  const [showRmsInWaveform, setShowRmsInWaveform] = React.useState(false);
  const [showVerticalRulers, setShowVerticalRulers] = React.useState(true);
  // View > Show quick fade handles — hides the drag controls only; the
  // fade curves themselves stay visible
  const [showQuickFadeHandles, setShowQuickFadeHandles] = React.useState(true);

  // Timeline ruler format options
  const [timelineFormat, setTimelineFormat] = React.useState<'minutes-seconds' | 'beats-measures'>('minutes-seconds');
  const [bpm, setBpm] = React.useState(120);

  // THE TOOLBAR LAYOUT (2026-11-09, custom toolbars): four docks of ROWS
  // of bars with persistent grips, one layout per workspace, in the
  // preferences; a grip drag moves a whole bar between docks, along a
  // row, or onto a new row (2026-11-10)
  const toolbarLayout = useToolbarLayout(workspace, baseWorkspace, activeMenuItem);
  // Whether a side dock takes a toolbar: every tool on it has a vertical form
  // A TOOL STANDS IN A COLUMN when its meta says so — the PROJECT tools'
  // meta included (2026-11-18, "why on earth wouldn't a side toolbar be able
  // to take undo/redo?": the check asked only the transport and status-bar
  // tools, so Undo, Redo, Debug, Audio setup, Mixer and Share audio, which
  // all have column forms, read as having none and their groups were refused)
  const toolStandsInColumn = (id: string) =>
    (projectToolMeta(id) ?? statusToolMeta(id) ?? transportToolMeta(id, { recordingMeterOrientation, meterOrientation }))?.vertical === true;
  const barFitsVertical = (barId: string) => {
    const bar = findBar(toolbarLayout.layout, barId)?.bar;
    return !!bar && bar.tools.every((id) => isLayoutItem(id) || toolStandsInColumn(id));
  };
  const barDrag = useToolbarBarDrag({
    layout: toolbarLayout.layout,
    barFitsVertical,
    onDrop: toolbarLayout.moveBarTo,
  });
  // THE LAYOUT'S EDIT MODE (2026-11-10): from the cog's "Rearrange tools…";
  // the tools go inert and each can be dragged — onto a bar to join it,
  // BESIDE one for a toolbar of its own. Done or Escape leaves it; it
  // ends with the Project tab
  const [toolbarEditing, setToolbarEditing] = React.useState(false);
  // THE CUSTOMISE TOOLBARS PANEL (2026-11-18, the tool bank, dockable): open
  // or not is App's; the toolbars stay usable while it is open and a tool
  // moves by its Option / ⌘-drag — no mode (its Rearrange toggle went the
  // same day). Closing it ends the old edit mode, should anything turn it on
  const [toolBankOpen, setToolBankOpen] = React.useState(false);
  const openToolBank = () => setToolBankOpen(true);
  const closeToolBank = () => { setToolBankOpen(false); setToolbarEditing(false); };
  // THE TOOLBAR BUILDER (2026-11-11): the cog menu's "Rearrange tools…" opens
  // it, in place of the in-place edit mode (the grips still drag)
  const [toolbarBuilderOpen, setToolbarBuilderOpen] = React.useState(false);
  // THE TOOLBAR'S MENU on its grip (2026-11-16): Rename, Move to, Add
  // separator, Reset width, Edit toolbars…, Remove toolbar — ToolbarBarMenu
  const [barMenu, setBarMenu] = React.useState<ToolbarBarMenuState | null>(null);
  // VERTICAL OR HORIZONTAL TABS IS THE WORKSPACE'S (2026-11-16, "vertical/
  // horizontal tabs should be part of the workspace"), kept with its layout
  const tabsVertical = preferences.workspaceTabsVertical?.[workspace] ?? false;
  const setTabsVertical = (on: boolean) =>
    updatePreference('workspaceTabsVertical', { ...(preferences.workspaceTabsVertical ?? {}), [workspace]: on });
  // RESET WORKSPACE TO DEFAULT (2026-11-17, "I need a reset workspace to
  // default option"): the workspace menu's last item and View's — the
  // workspace's toolbar layout (bars, rows, sizes, names) back to its seed,
  // its tab orientation back to horizontal, and the hidden tools back to a
  // fresh profile's — this workspace's own list (each workspace keeps one
  // since 2026-11-17). One toast with Undo puts all three back.
  const resetWorkspace = () => {
    const before = {
      layouts: preferences.toolbarLayouts,
      vertical: preferences.workspaceTabsVertical,
      hidden: preferences.workspaceHiddenTools,
    };
    // (a workspace the user made goes back to how it was made, 2026-11-19)
    const target = workspaceResetState(preferences, workspace, DEFAULT_TOOLBAR_HIDDEN_TOOLS);
    if (target.layout) updatePreference('toolbarLayouts', { ...(preferences.toolbarLayouts ?? {}), [workspace]: target.layout });
    else toolbarLayout.resetLayout();
    const vertical = { ...(preferences.workspaceTabsVertical ?? {}) };
    if (target.tabsVertical) vertical[workspace] = true;
    else delete vertical[workspace];
    updatePreference('workspaceTabsVertical', vertical);
    updatePreference('workspaceHiddenTools', { ...(preferences.workspaceHiddenTools ?? {}), [workspace]: target.hidden });
    const name = workspaceName(workspace);
    toast.info('Workspace reset', target.layout ? `${name} is back to its saved layout` : `${name} is back to its default toolbars`, [
      { label: 'Undo', onClick: () => {
        updatePreference('toolbarLayouts', before.layouts);
        updatePreference('workspaceTabsVertical', before.vertical);
        updatePreference('workspaceHiddenTools', before.hidden);
      } },
    ]);
  };
  // SAVE CHANGES TO WORKSPACE (2026-11-19, Adobe's model — "Save Changes to
  // this Workspace" / "Reset to Saved Layout"): edits keep applying and
  // persisting as they are made; Save makes the current state the one Reset
  // goes back to. Only a workspace the user made has a saved state — a
  // built-in keeps its factory seed, and New workspace… is how to keep a
  // changed one. The title bar marks a made workspace that has drifted from
  // its saved state (one made before saved states existed counts as drifted
  // until its first save)
  const madeWorkspace = customWorkspaces.find((w) => w.id === workspace);
  const currentWorkspaceState = {
    layout: toolbarLayout.layout,
    hidden: hiddenToolsOf(preferences, workspace),
    tabsVertical,
  };
  const workspaceModified = !!madeWorkspace && (activeMenuItem === 'home' || activeMenuItem === 'export'
    ? false
    : !madeWorkspace.start || !sameWorkspaceState(currentWorkspaceState, {
      layout: resolveToolbarLayout(madeWorkspace.start.layout, baseWorkspace),
      hidden: madeWorkspace.start.hidden,
      tabsVertical: !!madeWorkspace.start.tabsVertical,
    }));
  const saveWorkspace = () => {
    if (!madeWorkspace || !workspaceModified) return;
    const start = {
      layout: currentWorkspaceState.layout,
      hidden: [...currentWorkspaceState.hidden],
      ...(tabsVertical ? { tabsVertical: true } : {}),
    };
    updatePreference('customWorkspaces', customWorkspaces.map((w) => (w.id === workspace ? { ...w, start } : w)));
    toast.success('Workspace saved', `Reset now returns ${madeWorkspace.name} to this layout`);
  };
  const resetWorkspaceLabel = madeWorkspace?.start ? 'Reset to saved layout' : 'Reset workspace to default';
  // NEW WORKSPACE… (2026-11-17, "allow me to create new workspaces"): a
  // named COPY of the workspace in use — its toolbar layout and tab
  // orientation — based on the same built-in, and switched to. The user's
  // own workspaces can be renamed and deleted (a toast with Undo); the
  // built-ins cannot. The copy takes the hidden tools too.
  const [workspaceDialog, setWorkspaceDialog] = React.useState<{ mode: 'new' | 'rename'; id?: string } | null>(null);
  const createWorkspace = (name: string) => {
    const id = `custom-${Date.now().toString(36)}`;
    const hidden = [...hiddenToolsOf(preferences, workspace)];
    // (its starting state is kept, for its Reset to go back to, 2026-11-19)
    const start = { layout: toolbarLayout.layout, hidden, ...(tabsVertical ? { tabsVertical: true } : {}) };
    updatePreference('customWorkspaces', [...customWorkspaces, { id, name, base: baseWorkspace, start }]);
    updatePreference('toolbarLayouts', { ...(preferences.toolbarLayouts ?? {}), [id]: toolbarLayout.layout });
    if (tabsVertical) updatePreference('workspaceTabsVertical', { ...(preferences.workspaceTabsVertical ?? {}), [id]: true });
    updatePreference('workspaceHiddenTools', { ...(preferences.workspaceHiddenTools ?? {}), [id]: [...hidden] });
    updatePreference('activeWorkspace', id);
  };
  const renameWorkspace = (id: string, name: string) =>
    updatePreference('customWorkspaces', customWorkspaces.map((w) => (w.id === id ? { ...w, name } : w)));
  const deleteWorkspace = (id: string) => {
    const gone = customWorkspaces.find((w) => w.id === id);
    if (!gone) return;
    const before = {
      list: customWorkspaces,
      layouts: preferences.toolbarLayouts,
      vertical: preferences.workspaceTabsVertical,
      hidden: preferences.workspaceHiddenTools,
      active: workspace,
    };
    updatePreference('customWorkspaces', customWorkspaces.filter((w) => w.id !== id));
    const layouts = { ...(preferences.toolbarLayouts ?? {}) };
    delete layouts[id];
    updatePreference('toolbarLayouts', layouts);
    const vertical = { ...(preferences.workspaceTabsVertical ?? {}) };
    delete vertical[id];
    updatePreference('workspaceTabsVertical', vertical);
    const hiddenByWs = { ...(preferences.workspaceHiddenTools ?? {}) };
    delete hiddenByWs[id];
    updatePreference('workspaceHiddenTools', hiddenByWs);
    // Deleting the one in use falls back to the built-in it was made from
    if (workspace === id) handleWorkspacePick(gone.base);
    toast.info('Workspace deleted', `"${gone.name}" and its toolbar layout`, [
      { label: 'Undo', onClick: () => {
        updatePreference('customWorkspaces', before.list);
        updatePreference('toolbarLayouts', before.layouts);
        updatePreference('workspaceTabsVertical', before.vertical);
        updatePreference('workspaceHiddenTools', before.hidden);
        handleWorkspacePick(before.active);
      } },
    ]);
  };
  // The tab strip's / the rail's own small menu (2026-11-16, vertical tabs)
  const [tabsMenu, setTabsMenu] = React.useState<{ x: number; y: number; from: 'tabs' | 'rail' } | null>(null);
  const [builderBarId, setBuilderBarId] = React.useState<string | null>(null);
  // AN EMPTY GROUP'S PLUS SHOWS ON HOVER (2026-11-18, "on hovering over an
  // empty group, offer up a plus button" — after "I don't like the plus
  // icon" took the always-on one away the same day): it opens the group's
  // Add tool list alone, under it
  const openAddToolMenu = React.useCallback((barId: string, anchor: { x: number; y: number }) => setBarMenu({ barId, ...anchor, addOnly: true }), []);
  const openBarMenu = React.useCallback((barId: string | null, anchor: { x: number; y: number }, region?: ToolbarRegion, toolId?: string, beforeToolId?: string | null, row?: number) => setBarMenu({ barId, ...anchor, region, toolId, beforeToolId, row }), []);
  // a separator or a flexible space fits a column as it does a row
  const toolFitsVertical = (id: string) => isLayoutItem(id) || isBankLayoutItem(id) || toolStandsInColumn(id);
  // ⌘-DRAG A TOOL (2026-11-16): released off the toolbars it comes off them,
  // silently since 2026-11-18 (no toast)
  // THE TOOL BANK's drops share the drag (2026-11-18): a tool on no toolbar
  // is ADDED (`insertTool` / `addToolToNewBar` move one that is on one), a
  // hidden one is SHOWN, and the bank's separator and space are made fresh
  const { hidden: workspaceHidden, setHidden: setWorkspaceHidden } = useHiddenTools();
  const showTool = (toolId: string) => {
    if (workspaceHidden.includes(toolId)) setWorkspaceHidden(workspaceHidden.filter((t) => t !== toolId));
  };
  const toolDrag = useToolbarToolDrag({
    layout: toolbarLayout.layout,
    toolFitsVertical,
    onMoveInto: (toolId, barId, beforeToolId) => {
      toolbarLayout.editLayout((base) => (
        toolId === BANK_SEPARATOR_ID ? insertSeparator(base, barId, beforeToolId)
          : toolId === BANK_SPACER_ID ? insertSpacer(base, barId, beforeToolId)
            : insertTool(base, toolId, barId, beforeToolId)
      ));
      showTool(toolId);
    },
    onMoveToNewBar: (toolId, placement) => {
      toolbarLayout.editLayout((base) => addToolToNewBar(base, toolId, placement));
      showTool(toolId);
    },
    intoOnly: isBankLayoutItem,
    // A REMOVAL IS SILENT (2026-11-18, "this tool removed toast is so
    // annoying", then "drop it too"): no toast in the bank or out of it —
    // the tool is back in the bank (View › Edit toolbars…) to drag out again
    onRemove: (toolId) => toolbarLayout.editLayout((base) => removeTool(base, toolId)),
    unremovable: UNREMOVABLE_TOOLS,
  });
  React.useEffect(() => {
    if (activeMenuItem !== 'project') setToolbarEditing(false);
  }, [activeMenuItem]);
  React.useEffect(() => {
    if (!toolbarEditing) return;
    // Escape leaves the mode, and nothing else (taken before the app's
    // Escape chain, which would clear the selection)
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopPropagation();
      setToolbarEditing(false);
    };
    document.addEventListener('keydown', onKeyDown, true);
    return () => document.removeEventListener('keydown', onKeyDown, true);
  }, [toolbarEditing]);
  const dockDrag: ToolbarDockDrag = {
    draggingBarId: barDrag.draggingBarId,
    barTarget: barDrag.dropTarget,
    onGripMouseDown: barDrag.onGripMouseDown,
    editing: toolbarEditing,
    draggingToolId: toolDrag.draggingToolId,
    toolTarget: toolDrag.target,
    onToolMouseDown: toolDrag.onToolMouseDown,
    // whether what is in hand fits a side toolbar (a column)
    fitsVertical: barDrag.draggingBarId ? barDrag.fitsVertical : toolDrag.fitsVertical,
  };
  // The side docks' bands, for whichever drag is in flight
  const sideDrag = barDrag.draggingBarId
    ? { rowRect: barDrag.rowRect, fits: barDrag.fitsVertical, region: barDrag.dropTarget?.region ?? null, ghost: barDrag.ghost }
    : toolDrag.draggingToolId
      ? { rowRect: toolDrag.rowRect, fits: toolDrag.fitsVertical, region: toolDrag.target?.region ?? null, ghost: toolDrag.ghost }
      : null;
  // THE METERS ARE IN THE DOCK SYSTEM (2026-11-10, "pull the horizontal
  // and vertical layouts of the meters into the same system"): what is
  // STATE is whether a meter is shown on its toolbar or only in its button's
  // flyout; HORIZONTAL OR VERTICAL is where its toolbar is docked — a side
  // dock stands it up. The 'flyout' / 'horizontal' / 'vertical' the
  // toolbar's pickers speak is derived from the two, and a pick of the
  // other orientation MOVES the meter's tool, into a column of its own at
  // the right dock's far edge (vertical) or a toolbar of its own at the end
  // of the top dock (horizontal).
  const meterOnBar = preferences.playbackMeterOnToolbar;
  const recordingMeterOnBar = preferences.recordingMeterOnToolbar;
  const setMeterOnBar = (on: boolean) => updatePreference('playbackMeterOnToolbar', on);
  const setRecordingMeterOnBar = (on: boolean) => updatePreference('recordingMeterOnToolbar', on);
  const toolInSideDock = (toolId: string) => {
    const region = findTool(toolbarLayout.layout, toolId)?.region;
    return region === 'left' || region === 'right' || region === 'left-inner' || region === 'right-inner';
  };
  const meterOrientation: 'flyout' | 'horizontal' | 'vertical' = !meterOnBar ? 'flyout'
    : toolInSideDock('playback-meter') ? 'vertical' : 'horizontal';
  const recordingMeterOrientation: 'flyout' | 'horizontal' | 'vertical' = !recordingMeterOnBar ? 'flyout'
    : toolInSideDock('microphone-levels') ? 'vertical' : 'horizontal';
  const placeMeter = (toolId: string, next: 'flyout' | 'horizontal' | 'vertical', setOnBar: (on: boolean) => void) => {
    setOnBar(next !== 'flyout');
    if (next === 'flyout') return;
    const side = toolInSideDock(toolId);
    // (a column of its own at the far right, where the docked meter always stood)
    if (next === 'vertical' && !side) toolbarLayout.moveToolToNewBar(toolId, { region: 'right', newRowAt: toolbarLayout.layout.right.length });
    if (next === 'horizontal' && side) {
      toolbarLayout.moveToolToNewBar(toolId, { region: 'top', row: Math.max(0, toolbarLayout.layout.top.length - 1), beforeBarId: null });
    }
  };
  // The playback meter's LOOK (2026-11-04, the Playback meter flyout):
  // style, type, dB range — session state, as the orientation is
  const [meterLook, setMeterLook] = React.useState<PlaybackMeterLook>(DEFAULT_PLAYBACK_METER_LOOK);

  // Project-toolbar responsiveness (compact icon swap + label drop) is
  // now handled inside ProjectToolbar itself. We just provide the
  // workspace value/options and a single change handler.
  function handleWorkspacePick(next: string) {
    updatePreference('activeWorkspace', next);
    const base = baseOf(next);
    if (base === 'spectral-editing') dispatch({ type: 'SET_SPECTROGRAM_MODE', payload: true });
    else if (base === 'classic') dispatch({ type: 'SET_SPECTROGRAM_MODE', payload: false });
  }
  const [beatsPerMeasure, setBeatsPerMeasure] = React.useState(4);
  const [noteValue, setNoteValue] = React.useState(4);

  // Context menu state (from context) — only destructure what App.tsx uses directly
  const {
    effectsPanel, setEffectsPanel,
    effectDialog, setEffectDialog,
    timeSelectionContextMenu, setTimeSelectionContextMenu,
    canvasContextMenu, setCanvasContextMenu,
    contextMenuClosedTimeRef,
    timeSelectionMenuRef,
  } = useContextMenus();

  // Initialize reverb effect when dialog opens
  React.useEffect(() => {
    if (effectDialog && effectDialog.effectName === 'Reverb') {
      const effectId = effectDialog.trackIndex !== undefined
        ? `track-${effectDialog.trackIndex}-effect-${effectDialog.effectIndex}`
        : `master-effect-${effectDialog.effectIndex}`;

      // Create reverb instance (will be reused if already exists)
      audioEngine.getReverbEffect(effectId);
    }
  }, [effectDialog, audioEngine]);

  // THE SPECTRUM ANALYZER (2026-12-03): a non-modal window on what is
  // playing — the master output, or one track. It is also an effect, so
  // OPENING ITS SLOT opens this window on that slot's track (the master's
  // slots on the master) in place of the effect dialog.
  const [spectrumAnalyzer, setSpectrumAnalyzer] = React.useState<{ open: boolean; sourceId: string }>({ open: false, sourceId: MASTER_SOURCE_ID });
  React.useEffect(() => {
    if (!effectDialog || !isSpectrumAnalyzerEffect({ id: effectDialog.effectId, name: effectDialog.effectName })) return;
    const track = effectDialog.trackIndex !== undefined ? state.tracks[effectDialog.trackIndex] : undefined;
    setSpectrumAnalyzer({ open: true, sourceId: track ? String(track.id) : MASTER_SOURCE_ID });
    setEffectDialog(null);
    // the dialog's opening is the event; the tracks are read as it lands
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [effectDialog]);

  // Update effect chains whenever effects change
  React.useEffect(() => {
    audioEngine.updateEffectChains(state.tracks, state.masterEffects, state.masterAutomation);
  }, [state.tracks, state.masterEffects, state.masterAutomation, audioEngine]);

  // Update effects panel when track selection changes
  React.useEffect(() => {
    if (effectsPanel?.isOpen && state.selectedTrackIndices.length > 0) {
      const selectedTrackIndex = state.selectedTrackIndices[0];
      if (effectsPanel.trackIndex !== selectedTrackIndex) {
        setEffectsPanel({
          ...effectsPanel,
          trackIndex: selectedTrackIndex,
        });
      }
    }
  }, [state.selectedTrackIndices, effectsPanel]);


  // Update display while playing - master toggle for auto-scroll
  const [updateDisplayWhilePlaying, setUpdateDisplayWhilePlaying] = React.useState(true);

  // Pinned playhead mode - playhead stays at center, canvas scrolls (only when updateDisplayWhilePlaying is true)
  const [pinnedPlayHead, setPinnedPlayHead] = React.useState(false);

  // Click ruler to start playback - clicking timeline ruler starts playback from that position
  const [clickRulerToStartPlayback, setClickRulerToStartPlayback] = React.useState(false);

  // Zoom toggle levels - two predefined zoom levels to toggle between
  const [zoomToggleLevel1, setZoomToggleLevel1] = React.useState('zoom-default');
  const [zoomToggleLevel2, setZoomToggleLevel2] = React.useState('5ths-of-seconds');

  // Track the anchor point for range selection (Shift+Arrow)
  const [selectionAnchor, setSelectionAnchor] = React.useState<number | null>(null);

  // Track whether the control panel specifically has focus. Only the
  // setter is consumed (EditorLayout's useTrackPanelHandlers writes it via
  // onFocusChange) — the read side was the now-removed EditorLayoutProps
  // `controlPanelHasFocus` prop, which EditorLayout never read.
  const [, setControlPanelHasFocus] = React.useState<number | null>(null);

  // Track whether the track container (.track div) has keyboard focus
  const [containerFocusedTrack, setContainerFocusedTrack] = React.useState<number | null>(null);

  // Track canvas height for playhead stalk
  const [canvasHeight, setCanvasHeight] = React.useState(0);

  // Track mouse cursor position in timeline (in seconds)
  const [mouseCursorPosition, setMouseCursorPosition] = React.useState<number | undefined>(undefined);

  // Track mouse cursor Y position for vertical ruler (in pixels, relative to tracks container)
  const [mouseCursorY, setMouseCursorY] = React.useState<number | undefined>(undefined);

  // Track whether mouse is over a track (not gap between tracks)
  const [isOverTrack, setIsOverTrack] = React.useState(false);

  const scrollContainerRef = React.useRef<HTMLDivElement>(null);
  const trackHeaderScrollRef = React.useRef<HTMLDivElement>(null);
  // Captures the menu button that opened the track context menu so
  // focus can return there once the menu closes (after an item is
  // picked or Escape). Shared between EditorLayout (writes the trigger)
  // and AppContextMenus (reads it on close).
  const trackMenuTriggerRef = React.useRef<HTMLElement | null>(null);
  // Tracks the scrollTop value we most recently wrote to each scroller.
  // When the resulting echo scroll event arrives, its scrollTop matches
  // and we know to absorb it instead of syncing back, which avoids the
  // ping-pong drift that the previous flag+RAF pattern was prone to.
  const lastWrittenScrollTopRef = React.useRef<{ canvas: number; header: number }>({ canvas: -1, header: -1 });
  const isProgrammaticScrollRef = React.useRef(false);

  // Zoom controls
  const {
    pixelsPerSecond, setPixelsPerSecond: _setPixelsPerSecond,
    zoomIn, zoomOut, zoomToSelection, zoomToFitProject, zoomToggle,
    timelineWidth, timelineDuration, maxPixelsPerSecond, minPixelsPerSecond,
  } = useZoomControls({
    state: { tracks: state.tracks, timeSelection: state.timeSelection, playheadPosition: state.playheadPosition },
    scrollContainerRef,
    zoomToggleLevel1,
    zoomToggleLevel2,
  });

  // Track the anchor point for time selection (the fixed end while extending)
  const selectionAnchorRef = React.useRef<number | null>(null);

  // Track the current selection edges for rapid arrow key updates
  const selectionEdgesRef = React.useRef<{ startTime: number; endTime: number } | null>(null);

  // Clipboard for copy/cut/paste
  const [clipboard, setClipboard] = React.useState<ClipboardState | null>(null);

  // Playback controls
  const recordingManagerRef = React.useRef<RecordingManager | null>(null);
  // The microphone button's flyout (2026-11-04): the input gain, one value
  // for the one microphone — RecordingManager applies it to every chain
  const [microphoneGain, setMicrophoneGain] = React.useState(() => RecordingManager.getInputGain());
  const handleMicrophoneGainChange = React.useCallback((gain: number) => {
    RecordingManager.setInputGain(gain);
    setMicrophoneGain(gain);
  }, []);
  // ...and its two settings, the preferences (2026-11-04): hear yourself
  // while recording; meter the mic when not recording
  const inputMonitoringWasRef = React.useRef(preferences.enableInputMonitoring);
  React.useEffect(() => {
    RecordingManager.setInputMonitoring(preferences.enableInputMonitoring);
    // Turning it ON warns (2026-11-04, after a feedback scream): the mic
    // through a laptop's own speakers is a loop
    if (preferences.enableInputMonitoring && !inputMonitoringWasRef.current) {
      toast.warning('Input monitoring on', 'Use headphones: through speakers the microphone hears itself');
    }
    inputMonitoringWasRef.current = preferences.enableInputMonitoring;
  }, [preferences.enableInputMonitoring]);
  // RecordingManager CUTS the route and turns the setting off when the
  // playback device is a speaker, or when the level reads as feedback
  React.useEffect(() => {
    RecordingManager.setMonitoringCutHandler((reason) => {
      updatePreference('enableInputMonitoring', false);
      toast.error(
        'Input monitoring turned off',
        reason === 'speakers'
          ? 'The playback device is a speaker, and the microphone would hear it. Use headphones to monitor'
          : 'The microphone was hearing the speakers (feedback). Use headphones to monitor',
      );
    });
    return () => RecordingManager.setMonitoringCutHandler(null);
  }, [updatePreference]);
  React.useEffect(() => {
    RecordingManager.setIdleMetering(preferences.showMicMetering);
  }, [preferences.showMicMetering]);
  const playback = usePlaybackControls({
    state, dispatch, recordingManagerRef, scrollContainerRef,
    pixelsPerSecond, updateDisplayWhilePlaying, pinnedPlayHead, isProgrammaticScrollRef,
    preservePitch: preferences.preservePitchAtSpeed,
  });
  const {
    isPlaying, setIsPlaying, handlePlay, handleStop,
    audioManagerRef, trackMeterLevels, trackMeterPeaks, setTrackMeterLevels: _setTrackMeterLevels,
    masterMeterLevel,
    masterMeterPeak,
  } = playback;

  // Recording
  const {
    handleRecord, handleStopRecording, isMicMonitoring, recordingClipId, punchPointPosition,
  } = useRecording({
    state, dispatch, audioManagerRef, recordingManagerRef,
    rollInTimeEnabled,
    rollInTime: parseFloat(preferences.rollInTime) || 3,
  });

  // Timer Record (2026-10-19): the setup dialog hands the hook a schedule,
  // the blocking dialog holds the app through the wait AND the recording,
  // the hook starts and stops the recording through Record and Stop and
  // then runs the completion actions.
  const timerRecord = useTimerRecord({
    isRecording: state.isRecording,
    onStartRecording: handleRecord,
    onStopRecording: handleStopRecording,
    // The completion actions, for real (2026-10-19, "can we actually save
    // and export?"): a browser cannot write to a path, so SAVE is the
    // project's own save-to-computer (the .audacityweb download, which
    // raises its own "Project downloaded" toast with the file) and EXPORT
    // is the project mixdown handed to the browser as a WAV named from the
    // path's last segment, with its own "Audio exported" toast — the
    // second line is the destination, no verb repeated (2026-10-20). A
    // failed export is "Export failed" with the reason, as the export
    // modal says it. Quit toasts nothing: an app that is quitting has no
    // reader (and is not wired in the prototype).
    onComplete: async (s) => {
      if (s.saveProject) await handleSaveToComputer();
      if (s.exportAudio) {
        try {
          const { blob } = await audioManagerRef.current.mixdown(state.tracks, state.masterEnvelope);
          const name = safeFileName((s.exportPath.split('/').pop() || 'timed-recording.wav').replace(/\.[^.]+$/, '')) + '.wav';
          downloadBlob(blob, name);
          toast.success('Audio exported', `Downloads/${name}`);
        } catch (err) {
          toast.error('Export failed', err instanceof Error ? err.message : String(err));
        }
      }
    },
  });
  // Stop cancels a WAITING timer; a RECORDING one it ends, and the hook
  // sees the recording stop and runs the completion
  const handleStopAll = React.useCallback(() => {
    if (timerRecord.isArmed) timerRecord.cancel();
    return handleStop();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [timerRecord.isArmed, timerRecord.cancel, handleStop]);

  // Master meter: compute combined level from all track meters
  const {
    masterVolume, handleMasterVolumeChange, masterMuted, toggleMasterMute, masterLevelLeft, masterLevelRight, masterRecentPeak,
  } = useMasterMeter({ masterMeterLevel, masterMeterPeak, audioManagerRef });

  // Loop region
  // Audio setup's device lists and picks — after usePlaybackControls, since
  // a playback pick re-routes the audio manager's output (2026-11-04)
  const {
    audioSetupMenuAnchor, setAudioSetupMenuAnchor,
    selectedRecordingDevice, selectedPlaybackDevice,
    selectedRecordingDeviceId, selectedPlaybackDeviceId,
    selectRecordingDevice, selectPlaybackDevice, rescanAudioDevices,
    availableAudioInputs, availableAudioOutputs,
  } = useAudioDeviceMenu(audioManagerRef);
  const loopRegion = useLoopRegion({
    audioManagerRef,
    timeSelection: state.timeSelection,
    bpm,
    beatsPerMeasure,
    noteValue,
  });
  const {
    loopRegionEnabled,
    loopRegionStart,
    loopRegionEnd,
    toggleLoopRegion,
  } = loopRegion;

  // View > track-size commands (AU3 heritage): Fit tracks to height
  // (Ctrl/Cmd+Shift+F) sizes every track to fill the canvas viewport;
  // Collapse all (Ctrl/Cmd+Shift+C) shrinks to the 44px floor, REMEMBERING
  // each height, and Expand all (Ctrl/Cmd+Shift+X) RESTORES the collapsed
  // tracks to them (2026-10-22, "collapse remembers, expand restores" —
  // utils/trackHeightMemory.ts; Expand set every track to 114 until then).
  const heightMemoryRef = React.useRef<HeightMemory>(new Map());
  const applyHeightUpdates = React.useCallback((updates: HeightUpdate[]) => {
    updates.forEach(({ index, height }) => dispatch({ type: 'UPDATE_TRACK_HEIGHT', payload: { index, height } }));
  }, [dispatch]);
  const setAllTrackHeights = React.useCallback((height: number) => {
    state.tracks.forEach((t, index) => {
      if ((t.height || 114) !== height) {
        dispatch({ type: 'UPDATE_TRACK_HEIGHT', payload: { index, height } });
      }
    });
  }, [state.tracks, dispatch]);

  const handleFitTracksToHeight = React.useCallback(() => {
    const viewport = scrollContainerRef.current?.clientHeight ?? 0;
    const per = computeFitTrackHeight(viewport, state.tracks.length, TOP_GAP, TRACK_GAP);
    if (per !== null) setAllTrackHeights(per);
  }, [state.tracks.length, setAllTrackHeights]);

  const handleExpandAllTracks = React.useCallback(() => {
    applyHeightUpdates(expandTracks(state.tracks, state.tracks.map((_, i) => i), heightMemoryRef.current));
  }, [state.tracks, applyHeightUpdates]);
  // Reset (2026-10-29): every track back to the default, whatever it is
  const handleResetAllTrackHeights = React.useCallback(() => {
    applyHeightUpdates(resetTracks(state.tracks, state.tracks.map((_, i) => i), heightMemoryRef.current));
  }, [state.tracks, applyHeightUpdates]);
  const handleCollapseAllTracks = React.useCallback(() => {
    applyHeightUpdates(collapseTracks(state.tracks, state.tracks.map((_, i) => i), heightMemoryRef.current));
  }, [state.tracks, applyHeightUpdates]);
  // Option+Cmd+Up/Down (+Shift: every track): the wheel's steps from the
  // keyboard (2026-10-08). "The track I'm on" is resolved in order: the
  // track of the clip or header with DOM FOCUS (clip focus and track
  // focus are separate state — reading only focusedTrackIndex grew the
  // wrong track with a clip focused, and nothing at all in a project
  // with no track focus: "I promise it doesn't work, expand all does"),
  // then the focused track, then the selected tracks, then every track.
  // A focused track INSIDE the selection takes the whole selection
  // (2026-11-04) — utils/tracksImOn.ts has the rule.
  const resolveTracksImOn = React.useCallback((): number[] => {
    const active = document.activeElement as HTMLElement | null;
    const fromClip = active?.closest<HTMLElement>('[data-track-index]')?.getAttribute('data-track-index');
    const fromPanel = active?.closest<HTMLElement>('[data-track-panel-index]')?.getAttribute('data-track-panel-index');
    const fromDom = fromClip ?? fromPanel;
    const domIndex = fromDom !== null && fromDom !== undefined && state.tracks[Number(fromDom)] ? Number(fromDom) : null;
    return resolveTracksImOnRule(state.tracks.length, domIndex ?? state.focusedTrackIndex, state.selectedTrackIndices);
  }, [state.tracks, state.focusedTrackIndex, state.selectedTrackIndices]);
  const handleTrackHeightStep = React.useCallback((delta: number, scope: 'focused' | 'all') => {
    const targets = scope === 'all' ? state.tracks.map((_, i) => i) : resolveTracksImOn();
    targets.forEach((index) => {
      const t = state.tracks[index];
      if (!t) return;
      dispatch({ type: 'UPDATE_TRACK_HEIGHT', payload: { index, height: Math.max(44, (t.height || 114) + delta) } });
    });
  }, [state.tracks, resolveTracksImOn, dispatch]);
  // Collapse / expand the SELECTED tracks (2026-10-08, "collapse just the
  // selected track" — AU3's per-track minimise button, as a command):
  // the selected tracks, or with none selected the track I'm on.
  // THE FOCUSED TRACK, not the selection (2026-10-08, "it should be the
  // focused track that gets resized"): the track you are on — the clip or
  // header with DOM focus, then the focused track — and the selection only
  // when nothing is focused (`resolveTracksImOn`'s order). One rule for
  // collapse, expand and fit.
  const handleCollapseSelectedTracks = React.useCallback(() => {
    applyHeightUpdates(collapseTracks(state.tracks, resolveTracksImOn(), heightMemoryRef.current));
  }, [state.tracks, resolveTracksImOn, applyHeightUpdates]);
  const handleExpandSelectedTracks = React.useCallback(() => {
    applyHeightUpdates(expandTracks(state.tracks, resolveTracksImOn(), heightMemoryRef.current));
  }, [state.tracks, resolveTracksImOn, applyHeightUpdates]);
  // G / Shift+G (2026-12-01, "Idea B: single keys"): collapse or expand
  // the track I'm on / every track (toggleTracks has the mixed rule)
  const handleToggleSelectedTracks = React.useCallback(() => {
    applyHeightUpdates(toggleTracks(state.tracks, resolveTracksImOn(), heightMemoryRef.current));
  }, [state.tracks, resolveTracksImOn, applyHeightUpdates]);
  const handleToggleAllTracks = React.useCallback(() => {
    applyHeightUpdates(toggleTracks(state.tracks, state.tracks.map((_, i) => i), heightMemoryRef.current));
  }, [state.tracks, applyHeightUpdates]);
  // ⌥⌘0 (2026-11-12, "a chord for reset to default height?"): the track
  // I'm on back to 114, whatever it is; Shift = every track
  const handleResetSelectedTracks = React.useCallback(() => {
    applyHeightUpdates(resetTracks(state.tracks, resolveTracksImOn(), heightMemoryRef.current));
  }, [state.tracks, resolveTracksImOn, applyHeightUpdates]);
  // ⌥⌘0 IS A BLOW-UP (2026-11-12, "should we instead make it blow up
  // big?" — Cubase's Z, REAPER's maximize, replacing the 2026-10-08
  // leftover-room fit whose share rule is retired with it): the track(s)
  // I'm on take the viewport and every OTHER track drops to the 44 floor
  // THROUGH THE COLLAPSE MEMORY, so the floors are ordinary collapses —
  // Expand restores them, and so does the toggle. A SECOND PRESS on the
  // same track, still at the blown-up height, PUTS EVERYTHING BACK: the
  // others expand from memory, the big track returns to its own
  // pre-blow-up height. Pressing on a DIFFERENT track HANDS THE BIG LANE
  // OVER — the former big track floors remembering its ORIGINAL height
  // (not the blown-up one), and a pressed track that was itself floored
  // restores later to what IT remembered. Everything fits the viewport
  // by construction, so the view scrolls to the top.
  const blowUpRef = React.useRef<{ ids: number[]; bigHeight: number; prev: Map<number, number> } | null>(null);
  const fitTracksToHeightFor = React.useCallback((pressed: number[]) => {
    const viewport = scrollContainerRef.current?.clientHeight ?? 0;
    if (viewport <= 0 || pressed.length === 0) return;
    const pressedSet = new Set(pressed);
    const pressedIds = pressed.map((i) => state.tracks[i]?.id).filter((id): id is number => id !== undefined);
    const heightOf = (t: { height?: number }) => t.height || DEFAULT_TRACK_HEIGHT;

    // A SECOND PRESS ON THE SAME TRACK DOES NOTHING (2026-11-12,
    // "pressing it again shouldn't do anything right?!" — replacing the
    // toggle built hours earlier, whose restore read as "all tracks are
    // sharing height": everything snapping back to 114 looked like yet
    // another resize, not an undo). The command is IDEMPOTENT while its
    // scene stands; the way back out is Expand / Reset, whose job it
    // already is — the floors are ordinary collapses. The EVERY-TRACK
    // fallback counts as "the same track" too: with focus off every
    // row, resolveTracksImOn answers with all tracks, and blowing the
    // whole project up from that was the original bug.
    const active = blowUpRef.current;
    const activeStands = active
      && active.ids.every((id) => {
        const t = state.tracks.find((tr) => tr.id === id);
        return !!t && heightOf(t) === active.bigHeight;
      });
    const noNewTarget = pressedIds.every((id) => active?.ids.includes(id))
      || pressed.length === state.tracks.length;
    if (active && activeStands && noNewTarget) return;

    // ACTIVATION (or handover). The pressed tracks' restore heights: a
    // floored one restores to what it remembered, an open one to itself.
    const prev = new Map<number, number>();
    pressed.forEach((i) => {
      const t = state.tracks[i];
      if (!t) return;
      const h = heightOf(t);
      prev.set(t.id, isCollapsedHeight(h) ? (heightMemoryRef.current.get(t.id) ?? DEFAULT_TRACK_HEIGHT) : h);
      heightMemoryRef.current.delete(t.id); // open now — no stale memory
    });

    // Floor the others through the collapse memory…
    const others = state.tracks.map((_t, i) => i).filter((i) => !pressedSet.has(i));
    const collapseUpdates = collapseTracks(state.tracks, others, heightMemoryRef.current);
    // …but a HANDED-OVER big track must remember its original height,
    // not the blown-up one the collapse just recorded
    if (active && activeStands) {
      active.ids.forEach((id) => {
        if (!pressedIds.includes(id) && heightMemoryRef.current.has(id)) {
          heightMemoryRef.current.set(id, active.prev.get(id) ?? DEFAULT_TRACK_HEIGHT);
        }
      });
    }
    applyHeightUpdates(collapseUpdates);

    // The room the floors leave, from the post-collapse picture (hidden
    // children of collapsed groups contribute nothing, as in every y-walk)
    const after = state.tracks.map((t, i) => {
      const upd = collapseUpdates.find((u) => u.index === i);
      return upd ? { ...t, height: upd.height } : t;
    });
    const occupied = after.reduce((sum, _t, i) => (
      pressedSet.has(i) ? sum : sum + effectiveTrackStride(after, i, DEFAULT_TRACK_HEIGHT, TRACK_GAP)
    ), 0);
    const per = computeFitTrackHeight(viewport, pressed.length, TOP_GAP, TRACK_GAP, occupied);
    if (per === null) return;
    pressed.forEach((index) => {
      if (heightOf(state.tracks[index] ?? {}) !== per) dispatch({ type: 'UPDATE_TRACK_HEIGHT', payload: { index, height: per } });
    });
    blowUpRef.current = { ids: pressedIds, bigHeight: per, prev };
    if (scrollContainerRef.current) scrollContainerRef.current.scrollTop = 0;
  }, [state.tracks, dispatch, applyHeightUpdates]);
  const handleFitSelectedTracksToHeight = React.useCallback(() => {
    fitTracksToHeightFor(resolveTracksImOn());
  }, [fitTracksToHeightFor, resolveTracksImOn]);
  // THE TRACK'S OWN MENU (2026-10-22, the design brief: "single-track
  // height control belongs in this menu"): the same edits for the row the
  // menu was opened from — AND, SINCE 2026-11-11, FOR EVERY SELECTED TRACK
  // WHEN THAT ROW IS ONE OF THEM ("if I have multiple tracks selected and
  // I right click and do a track height resize, it should effect all
  // selected tracks"): the drag's rule (a selected track's edge resizes
  // every selected track) and the clip edits' — a row outside the
  // selection is acted on alone. The resize edge's double-click reset
  // comes through here too, so it follows the same rule.
  const heightMenuTargets = React.useCallback((index: number): number[] => {
    const selected = state.selectedTrackIndices ?? [];
    return selected.includes(index) ? [...selected].sort((a, b) => a - b) : [index];
  }, [state.selectedTrackIndices]);
  const handleCollapseTrack = React.useCallback((index: number) => {
    applyHeightUpdates(collapseTracks(state.tracks, heightMenuTargets(index), heightMemoryRef.current));
  }, [state.tracks, applyHeightUpdates, heightMenuTargets]);
  const handleExpandTrack = React.useCallback((index: number) => {
    applyHeightUpdates(expandTracks(state.tracks, heightMenuTargets(index), heightMemoryRef.current));
  }, [state.tracks, applyHeightUpdates, heightMenuTargets]);
  const handleFitTrackToHeight = React.useCallback((index: number) => {
    fitTracksToHeightFor(heightMenuTargets(index));
  }, [fitTracksToHeightFor, heightMenuTargets]);
  const handleResetTrackHeight = React.useCallback((index: number) => {
    applyHeightUpdates(resetTracks(state.tracks, heightMenuTargets(index), heightMemoryRef.current));
  }, [state.tracks, applyHeightUpdates, heightMenuTargets]);

  // Seek while playing (Audacity 3's arrows): ← / → a second, Shift
  // fifteen — a capture listener of its own, ahead of the chain below
  // The status bar (2026-11-05, the Figma Status/Info bar spec): its
  // second slot says what the pointer is over; its cue reads Seeking
  // while a seek key is held
  const statusInfo = useStatusInfo(preferences.operatingSystem);
  const [isSeeking, setIsSeeking] = React.useState(false);
  usePlaybackSeekKeys({ audioManagerRef, state, dispatch, onSeekingChange: setIsSeeking });

  // Keyboard shortcuts
  useKeyboardShortcuts({
    state, dispatch, handlePlay, handleRecord, handleStopRecording,
    selectionAnchor, setSelectionAnchor,
    selectionAnchorRef, selectionEdgesRef,
    effectsPanel, setEffectsPanel,
    clipboard, setClipboard,
    isFlatNavigation,
    toggleLoopRegion,
    audioManagerRef,
    onOpenPreferences: () => setIsPreferencesModalOpen(true),
    onCommandPalette: () => setIsCommandPaletteOpen(true),
    onToggleMixer: () => setMixerPanelOpen((prev) => !prev),
    onSpeedStep: playback.stepPlaybackSpeed,
    onSpeedToggle: playback.togglePlaybackSpeed,
    onFitTracksToHeight: handleFitTracksToHeight,
    onExpandAllTracks: handleExpandAllTracks,
    onCollapseAllTracks: handleCollapseAllTracks,
    onTrackHeightStep: handleTrackHeightStep,
    onCollapseSelectedTracks: handleCollapseSelectedTracks,
    onExpandSelectedTracks: handleExpandSelectedTracks,
    onFitSelectedTracksToHeight: handleFitSelectedTracksToHeight,
    onResetSelectedTrackHeights: handleResetSelectedTracks,
    onResetAllTrackHeights: handleResetAllTrackHeights,
    onToggleSelectedTracks: handleToggleSelectedTracks,
    onToggleAllTracks: handleToggleAllTracks,
    onZoomIn: zoomIn,
    onZoomOut: zoomOut,
  });

  // Hold Cmd (Ctrl on Windows/Linux) to grab-pan the canvas. The
  // hook applies the hand cursor app-wide via a class on <html>, so
  // we don't need to thread state down into EditorLayout / Canvas.
  useGrabToPan({ scrollContainerRef });

  // Selection-follows-focus invariant: whenever the focused track is
  // set but the selection is empty (project load, after a delete,
  // after any code path that moves focus without explicitly seeding a
  // selection), bring selection into line with focus. Only fires when
  // selection is empty so we don't squash deliberate multi-select or
  // an in-flight Cmd+Arrow peek (which leaves selection > 0).
  React.useEffect(() => {
    if (preferences.trackSelectionMode !== 'follows-focus') return;
    const focused = state.focusedTrackIndex;
    if (focused === null || focused === undefined) return;
    if (state.selectedTrackIndices.length > 0) return;
    if (focused < 0 || focused >= state.tracks.length) return;
    dispatch({ type: 'SELECT_TRACK', payload: focused });
  }, [
    preferences.trackSelectionMode,
    state.focusedTrackIndex,
    state.selectedTrackIndices,
    state.tracks.length,
    dispatch,
  ]);

  // Sync playhead position with TimeCode display
  const currentTime = state.playheadPosition;

  // Load projects from IndexedDB on mount
  React.useEffect(() => {
    const loadProjects = async () => {
      const projects = await getProjects();
      setIndexedDBProjects(projects);
      // Recovery audio of projects that no longer exist goes (the desktop app)
      // (never on an empty list: a list that failed to load reads as empty)
      if (projects.length > 0) void projectFilesApi()?.recoveryPrune?.(projects.map((p) => p.id)).catch(() => undefined);
    };
    loadProjects();
  }, []);

  // PROJECTS ARE FILES IN THE DESKTOP APP (2026-12-09; utils/projectFileStore.ts):
  // the project in front is one of those when it has a file, or is a new
  // one not yet saved to a file — it can then have unsaved changes
  const currentProjectEntry = indexedDBProjects.find((p) => p.id === currentProjectId);
  const projectUsesFile = projectFilesApi() !== null && !isCloudProject
    && !!(currentProjectEntry?.filePath || currentProjectEntry?.untitled);

  // The draft's other half (the desktop app): audio in no file yet
  useAudioRecovery({ currentProjectId, tracks: state.tracks, audioManagerRef, isRecording: state.isRecording, enabled: !isCloudProject });
  const savedMasterTrack = React.useMemo(
    () => masterTrackOf(state),
    // EVERY field masterTrackOf reads (2026-12-17: it listed three, from
    // before the master had lanes — a lane added, a curve edited or the
    // lanes folded on their own was never written, and any other save
    // wrote the stale lanes)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the six fields masterTrackOf reads
    [state.masterEnvelope, state.showMasterTrack, state.masterTrackHeight, state.masterLanes, state.masterAutomation, state.masterLanesCollapsed],
  );
  useProjectAutoSave({
    currentProjectId,
    tracks: state.tracks,
    masterEffects: state.masterEffects,
    masterTrack: savedMasterTrack,
    playheadPosition: state.playheadPosition,
    unsaved: projectUsesFile ? hasUnsavedChanges(state) : undefined,
  });

  // Live-update the project title in IndexedDB + local state as the user types in the Save to Cloud dialog
  React.useEffect(() => {
    if (!isSaveToCloudDialogOpen || !currentProjectId || !cloudProjectName.trim()) return;
    setIndexedDBProjects(prev =>
      prev.map(p => p.id === currentProjectId ? { ...p, title: cloudProjectName } : p)
    );
    // Persist title to IndexedDB immediately so it shows on Home tab when navigating back
    getProject(currentProjectId).then(proj => {
      if (proj) saveProject({ ...proj, title: cloudProjectName });
    });
  }, [cloudProjectName, isSaveToCloudDialogOpen, currentProjectId]);

  // Wheel-zoom + two-pane (canvas / track-header) scroll sync. Must be
  // called after useZoomControls — it consumes pixelsPerSecond,
  // maxPixelsPerSecond, and _setPixelsPerSecond from that hook.
  const handleTrackHeightWheel = React.useCallback((delta: number) => {
    state.tracks.forEach((t, index) => {
      dispatch({ type: 'UPDATE_TRACK_HEIGHT', payload: { index, height: Math.max(44, (t.height || 114) + delta) } });
    });
  }, [state.tracks, dispatch]);
  // Cmd/Ctrl+Option+wheel over the canvas: the track under the pointer
  // (2026-10-08), its target locked for the gesture as the headers' is
  const canvasWheelLockRef = React.useRef(createWheelTargetLock());
  const handleTrackHeightWheelAt = React.useCallback((delta: number, contentY: number) => {
    const index = canvasWheelLockRef.current.target(contentY, () =>
      yToTrackIndex(contentY, state.tracks, TOP_GAP, TRACK_GAP, DEFAULT_TRACK_HEIGHT));
    const t = state.tracks[index];
    if (!t) return;
    dispatch({ type: 'UPDATE_TRACK_HEIGHT', payload: { index, height: Math.max(44, (t.height || 114) + delta) } });
  }, [state.tracks, dispatch]);
  const { handleScroll, handleTrackHeaderScroll } = useCanvasScrollSync({
    scrollContainerRef,
    trackHeaderScrollRef,
    lastWrittenScrollTopRef,
    pixelsPerSecond,
    maxPixelsPerSecond,
    minPixelsPerSecond,
    setPixelsPerSecond: _setPixelsPerSecond,
    activeMenuItem,
    setScrollX,
    setScrollY,
    // Cmd/Ctrl+Shift+wheel over the canvas: every track by the same
    // step, as the headers' Cmd+Shift+wheel does (2026-10-08)
    onTrackHeightWheel: handleTrackHeightWheel,
    onTrackHeightWheelAt: handleTrackHeightWheelAt,
  });

  const handleToggleEnvelope = () => {
    dispatch({ type: 'SET_ENVELOPE_MODE', payload: !state.envelopeMode });
  };

  const handleToggleSpectrogram = () => {
    const newSpectrogramMode = !state.spectrogramMode;
    dispatch({ type: 'SET_SPECTROGRAM_MODE', payload: newSpectrogramMode });

    // Toggle all tracks between waveform and spectrogram
    state.tracks.forEach((_, index) => {
      dispatch({
        type: 'UPDATE_TRACK_VIEW',
        payload: { index, viewMode: newSpectrogramMode ? 'spectrogram' : 'waveform' }
      });
    });
  };

  // Calculate the effective time selection for the ruler
  // If spectral selection is full-height, show it as a time selection in the ruler
  const rulerTimeSelection = React.useMemo(() => {
    if (spectralSelection) {
      const { minFrequency, maxFrequency, startTime, endTime, trackIndex } = spectralSelection;

      // Check if it's a stereo track
      const track = state.tracks[trackIndex];
      const clip = track?.clips.find(c => c.id === spectralSelection?.clipId);
      const isStereo = clip && clip.waveformLeft && clip.waveformRight;
      const isSpectrogramMode = track?.viewMode === 'spectrogram';

      // Full-height spectral selection cases:
      // 1. Mono/split: full range 0-1
      // 2. Stereo spectrogram: full L channel (0.5-1) or full R channel (0-0.5)
      const isFullHeight = (minFrequency === 0 && maxFrequency === 1) ||
                           (isSpectrogramMode && isStereo && minFrequency === 0.5 && maxFrequency === 1.0) ||
                           (isSpectrogramMode && isStereo && minFrequency === 0.0 && maxFrequency === 0.5);

      if (isFullHeight) {
        return { startTime, endTime };
      }
    }
    // Show only the user-drawn time selection in the ruler — never a
    // selected clip's auto-generated duration indicator. Keyboard nudges
    // (MOVE_CLIP / MOVE_SELECTED_CLIPS) still write to
    // state.clipDurationIndicator internally, but we deliberately don't
    // surface it; a selected clip's bounds shouldn't masquerade as a
    // time range in the ruler.
    return state.timeSelection;
  }, [spectralSelection, state.timeSelection, state.tracks]);

  // Project management
  const refreshProjects = React.useCallback(async () => { setIndexedDBProjects(await getProjects()); }, []);
  const { createNewProject, handleSaveToComputer, saveProjectToFile, openProjectFromFile } = useProjectManagement({
    dispatch, currentProjectId, state, scrollContainerRef,
    setIsCloudProject, setCurrentProjectId, audioManagerRef, refreshProjects,
  });

  // HomeTab's new/open/delete project handlers
  // A PROJECT WHOSE FILE HAS GONE (2026-12-09, "MIssing files?"): Home marks
  // it (useMissingProjectFiles), and opening it asks — Locate… / Remove from
  // list / Cancel (MissingProjectDialog)
  const missingProjectFiles = useMissingProjectFiles(indexedDBProjects);
  const [missingProject, setMissingProject] = React.useState<{ id: string; title: string; filePath: string } | null>(null);
  const { handleNewProject, handleOpenProject, handleDeleteProject } = useProjectLifecycle({
    onProjectFileMissing: (projectId) => {
      void getProjects().then((projects) => {
        const entry = projects.find((p) => p.id === projectId);
        if (entry?.filePath) setMissingProject({ id: projectId, title: entry.title, filePath: entry.filePath });
      });
    },
    createNewProject,
    audioManagerRef,
    museHubSignedIn,
    showMissingPlugins,
    cloudProjectIds,
    cloudLoadCancelledRef,
    setCloudLoadProgress,
    setCurrentProjectId,
    setIsCloudProject,
    setActiveMenuItem,
    setIndexedDBProjects,
    indexedDBProjects,
    adieuSignedIn,
    adieuCloudProjects,
    adieuRefreshProjects,
  });

  // PROJECT TABS (2026-11-12, "two projects open using different tabs in
  // the same electron window? Like Figma!"): every opened project gets a
  // tab that keeps its state; Home's open switches to a project already open
  // A tab's VIEW — loop region, zoom, scroll — goes with it (2026-11-12):
  // read as a tab is left, put back when it returns. The scroll is the
  // tracked scrollX / scrollY (the canvas may be unmounted on Home), and it
  // is applied after the restored zoom commits (the layout effect below).
  const scrollPosRef = React.useRef({ x: scrollX, y: scrollY });
  scrollPosRef.current = { x: scrollX, y: scrollY };
  const pendingScrollRef = React.useRef<{ left: number; top: number } | null>(null);
  const [bootedForNewProject] = React.useState(() => {
    try { return new URLSearchParams(window.location.search).get('newProject') === '1'; } catch { return false; }
  });
  const projectTabs = useProjectTabs({
    state,
    dispatch,
    currentProjectId,
    setCurrentProjectId,
    setIsCloudProject,
    setActiveMenuItem,
    projects: indexedDBProjects,
    openProject: handleOpenProject,
    stopPlayback: () => { void handleStopAll(); },
    inProject: activeMenuItem !== 'home',
    captureView: () => ({
      loop: { enabled: loopRegion.loopRegionEnabled, start: loopRegion.loopRegionStart, end: loopRegion.loopRegionEnd },
      pixelsPerSecond,
      scrollLeft: scrollPosRef.current.x,
      scrollTop: scrollPosRef.current.y,
    }),
    restoreView: (view) => {
      loopRegion.setLoopRegionEnabled(view?.loop.enabled ?? false);
      loopRegion.setLoopRegionStart(view?.loop.start ?? null);
      loopRegion.setLoopRegionEnd(view?.loop.end ?? null);
      _setPixelsPerSecond(view?.pixelsPerSecond ?? DEFAULT_ZOOM);
      pendingScrollRef.current = { left: view?.scrollLeft ?? 0, top: view?.scrollTop ?? 0 };
    },
    listProjects: getProjects,
    restoreOnLaunch: !bootedForNewProject,
  });
  React.useLayoutEffect(() => {
    const pending = pendingScrollRef.current;
    const el = scrollContainerRef.current;
    if (!pending || !el || activeMenuItem === 'home') return;
    pendingScrollRef.current = null;
    el.scrollLeft = pending.left;
    el.scrollTop = pending.top;
  }, [currentProjectId, pixelsPerSecond, activeMenuItem]);
  const openProjectInTab = (projectId: string) => {
    if (projectTabs.openProjectIds.includes(projectId)) {
      projectTabs.switchToProject(projectId);
      return Promise.resolve();
    }
    if (state.isRecording) {
      toast.info('Recording in progress', 'Stop the recording before opening another project');
      return Promise.resolve();
    }
    void handleStopAll();
    projectTabs.parkView();
    return handleOpenProject(projectId);
  };

  const answerMissingProject = async (choice: MissingProjectChoice) => {
    const asked = missingProject;
    const api = projectFilesApi();
    setMissingProject(null);
    if (!asked || !api || choice === 'cancel') return;
    if (choice === 'remove') {
      await api.forget(asked.filePath).catch(() => undefined);
      forgetProjectAudio(asked.id);
      await api.recoveryClear?.(asked.id).catch(() => undefined);
      await deleteProject(asked.id);
      await refreshProjects();
      toast.info('Removed from recent projects', `Its file was not found at ${displayPath(asked.filePath)}`);
      return;
    }
    // Locate…: the entry follows the file to where it now is — or, when
    // that file is already on the list, gives way to its entry
    const picked = await api.chooseOpen();
    if (!picked) return;
    const already = (await getProjects()).find((p) => p.filePath === picked.path && p.id !== asked.id);
    if (already) await deleteProject(asked.id);
    else await updateProject(asked.id, (row) => ({ ...row, title: picked.name, filePath: picked.path }));
    await api.forget(asked.filePath).catch(() => undefined);
    await refreshProjects();
    await openProjectInTab(already?.id ?? asked.id);
  };

  // UNSAVED CHANGES ASK BEFORE THEY GO (2026-12-09, projects are files —
  // "Yes, prompt"): closing a project's tab, or the window, with changes
  // its file does not have asks Save / Don't save / Cancel, as Audacity
  // does. Only the desktop app's projects with a file, or new ones not yet
  // saved to one; every other project closes as it always did.
  const isProjectUnsaved = useUnsavedProjects({
    currentProjectId,
    currentUnsaved: projectUsesFile && hasUnsavedChanges(state),
    projects: indexedDBProjects,
    openProjectIds: projectTabs.openProjectIds,
  });
  const [savePrompt, setSavePrompt] = React.useState<{ title: string; answer: (choice: SaveChangesChoice) => void } | null>(null);
  // Ref-mirror: the prompt is answered renders after it was asked
  const unsavedLive = React.useRef({ currentProjectId, saveProjectToFile, projects: indexedDBProjects, isProjectUnsaved, openIds: projectTabs.openProjectIds, switchToProject: projectTabs.switchToProject, closeProject: projectTabs.closeProject, isRecording: state.isRecording });
  unsavedLive.current = { currentProjectId, saveProjectToFile, projects: indexedDBProjects, isProjectUnsaved, openIds: projectTabs.openProjectIds, switchToProject: projectTabs.switchToProject, closeProject: projectTabs.closeProject, isRecording: state.isRecording };
  const fileEntryOf = (id: string) => {
    const entry = unsavedLive.current.projects.find((p) => p.id === id);
    return projectFilesApi() && entry && !entry.isCloudProject && (entry.filePath || entry.untitled) ? entry : null;
  };
  /** Asks about a project's unsaved changes, if it has any, and saves them
   *  when told to. 'cancelled' = nothing may close. */
  const settleUnsaved = React.useRef(async (id: string): Promise<'clean' | 'saved' | 'discarded' | 'cancelled'> => {
    const entry = fileEntryOf(id);
    if (!entry || !unsavedLive.current.isProjectUnsaved(id)) return 'clean';
    // The project asked about is the one in front — it is what Save saves
    if (unsavedLive.current.currentProjectId !== id) {
      unsavedLive.current.switchToProject(id);
      for (let waited = 0; unsavedLive.current.currentProjectId !== id; waited += 30) {
        if (waited > 5000) return 'cancelled';
        await new Promise((resolve) => window.setTimeout(resolve, 30));
      }
    }
    const choice = await new Promise<SaveChangesChoice>((resolve) => setSavePrompt({ title: entry.title, answer: resolve }));
    setSavePrompt(null);
    if (choice === 'cancel') return 'cancelled';
    if (choice === 'discard') return 'discarded';
    // (a render on, so the save is the one for this project as it now is)
    await new Promise((resolve) => window.setTimeout(resolve, 0));
    return (await unsavedLive.current.saveProjectToFile()) ? 'saved' : 'cancelled';
  }).current;
  /** The changes go: a project never saved to a file goes with them; one
   *  with a file opens from its file the next time */
  const dropDraft = React.useRef(async (id: string) => {
    const entry = fileEntryOf(id);
    if (!entry) return;
    if (entry.untitled) await deleteProject(id);
    else await updateProject(id, (row) => ({ ...row, unsaved: false, data: undefined }));
    // The audio made since the last save goes with the changes
    forgetProjectAudio(id);
    await projectFilesApi()?.recoveryClear?.(id).catch(() => undefined);
    await refreshProjects();
  }).current;
  const requestCloseProject = React.useRef(async (id: string): Promise<boolean> => {
    if (unsavedLive.current.isRecording) { unsavedLive.current.closeProject(id); return false; }
    const outcome = await settleUnsaved(id);
    if (outcome === 'cancelled') return false;
    const untitled = !!fileEntryOf(id)?.untitled;
    unsavedLive.current.closeProject(id);
    if (outcome === 'discarded' || (outcome === 'clean' && untitled)) {
      // after the tab's last autosave has gone out, so it cannot put the draft back
      await new Promise((resolve) => window.setTimeout(resolve, 80));
      await dropDraft(id);
    }
    return true;
  }).current;
  // The window: while any open project is unsaved the shell hands a close
  // to the page, which asks about each and then closes or stays
  const anyUnsaved = projectTabs.openProjectIds.some(isProjectUnsaved);
  React.useEffect(() => { window.electronShell?.setUnsaved?.(anyUnsaved); }, [anyUnsaved]);
  React.useEffect(() => window.electronShell?.onCloseRequested?.(() => {
    void (async () => {
      for (const id of [...unsavedLive.current.openIds]) {
        const outcome = await settleUnsaved(id);
        if (outcome === 'cancelled') { window.electronShell?.cancelClose?.(); return; }
        if (outcome === 'discarded') await dropDraft(id);
      }
      window.electronShell?.confirmClose?.();
    })();
  }), [settleUnsaved, dropDraft]);
  // One new project at a time: a double-click on Home's New project card
  // fired two creates, and so made two tabs
  const creatingProjectRef = React.useRef(false);
  const newProjectInTab = async () => {
    if (creatingProjectRef.current) return;
    if (state.isRecording) {
      toast.info('Recording in progress', 'Stop the recording before starting a new project');
      return;
    }
    creatingProjectRef.current = true;
    try {
      void handleStopAll();
      projectTabs.parkView();
      await handleNewProject();
    } finally {
      creatingProjectRef.current = false;
    }
  };

  // ⌘N / Ctrl+N: a new project in a new tab (2026-11-12) — a document
  // listener bound once, reading the live handler through a ref
  // SAVE PROJECT AS… SIMULATES SLOW MEDIA (2026-11-16, "a blocking dialog
  // to add into the prototype to simulate slow media when 'Saving as'"):
  // Audacity 3's "Copying Project" window blocks for the Debug panel's
  // slow-media time (`slowMediaSeconds`, session state; 0 = no wait), the
  // elapsed time ticking, then the copy is written — the project's own save
  // to the computer, the .audacityweb download. Refused while recording.
  const [slowMediaSeconds, setSlowMediaSeconds] = React.useState(6);
  const [copyingSince, setCopyingSince] = React.useState<number | null>(null);
  // PLOT SPECTRUM (2026-11-16): a non-modal window; its plots live in it
  // open from Analyze, the palette, or a macro's Plot spectrum step
  const { isPlotSpectrumOpen, setIsPlotSpectrumOpen } = usePlotSpectrumListener();
  const isAudioTrack = (t: { type?: string }) => !t.type || t.type === 'audio';
  const plotSpectrumSelection = React.useMemo<PlotSpectrumSource | null>(() => {
    const ts = state.timeSelection;
    if (!ts || !(ts.endTime > ts.startTime)) return null;
    const audio = state.tracks.map((_, i) => i).filter((i) => isAudioTrack(state.tracks[i]));
    const rows = resolveTimeSelectionScope(ts, state.selectedTrackIndices, audio).filter((i) => state.tracks[i] && isAudioTrack(state.tracks[i]));
    if (rows.length === 0) return null;
    return { startTime: ts.startTime, endTime: ts.endTime, tracks: rows.map((i) => ({ id: state.tracks[i].id, name: state.tracks[i].name, color: state.tracks[i].color })) };
  }, [state.timeSelection, state.selectedTrackIndices, state.tracks]);
  // WHETHER THE SELECTION HAS AUDIO, before a press (2026-12-28): a clip in
  // the range whose audio the engine holds. Read again as the window opens,
  // since a clip's audio can arrive after its state does
  const plotSpectrumHasAudio = React.useMemo(() => {
    if (!plotSpectrumSelection) return undefined;
    const ids = plotSpectrumSelection.tracks.map((t) => t.id);
    return audioManagerRef.current.regionHasAudio(state.tracks.filter((t) => ids.includes(t.id)), plotSpectrumSelection.startTime, plotSpectrumSelection.endTime);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [plotSpectrumSelection, state.tracks, isPlotSpectrumOpen]);
  // …and whether a clip with audio there is stretched or pitch-shifted
  // (2026-12-29), so the window can say so before a press
  const plotSpectrumAltered = React.useMemo(() => {
    if (!plotSpectrumSelection) return undefined;
    const ids = plotSpectrumSelection.tracks.map((t) => t.id);
    return audioManagerRef.current.regionAltered(state.tracks.filter((t) => ids.includes(t.id)), plotSpectrumSelection.startTime, plotSpectrumSelection.endTime);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [plotSpectrumSelection, state.tracks, isPlotSpectrumOpen]);
  // The analyzer's sources: the master output, then every audio track
  const spectrumAnalyzerSources = React.useMemo<SpectrumAnalyzerSource[]>(() => [
    { id: MASTER_SOURCE_ID, name: 'Master output' },
    ...state.tracks.filter(isAudioTrack).map((t) => ({ id: String(t.id), name: t.name, color: t.color })),
  ], [state.tracks]);
  const [copyClock, setCopyClock] = React.useState(0);
  React.useEffect(() => {
    if (copyingSince === null) return;
    const tick = window.setInterval(() => setCopyClock(Date.now()), 250);
    return () => window.clearInterval(tick);
  }, [copyingSince]);
  const handleSaveProjectAs = async () => {
    if (copyingSince !== null) return;
    if (state.isRecording) {
      toast.info('Recording in progress', 'Stop the recording before saving a copy');
      return;
    }
    const copy = async () => {
      if (slowMediaSeconds <= 0) return;
      const start = Date.now();
      setCopyClock(start);
      setCopyingSince(start);
      await new Promise((resolve) => window.setTimeout(resolve, slowMediaSeconds * 1000));
      setCopyingSince(null);
    };
    // The desktop app: where to first (the native dialog), then the copy —
    // and the tab works in the copy from then on
    if (projectFilesApi()) {
      await saveProjectToFile({ as: true, beforeWrite: copy });
      return;
    }
    await copy();
    await handleSaveToComputer();
  };
  const handleSaveProjectAsRef = React.useRef(handleSaveProjectAs);
  handleSaveProjectAsRef.current = handleSaveProjectAs;
  // ⌘⇧S / Ctrl+Shift+S — the desktop menu shows the chord, this handles it
  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || !e.shiftKey || e.altKey || e.code !== 'KeyS') return;
      if (document.querySelector('[data-owns-keyboard]')) return;
      e.preventDefault();
      void handleSaveProjectAsRef.current();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);

  const newProjectInTabRef = React.useRef(newProjectInTab);
  newProjectInTabRef.current = newProjectInTab;
  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.shiftKey || e.altKey || e.code !== 'KeyN') return;
      if (document.querySelector('[data-owns-keyboard]')) return;
      e.preventDefault();
      void newProjectInTabRef.current();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);

  // When Electron opens a fresh window for "New Project", it appends
  // ?newProject=1 to the URL. Detect it on boot, create a blank project,
  // jump to the project view, and strip the query so a reload doesn't
  // spawn a second one.
  const newProjectBootRef = React.useRef(false);
  React.useEffect(() => {
    if (newProjectBootRef.current) return;
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    if (params.get('newProject') !== '1') return;
    newProjectBootRef.current = true;
    params.delete('newProject');
    const next = params.toString();
    window.history.replaceState(
      {},
      '',
      `${window.location.pathname}${next ? `?${next}` : ''}`,
    );
    (async () => {
      await createNewProject();
      const projects = await getProjects();
      setIndexedDBProjects(projects);
      setActiveMenuItem('project');
    })();
  }, [createNewProject]);

  // Hidden file input for "Open from Computer". Click triggered from
  // HomeTab's onOpenOther so we reuse an existing UI affordance instead
  // of teaching HomeTab about a new button.
  const openFileInputRef = React.useRef<HTMLInputElement | null>(null);
  const handleOpenFromComputer = React.useCallback(() => {
    openFileInputRef.current?.click();
  }, []);
  const handleOpenFileSelected = React.useCallback(
    async (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      // Reset so the same file can be picked again later.
      e.target.value = '';
      if (!file) return;
      const projectId = await openProjectFromFile(file);
      if (projectId) {
        const updated = await getProjects();
        setIndexedDBProjects(updated);
        setActiveMenuItem('project');
      }
    },
    [openProjectFromFile],
  );

  // Generate tone handler
  const handleGenerateTone = () => generateTone({ state, dispatch, audioManagerRef });

  // Import audio file handler
  const handleImportAudio = () => importAudio({ state, dispatch, audioManagerRef });

  // THE FILES PANEL (2026-11-30): the audio on this computer, dragged onto
  // the tracks or added at the playhead — and files dropped from the desktop
  const [filesPanelOpen, setFilesPanelOpen] = React.useState(false);
  const fileImport = useFileImport({ state, dispatch, audioManagerRef, projectId: currentProjectId });
  useGuardStrayFileDrops();
  const addFilesAtPlayhead = (items: AudioFileItem[]) => void fileImport.placeFiles(items, {
    trackIndex: trackForAdding(state.tracks, state.focusedTrackIndex, state.selectedTrackIndices), time: state.playheadPosition,
  });

  // Ctrl+S on a cloud project: PUT the current in-memory project state
  // back to adieu (audio buffers + tracks + master effects + thumbnail)
  // and mirror the new snapshot to IndexedDB. Same flow as the initial
  // Save-to-Cloud dialog, minus the naming UI — the title and id are
  // already known.
  const handleSaveCloudProject = () => saveCloudProject({
    currentProjectId,
    adieuSignedIn,
    adieuSignIn,
    scrollContainerRef,
    audioManagerRef,
    state,
    setIndexedDBProjects,
    adieuRefreshProjects,
  });

  // File › Open project… ⌘O (2026-12-09): the desktop app's native Open
  // dialog. A file already in the list opens its own entry (and its tab,
  // if it has one); a new one joins the list. In the browser, the file
  // picker of Home's "Open other".
  const openProjectFromDisk = async () => {
    const api = projectFilesApi();
    if (!api) { handleOpenFromComputer(); return; }
    const picked = await api.chooseOpen();
    if (!picked) return;
    let id = (await getProjects()).find((p) => p.filePath === picked.path)?.id;
    if (!id) {
      id = `project-${Date.now()}`;
      await saveProject({ id, title: picked.name, filePath: picked.path, isCloudProject: false, dateCreated: Date.now(), dateModified: Date.now() });
      await refreshProjects();
    }
    await openProjectInTab(id);
  };

  const menuDefinitions = useMenuDefinitions({
    isCloudProject,
    projectHasFile: projectFilesApi() !== null && !!currentProjectEntry?.filePath,
    onOpenProject: () => { void openProjectFromDisk(); },
    dontShowSaveModalAgain,
    handleImportAudio,
    handleSaveCloudProject,
    setIsSaveProjectModalOpen,
    handleSaveToComputer,
    setIsLabelEditorOpen,
    setIsPreferencesModalOpen,
    setIsGoToOpen,
    setIsSetSelectionOpen,
    setIsTimerRecordOpen,
    setIsKeyboardMapOpen,
    setIsDebugPanelOpen,
    setMixerPanelOpen,
    effectsPanel,
    setEffectsPanel,
    showRmsInWaveform,
    setShowRmsInWaveform,
    showVerticalRulers,
    setShowVerticalRulers,
    showQuickFadeHandles,
    setShowQuickFadeHandles,
    state,
    rollInTimeEnabled,
    setRollInTimeEnabled,
    setIsPluginManagerOpen,
    handleGenerateTone,
    setIsMacrosPanelOpen,
    onFitTracksToHeight: handleFitTracksToHeight,
    onExpandAllTracks: handleExpandAllTracks,
    onCollapseAllTracks: handleCollapseAllTracks,
    onResetAllTrackHeights: handleResetAllTrackHeights,
    onCollapseSelectedTracks: handleCollapseSelectedTracks,
    onExpandSelectedTracks: handleExpandSelectedTracks,
    onFitSelectedTracksToHeight: handleFitSelectedTracksToHeight,
    onZoomIn: zoomIn,
    onZoomOut: zoomOut,
    onNewProject: () => { void newProjectInTab(); },
    onCloseProject: currentProjectId ? () => { void requestCloseProject(currentProjectId); } : undefined,
    onSaveProjectAs: currentProjectId ? () => { void handleSaveProjectAs(); } : undefined,
    onExportAudio: () => { setInitialExportType('full-project'); setIsExportModalOpen(true); },
    onOpenPlotSpectrum: () => setIsPlotSpectrumOpen(true),
    onOpenSpectrumAnalyzer: () => setSpectrumAnalyzer((a) => ({ ...a, open: true })),
    onResetWorkspace: activeMenuItem === 'home' ? undefined : resetWorkspace,
    resetWorkspaceLabel,
    onSaveWorkspace: activeMenuItem === 'home' || !madeWorkspace ? undefined : saveWorkspace,
    workspaceModified,
    onNewWorkspace: activeMenuItem === 'home' ? undefined : () => setWorkspaceDialog({ mode: 'new' }),
    onToggleFiles: activeMenuItem === 'home' ? undefined : () => setFilesPanelOpen((open) => !open),
    onEditToolbars: activeMenuItem === 'home' ? undefined : () => { setBuilderBarId(null); openToolBank(); },
    onEditToolbarsAsList: activeMenuItem === 'home' ? undefined : () => { setBuilderBarId(null); setToolbarBuilderOpen(true); },
  });

  // Route Electron native-menu clicks to the same handlers the in-app menu
  // uses.
  useElectronMenuBridge({ menuDefinitions });

  // Tools toolbar — defined once so we can render it at the top or the
  // bottom of the layout based on `toolToolbarDock`. The gripper inside
  // calls `onDockChange` on drag-release. Grouped into cohesive object
  // props consumed by TransportToolbarContainer (loop-region props are
  // read from LoopRegionContext by the container itself).
  // The status bar's tools (the bottom dock, 2026-11-09): the two slots of
  // the Figma Status/Info bar spec — the first the PLAYBACK CUE (Stopped,
  // Playing, Recording; "always says stopped": it was the component's
  // default) with a speed that is on as part of it ("Playing at 110%");
  // the second what is under the pointer: the clip handle (user decision
  // 2026-10-01), else the control or surface (`utils/statusInfo.ts`), else
  // the focus debugger, if on, or "Click and drag to select audio". THE
  // SPEED IS SAID ONCE, in the cue ("I don't like the duplicate") — and
  // the selection timecodes and the duration
  const selectionToolbarStyle = useSelectionToolbarStyle();
  const statusToolDeps: StatusBarToolsDeps = {
    status: showFocusDebug && !handleHint
      ? 'Focused element'
      : transportStatusText({ isRecording: state.isRecording, isPlaying, isSeeking, speed: playback.varispeed }),
    // While the toolbars are being rearranged the line says what a drag
    // will do — and, with a tool in hand, what this release will do
    // (and while a ⌘-drag has a tool in hand, 2026-11-16)
    infoText: toolbarEditing || toolDrag.draggingToolId
      ? (toolDrag.target?.refused
          ? (TITLE_BAR_ONLY.includes(toolDrag.draggingToolId ?? '') ? 'This one lives in the title bar only'
            : isBankLayoutItem(toolDrag.draggingToolId ?? '') && toolDrag.target.kind === 'new' ? 'Drop it inside a group'
            : toolDrag.target.kind === 'into' && toolDrag.target.barId === TITLE_BAR_ID ? 'The title bar takes app controls only' : 'This tool has no vertical form')
        : toolDrag.target?.kind === 'new' ? ('newRowAt' in toolDrag.target.placement ? 'Release to give it a row of its own' : 'Release to give it a group of its own')
        : toolDrag.target?.kind === 'into' ? 'Release to add it to this group'
        : toolDrag.removing ? 'Release to remove it from its group'
        : toolDrag.draggingToolId ? 'Drag into a group, beside one, or between rows'
        : 'Drag a tool into a group, beside one, or between rows. Escape when done')
      : handleHint
        ? handleHintText(handleHint, preferences.operatingSystem, { snapEnabled })
        : (statusInfo.text ?? (showFocusDebug ? focusedElement : 'Click and drag to select audio')),
    selectionStart: state.timeSelection?.startTime ?? null,
    selectionEnd: state.timeSelection?.endTime ?? null,
    format: selectionTimeCodeFormat,
    durationFormat: durationTimeCodeFormat,
    onFormatChange: setSelectionTimeCodeFormat,
    onDurationFormatChange: setDurationTimeCodeFormat,
    onSelectionStartChange: (newStart) => {
      // Create selection if it doesn't exist, otherwise update start time
      const endTime = state.timeSelection?.endTime ?? newStart;
      dispatch({ type: 'SET_TIME_SELECTION', payload: { ...state.timeSelection, startTime: newStart, endTime } });
    },
    onSelectionEndChange: (newEnd) => {
      // Create selection if it doesn't exist, otherwise update end time
      const startTime = state.timeSelection?.startTime ?? 0;
      dispatch({ type: 'SET_TIME_SELECTION', payload: { ...state.timeSelection, startTime, endTime: newEnd } });
    },
  };
  // THE PROJECT TOOLBAR'S PIECES are tools too (2026-11-10): the docks draw
  // them beside the status bar's, through one renderer
  // The app's own title bar (2026-11-11): the desktop shell on macOS, or a
  // browser preview by localStorage — read once, it cannot change live
  const [customTitleBar] = React.useState(hasCustomTitleBar);
  // RIGHT-CLICK REACHES THE TITLE BAR (2026-11-17, "Why can't I right click
  // top-right area?"): the bar is a -webkit-app-region: drag strip, where
  // Chromium delivers no DOM mouse events — Electron's native context-menu
  // event still fires, so main.cjs forwards the point and this synthesises
  // the DOM contextmenu at it, UNLESS a genuine one already arrived (it
  // does everywhere outside the drag region, and a double menu must not
  // open). The synthetic event walks the ordinary handlers: the tabs',
  // the corner's, the bar's.
  React.useEffect(() => {
    const shell = window.electronShell;
    if (!shell?.onContextMenuFallback) return;
    let lastNative = 0;
    const mark = (e: MouseEvent) => { if (e.isTrusted) lastNative = Date.now(); };
    document.addEventListener('contextmenu', mark, true);
    const off = shell.onContextMenuFallback(({ x, y }) => {
      // the DOM event, when delivered, lands before this IPC round trip
      window.setTimeout(() => {
        if (Date.now() - lastNative < 200) return;
        const el = document.elementFromPoint(x, y);
        el?.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: x, clientY: y }));
      }, 50);
    });
    return () => { document.removeEventListener('contextmenu', mark, true); off(); };
  }, []);
  // The open project's title — the Project tab's text (2026-11-11, the
  // Figma-style tabs)
  const projectTitle = indexedDBProjects.find((p) => p.id === currentProjectId)?.title;
  const mobileLayout = useMobileLayout();
  const navigateProject = useProjectNavigation({ setActiveMenuItem, setHomeTabKey, setIndexedDBProjects, currentProjectId, createNewProject });
  const projectToolDeps: ProjectBarToolsDeps = {
    activeMenuItem,
    onNavigate: (item) => { void navigateProject(item); },
    projectTitle,
    projectTabs: projectTabs.openProjectIds.map((id) => ({
      id,
      title: indexedDBProjects.find((p) => p.id === id)?.title || 'Untitled project',
      unsaved: isProjectUnsaved(id),
    })),
    activeProjectId: currentProjectId,
    onSelectProject: projectTabs.switchToProject,
    onCloseProject: (id: string) => { void requestCloseProject(id); },
    onReorderProjects: projectTabs.reorderProjects,
    // A double-click on a tab renames its project (2026-11-12): the list at
    // once, so the tab and Home read the new name, and the stored project
    onRenameProject: (id, title) => {
      // A project with a file: its name is the file's, so the file is renamed
      const filePath = indexedDBProjects.find((p) => p.id === id)?.filePath;
      const api = projectFilesApi();
      if (api && filePath) {
        void api.rename(filePath, title)
          .then(async (moved) => {
            await updateProject(id, (row) => ({ ...row, title: moved.name, filePath: moved.path }));
            await refreshProjects();
          })
          .catch((error: unknown) => toast.error('Rename failed', /exists/.test(String(error))
            ? 'A project with that name is already in the folder'
            : 'The project file could not be renamed'));
        return;
      }
      setIndexedDBProjects((prev) => prev.map((p) => (p.id === id ? { ...p, title } : p)));
      void getProject(id).then((proj) => { if (proj) return saveProject({ ...proj, title }); });
    },
    onNewProject: () => { void newProjectInTab(); },
    onOpenDebug: () => setIsDebugPanelOpen(true),
    // The title bar's corner (2026-11-16): its app-level items in order, and
    // its right-click checklist (the Title bar toolbar's menu)
    titleItems: titleBarItems(toolbarLayout.layout),
    onTitleBarMenu: (anchor) => setBarMenu({ barId: TITLE_BAR_ID, ...anchor }),
    // VERTICAL TABS (2026-11-16): the strip draws nothing while they are on;
    // a right-click on it offers them
    tabsVertical,
    onTabsMenu: (anchor) => setTabsMenu({ ...anchor, from: 'tabs' }),
    tabsInTitleBar: customTitleBar,
    showMixer,
    onToggleMixer: () => setMixerPanelOpen((prev) => !prev),
    onAudioSetup: (anchor) => setAudioSetupMenuAnchor(anchor),
    onShareAudio: () => setIsShareDialogOpen(true),
    onGetEffects: (anchorRect) => setMarketplaceModal({ open: true, anchorRect }),
    workspace,
    workspaceOptions,
    onWorkspacePick: handleWorkspacePick,
    onResetWorkspace: resetWorkspace,
    resetWorkspaceLabel,
    onSaveWorkspace: madeWorkspace ? saveWorkspace : undefined,
    workspaceModified,
    onNewWorkspace: () => setWorkspaceDialog({ mode: 'new' }),
    onRenameWorkspace: isBuiltinWorkspace(workspace) ? undefined : () => setWorkspaceDialog({ mode: 'rename', id: workspace }),
    onDeleteWorkspace: isBuiltinWorkspace(workspace) ? undefined : () => deleteWorkspace(workspace),
    onUndo: () => dispatch({ type: 'UNDO' }),
    onRedo: () => dispatch({ type: 'REDO' }),
    hidden: new Set(hiddenToolsOf(preferences, workspace)),
  };
  const renderAppTool = (id: string, o: ToolbarOrientation) => renderProjectTool(id, o, projectToolDeps) ?? renderStatusTool(id, o, statusToolDeps);
  const appToolMeta = (id: string) => projectToolMeta(id) ?? statusToolMeta(id);

  const transportToolbarProps: TransportToolbarContainerProps = {
    transport: {
      activeMenuItem,
      workspace: baseWorkspace,
      layoutEditing: toolbarEditing,
      // the cog's "Rearrange tools…" opens the TOOL BANK (2026-11-18)
      onLayoutEditingChange: (on: boolean) => { if (on) { setBuilderBarId(null); openToolBank(); } else setToolbarEditing(false); },
      onResetLayout: toolbarLayout.resetLayout,
      layoutCustomised: toolbarLayout.customised,
      varispeed: playback.varispeed,
      varispeedOn: playback.varispeedOn,
      onVarispeedChange: playback.setVarispeed,
      onVarispeedDial: playback.dialVarispeed,
      getMicrophoneLevelDb: () => recordingManagerRef.current?.getInputLevelDb() ?? null,
      microphoneGain,
      onMicrophoneGainChange: handleMicrophoneGainChange,
      // Opening the flyout opens the microphone if monitoring has not (a
      // denied or never-asked permission is asked again, on a press)
      onMicrophoneLevelsOpen: () => { void recordingManagerRef.current?.startMonitoring().catch(() => {}); },
      recordingMeterOrientation,
      onRecordingMeterOrientationChange: (next) => {
        placeMeter('microphone-levels', next, setRecordingMeterOnBar);
        // A persistent meter (toolbar or docked) opens the microphone as
        // the flyout does, so it reads something live straight away
        if (next !== 'flyout') void recordingManagerRef.current?.startMonitoring().catch(() => {});
      },
      isPlaying,
      isRecording: state.isRecording,
      onPlay: handlePlay,
      onStop: handleStopAll,
      onRecord: handleRecord,
      onSkipToStart: () => {
        dispatch({ type: 'SET_PLAYHEAD_POSITION', payload: 0 });
        scrollPlayheadIntoView();
      },
      onSkipToEnd: () => {
        dispatch({ type: 'SET_PLAYHEAD_POSITION', payload: computeProjectEnd(state.tracks) });
        scrollPlayheadIntoView();
      },
      useSplitRecordButton,
      varispeedStyle: useVarispeedSlider ? 'slider' : 'timecode',
      preservePitch: preferences.preservePitchAtSpeed,
      onPreservePitchChange: (preserve: boolean) => updatePreference('preservePitchAtSpeed', preserve),
      rollInTimeEnabled,
      onToggleRollInTime: () => setRollInTimeEnabled(!rollInTimeEnabled),
      timeSelection: state.timeSelection,
      bpm,
      onBpmChange: setBpm,
      beatsPerMeasure,
      noteValue,
      onTimeSignatureChange: (sig) => {
        setBeatsPerMeasure(sig.numerator);
        setNoteValue(sig.denominator);
      },
      envelopeMode: state.envelopeMode,
      spectrogramMode: state.spectrogramMode,
      splitMode: state.splitMode,
      onToggleEnvelope: handleToggleEnvelope,
      onToggleSpectrogram: handleToggleSpectrogram,
      onToggleSplit: () => dispatch({ type: 'SET_SPLIT_MODE', payload: !state.splitMode }),
      onZoomIn: zoomIn,
      onZoomOut: zoomOut,
      onZoomToSelection: zoomToSelection,
      onZoomToFitProject: zoomToFitProject,
      onZoomToggle: zoomToggle,
      // The toolbar pair is EVERY track (2026-10-20, "it should be ALL tracks") — ⌘⇧C / ⌘⇧X as buttons
      onCollapseTracks: handleCollapseAllTracks,
      onExpandTracks: handleExpandAllTracks,
      onFitTracksToHeight: handleFitTracksToHeight,
      onShareClick: () => setIsShareDialogOpen(true),
      onExportAudioClick: () => {
        setInitialExportType('full-project');
        setIsExportModalOpen(true);
      },
      onExportLoopRegionClick: () => {
        if (!loopRegionEnabled || loopRegionStart === null || loopRegionEnd === null) {
          setAlertDialogTitle('No loop region');
          setAlertDialogMessage('Export audio in loop region requires an active loop in the project. Please go back, create a loop and try again.');
          setAlertDialogOpen(true);
          return;
        }
        setInitialExportType('loop-region');
        setIsExportModalOpen(true);
      },
    },
    snap: {
      snapEnabled,
      onToggleSnap: () => setSnapEnabled(!snapEnabled),
      snapSubdivision: state.canvasSnap.subdivision,
      onSnapSubdivisionChange: (subdivision) => dispatch({ type: 'SET_CANVAS_SNAP', payload: { ...state.canvasSnap, subdivision } }),
      snapTriplet: state.canvasSnap.triplet ?? false,
      onToggleSnapTriplet: () => dispatch({ type: 'SET_CANVAS_SNAP', payload: { ...state.canvasSnap, triplet: !state.canvasSnap.triplet } }),
      snapMode,
      onSnapModeChange: setSnapMode,
    },
    timecode: {
      currentTime,
      timeCodeFormat,
      onTimeCodeChange: (newTime) => dispatch({ type: 'SET_PLAYHEAD_POSITION', payload: newTime }),
      onTimeCodeFormatChange: setTimeCodeFormat,
    },
    masterMeter: {
      masterVolume,
      handleMasterVolumeChange,
      masterLevelLeft,
      masterLevelRight,
      masterRecentPeak,
      meterOrientation,
      onMeterOrientationChange: (next) => placeMeter('playback-meter', next, setMeterOnBar),
      meterLook,
      onMeterLookChange: setMeterLook,
      // slim or wide in a side toolbar, kept with the layouts (2026-11-18)
      verticalMeterSize: preferences.verticalMeterSize ?? 'slim',
      onVerticalMeterSizeChange: (size: 'slim' | 'wide') => updatePreference('verticalMeterSize', size),
    },
  };

  // THE PHONE EDITOR (feat/mobile spike, 2026-11-25): on a narrow screen,
  // or with ?mobile in the URL, the whole window is the portrait editor
  if (mobileLayout) {
    // The desktop's own cut / copy / paste / delete, so the phone edits by
    // the same rules (time selection first, then the selected clips)
    const clipboardDeps = {
      state, dispatch, clipboard, setClipboard, audioManagerRef,
      pastePrefs: {
        mode: preferences.pastingBehavior,
        pushScope: preferences.pastingPushesBehavior,
        asNewClip: preferences.alwaysPasteAsNewClip,
      },
    };
    const mobileEdit = {
      canPaste: !!clipboard && (clipboard.clips.length > 0 || !!clipboard.labels?.length),
      copy: () => handleCopy(clipboardDeps),
      cut: () => handleCut(clipboardDeps),
      remove: () => handleDelete({ state, dispatch, selectionAnchorRef, selectionEdgesRef, isKeyboardNavigating: false }),
      // Over a time selection the paste REPLACES it, on its first track;
      // at a point it lands there, on that track
      paste: (trackIndex: number, at?: { time: number }) => {
        if (at) {
          dispatch({ type: 'SET_PLAYHEAD_POSITION', payload: at.time });
          handlePaste(clipboardDeps, { time: at.time, trackIndex });
        } else {
          handlePaste({ ...clipboardDeps, state: { ...state, focusedTrackIndex: trackIndex } });
        }
      },
    };
    return (
      <PlaybackProvider value={playback}>
        <MobileEditor
          state={state}
          dispatch={dispatch}
          projectTitle={projectTitle ?? 'Untitled project'}
          isPlaying={isPlaying}
          onPlay={() => { void handlePlay(); }}
          onStop={() => { void handleStopAll(); }}
          onRecord={() => { void handleRecord(); }}
          onStopRecording={() => { void handleStopRecording(); }}
          edit={mobileEdit}
        />
      </PlaybackProvider>
    );
  }

  return (
    <FileBrowserProvider open={filesPanelOpen && activeMenuItem !== 'home'} cache={fileImport.cache} audioManagerRef={audioManagerRef} isPlaying={isPlaying} isRecording={state.isRecording}>
    <PlaybackProvider value={playback}>
    <LoopRegionProvider value={loopRegion}>
    <TransportToolbarContainer {...transportToolbarProps}>
    <div data-editor-island={editorIsland && activeMenuItem !== 'home' ? '' : undefined} data-toolbar-buttons={figmaButtons ? 'figma' : undefined} style={{
      display: 'flex', flexDirection: 'column', height: '100vh', width: '100vw',
      ['--toolbar-island-gap' as string]: `${toolbarIslandGap}px`,
      // Over the window's vibrancy (macOS): the title bar's 40px stay
      // see-through, everything below is the app's solid surface
      ...(window.electronShell?.titleBarVibrancy
        ? { background: `linear-gradient(to bottom, transparent 36px, ${baseTheme.background.surface.default} 36px)` }
        : {}),
    }}>
      {customTitleBar && (
        <AppTitleBar
          deps={projectToolDeps}
          insetForTrafficLights={!!window.electronShell?.customTitleBar}
          vibrancy={!!window.electronShell?.titleBarVibrancy}
        />
      )}
      {!IS_ELECTRON && (
        <ApplicationHeader
          os={preferences.operatingSystem}
          menuDefinitions={menuDefinitions}
        />
      )}
      {/* Everything under the title bar, beside the VERTICAL TABS' rail when
          they are on (2026-11-16, Firefox's): window edge → rail → docks */}
      <div style={{ display: 'flex', flex: '1 1 0', minHeight: 0 }}>
      {tabsVertical && (
        <ProjectTabRail
          inProject={activeMenuItem !== 'home'}
          onHome={() => { void navigateProject('home'); }}
          projects={projectToolDeps.projectTabs ?? []}
          activeProjectId={currentProjectId}
          onSelectProject={projectTabs.switchToProject}
          onCloseProject={(id) => { void requestCloseProject(id); }}
          onReorderProjects={projectTabs.reorderProjects}
          onRenameProject={(id, title) => projectToolDeps.onRenameProject?.(id, title)}
          onNewProject={() => { void newProjectInTab(); }}
          pinned={preferences.projectTabRailPinned}
          onPinnedChange={(pinned) => updatePreference('projectTabRailPinned', pinned)}
          width={preferences.projectTabRailWidth}
          onWidthChange={(w) => updatePreference('projectTabRailWidth', w)}
          onRailMenu={(anchor) => setTabsMenu({ ...anchor, from: 'rail' })}
        />
      )}
      <div style={{ display: 'flex', flexDirection: 'column', flex: '1 1 0', minWidth: 0, minHeight: 0 }}>
      {/* The project toolbar on HOME alone (its tabs, the way back); in the
          other views its pieces are tools in the docks (2026-11-10) */}
      {activeMenuItem === 'home' && !customTitleBar && <ProjectToolbarContainer
        activeMenuItem={activeMenuItem}
        setActiveMenuItem={setActiveMenuItem}
        setHomeTabKey={setHomeTabKey}
        setIndexedDBProjects={setIndexedDBProjects}
        currentProjectId={currentProjectId}
        createNewProject={createNewProject}
        projectTitle={projectTitle}
        tabs={tabsVertical ? <span /> : <ProjectTabs {...projectToolDeps} />}
        showMixer={showMixer}
        setMixerPanelOpen={setMixerPanelOpen}
        setAudioSetupMenuAnchor={setAudioSetupMenuAnchor}
        setMarketplaceModal={setMarketplaceModal}
        workspace={workspace}
        workspaceOptions={workspaceOptions}
        onWorkspacePick={handleWorkspacePick}
      />}
      {/* The TOP DOCK: the tools, in the workspace's bars (2026-11-09) */}
      {activeMenuItem !== 'home' && (
        <AppToolbarDock
          groupStyle={toolbarGroupStyle}
          joinBrokenGroups={joinBrokenGroups}
          region="top"
          // In the desktop app the window's title bar draws the Title bar
          // toolbar, so the docks do not (2026-11-16)
          rows={toolbarLayout.layout.top}
          hiddenBarIds={customTitleBar ? [TITLE_BAR_ID] : undefined}
          renderExtraTool={renderAppTool}
          extraToolMeta={appToolMeta}
          drag={dockDrag}
          onBarMenu={openBarMenu}
          onEmptyBarAdd={openAddToolMenu}
          onBarResize={toolbarLayout.resizeBar}
          className="transport-toolbar"
          tabGroupId="tool-toolbar"
          ariaLabel="Tool toolbar"
          style={selectionToolbarStyle}
        />
      )}

      {/* Hidden file input for "Open from Computer" — triggered programmatically. */}
      <input
        ref={openFileInputRef}
        type="file"
        accept=".audacityweb,application/zip"
        style={{ display: 'none' }}
        onChange={handleOpenFileSelected}
      />

      {activeMenuItem === 'home' ? (
        <div style={{ display: 'flex', flex: 1, overflow: 'hidden' }}>
          <HomeTab
            key={homeTabKey}
            // The built-in account card on the home tab represents adieu
            // (the audio.com-equivalent in our architecture). Reading state
            // from AdieuContext means refresh shows what the server actually
            // says — no auto-true reset on every mount.
            isSignedIn={adieuSignedIn}
            userName={adieuSignedIn ? adieuUser.name : 'Not signed in'}
            userAvatarUrl={adieuUser.avatarUrl}
            projects={(() => {
              // Signed out: never surface cloud-flagged entries, even if
              // their IndexedDB mirror still exists. They could belong to
              // a previous account on this browser.
              const localList = indexedDBProjects.filter(p => {
                // A project not yet saved to a file lives in its tab alone
                if (p.untitled) return false;
                if (!adieuSignedIn && p.isCloudProject) return false;
                return (
                  p.isUploading || p.isCloudProject ||
                  // a list entry has no `data`: it says how many tracks instead
                  (p.trackCount ?? p.data?.tracks?.length ?? 0) > 0 || p.thumbnailUrl
                );
              // …and one whose file has gone is marked (the desktop app)
              }).map((p) => (p.filePath && missingProjectFiles.has(p.filePath) ? { ...p, missing: true } : p));
              if (!adieuSignedIn) return localList;
              // Signed in to adieu: show cloud projects first, then any
              // local-only projects (those not also in the cloud list) so
              // the user doesn't lose sight of them.
              const cloudIds = new Set(cloudProjects.map(p => p.id));
              const localOnly = localList.filter(p => !cloudIds.has(p.id));
              return [...cloudProjects, ...localOnly];
            })()}
            audioFiles={cloudAudioFiles}
            onDeleteAudioFile={(id) => setCloudAudioFiles(prev => prev.filter(f => f.id !== id))}
            // "Create a Muse ID" is the primary CTA everywhere per the
            // design spec — the legacy direct-to-adieu sign-in stays reachable
            // only when the Debug panel's "Show legacy sign-in dialogs" toggle
            // is on (regression path + demo contrast).
            onCreateAccount={() => {
              if (legacyAuthDialogsEnabled) void adieuSignIn();
              else openMuseIdAuthDialog('sign-up');
            }}
            onSignIn={() => {
              if (legacyAuthDialogsEnabled) void adieuSignIn();
              else openMuseIdAuthDialog('sign-in');
            }}
            onSignOut={() => {
              void adieuSignOut();
            }}
            onManageAccount={() => {
              window.open(`${ADIEU_BASE}/account`, '_blank', 'noopener,noreferrer');
            }}
            onViewProjectOnCloud={(projectId) => {
              window.open(
                `${ADIEU_BASE}/projects/${encodeURIComponent(projectId)}`,
                '_blank',
                'noopener,noreferrer',
              );
            }}
            onNewProject={newProjectInTab}
            onOpenProject={openProjectInTab}
            onOpenOther={() => { void openProjectFromDisk(); }}
            onDeleteProject={handleDeleteProject}
            // NO "CURRENT" TAG (2026-11-16, "we can remove the 'Current' tag on
            // the homescreen as that's now irrelevant right?"): with project
            // tabs several projects are open at once, so HomeTab is told of none
            // The design system's built-in Audio.com card renders hardcoded
            // placeholder copy ("Service name / URL") rather than real
            // state — always suppress it in favor of AdieuHomeAccountCard
            // below, which reads real AdieuContext data. MuseHub sign-in is
            // a first-class part of the linking story (not a debug-only
            // path), so its card is always visible too, independent of the
            // Debug panel's legacy-dialogs toggle and of Muse ID sign-in
            // state (Task 3.2c).
            //
            // Layout (Task 3.2d, design review): Muse ID is the umbrella
            // identity, not a peer of MuseHub/audio.com, so its card renders
            // full width on its own row (`--primary` modifier) and the two
            // services are grouped beneath it under a "Connected services"
            // subheading with subordinate (`--secondary`) card styling.
            hideBuiltInAccountCard={true}
            extraAccountsSections={
              <>
                <MuseIdHomeAccountCard />
                <div className="home-tab__accounts-services">
                  <h2 className="home-tab__accounts-services-title">Connected services</h2>
                  <div className="home-tab__accounts-services-grid">
                    <MuseHubHomeAccountCard />
                    <AdieuHomeAccountCard />
                  </div>
                </div>
              </>
            }
            // Deferred-link prompt (Task 3.2b item 4): only when Muse ID is
            // signed in AND audio.com isn't linked yet — the plain "not
            // signed in" copy would be misleading (the user DOES have an
            // identity, just not this service linked to it).
            {...(museIdSignedIn && !museIdLinkedServices.includes('adieu')
              ? {
                  cloudSignedOutTitle: 'audio.com isn’t linked yet',
                  cloudSignedOutDescription:
                    'Have an existing audio.com account? Sign in to it, then link it to your Muse ID from Preferences → Accounts.',
                  cloudSignedOutActions: (
                    <>
                      <Button variant="secondary" size="default" onClick={() => { void adieuSignIn(); }}>
                        Sign in to audio.com
                      </Button>
                      <Button variant="primary" size="default" onClick={() => setIsPreferencesModalOpen(true)}>
                        Open Preferences
                      </Button>
                    </>
                  ),
                }
              : {})}
          />
        </div>
      ) : (
        // The open project's id, for whoever needs to know the project
        // bootstrap has SETTLED: createNewProject awaits an IndexedDB write
        // before it dispatches RESET_STATE and sets the id, and the editor
        // renders before any of that — the integration tests seed tracks
        // right after opening the Project tab and were wiped by the late
        // RESET_STATE on a slow CI runner (2026-10-25). They wait for this.
        <div
          style={{ display: 'flex', flex: '1 1 0', minHeight: 0, ...(editorIsland ? { background: baseTheme.background.toolbar } : {}) }}
          data-project-id={currentProjectId ?? undefined}
          data-editor-row
        >
        {/* The LEFT DOCK (2026-11-09): bars stacked beside the tracks */}
        <AppToolbarDock
          groupStyle={toolbarGroupStyle}
          joinBrokenGroups={joinBrokenGroups}
          region="left"
          rows={toolbarLayout.layout.left}
          renderExtraTool={renderAppTool}
          extraToolMeta={appToolMeta}
          drag={dockDrag}
          onBarMenu={openBarMenu}
          onEmptyBarAdd={openAddToolMenu}
          onBarResize={toolbarLayout.resizeBar}
          tabGroupId="tool-dock-left"
          ariaLabel="Left toolbar dock"
          style={selectionToolbarStyle}
        />
        <div
          className={editorIsland ? 'editor-island' : undefined}
          style={{
            flex: '1 1 0', minWidth: 0, display: 'flex', flexDirection: 'column',
            ...(editorIsland ? { '--editor-island-border': baseTheme.border.default } as React.CSSProperties : {}),
          }}
        >
        <EditorLayout
          // THE MASTER ROW (2026-12-15): its header's volume is the master volume
          master={{ volume: masterVolume, onVolumeChange: handleMasterVolumeChange, level: masterMeterLevel, muted: masterMuted, onMuteToggle: toggleMasterMute }}
          // THE CUSTOMISE TOOLBARS PANEL (2026-11-18): the tool bank, docked
          toolBank={{
            isOpen: toolBankOpen,
            onClose: closeToolBank,
            render: (placement) => (
              <ToolBank
                layout={toolbarLayout.layout}
                onTileMouseDown={(toolId, e, rect) => toolDrag.onToolMouseDown(toolId, '', e, rect)}
                removing={toolDrag.removing}
                draggingToolId={toolDrag.draggingToolId}
                onEditAsList={() => { closeToolBank(); setToolbarBuilderOpen(true); }}
                placement={placement}
                os={preferences.operatingSystem}
              />
            ),
          }}
          files={{
            isOpen: filesPanelOpen,
            onClose: () => setFilesPanelOpen(false),
            onDrop: (items, at) => void fileImport.placeFiles(items, at),
            cache: fileImport.cache,
            render: (placement) => (
              <FilesDockPanel
                layout={placement === 'bottom' ? 'columns' : 'list'}
                cache={fileImport.cache}
                os={preferences.operatingSystem === 'windows' ? 'windows' : 'macos'}
                onAdd={addFilesAtPlayhead}
                onAddToNewTracks={(items) => void fileImport.placeFiles(items, { trackIndex: null, time: state.playheadPosition })}
              />
            ),
          }}
          innerLeftToolbarDock={(
            <AppToolbarDock
              groupStyle={toolbarGroupStyle}
          joinBrokenGroups={joinBrokenGroups}
              region="left-inner"
              rows={toolbarLayout.layout['left-inner'] ?? []}
              renderExtraTool={renderAppTool}
              extraToolMeta={appToolMeta}
              drag={dockDrag}
          onBarMenu={openBarMenu}
          onEmptyBarAdd={openAddToolMenu}
              onBarResize={toolbarLayout.resizeBar}
              tabGroupId="tool-dock-left"
              ariaLabel="Toolbar dock beside the left panels"
              style={selectionToolbarStyle}
            />
          )}
          innerRightToolbarDock={(
            <AppToolbarDock
              groupStyle={toolbarGroupStyle}
          joinBrokenGroups={joinBrokenGroups}
              region="right-inner"
              rows={toolbarLayout.layout['right-inner'] ?? []}
              renderExtraTool={renderAppTool}
              extraToolMeta={appToolMeta}
              drag={dockDrag}
          onBarMenu={openBarMenu}
          onEmptyBarAdd={openAddToolMenu}
              onBarResize={toolbarLayout.resizeBar}
              tabGroupId="tool-dock-right"
              ariaLabel="Toolbar dock beside the right panels"
              style={selectionToolbarStyle}
            />
          )}
          activeMenuItem={activeMenuItem}
          trackMenuTriggerRef={trackMenuTriggerRef}
          scrollX={scrollX}
          scrollY={scrollY}
          onScroll={handleScroll}
          onTrackHeaderScroll={handleTrackHeaderScroll}
          onCollapseTrack={handleCollapseTrack}
          onExpandTrack={handleExpandTrack}
          onFitTrackToHeight={handleFitTrackToHeight}
          onResetTrackHeight={handleResetTrackHeight}
          micMetering={preferences.showMicMetering}
          onToggleMicMetering={() => updatePreference('showMicMetering', !preferences.showMicMetering)}
          inputMonitoring={preferences.enableInputMonitoring}
          onToggleInputMonitoring={() => updatePreference('enableInputMonitoring', !preferences.enableInputMonitoring)}
          scrollContainerRef={scrollContainerRef}
          trackHeaderScrollRef={trackHeaderScrollRef}
          pixelsPerSecond={pixelsPerSecond}
          timelineWidth={timelineWidth}
          timelineDuration={timelineDuration}
          timelineFormat={timelineFormat}
          bpm={bpm}
          beatsPerMeasure={beatsPerMeasure}
          noteValue={noteValue}
          showRmsInWaveform={showRmsInWaveform}
          controlPointStyle={controlPointStyle}
          spectrogramScale={spectrogramScale}
          showVerticalRulers={showVerticalRulers}
          setShowVerticalRulers={setShowVerticalRulers}
          showQuickFadeHandles={showQuickFadeHandles}
          isPlaying={isPlaying}
          setIsPlaying={setIsPlaying}
          trackMeterLevels={trackMeterLevels}
          trackMeterPeaks={trackMeterPeaks}
          isMicMonitoring={isMicMonitoring}
          recordingClipId={recordingClipId}
          punchPointPosition={punchPointPosition}
          snapEnabled={snapEnabled}
          selectionAnchor={selectionAnchor}
          setSelectionAnchor={setSelectionAnchor}
          setControlPanelHasFocus={setControlPanelHasFocus}
          containerFocusedTrack={containerFocusedTrack}
          setContainerFocusedTrack={setContainerFocusedTrack}
          mouseCursorPosition={mouseCursorPosition}
          setMouseCursorPosition={setMouseCursorPosition}
          mouseCursorY={mouseCursorY}
          setMouseCursorY={setMouseCursorY}
          isOverTrack={isOverTrack}
          setIsOverTrack={setIsOverTrack}
          rulerTimeSelection={rulerTimeSelection}
          spectralSelection={spectralSelection}
          theme={baseTheme}
          canvasHeight={canvasHeight}
          setCanvasHeight={setCanvasHeight}
          clickRulerToStartPlayback={clickRulerToStartPlayback}
          showMixer={mixerPanelOpen}
          marketplaceModal={marketplaceModal}
          setMarketplaceModal={setMarketplaceModal}
          selectionMeasureStyle={selectionMeasureStyle}
        />
        </div>
        {/* The RIGHT DOCK, before the meters' columns, which keep the far edge */}
        <AppToolbarDock
          groupStyle={toolbarGroupStyle}
          joinBrokenGroups={joinBrokenGroups}
          region="right"
          rows={toolbarLayout.layout.right}
          renderExtraTool={renderAppTool}
          extraToolMeta={appToolMeta}
          drag={dockDrag}
          onBarMenu={openBarMenu}
          onEmptyBarAdd={openAddToolMenu}
          onBarResize={toolbarLayout.resizeBar}
          tabGroupId="tool-dock-right"
          ariaLabel="Right toolbar dock"
          style={selectionToolbarStyle}
        />
        </div>
      )}

      {/* THE BOTTOM DOCK IS THE STATUS BAR (2026-11-09): its cue, info
          line, selection timecodes and duration are tools, seeded as two
          bars, and any bar can join them. Hidden in the Home view. */}
      {activeMenuItem !== 'home' && (
        <AppToolbarDock
          groupStyle={toolbarGroupStyle}
          joinBrokenGroups={joinBrokenGroups}
          region="bottom"
          rows={toolbarLayout.layout.bottom}
          renderExtraTool={renderAppTool}
          extraToolMeta={appToolMeta}
          drag={dockDrag}
          onBarMenu={openBarMenu}
          onEmptyBarAdd={openAddToolMenu}
          onBarResize={toolbarLayout.resizeBar}
          className="selection-toolbar"
          tabGroupId="selection-toolbar"
          ariaLabel="Selection toolbar"
          style={selectionToolbarStyle}
          dataAttrs={{ 'data-backgrounded': statusInfo.backgrounded ? 'true' : undefined }}
        />
      )}

      {/* The side docks' DROP ZONES while a bar is dragged (2026-11-10, the
          dockable panels' visuals — "don't show side panel slot unless they
          hover over that area"): a subtle band along the editor row's
          edges, and the hovered one previews the dock's 48px footprint;
          none for a bar with no vertical form */}
      {/* The EMPTY docks' drop zones, the dockable panels' overlay: a band
          along each side of the editor row (for a bar or tool that fits a
          column), and along its top and bottom between them — an empty
          dock is 0px, so without its band a drop there showed nothing
          (2026-11-10). The hovered band previews the dock's footprint. */}
      {sideDrag?.rowRect && (() => {
        const r = sideDrag.rowRect;
        // (an inner dock's band, on its OPEN panel's inner edge, 2026-11-10)
        const panels = panelDockRects();
        const all: ToolbarRegion[] = sideDrag.fits ? ['left', 'right', 'left-inner', 'right-inner', 'top', 'bottom'] : ['top', 'bottom'];
        const zones = all
          .filter((zone) => (zone === 'left-inner' ? panels.left : zone === 'right-inner' ? panels.right : true))
          .filter((zone) => dockShowsNothing(toolbarLayout.layout, zone));
        const preview = (zone: ToolbarRegion): React.CSSProperties => {
          switch (zone) {
            case 'left': return { left: r.left, top: r.top, width: 48, height: r.height };
            case 'right': return { left: r.right - 48, top: r.top, width: 48, height: r.height };
            case 'left-inner': return { left: panels.left!.right, top: panels.left!.top, width: 48, height: panels.left!.height };
            case 'right-inner': return { left: panels.right!.left - 48, top: panels.right!.top, width: 48, height: panels.right!.height };
            case 'top': return { left: r.left, top: r.top, width: r.width, height: 44 };
            case 'bottom': default: return { left: r.left, top: r.bottom - 44, width: r.width, height: 44 };
          }
        };
        const band = (zone: ToolbarRegion): React.CSSProperties => {
          if (zone === 'left' || zone === 'right') return sideBand(r, zone);
          if (zone === 'left-inner') return innerBand(panels.left!, zone);
          if (zone === 'right-inner') return innerBand(panels.right!, zone);
          return edgeBand(r, zone);
        };
        return (
          <DockZoneOverlay bands={zones.map((zone) => ({
            zone,
            band: band(zone),
            preview: preview(zone),
            active: sideDrag.region === zone,
          }))} />
        );
      })()}

      {/* The bar or tool in hand: a ghost of its size follows the pointer */}
      {sideDrag?.ghost && (() => {
        // A REFUSED DROP SAYS WHY, ON THE THING IN HAND (2026-11-18, "I can't
        // drag a group to the left... I don't know why"): a group holding a
        // tool with no column form is refused by the side toolbars, and the
        // reason was only in the status bar's info line — which a layout
        // without a status bar never shows. The ghost turns red and names the
        // tools that cannot stand in a column
        const refused = !!(barDrag.dropTarget?.refused || toolDrag.target?.refused);
        const bar = barDrag.draggingBarId ? findBar(toolbarLayout.layout, barDrag.draggingBarId)?.bar : null;
        const blockers = bar ? bar.tools.filter((t) => !isLayoutItem(t) && !toolFitsVertical(t)).map(toolName) : [];
        const reason = !refused ? null
          : blockers.length > 0 ? `Side toolbars can't take ${blockers.length > 3 ? `${blockers.slice(0, 3).join(', ')} and ${blockers.length - 3} more` : blockers.join(', ')}`
          : (TITLE_BAR_ONLY.includes(toolDrag.draggingToolId ?? '') ? 'This one lives in the title bar only'
            : isBankLayoutItem(toolDrag.draggingToolId ?? '') && toolDrag.target?.kind === 'new' ? 'Drop it inside a group'
            : toolDrag.target?.kind === 'into' && toolDrag.target.barId === TITLE_BAR_ID ? 'The title bar takes app controls only'
            : 'Side toolbars can\'t take this tool');
        return (
          <div
            aria-hidden="true"
            data-toolbar-drag-ghost
            data-refused={refused ? '' : undefined}
            style={{
              position: 'fixed', left: sideDrag.ghost.x, top: sideDrag.ghost.y, width: sideDrag.ghost.width, height: sideDrag.ghost.height,
              zIndex: 9000, pointerEvents: 'none', borderRadius: 4,
              background: refused ? 'rgba(214, 72, 72, 0.10)' : 'rgba(103, 124, 228, 0.12)',
              boxShadow: refused
                ? '0 0 0 1px rgba(214, 72, 72, 0.7), 0 10px 30px rgba(0, 0, 0, 0.25)'
                : '0 0 0 1px rgba(103, 124, 228, 0.6), 0 10px 30px rgba(0, 0, 0, 0.25)',
            }}
          >
            {reason && (
              <span
                data-toolbar-drag-refusal
                style={{
                  position: 'absolute', left: 0, top: '100%', marginTop: 6, whiteSpace: 'nowrap',
                  padding: '3px 8px', borderRadius: 4, fontSize: 12,
                  background: baseTheme.background.menu.background, color: baseTheme.foreground.text.primary,
                  border: `1px solid ${baseTheme.border.default}`, boxShadow: '0 4px 12px rgba(0, 0, 0, 0.2)',
                }}
              >
                {reason}
              </span>
            )}
          </div>
        );
      })()}

      {/* Toast Container */}
      {/* The keyboard map (View › Keyboard map, so a palette command;
          2026-10-13): the Shortcuts page's rows on a Mac keyboard */}
      <ToolbarBuilderDialog
        isOpen={toolbarBuilderOpen}
        onClose={() => setToolbarBuilderOpen(false)}
        layout={toolbarLayout.layout}
        editLayout={toolbarLayout.editLayout}
        onResetLayout={toolbarLayout.resetLayout}
        os={preferences.operatingSystem}
        initialBarId={builderBarId}
        renderPreview={(bar, region) => (
          // THE EDITOR'S PREVIEW (2026-11-18): one toolbar, its real tools,
          // inert (the edit mode's), keeping the size it has in its row
          <AppToolbarDock
            groupStyle={toolbarGroupStyle}
          joinBrokenGroups={joinBrokenGroups}
            region={region}
            rows={[[bar]]}
            renderExtraTool={renderAppTool}
            extraToolMeta={appToolMeta}
            drag={TOOLBAR_PREVIEW_DRAG}
            lastFillsRow={false}
            ariaLabel="Toolbar preview"
            dataAttrs={{ 'data-toolbar-preview': '' }}
            style={selectionToolbarStyle}
          />
        )}
      />
      <ToolbarBarMenu
        menu={barMenu}
        onClose={() => setBarMenu(null)}
        layout={toolbarLayout.layout}
        editLayout={toolbarLayout.editLayout}
        fitsVertical={barFitsVertical}
        toolFitsVertical={toolFitsVertical}
        onEditToolbars={(barId) => { setBuilderBarId(barId); openToolBank(); }}
        os={preferences.operatingSystem}
      />
      <WorkspaceNameDialog
        isOpen={workspaceDialog !== null}
        mode={workspaceDialog?.mode ?? 'new'}
        initialName={workspaceDialog?.mode === 'rename' && workspaceDialog.id ? workspaceName(workspaceDialog.id) : `${workspaceName(workspace)} copy`}
        takenNames={workspaceOptions.filter((o) => o.value !== workspaceDialog?.id).map((o) => o.label)}
        basedOn={workspaceName(workspace)}
        os={preferences.operatingSystem}
        onClose={() => setWorkspaceDialog(null)}
        onCommit={(name) => {
          if (workspaceDialog?.mode === 'rename' && workspaceDialog.id) renameWorkspace(workspaceDialog.id, name);
          else createWorkspace(name);
          setWorkspaceDialog(null);
        }}
      />
      <PlotSpectrumWindow
        isOpen={isPlotSpectrumOpen}
        onClose={() => setIsPlotSpectrumOpen(false)}
        os={preferences.operatingSystem}
        selection={plotSpectrumSelection}
        selectionHasAudio={plotSpectrumHasAudio}
        selectionAltered={plotSpectrumAltered}
        // the original audio: a stretched or pitched clip is read before its stretch (2026-12-28, AC18)
        readRegion={(trackIds, start, end) => audioManagerRef.current.readRegionOriginal(state.tracks.filter((t) => trackIds.includes(t.id)), start, end)}
      />
      <SpectrumAnalyzerWindow
        isOpen={spectrumAnalyzer.open}
        onClose={() => setSpectrumAnalyzer((a) => ({ ...a, open: false }))}
        os={preferences.operatingSystem}
        sources={spectrumAnalyzerSources}
        sourceId={spectrumAnalyzer.sourceId}
        onSourceChange={(sourceId) => setSpectrumAnalyzer((a) => ({ ...a, sourceId }))}
        openTap={(sourceId) => {
          // a track is tapped by its ROW: the engine's chain is by index
          const row = sourceId === MASTER_SOURCE_ID ? -1 : state.tracks.findIndex((t) => String(t.id) === sourceId);
          return audioManagerRef.current.openSpectrumTap(row >= 0 ? row : 'master') ?? null;
        }}
        isPlaying={isPlaying}
      />
      <KeyboardMap isOpen={isKeyboardMapOpen} onClose={() => setIsKeyboardMapOpen(false)} rows={SHORTCUT_ROWS} timeSelected={!!state.timeSelection} clipsSelected={countSelectedClips(state.tracks) > 0} os={preferences.operatingSystem} />
      {/* The command palette (⌘P, 2026-10-13): the menus' items and the
          keyboard-only commands by name, with their chords */}
      <CommandPaletteHost menuDefinitions={menuDefinitions} os={preferences.operatingSystem} onSpeedStep={playback.stepPlaybackSpeed} onSpeedToggle={playback.togglePlaybackSpeed} />
      {/* Go to… (Edit › Go to…, or the palette): the playhead to a typed position (2026-10-13) */}
      <GoToDialog
        isOpen={isGoToOpen}
        initialSeconds={state.playheadPosition}
        format={timeCodeFormat}
        onFormatChange={setTimeCodeFormat}
        onGo={(seconds) => dispatch({ type: 'SET_PLAYHEAD_POSITION', payload: seconds })}
        onClose={() => setIsGoToOpen(false)}
        os={preferences.operatingSystem}
      />
      {/* Set selection… (Edit › Set selection…, or the palette, 2026-11-19): the
          selection's start, end and length by keyboard — the status bar's
          selection timecodes are off by default since the ruler shows them */}
      <SetSelectionDialog
        isOpen={isSetSelectionOpen}
        initialStart={state.timeSelection ? Math.min(state.timeSelection.startTime, state.timeSelection.endTime) : state.playheadPosition}
        initialEnd={state.timeSelection ? Math.max(state.timeSelection.startTime, state.timeSelection.endTime) : state.playheadPosition}
        format={timeCodeFormat}
        onFormatChange={setTimeCodeFormat}
        onSet={(start, end) => selectionActionsFor(start, end, rangeScopeFor(state)).forEach((action) => dispatch(action))}
        onClose={() => setIsSetSelectionOpen(false)}
        os={preferences.operatingSystem}
      />
      {/* Timer record (Record › Timer record…, or the palette): arm a scheduled recording (2026-10-19) */}
      <TimerRecordDialog
        isOpen={isTimerRecordOpen}
        initial={timerRecord.lastSchedule}
        onSchedule={timerRecord.arm}
        onClose={() => setIsTimerRecordOpen(false)}
        os={preferences.operatingSystem}
      />
      {/* The BLOCK while a timed recording waits (2026-10-19): the countdown, Cancel, Start now */}
      <TimerRecordWaitDialog
        phase={timerRecord.phase}
        schedule={timerRecord.schedule}
        now={timerRecord.clock}
        onStartNow={timerRecord.startNow}
        onCancel={timerRecord.cancel}
        onStop={timerRecord.stopNow}
        os={preferences.operatingSystem}
      />
      <MissingProjectDialog
        project={missingProject ? { title: missingProject.title, displayPath: displayPath(missingProject.filePath) } : null}
        onChoice={(choice) => { void answerMissingProject(choice); }}
        os={preferences.operatingSystem === 'windows' ? 'windows' : 'macos'}
      />
      <SaveChangesDialog
        projectTitle={savePrompt?.title ?? null}
        onChoice={(choice) => savePrompt?.answer(choice)}
        os={preferences.operatingSystem === 'windows' ? 'windows' : 'macos'}
      />
      {/* The BLOCK while Save project as… copies to (simulated) slow media (2026-11-16) */}
      <CopyingProjectDialog
        isOpen={copyingSince !== null}
        startedAt={copyingSince ?? 0}
        now={copyClock}
        os={preferences.operatingSystem}
      />
      {/* The window's full height is the container — measured */}
      {/* NOTIFICATIONS ARE BACK IN THE BOTTOM-RIGHT CORNER (2026-12-09, "let's
          put them back down in the bottom right"): 12px from the window's
          right edge and 12px above the bottom toolbar (`toastBottom`); the
          stack holds its top edge while hovered. */}
      <ToastContainer position="bottom-right" right={12} bottom={toastBottom} />

      <Dialog
        isOpen={cloudLoadProgress !== null}
        title="Loading project"
        closeOnClickOutside={false}
        closeOnEscape={false}
        minHeight={0}
        footer={
          <Footer
            rightContent={
              <Button
                variant="secondary"
                onClick={() => {
                  cloudLoadCancelledRef.current = true;
                  setCloudLoadProgress(null);
                  setActiveMenuItem('home');
                }}
              >
                Cancel
              </Button>
            }
          />
        }
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
          <div style={{ fontSize: '14px' }}>{cloudLoadProgress?.message ?? ''}</div>
          <ProgressBar value={cloudLoadProgress?.progress ?? 0} width="100%" />
        </div>
      </Dialog>

      <DevInspector enabled={showInspector} />

      <AppDialogs
        welcomeDialog={welcomeDialog}
        audioEngine={audioEngine}
        isCloudProject={isCloudProject}
        setIsCloudProject={setIsCloudProject}
        isCloudUploading={isCloudUploading}
        setIsCloudUploading={setIsCloudUploading}
        cloudProjectName={cloudProjectName}
        setCloudProjectName={setCloudProjectName}
        currentProjectId={currentProjectId}
        dontShowSyncAgain={dontShowSyncAgain}
        setDontShowSyncAgain={setDontShowSyncAgain}
        dontShowSaveModalAgain={dontShowSaveModalAgain}
        setDontShowSaveModalAgain={setDontShowSaveModalAgain}
        indexedDBProjects={indexedDBProjects}
        setIndexedDBProjects={setIndexedDBProjects}
        projectName={projectName}
        setProjectName={setProjectName}
        cloudAudioFiles={cloudAudioFiles}
        setCloudAudioFiles={setCloudAudioFiles}
        showVendorUI={showVendorUI}
        setShowVendorUI={setShowVendorUI}
        audioSetupMenuAnchor={audioSetupMenuAnchor}
        setAudioSetupMenuAnchor={setAudioSetupMenuAnchor}
        selectedRecordingDevice={selectedRecordingDevice}
        selectedPlaybackDevice={selectedPlaybackDevice}
        selectedRecordingDeviceId={selectedRecordingDeviceId}
        selectedPlaybackDeviceId={selectedPlaybackDeviceId}
        selectRecordingDevice={selectRecordingDevice}
        selectPlaybackDevice={selectPlaybackDevice}
        rescanAudioDevices={rescanAudioDevices}
        availableAudioInputs={availableAudioInputs}
        availableAudioOutputs={availableAudioOutputs}
        plugins={allPlugins}
        setPlugins={setPluginsWithSync}
        initialExportType={initialExportType}
        alertDialogTitle={alertDialogTitle}
        setAlertDialogTitle={setAlertDialogTitle}
        alertDialogMessage={alertDialogMessage}
        setAlertDialogMessage={setAlertDialogMessage}
        zoomToggleLevel1={zoomToggleLevel1}
        setZoomToggleLevel1={setZoomToggleLevel1}
        zoomToggleLevel2={zoomToggleLevel2}
        setZoomToggleLevel2={setZoomToggleLevel2}
        scrollContainerRef={scrollContainerRef}
        handleSaveToComputer={handleSaveToComputer}
        os={preferences.operatingSystem}
        updatePreference={updatePreference}
        trackSelectionMode={preferences.trackSelectionMode}
        laneClickBehavior={preferences.laneClickBehavior}
        debugTrackCount={debugTrackCount}
        setDebugTrackCount={setDebugTrackCount}
        showFocusDebug={showFocusDebug}
        setShowFocusDebug={setShowFocusDebug}
        showHitAreas={showHitAreas}
        setShowHitAreas={setShowHitAreas}
        showInspector={showInspector}
        setShowInspector={setShowInspector}
        activeProfile={activeProfile}
        profiles={profiles}
        setProfile={setProfile}
        useSplitRecordButton={useSplitRecordButton}
        useVarispeedSlider={useVarispeedSlider}
        toolbarGroupStyle={toolbarGroupStyle}
        onToolbarGroupStyleChange={setToolbarGroupStyle}
        editorIsland={editorIsland}
        onEditorIslandChange={setEditorIsland}
        joinBrokenGroups={joinBrokenGroups}
        onJoinBrokenGroupsChange={setJoinBrokenGroups}
        toolbarIslandGap={toolbarIslandGap}
        onToolbarIslandGapChange={setToolbarIslandGap}
        figmaButtons={figmaButtons}
        onFigmaButtonsChange={setFigmaButtons}
        selectionMeasureStyle={selectionMeasureStyle}
        onSelectionMeasureStyleChange={setSelectionMeasureStyle}
        setUseVarispeedSlider={setUseVarispeedSlider}
        slowMediaSeconds={slowMediaSeconds}
        setSlowMediaSeconds={setSlowMediaSeconds}
        setUseSplitRecordButton={setUseSplitRecordButton}
        showMixer={showMixer}
        setShowMixer={setShowMixer}
        setActiveMenuItem={setActiveMenuItem}
      />

      <AppContextMenus
        spectrogramScale={spectrogramScale}
        setSpectrogramScale={setSpectrogramScale}
        trackMenuTriggerRef={trackMenuTriggerRef}
        timelineFormat={timelineFormat}
        setTimelineFormat={setTimelineFormat}
        updateDisplayWhilePlaying={updateDisplayWhilePlaying}
        setUpdateDisplayWhilePlaying={setUpdateDisplayWhilePlaying}
        pinnedPlayHead={pinnedPlayHead}
        setPinnedPlayHead={setPinnedPlayHead}
        clickRulerToStartPlayback={clickRulerToStartPlayback}
        setClickRulerToStartPlayback={setClickRulerToStartPlayback}
        showVerticalRulers={showVerticalRulers}
        setShowVerticalRulers={setShowVerticalRulers}
        timeSelection={state.timeSelection}
        bpm={bpm}
        beatsPerMeasure={beatsPerMeasure}
        noteValue={noteValue}
        onClipboardSet={setClipboard}
        os={preferences.operatingSystem}
        onCollapseAllTracks={handleCollapseAllTracks}
        onExpandAllTracks={handleExpandAllTracks}
        onFitTracksToHeight={handleFitTracksToHeight}
        onResetAllTrackHeights={handleResetAllTrackHeights}
        onCollapseTrack={handleCollapseTrack}
        onExpandTrack={handleExpandTrack}
        onFitTrackToHeight={handleFitTrackToHeight}
        onResetTrackHeight={handleResetTrackHeight}
      />

      {/* Time Selection Context Menu */}
      {timeSelectionContextMenu && timeSelectionContextMenu.isOpen && (
        <div ref={timeSelectionMenuRef}>
          <ContextMenu
            isOpen
            x={timeSelectionContextMenu.x}
            y={timeSelectionContextMenu.y}
            onClose={() => {
              contextMenuClosedTimeRef.current = Date.now();
              setTimeSelectionContextMenu(null);
            }}
          >
            {timeSelectionContextMenu.trackType === 'midi' && state.timeSelection && (
              <ContextMenuItem
                label="Create Empty MIDI Clip"
                onClick={() => {
                  const trackIdx = timeSelectionContextMenu.trackIndex!;
                  const ts = state.timeSelection!;
                  const clipStart = Math.min(ts.startTime, ts.endTime);
                  const clipDuration = Math.abs(ts.endTime - ts.startTime);
                  dispatch({
                    type: 'ADD_MIDI_CLIP',
                    payload: {
                      trackIndex: trackIdx,
                      clip: {
                        id: Date.now(),
                        name: 'MIDI Clip',
                        start: clipStart,
                        trimStart: 0,
                        duration: clipDuration,
                        notes: [],
                      },
                    },
                  });
                  dispatch({ type: 'SET_TIME_SELECTION', payload: null });
                  contextMenuClosedTimeRef.current = Date.now();
                  setTimeSelectionContextMenu(null);
                }}
              />
            )}
          </ContextMenu>
        </div>
      )}
      {/* The CANVAS menu — a right-click on empty canvas with no time
          selection (2026-10-22, "for things like pasting clips"): PASTE
          HERE — the clipboard at the point clicked, that track, that time
          (the playhead parks there and the track takes the focus, so the
          paste reads as "the cursor went there, then paste") — and ADD
          TRACK ▸, the side panel menu's. With a time selection the
          selection's own menu opens instead. */}
      {canvasContextMenu && canvasContextMenu.isOpen && (
        <ContextMenu
          isOpen
          x={canvasContextMenu.x}
          y={canvasContextMenu.y}
          onClose={() => {
            contextMenuClosedTimeRef.current = Date.now();
            setCanvasContextMenu(null);
          }}
        >
          <div data-canvas-menu="">
            <ContextMenuItem
              label="Paste"
              disabled={
                canvasContextMenu.trackIndex === undefined
                || !clipboard
                || (clipboard.clips.length === 0 && !(clipboard.labels && clipboard.labels.length > 0))
              }
              onClick={() => {
                const { trackIndex, time } = canvasContextMenu;
                contextMenuClosedTimeRef.current = Date.now();
                setCanvasContextMenu(null);
                if (trackIndex === undefined) return;
                dispatch({ type: 'SET_PLAYHEAD_POSITION', payload: time });
                dispatch({ type: 'SET_FOCUSED_TRACK', payload: trackIndex });
                handlePaste({
                  state, dispatch, clipboard, setClipboard, audioManagerRef,
                  pastePrefs: {
                    mode: preferences.pastingBehavior,
                    pushScope: preferences.pastingPushesBehavior,
                    asNewClip: preferences.alwaysPasteAsNewClip,
                  },
                }, { time, trackIndex });
              }}
            />
            <ContextMenuItem isDivider label="" />
            <ContextMenuItem label="Add track" onClose={() => { contextMenuClosedTimeRef.current = Date.now(); setCanvasContextMenu(null); }}>
              {([
                ['mono', 'Mono'],
                ['stereo', 'Stereo'],
                ['label', 'Label'],
                ['midi', 'MIDI'],
              ] as const).map(([type, label]) => (
                <ContextMenuItem
                  key={type}
                  label={label}
                  onClick={() => {
                    contextMenuClosedTimeRef.current = Date.now();
                    setCanvasContextMenu(null);
                    dispatch({ type: 'ADD_TRACK', payload: buildNewTrack(type as TrackType, state.tracks) });
                  }}
                  onClose={() => { contextMenuClosedTimeRef.current = Date.now(); setCanvasContextMenu(null); }}
                />
              ))}
            </ContextMenuItem>
          </div>
        </ContextMenu>
      )}
      <InstallerWizardDialog />
      {trackDeleteConfirm && (
        <Dialog
          isOpen={true}
          title={trackDeleteConfirm.count === 1 ? 'Delete track?' : `Delete ${trackDeleteConfirm.count} tracks?`}
          onClose={() => setTrackDeleteConfirm(null)}
          width={420}
          footer={
            <Footer
              primaryText="Delete"
              secondaryText="Cancel"
              onPrimaryClick={() => {
                const cb = trackDeleteConfirm.onConfirm;
                setTrackDeleteConfirm(null);
                cb();
              }}
              onSecondaryClick={() => setTrackDeleteConfirm(null)}
            />
          }
        >
          <p
            style={{
              margin: 0,
              fontFamily: "'Inter', sans-serif",
              fontSize: '14px',
              lineHeight: '18px',
              fontWeight: 400,
            }}
          >
            {trackDeleteConfirm.count === 1
              ? 'This track and all clips on it will be removed. This can be undone with Cmd+Z.'
              : `These ${trackDeleteConfirm.count} tracks and all clips on them will be removed. This can be undone with Cmd+Z.`}
          </p>
        </Dialog>
      )}
      </div>
      </div>
      {/* The tab strip's and the rail's menu (2026-11-16): vertical / horizontal
          tabs, and the rail's pin */}
      <ContextMenu isOpen={tabsMenu !== null} onClose={() => setTabsMenu(null)} x={tabsMenu?.x ?? 0} y={tabsMenu?.y ?? 0} portalTo={document.body}>
        <ContextMenuItem
          label={tabsVertical ? 'Use horizontal tabs' : 'Use vertical tabs'}
          onClick={() => setTabsVertical(!tabsVertical)}
          onClose={() => setTabsMenu(null)}
        />
        {tabsMenu?.from === 'rail' && (
          <ContextMenuItem
            label={preferences.projectTabRailPinned ? 'Unpin sidebar' : 'Pin sidebar'}
            onClick={() => updatePreference('projectTabRailPinned', !preferences.projectTabRailPinned)}
            onClose={() => setTabsMenu(null)}
          />
        )}
        <ContextMenuItem isDivider />
        <ContextMenuItem label="New project" shortcut="Ctrl+N" onClick={() => { void newProjectInTab(); }} onClose={() => setTabsMenu(null)} />
      </ContextMenu>
    </div>
    </TransportToolbarContainer>
    </LoopRegionProvider>
    </PlaybackProvider>
    </FileBrowserProvider>
  );
}

// Wrapper component that applies the theme based on preferences
function ThemedApp() {
  const { theme } = useAppearancePrefs();
  // The desktop window's native parts follow the app's theme, not the OS's
  // — the glass title bar first of all (2026-11-11)
  React.useEffect(() => { window.electronShell?.setAppearance?.(theme); }, [theme]);
  const currentTheme = theme === 'dark' ? darkTheme : lightTheme;

  return (
    <ThemeProvider theme={currentTheme}>
      <AccessibilityProfileProvider initialProfileId="au4-tab-groups">
        <AudioEngineProvider>
          <TracksProvider initialTracks={[]}>
            <SpectralSelectionProvider>
              <DialogProvider>
                <MacrosProvider>
                <ClipPropertiesProvider>
                <ContextMenuProvider>
                  <MuseHubProvider>
                    <AdieuProvider>
                      {/* MuseIdProvider must sit inside BOTH MuseHubProvider
                          and AdieuProvider — its exchange/sign-out flows
                          call useMuseHub().adoptTokens/signOut and
                          useAdieu().adoptTokens/signOut directly, which are
                          only reachable as a descendant of both. See
                          MuseIdContext.tsx's file header for the full
                          provider-pattern justification. */}
                      <MuseIdProvider>
                        <HandleHintProvider>
                          <CanvasDemoContent />
                        </HandleHintProvider>
                      </MuseIdProvider>
                    </AdieuProvider>
                  </MuseHubProvider>
                </ContextMenuProvider>
                </ClipPropertiesProvider>
                </MacrosProvider>
              </DialogProvider>
            </SpectralSelectionProvider>
          </TracksProvider>
        </AudioEngineProvider>
      </AccessibilityProfileProvider>
    </ThemeProvider>
  );
}

export default function App() {
  // Simple routing: check URL query params
  const params = new URLSearchParams(window.location.search);
  const page = params.get('page');

  // OAuth callback from moose-hub. Exchanges code for tokens, then redirects
  // to "/". Rendered outside the providers because the rest of the app
  // expects a hydrated MuseHubContext, which can't run until tokens land.
  if (isOAuthCallbackPath(window.location.pathname)) {
    return (
      <React.Suspense fallback={<div>Loading...</div>}>
        <OAuthCallback />
      </React.Suspense>
    );
  }

  // Show token review page if ?page=tokens
  if (page === 'tokens') {
    return (
      <React.Suspense fallback={<div>Loading...</div>}>
        <TokenReview />
      </React.Suspense>
    );
  }

  // Show spectral ruler demo if ?page=spectral-ruler
  if (page === 'spectral-ruler') {
    return (
      <React.Suspense fallback={<div>Loading...</div>}>
        <PreferencesProvider>
          <ThemeProvider>
            <SpectralRulerDemo />
          </ThemeProvider>
        </PreferencesProvider>
      </React.Suspense>
    );
  }

  // Default: show main app with preferences provider outside theme provider
  return (
    <PreferencesProvider>
      <ThemedApp />
    </PreferencesProvider>
  );
}
