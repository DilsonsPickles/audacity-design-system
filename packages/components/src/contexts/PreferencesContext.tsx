/**
 * PreferencesContext
 *
 * Manages all user preferences with localStorage persistence
 */

import type { ToolbarLayout, ToolbarWorkspace } from '../utils/toolbarLayout';
import React, { createContext, useContext, useState, useEffect, useCallback, useMemo, ReactNode } from 'react';

/** A workspace the user made (2026-11-17) */
export interface CustomWorkspace {
  id: string;
  name: string;
  /** The built-in it was made from, at the bottom of the chain */
  base: ToolbarWorkspace;
  /** How it was when it was made (2026-11-19, "Should resetting a workspace
   *  you made go back to how it was when you made it?" → "Yes"): what Reset
   *  workspace to default puts back. Absent on one made before then, which
   *  resets to its base's seed as it always did */
  start?: {
    layout: ToolbarLayout;
    hidden: string[];
    tabsVertical?: boolean;
  };
}

export interface PreferencesState {
  // General
  showWelcomeDialog: boolean;
  checkForUpdates: boolean;
  operatingSystem: 'windows' | 'macos';

  // Appearance
  theme: 'light' | 'dark';
  clipStyle: 'classic' | 'colourful';
  /** GHOST CLIPS IN AUTOMATION LANES (2026-12-16, "a ghost clip on each
   *  lane so that the User has a reference to the audio… a toggle in
   *  settings"): each of a track's clips drawn again, faint, behind every
   *  automation lane's line. On by default. */
  showLaneGhostClips: boolean;
  /** Label track text size in POINTS. Every label metric (strap, row
   *  stride) scales from it — see apps/sandbox/src/utils/labelLayout.ts
   *  getLabelMetrics. Renamed from labelTextSize (2026-09-15) so the
   *  10pt default reaches profiles whose persisted blob froze the old
   *  9pt default; a size the user picks NOW persists under this key. */
  labelTextSizePt: number;
  /** Width of the track-header side panel in px, set by dragging its
   *  right edge (2026-11-10). Default 280. */
  trackPanelWidth: number;
  /** Widths of the left and right panel docks in px, set by dragging their
   *  inner edges (2026-12-01). */
  leftDockWidth: number;
  rightDockWidth: number;

  // Audio Settings
  audioHost: string;
  recordingDevice: string;
  playbackDevice: string;
  recordingChannels: string;
  bufferLength: string;
  latencyCompensation: string;
  defaultSampleRate: string;
  defaultSampleFormat: string;

  // Playback/Recording
  vblankMode: string;
  soloMode: 'multiple' | 'single';
  shortSkip: string;
  longSkip: string;
  rollInTime: string;
  showMicMetering: boolean;
  enableInputMonitoring: boolean;
  /** Play-at-speed keeps the pitch (time-stretch) instead of following the speed, tape-style (2026-11-11) */
  preservePitchAtSpeed: boolean;

  // Plugins
  groupEffectsInMenus: boolean;
  vst3PluginLocation: string;
  vstPluginLocation: string;
  lv2PluginLocation: string;
  ladspaPluginLocation: string;
  audioUnitsPluginLocation: string;

  // Cloud
  cloudMixdownMode: 'never' | 'always' | 'every';
  cloudMixdownInterval: string;
  showSaveDialog: boolean;
  cloudTempLocation: string;
  cloudTempRetentionDays: string;

  // Debug
  /** How track focus interacts with track selection.
   *  - 'classic': focus and selection are independent (today's behaviour).
   *  - 'follows-focus': moving focus replaces the selection with the focused
   *    track; explicit modifiers (Shift, Option/Alt) are required to extend
   *    or toggle a non-contiguous selection. */
  trackSelectionMode: 'classic' | 'follows-focus';
  /** THE PASTE MATRIX'S PREFERENCES (2026-11-12, the paste spec): what
   *  pasting audio does to the audio already there. 'overlaps' CARVES
   *  the landing span out of the clips underneath; 'pushes' makes room
   *  by splitting at the paste point and shifting later clips right —
   *  on the destination track alone or on every track
   *  (pastingPushesBehavior). alwaysPasteAsNewClip chooses between
   *  pasting a separate clip (on) and merging the audio into the
   *  recipient clip (off). The Preferences › Editing page's controls,
   *  now real. */
  pastingBehavior: 'overlaps' | 'pushes';
  pastingPushesBehavior: 'same-track' | 'all-tracks';
  alwaysPasteAsNewClip: boolean;
  /** Prototyping toggle: what a plain click on a track's LANE does to
   *  track selection (2026-09-10 exploration — the rest of the model now
   *  selects tracks from gestures; the plain lane click is the holdout).
   *  - 'playhead-only': park playhead + move focus, selection untouched.
   *  - 'select-track': also select the clicked track exclusively;
   *    any time selection survives.
   *  - 'select-and-collapse': clicking a lane INSIDE the current time
   *    selection's scope only parks the playhead; clicking OUTSIDE it
   *    selects the clicked track and collapses the time selection. */
  laneClickBehavior: 'playhead-only' | 'select-track' | 'select-and-collapse';
  /** Tools hidden from the transport toolbar, by the cog's Customise
   *  toolbar popover (CustomiseToolbarMenu ids; 2026-10-07) */
  toolbarHiddenTools: string[];
  /** EACH WORKSPACE'S HIDDEN TOOLS (2026-11-17), by workspace id; a
   *  workspace without an entry reads `toolbarHiddenTools`, the old shared
   *  list, until its own is first changed */
  workspaceHiddenTools: Record<string, string[]>;
  /** The project buttons' move has been applied to this profile's hidden list once (2026-11-11) */
  projectButtonsMoved?: boolean;
  /** Debug has been put into this profile's stored layouts' title bars once
   *  (2026-11-16, the title bar's corner — not defaulted, as above) */
  titleBarDebugAdded?: boolean;
  /** VERTICAL PROJECT TABS (2026-11-16, Firefox's): the open projects as a
   *  rail at the window's left edge instead of tabs in the title bar — PER
   *  WORKSPACE ("vertical/horizontal tabs should be part of the workspace"),
   *  by workspace id; absent = horizontal */
  workspaceTabsVertical: Record<string, boolean>;
  /** The rail pinned open (else collapsed, widening on hover) */
  projectTabRailPinned: boolean;
  /** The rail's width when open, px */
  projectTabRailWidth: number;
  /** The user's toolbar LAYOUTS, one per workspace (custom toolbars,
   *  2026-11-09): which bars sit in which dock, which tools on each bar.
   *  A workspace with no entry draws its built-in seed layout. */
  toolbarLayouts: Partial<Record<string, ToolbarLayout>>;
  /** THE USER'S OWN WORKSPACES (2026-11-17, "allow me to create new
   *  workspaces"): each named, made as a copy of the workspace in use, and
   *  BASED ON a built-in one — whose seed its Reset goes back to and whose
   *  behaviour (the spectral view, the music tools' defaults) it keeps. Its
   *  layout and tab orientation live by its id in toolbarLayouts /
   *  workspaceTabsVertical, as a built-in's do. */
  customWorkspaces: CustomWorkspace[];
  /** The workspace in use, by id (a built-in or a custom one); kept across
   *  launches since 2026-11-17 */
  activeWorkspace: string;
  /** The meters on their toolbars (2026-11-10): shown there (horizontal or
   *  vertical by the dock their toolbar is in), or only in their button's
   *  flyout — kept with the layouts, since where a meter is persists */
  playbackMeterOnToolbar: boolean;
  recordingMeterOnToolbar: boolean;
  /** The meters in a side toolbar: slim (the default) or wide (2026-11-18) */
  verticalMeterSize: 'slim' | 'wide';

  // The Files panel (2026-11-30)
  /** Selecting a file plays it */
  fileBrowserAutoPlay: boolean;
  /** The folder it was left in, from its place down; empty = the places */
  fileBrowserTrail: Array<{ id: string; name: string }>;
  /** Where in that trail the favourite it was opened from is (2026-12-01); 0 = from its place */
  fileBrowserTrailRoot: number;
  /** The Files panel's columns in the bottom dock, by depth (2026-12-01) */
  fileBrowserColumnWidths: number[];
  /** The starred folders, each as its trail from its place down, in the order starred */
  fileBrowserFavourites: Array<Array<{ id: string; name: string }>>;

  /** Plot spectrum's settings, remembered between sessions (2026-12-08, the
   *  Plot Spectrum spec's AC15). `windowFn` is the sandbox's WindowFunctionId;
   *  the window checks every field and falls back to the default for one it
   *  does not know */
  plotSpectrumSettings: {
    algorithm?: string; size: number; windowFn: string; linear: boolean; grid: boolean;
    /** a selection across tracks summed into ONE curve (2026-12-09; absent = off: a curve per track) */
    mixTracks?: boolean;
    curveStyle?: 'outlined' | 'filled';
  };

  /** Plot spectrum's named presets (2026-12-28, the spec's AC23): each the
   *  settings it saved — algorithm, size, window function, axis, grid lines */
  plotSpectrumPresets: Array<{ name: string; settings: { algorithm?: string; size: number; windowFn: string; linear: boolean; grid: boolean } }>;

  // Spectral Display
  enableSpectralSelection: boolean;
  spectralScale: string;
  spectralGain: string;
  spectralRange: string;
  spectralHighBoost: string;
  spectralScheme: string;
  spectralAlgorithm: string;
  spectralWindowSize: string;
  spectralWindowType: string;
  spectralZeroPadding: string;
}

/** A fresh profile's hidden tools — what Reset workspace to default puts back */
export const DEFAULT_TOOLBAR_HIDDEN_TOOLS: readonly string[] = ['collapse-tracks', 'expand-tracks', 'fit-tracks-height', 'bpm', 'time-signature', 'mixer-button', 'get-effects'];

const defaultPreferences: PreferencesState = {
  // General
  showWelcomeDialog: true,
  checkForUpdates: true,
  operatingSystem: 'windows',

  // Appearance
  theme: 'light',
  clipStyle: 'colourful',
  showLaneGhostClips: true,
  labelTextSizePt: 9,
  trackPanelWidth: 280,
  leftDockWidth: 240,
  rightDockWidth: 280,

  // Audio Settings
  audioHost: 'core-audio',
  recordingDevice: 'default',
  playbackDevice: 'default',
  recordingChannels: '2-stereo',
  bufferLength: '100',
  latencyCompensation: '-130',
  defaultSampleRate: '44100',
  defaultSampleFormat: '32-bit-float',

  // Playback/Recording
  vblankMode: 'none',
  soloMode: 'multiple',
  shortSkip: '5 seconds',
  longSkip: '15 seconds',
  rollInTime: '3 seconds',
  showMicMetering: true,
  enableInputMonitoring: false,
  preservePitchAtSpeed: false,

  // Plugins
  groupEffectsInMenus: true,
  vst3PluginLocation: '/Users/Username/Library/Application Support/audacity',
  vstPluginLocation: '/Users/Username/Library/Application Support/audacity',
  lv2PluginLocation: '/Users/Username/Library/Application Support/audacity',
  ladspaPluginLocation: '/Users/Username/Library/Application Support/audacity',
  audioUnitsPluginLocation: '/Users/Username/Library/Application Support/audacity',

  // Cloud
  cloudMixdownMode: 'never',
  cloudMixdownInterval: '5 saves',
  showSaveDialog: true,
  cloudTempLocation: '/Users/Username/Library/Application Support/audacity/cloud-temp',
  cloudTempRetentionDays: '30',

  // Debug
  trackSelectionMode: 'classic',
  pastingBehavior: 'overlaps',
  pastingPushesBehavior: 'same-track',
  alwaysPasteAsNewClip: false,
  // 'select-and-collapse' won the 2026-09-10 lane-click exploration: a
  // plain lane click inside the selection's rows parks the playhead;
  // outside them it selects the clicked track and collapses the range
  // ("one selection: every gesture works inside it or replaces it").
  // The other options stay available in Developer Tools.
  laneClickBehavior: 'select-and-collapse',
  // The track-height trio is OPT-IN, off by default (2026-10-22, the
  // "Track expand/collapse" design brief: Martin's "I'd definitely not
  // have track height zoom buttons in the top bar… keep them closer to
  // the tracks"); Customise toolbar turns them on. So are BPM and time
  // signature (2026-11-04, the real build's defaults: "playback-bpm" and
  // "playback-time-signature" off). A stored preference keeps whatever it
  // has — this is the default for a fresh profile.
  // Mixer and Get effects hidden too since 2026-11-11 (the first row's buttons moved out)
  toolbarHiddenTools: [...DEFAULT_TOOLBAR_HIDDEN_TOOLS],
  workspaceHiddenTools: {},
  // (projectButtonsMoved is NOT defaulted: profiles merge onto these
  // defaults, so an old profile must read it as absent)
  toolbarLayouts: {},
  customWorkspaces: [],
  activeWorkspace: 'classic',
  workspaceTabsVertical: {},
  projectTabRailPinned: false,
  projectTabRailWidth: 220,
  playbackMeterOnToolbar: true,
  recordingMeterOnToolbar: false,
  verticalMeterSize: 'slim',

  // The Files panel
  fileBrowserAutoPlay: true,
  fileBrowserTrail: [],
  fileBrowserTrailRoot: 0,
  fileBrowserColumnWidths: [],
  fileBrowserFavourites: [],

  // Plot spectrum: Audacity 3's defaults (size 1,024, Hann, log axis, grid lines on)
  plotSpectrumSettings: { algorithm: 'spectrum', size: 1024, windowFn: 'hann', linear: false, grid: true },
  plotSpectrumPresets: [],

  // Spectral Display
  enableSpectralSelection: true,
  spectralScale: 'mel',
  spectralGain: '20 dB',
  spectralRange: '80 dB',
  spectralHighBoost: '20 dB/dec',
  spectralScheme: 'inverse-grayscale',
  spectralAlgorithm: 'frequencies',
  spectralWindowSize: '32768',
  spectralWindowType: 'blackman-harris',
  spectralZeroPadding: '2',
};

interface PreferencesContextValue {
  preferences: PreferencesState;
  updatePreference: <K extends keyof PreferencesState>(
    key: K,
    value: PreferencesState[K]
  ) => void;
  resetPreferences: () => void;
}

const PreferencesContext = createContext<PreferencesContextValue | undefined>(undefined);

export interface GeneralPrefsValue {
  operatingSystem: PreferencesState['operatingSystem'];
  showWelcomeDialog: boolean;
  checkForUpdates: boolean;
  updatePreference: PreferencesContextValue['updatePreference'];
}

const GeneralPrefsContext = createContext<GeneralPrefsValue | undefined>(undefined);

export interface AppearancePrefsValue {
  theme: PreferencesState['theme'];
  clipStyle: PreferencesState['clipStyle'];
  showLaneGhostClips: PreferencesState['showLaneGhostClips'];
  labelTextSizePt: PreferencesState['labelTextSizePt'];
  trackPanelWidth: PreferencesState['trackPanelWidth'];
  leftDockWidth: PreferencesState['leftDockWidth'];
  rightDockWidth: PreferencesState['rightDockWidth'];
  updatePreference: PreferencesContextValue['updatePreference'];
}

const AppearancePrefsContext = createContext<AppearancePrefsValue | undefined>(undefined);

export interface EditingBehaviorPrefsValue {
  trackSelectionMode: PreferencesState['trackSelectionMode'];
  laneClickBehavior: PreferencesState['laneClickBehavior'];
  pastingBehavior: PreferencesState['pastingBehavior'];
  pastingPushesBehavior: PreferencesState['pastingPushesBehavior'];
  alwaysPasteAsNewClip: PreferencesState['alwaysPasteAsNewClip'];
  updatePreference: PreferencesContextValue['updatePreference'];
}

const EditingBehaviorPrefsContext = createContext<EditingBehaviorPrefsValue | undefined>(undefined);

interface PreferencesProviderProps {
  children: ReactNode;
}

const STORAGE_KEY = 'audacity-preferences';

export function PreferencesProvider({ children }: PreferencesProviderProps) {
  const [preferences, setPreferences] = useState<PreferencesState>(() => {
    // Try to load from localStorage
    try {
      const stored = localStorage.getItem(STORAGE_KEY);
      if (stored) {
        return { ...defaultPreferences, ...JSON.parse(stored) };
      }
    } catch (e) {
      console.error('Failed to load preferences from localStorage:', e);
    }
    return defaultPreferences;
  });

  // Persist to localStorage whenever preferences change
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(preferences));
    } catch (e) {
      console.error('Failed to save preferences to localStorage:', e);
    }
  }, [preferences]);

  const updatePreference = useCallback(
    <K extends keyof PreferencesState>(key: K, value: PreferencesState[K]) => {
      setPreferences((prev) => ({
        ...prev,
        [key]: value,
      }));
    },
    []
  );

  const resetPreferences = () => {
    setPreferences(defaultPreferences);
  };

  const generalValue = useMemo<GeneralPrefsValue>(
    () => ({
      operatingSystem: preferences.operatingSystem,
      showWelcomeDialog: preferences.showWelcomeDialog,
      checkForUpdates: preferences.checkForUpdates,
      updatePreference,
    }),
    [preferences.operatingSystem, preferences.showWelcomeDialog, preferences.checkForUpdates, updatePreference]
  );

  const appearanceValue = useMemo<AppearancePrefsValue>(
    () => ({
      theme: preferences.theme,
      clipStyle: preferences.clipStyle,
      showLaneGhostClips: preferences.showLaneGhostClips,
      labelTextSizePt: preferences.labelTextSizePt,
      trackPanelWidth: preferences.trackPanelWidth,
      leftDockWidth: preferences.leftDockWidth,
      rightDockWidth: preferences.rightDockWidth,
      updatePreference,
    }),
    [preferences.theme, preferences.clipStyle, preferences.showLaneGhostClips, preferences.labelTextSizePt, preferences.trackPanelWidth, preferences.leftDockWidth, preferences.rightDockWidth, updatePreference]
  );

  const editingBehaviorValue = useMemo<EditingBehaviorPrefsValue>(
    () => ({
      trackSelectionMode: preferences.trackSelectionMode,
      laneClickBehavior: preferences.laneClickBehavior,
      pastingBehavior: preferences.pastingBehavior,
      pastingPushesBehavior: preferences.pastingPushesBehavior,
      alwaysPasteAsNewClip: preferences.alwaysPasteAsNewClip,
      updatePreference,
    }),
    [preferences.trackSelectionMode, preferences.laneClickBehavior, preferences.pastingBehavior, preferences.pastingPushesBehavior, preferences.alwaysPasteAsNewClip, updatePreference]
  );

  return (
    <PreferencesContext.Provider
      value={{
        preferences,
        updatePreference,
        resetPreferences,
      }}
    >
      <GeneralPrefsContext.Provider value={generalValue}>
        <AppearancePrefsContext.Provider value={appearanceValue}>
          <EditingBehaviorPrefsContext.Provider value={editingBehaviorValue}>
            {children}
          </EditingBehaviorPrefsContext.Provider>
        </AppearancePrefsContext.Provider>
      </GeneralPrefsContext.Provider>
    </PreferencesContext.Provider>
  );
}

export function usePreferences(): PreferencesContextValue {
  const context = useContext(PreferencesContext);

  if (!context) {
    throw new Error('usePreferences must be used within PreferencesProvider');
  }

  return context;
}

export function useGeneralPrefs(): GeneralPrefsValue {
  const context = useContext(GeneralPrefsContext);

  if (!context) {
    throw new Error('useGeneralPrefs must be used within PreferencesProvider');
  }

  return context;
}

export function useAppearancePrefs(): AppearancePrefsValue {
  const context = useContext(AppearancePrefsContext);

  if (!context) {
    throw new Error('useAppearancePrefs must be used within PreferencesProvider');
  }

  return context;
}

export function useEditingBehaviorPrefs(): EditingBehaviorPrefsValue {
  const context = useContext(EditingBehaviorPrefsContext);

  if (!context) {
    throw new Error('useEditingBehaviorPrefs must be used within PreferencesProvider');
  }

  return context;
}
