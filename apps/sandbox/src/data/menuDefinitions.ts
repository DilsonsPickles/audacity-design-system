import type { MenuItem } from '@audacity-ui/components';

export interface MenuDefinitionDeps {
  // File menu deps
  isCloudProject: boolean;
  dontShowSaveModalAgain: boolean;
  onImportAudio: () => void;
  onSyncToast: () => void;
  onShowSaveProjectModal: () => void;
  onSaveToComputer: () => void;
  /** File › Save project as… ⌘⇧S — a copy, behind the "Copying project"
   *  block that simulates slow media (2026-11-16) */
  onSaveProjectAs?: () => void;
  /** File › Export audio… (2026-11-24): the export modal's door — its only
   *  button was on the hidden Export tab */
  onExportAudio?: () => void;
  /** Analyze › Plot spectrum… (2026-11-16, the Figma flow in 44 - Analyzers) */
  onOpenPlotSpectrum?: () => void;
  /** Analyze › Spectrum analyzer… — the live one (2026-12-03) */
  onOpenSpectrumAnalyzer?: () => void;
  onResetWorkspace?: () => void;
  /** View › Save changes to workspace / the reset's label (2026-11-19) */
  onSaveWorkspace?: () => void;
  workspaceModified?: boolean;
  resetWorkspaceLabel?: string;
  /** View › Edit toolbars… — the toolbar editor, from the menu bar and the
   *  palette (2026-11-18: the cog left the default layout) */
  /** The Files panel (2026-11-30); absent on Home */
  onToggleFiles?: () => void;
  onEditToolbars?: () => void;
  /** View › Edit toolbars as list… — the tree editor, the keyboard's way
   *  (2026-11-18: Edit toolbars… opens the tool bank) */
  onEditToolbarsAsList?: () => void;
  onNewWorkspace?: () => void;
  /** File › New project ⌘N / Close project — the project tabs (2026-11-12) */
  onNewProject?: () => void;
  onCloseProject?: () => void;
  /** File › Open project… ⌘O — the desktop app's native Open dialog */
  onOpenProject?: () => void;
  /** The project in front is saved in a FILE (the desktop app): Save
   *  writes to it, with no "how would you like to save" step */
  projectHasFile?: boolean;

  // Edit menu deps
  onOpenLabelEditor: () => void;
  onOpenGoTo: () => void;
  /** Edit › Set selection… — start, end and length by keyboard (2026-11-19) */
  onOpenSetSelection?: () => void;
  /** Edit › Group clips / Ungroup clips (2026-10-14): the clip menu lost
   *  its Group / Ungroup rows to the Figma frame, so the pair moved here,
   *  where the real build's app menu keeps them (appmenumodel.cpp, Clip);
   *  they act on the SELECTED clips */
  canGroupClips: boolean;
  canUngroupClips: boolean;
  onGroupClips: () => void;
  onUngroupClips: () => void;
  onOpenKeyboardMap: () => void;
  /** Help › Debug panel… — the Debug tab's job since 2026-11-11 */
  onOpenDebugPanel?: () => void;
  /** View › Mixer (M): the mixer panel on / off */
  onToggleMixer: () => void;
  onOpenPreferences: () => void;

  // View menu deps
  effectsPanelOpen: boolean;
  showRmsInWaveform: boolean;
  showVerticalRulers: boolean;
  showQuickFadeHandles: boolean;
  pianoRollOpen: boolean;
  selectedTrackIndices: number[];
  onToggleEffectsPanel: () => void;
  onToggleRmsInWaveform: () => void;
  onToggleVerticalRulers: () => void;
  onToggleQuickFadeHandles: () => void;
  /** Tracks > Group selected tracks (folders v1) */
  onGroupSelectedTracks: () => void;
  /** The master row (2026-12-15): shown or not, checked while shown */
  showMasterTrack?: boolean;
  onToggleMasterTrack?: () => void;
  onTogglePianoRoll: () => void;
  onFitTracksToHeight: () => void;
  onExpandAllTracks: () => void;
  onCollapseAllTracks: () => void;
  onResetAllTrackHeights: () => void;
  /** Whether any track is collapsed / open — dims the Expand / Collapse
   *  commands with nothing to do (2026-10-29) */
  anyTrackCollapsed: boolean;
  anyTrackOpen: boolean;
  onCollapseSelectedTracks: () => void;
  onExpandSelectedTracks: () => void;
  onFitSelectedTracksToHeight: () => void;
  onZoomIn: () => void;
  onZoomOut: () => void;

  // Effect menu deps
  onOpenPluginManager: () => void;

  // Generate menu deps
  onGenerateTone: () => void;

  // Record menu deps
  rollInTimeEnabled: boolean;
  onToggleRollInTime: () => void;
  /** Record › Timer record… (2026-10-19): the scheduled-recording dialog */
  onOpenTimerRecord: () => void;

  // Tools menu deps
  onOpenMacroManager: () => void;
}

export function createMenuDefinitions(deps: MenuDefinitionDeps): Record<string, MenuItem[]> {
  const fileMenuItems: MenuItem[] = [
    // THE PROJECT TABS (2026-11-12): a new project opens in a new tab;
    // Close project closes the tab in front (⌘W is Close track, so none)
    ...(deps.onNewProject ? [{ label: 'New project', shortcut: 'Ctrl+N', onClick: deps.onNewProject }] : []),
    ...(deps.onOpenProject ? [{ label: 'Open project...', shortcut: 'Ctrl+O', onClick: deps.onOpenProject }] : []),
    ...(deps.onCloseProject ? [{ label: 'Close project', onClick: deps.onCloseProject }] : []),
    {
      label: 'Import',
      // Cmd+I now splits the focused clip at the playhead — Import is
      // reachable via this menu item until we pick a new binding.
      onClick: deps.onImportAudio,
    },
    {
      label: 'Save Project',
      shortcut: 'Ctrl+S',
      onClick: () => {
        if (deps.isCloudProject) {
          deps.onSyncToast();
        } else {
          if (!deps.dontShowSaveModalAgain && !deps.projectHasFile) {
            deps.onShowSaveProjectModal();
          } else {
            deps.onSaveToComputer();
          }
        }
      }
    },
    ...(deps.onSaveProjectAs ? [{ label: 'Save project as...', shortcut: 'Ctrl+Shift+S', onClick: deps.onSaveProjectAs }] : []),
    ...(deps.onExportAudio ? [{ label: 'Export audio...', onClick: deps.onExportAudio }] : []),
  ];

  const editMenuItems: MenuItem[] = [
    {
      label: 'Edit Labels...',
      shortcut: 'Ctrl+B',
      onClick: deps.onOpenLabelEditor,
    },
    {
      label: 'Go to...',
      onClick: deps.onOpenGoTo,
    },
    ...(deps.onOpenSetSelection ? [{ label: 'Set selection...', onClick: deps.onOpenSetSelection }] : []),
    {
      label: 'Group clips',
      shortcut: 'Ctrl+G',
      disabled: !deps.canGroupClips,
      onClick: deps.onGroupClips,
    },
    {
      label: 'Ungroup clips',
      shortcut: 'Ctrl+Shift+G',
      disabled: !deps.canUngroupClips,
      onClick: deps.onUngroupClips,
    },
    {
      label: 'Preferences',
      shortcut: 'Ctrl+,',
      onClick: deps.onOpenPreferences,
    },
  ];

  const viewMenuItems: MenuItem[] = [
    {
      label: 'Show effects',
      checked: deps.effectsPanelOpen,
      onClick: deps.onToggleEffectsPanel,
    },
    {
      label: 'Show RMS in waveform',
      checked: deps.showRmsInWaveform,
      onClick: deps.onToggleRmsInWaveform,
    },
    {
      label: 'Show vertical rulers',
      checked: deps.showVerticalRulers,
      onClick: deps.onToggleVerticalRulers,
    },
    {
      label: 'Show quick fade handles',
      checked: deps.showQuickFadeHandles,
      onClick: deps.onToggleQuickFadeHandles,
    },
    {
      label: 'Show piano roll',
      checked: deps.pianoRollOpen,
      onClick: deps.onTogglePianoRoll,
    },
    {
      // AU3 heritage: View > Track Size > Fit to Height / Expand All /
      // Collapse All. Our Menu has no submenus, so they live flat in View.
      label: 'Fit tracks to height',
      // The single keys (2026-12-01); Audacity 3's chords still work
      shortcut: 'Shift+H',
      onClick: deps.onFitTracksToHeight,
    },
    {
      // Audacity 3's name for it: Expand only undoes a collapse
      // (2026-10-29), so it says so, and dims with nothing collapsed
      label: 'Expand collapsed tracks',
      // ⇧G does whichever of the two it would (toggleTracks' rule)
      shortcut: deps.anyTrackOpen ? 'Ctrl+Shift+X' : 'Shift+G',
      onClick: deps.onExpandAllTracks,
      disabled: !deps.anyTrackCollapsed,
    },
    {
      label: 'Collapse all tracks',
      shortcut: deps.anyTrackOpen ? 'Shift+G' : 'Ctrl+Shift+C',
      onClick: deps.onCollapseAllTracks,
      disabled: !deps.anyTrackOpen,
    },
    {
      // Back to the default height, whatever each track is (2026-10-29 —
      // Expand never shrinks, so this is the way back to normal)
      label: 'Reset all track heights',
      shortcut: 'Shift+N',
      onClick: deps.onResetAllTrackHeights,
    },
    {
      // The one-track forms (2026-10-08, "collapse just the selected
      // track"): the selected tracks, or the track you are on
      label: 'Expand selected tracks',
      shortcut: 'G',
      onClick: deps.onExpandSelectedTracks,
      disabled: !deps.anyTrackCollapsed,
    },
    {
      label: 'Collapse selected tracks',
      shortcut: 'G',
      onClick: deps.onCollapseSelectedTracks,
      disabled: !deps.anyTrackOpen,
    },
    {
      label: 'Fit selected tracks to height',
      shortcut: 'H',
      onClick: deps.onFitSelectedTracksToHeight,
    },
    // Horizontal zoom (2026-10-12): the real app's Ctrl+= / Ctrl+-
    {
      label: 'Zoom in',
      shortcut: 'Ctrl+=',
      onClick: deps.onZoomIn,
    },
    {
      label: 'Zoom out',
      shortcut: 'Ctrl+-',
      onClick: deps.onZoomOut,
    },
    {
      label: 'Mixer',
      shortcut: 'M',
      onClick: deps.onToggleMixer,
    },
    ...(deps.onToggleFiles ? [{ label: 'Files', onClick: deps.onToggleFiles }] : []),
    {
      label: 'Keyboard map',
      onClick: deps.onOpenKeyboardMap,
    },
    ...(deps.onEditToolbars ? [{ label: 'Edit toolbars...', onClick: deps.onEditToolbars }] : []),
    ...(deps.onEditToolbarsAsList ? [{ label: 'Edit toolbars as list...', onClick: deps.onEditToolbarsAsList }] : []),
    ...(deps.onNewWorkspace ? [{ label: 'New workspace...', onClick: deps.onNewWorkspace }] : []),
    ...(deps.onSaveWorkspace ? [{ label: 'Save changes to workspace', onClick: deps.onSaveWorkspace, disabled: !deps.workspaceModified }] : []),
    ...(deps.onResetWorkspace ? [{ label: deps.resetWorkspaceLabel ?? 'Reset workspace to default', onClick: deps.onResetWorkspace }] : []),
  ];

  const effectMenuItems: MenuItem[] = [
    {
      label: 'Manage Plugins...',
      onClick: deps.onOpenPluginManager,
    },
  ];

  const generateMenuItems: MenuItem[] = [
    {
      label: 'Tone...',
      onClick: deps.onGenerateTone,
    },
  ];

  const recordMenuItems: MenuItem[] = [
    {
      label: 'Enable lead in time',
      checked: deps.rollInTimeEnabled,
      onClick: deps.onToggleRollInTime,
    },
    { label: '', divider: true },
    {
      label: 'Timer record...',
      onClick: deps.onOpenTimerRecord,
    },
  ];

  const tracksMenuItems: MenuItem[] = [
    {
      // No chord: ⌘G groups CLIPS (2026-12-01), as in the real build
      label: 'Group selected tracks',
      onClick: deps.onGroupSelectedTracks,
    },
    {
      label: 'Show master track',
      checked: !!deps.showMasterTrack,
      onClick: deps.onToggleMasterTrack,
    },
  ];

  const toolsMenuItems: MenuItem[] = [
    {
      label: 'Manage macros...',
      onClick: deps.onOpenMacroManager,
    },
  ];

  return {
    File: fileMenuItems,
    Edit: editMenuItems,
    View: viewMenuItems,
    Record: recordMenuItems,
    Tracks: tracksMenuItems,
    Effect: effectMenuItems,
    Generate: generateMenuItems,
    ...(deps.onOpenPlotSpectrum || deps.onOpenSpectrumAnalyzer ? {
      Analyze: [
        ...(deps.onOpenPlotSpectrum ? [{ label: 'Plot spectrum...', onClick: deps.onOpenPlotSpectrum }] : []),
        ...(deps.onOpenSpectrumAnalyzer ? [{ label: 'Spectrum analyzer...', onClick: deps.onOpenSpectrumAnalyzer }] : []),
      ],
    } : {}),
    Tools: toolsMenuItems,
    // DEBUG IS A HELP ITEM (2026-11-11, "can we hide 'Export' tab and put
    // debug somewhere else?"): the Debug tab went with the Figma-style
    // tabs; the panel opens from here, and so from the command palette
    ...(deps.onOpenDebugPanel ? { Help: [{ label: 'Debug panel...', onClick: deps.onOpenDebugPanel }] } : {}),
  };
}
