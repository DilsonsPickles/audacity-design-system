import { handleGroupClips, handleUngroupClips, selectedGroupIds, selectionCanGroup } from './handlers/groupHandlers';
import React from 'react';
import type { MenuItem } from '@audacity-ui/components';
import { createMenuDefinitions } from '../data/menuDefinitions';
import { isCollapsedHeight } from '../utils/trackHeightMemory';
import { DEFAULT_TRACK_HEIGHT } from '../constants/canvas';
import { useTracksDispatch } from '../contexts/useTracks';
import type { Track, TracksState } from '../contexts/TracksContext';
import type { EffectsPanelState } from './useContextMenuState';

export interface UseMenuDefinitionsOptions {
  isCloudProject: boolean;
  dontShowSaveModalAgain: boolean;
  handleImportAudio: () => void;
  handleSaveCloudProject: () => Promise<void>;
  setIsSaveProjectModalOpen: (open: boolean) => void;
  handleSaveToComputer: () => Promise<void>;
  setIsLabelEditorOpen: (open: boolean) => void;
  setIsPreferencesModalOpen: (open: boolean) => void;
  setIsGoToOpen: (open: boolean) => void;
  setIsSetSelectionOpen?: (open: boolean) => void;
  setIsTimerRecordOpen: (open: boolean) => void;
  setIsKeyboardMapOpen: (open: boolean) => void;
  /** Help › Debug panel… (2026-11-11) */
  setIsDebugPanelOpen?: (open: boolean) => void;
  setMixerPanelOpen: React.Dispatch<React.SetStateAction<boolean>>;
  effectsPanel: EffectsPanelState | null;
  setEffectsPanel: React.Dispatch<React.SetStateAction<EffectsPanelState | null>>;
  showRmsInWaveform: boolean;
  setShowRmsInWaveform: React.Dispatch<React.SetStateAction<boolean>>;
  showVerticalRulers: boolean;
  setShowVerticalRulers: React.Dispatch<React.SetStateAction<boolean>>;
  /** View > Show quick fade handles (fade curves stay visible) */
  showQuickFadeHandles: boolean;
  setShowQuickFadeHandles: React.Dispatch<React.SetStateAction<boolean>>;
  state: TracksState;
  rollInTimeEnabled: boolean;
  setRollInTimeEnabled: React.Dispatch<React.SetStateAction<boolean>>;
  setIsPluginManagerOpen: (open: boolean) => void;
  handleGenerateTone: () => Promise<void>;
  /** Opens the dockable Macros management panel */
  setIsMacrosPanelOpen: (open: boolean) => void;
  /** View > Fit tracks to height (AU3 heritage) */
  onFitTracksToHeight: () => void;
  /** View > Expand collapsed tracks (undo a collapse: back to the remembered height) */
  onExpandAllTracks: () => void;
  /** View > Collapse all tracks (minimum height) */
  onCollapseAllTracks: () => void;
  /** View > Reset all track heights (the default, whatever they are) */
  onResetAllTrackHeights: () => void;
  /** View > Collapse / Expand selected tracks (2026-10-08) */
  onCollapseSelectedTracks: () => void;
  onExpandSelectedTracks: () => void;
  onFitSelectedTracksToHeight: () => void;
  onZoomIn: () => void;
  onZoomOut: () => void;
  /** File › New project / Close project (2026-11-12) */
  onNewProject?: () => void;
  /** File › Save project as… (2026-11-16) */
  onSaveProjectAs?: () => void;
  /** File › Export audio… (2026-11-24) */
  onExportAudio?: () => void;
  /** Analyze › Plot spectrum… (2026-11-16) */
  onOpenPlotSpectrum?: () => void;
  /** Analyze › Spectrum analyzer… (2026-12-03) */
  onOpenSpectrumAnalyzer?: () => void;
  onResetWorkspace?: () => void;
  /** View › Save changes to workspace and the reset's label (2026-11-19) */
  onSaveWorkspace?: () => void;
  workspaceModified?: boolean;
  resetWorkspaceLabel?: string;
  onNewWorkspace?: () => void;
  onToggleFiles?: () => void;
  onEditToolbars?: () => void;
  onEditToolbarsAsList?: () => void;
  onCloseProject?: () => void;
  onOpenProject?: () => void;
  projectHasFile?: boolean;
}

/**
 * Assembles the in-app menu definitions (File/Edit/View/Effect/Generate/
 * Record/Tools) via `createMenuDefinitions`. Extracted verbatim from
 * App.tsx — see docs/codebase-map.md for the extraction history.
 */
export function useMenuDefinitions(options: UseMenuDefinitionsOptions): Record<string, MenuItem[]> {
  const {
    isCloudProject,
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
    onFitTracksToHeight,
    onExpandAllTracks,
    onCollapseAllTracks,
    onResetAllTrackHeights,
    onCollapseSelectedTracks,
    onExpandSelectedTracks,
    onFitSelectedTracksToHeight,
    onZoomIn,
    onZoomOut,
    onNewProject,
    onCloseProject,
    onOpenProject,
    projectHasFile,
    onSaveProjectAs,
    onExportAudio,
    onOpenPlotSpectrum,
    onOpenSpectrumAnalyzer,
    onResetWorkspace,
    onSaveWorkspace,
    workspaceModified,
    resetWorkspaceLabel,
    onNewWorkspace,
    onToggleFiles,
    onEditToolbars,
    onEditToolbarsAsList,
  } = options;

  const dispatch = useTracksDispatch();

  const handleToggleEffectsPanel = () => {
    if (effectsPanel?.isOpen) {
      setEffectsPanel(null);
    } else {
      const trackIndex = state.selectedTrackIndices.length > 0
        ? state.selectedTrackIndices[0]
        : 0;
      setEffectsPanel({
        isOpen: true,
        trackIndex,
        left: 0,
        top: 0,
        height: 600,
        width: 240,
      });
    }
  };

  const handleTogglePianoRoll = () => {
    if (state.pianoRollOpen) {
      dispatch({ type: 'SET_PIANO_ROLL_OPEN', payload: { open: false } });
    } else {
      // Find first MIDI track to open piano roll for
      const midiTrackIndex = state.tracks.findIndex((t) => t.type === 'midi');
      if (midiTrackIndex >= 0) {
        const clipIndex = state.tracks[midiTrackIndex].midiClips?.length ? 0 : null;
        dispatch({ type: 'SET_PIANO_ROLL_OPEN', payload: { open: true, trackIndex: midiTrackIndex, clipIndex } });
      } else {
        // Auto-create an empty MIDI track and open piano roll on it.
        // Use max(id)+1 so the id doesn't collide after a middle track was deleted.
        const newTrackIndex = state.tracks.length;
        const nextTrackId = Math.max(...state.tracks.map((t) => t.id), 0) + 1;
        const midiNamePattern = /^MIDI (\d+)$/;
        const usedMidiNumbers = state.tracks
          .map((t) => {
            const m = midiNamePattern.exec(t.name ?? '');
            return m ? parseInt(m[1], 10) : NaN;
          })
          .filter((n: number) => !isNaN(n));
        const nextMidiNumber = usedMidiNumbers.length === 0 ? 1 : Math.max(...usedMidiNumbers) + 1;
        const newTrack: Track = {
          id: nextTrackId,
          name: `MIDI ${nextMidiNumber}`,
          type: 'midi',
          height: 114,
          clips: [],
          midiClips: [],
        };
        dispatch({ type: 'ADD_TRACK', payload: newTrack });
        dispatch({ type: 'SET_PIANO_ROLL_OPEN', payload: { open: true, trackIndex: newTrackIndex, clipIndex: null } });
      }
    }
  };

  const menuDefinitions = createMenuDefinitions({
    isCloudProject,
    dontShowSaveModalAgain,
    onImportAudio: handleImportAudio,
    onSyncToast: handleSaveCloudProject,
    onShowSaveProjectModal: () => setIsSaveProjectModalOpen(true),
    onSaveToComputer: handleSaveToComputer,
    onNewProject,
    onCloseProject,
    onOpenProject,
    projectHasFile,
    onSaveProjectAs,
    onExportAudio,
    onOpenPlotSpectrum,
    onOpenSpectrumAnalyzer,
    onResetWorkspace,
    onSaveWorkspace,
    workspaceModified,
    resetWorkspaceLabel,
    onNewWorkspace,
    onToggleFiles,
    onEditToolbars,
    onEditToolbarsAsList,
    onOpenLabelEditor: () => setIsLabelEditorOpen(true),
    onOpenPreferences: () => setIsPreferencesModalOpen(true),
    onOpenGoTo: () => setIsGoToOpen(true),
    onOpenSetSelection: setIsSetSelectionOpen ? () => setIsSetSelectionOpen(true) : undefined,
    // On the SELECTED clips (2026-10-14); the keys' own handlers
    canGroupClips: selectionCanGroup(state.tracks),
    canUngroupClips: selectedGroupIds(state.tracks).length > 0,
    onGroupClips: () => handleGroupClips({ state, dispatch }),
    onUngroupClips: () => handleUngroupClips({ state, dispatch }),
    onOpenKeyboardMap: () => setIsKeyboardMapOpen(true),
    onOpenDebugPanel: setIsDebugPanelOpen ? () => setIsDebugPanelOpen(true) : undefined,
    onToggleMixer: () => setMixerPanelOpen((prev) => !prev),
    effectsPanelOpen: effectsPanel?.isOpen ?? false,
    showRmsInWaveform,
    showVerticalRulers,
    selectedTrackIndices: state.selectedTrackIndices,
    onToggleEffectsPanel: handleToggleEffectsPanel,
    onToggleRmsInWaveform: () => setShowRmsInWaveform(!showRmsInWaveform),
    onToggleVerticalRulers: () => setShowVerticalRulers(!showVerticalRulers),
    showQuickFadeHandles,
    onToggleQuickFadeHandles: () => setShowQuickFadeHandles(!showQuickFadeHandles),
    onGroupSelectedTracks: () => dispatch({ type: 'GROUP_SELECTED_TRACKS' }),
    showMasterTrack: state.showMasterTrack,
    onToggleMasterTrack: () => dispatch({ type: 'SET_SHOW_MASTER_TRACK', payload: !state.showMasterTrack }),
    pianoRollOpen: state.pianoRollOpen,
    onTogglePianoRoll: handleTogglePianoRoll,
    rollInTimeEnabled,
    onToggleRollInTime: () => setRollInTimeEnabled(!rollInTimeEnabled),
    onOpenTimerRecord: () => setIsTimerRecordOpen(true),
    onOpenPluginManager: () => setIsPluginManagerOpen(true),
    onGenerateTone: handleGenerateTone,
    onOpenMacroManager: () => setIsMacrosPanelOpen(true),
    onFitTracksToHeight,
    onExpandAllTracks,
    onCollapseAllTracks,
    onResetAllTrackHeights,
    onCollapseSelectedTracks,
    onExpandSelectedTracks,
    onFitSelectedTracksToHeight,
    onZoomIn,
    onZoomOut,
    anyTrackCollapsed: state.tracks.some((t) => isCollapsedHeight(t.height || DEFAULT_TRACK_HEIGHT)),
    anyTrackOpen: state.tracks.some((t) => !isCollapsedHeight(t.height || DEFAULT_TRACK_HEIGHT)),
  });

  return menuDefinitions;
}
