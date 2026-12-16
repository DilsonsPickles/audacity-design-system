import React from 'react';
import { WelcomeDialog, EffectDialog, EffectHeader, EffectDialogContextMenu, AmplifyEffect, ReverbEffect, Dialog, DialogFooter, SignInActionBar, LabeledInput, Button, LabeledCheckbox, ContextMenuItem, SaveProjectModal, PreferencesModal, PluginBrowserDialog, MacroBuilderDialog, ExportModal, ExportSettings, LabelEditor, PluginManagerDialog, Plugin, VSTEffectOptionsDialog, AlertDialog, toast, useTheme, type PreferencesState, type StoredProject, type ReverbParam } from '@audacity-ui/components';
import { EFFECT_REGISTRY } from '@audacity-ui/core';
import { isSpectrumAnalyzerEffect } from './SpectrumAnalyzerWindow';
import type { AccessibilityProfile } from '@audacity-ui/core';
import { useTracks } from '../contexts/useTracks';
import type { Label } from '../contexts/TracksContext';
import type { AudioEngineContextValue } from '../contexts/AudioEngineContext';
import type { CloudAudioFile } from '../utils/cloudProjects';
import { DebugPanel } from './DebugPanel';
import { MissingPluginsModal } from './MissingPluginsModal';
import { generateWaveform } from '../utils/waveformGenerator';
import { availableCommands } from '../data/commands';
import { getCommandParameters, getDefaultParameters } from '../data/commandParameters';
import { useDialogs } from '../contexts/DialogContext';
import { useMacros } from '../contexts/MacrosContext';
import { useMacroRunner } from '../hooks/useMacroRunner';
import { useRunMacroOnFiles } from '../hooks/useRunMacroOnFiles';
import { exportMacroFile } from '../utils/macroFile';
import { findMacroRowButton } from '../utils/focusRouting';
import { MuseIdAccountsPage } from './museid/MuseIdAccountsPage';
import { useContextMenus } from '../contexts/ContextMenuContext';
import { useAdieu, SignInCancelledError } from '../contexts/AdieuContext';
import { useMuseId } from '../contexts/useMuseId';
import {
  saveProject as adieuSaveProject,
  ADIEU_BASE,
} from '../lib/adieu-client';
import { saveProject as saveProjectLocal, getProjects as getProjectsLocal } from '../utils/projectDatabase';
import { encodeBufferMap } from '../lib/binary';
import { usePlayback } from '../contexts/PlaybackContext';
import { useLoopRegionContext } from '../contexts/LoopRegionContext';
import { masterTrackOf } from '../utils/masterTrack';
import { automatedValue, effectParam, MASTER_LANES, type LaneOwner } from '../utils/automationLanes';

const openAdieu = (path: string) => {
  window.open(`${ADIEU_BASE}${path}`, '_blank', 'noopener,noreferrer');
};

export interface AppDialogsProps {
  // Welcome dialog
  welcomeDialog: { isOpen: boolean; onClose: () => void };

  // Audio engine
  audioEngine: AudioEngineContextValue;

  // Cloud state
  isCloudProject: boolean;
  setIsCloudProject: React.Dispatch<React.SetStateAction<boolean>>;
  isCloudUploading: boolean;
  setIsCloudUploading: React.Dispatch<React.SetStateAction<boolean>>;
  cloudProjectName: string;
  setCloudProjectName: React.Dispatch<React.SetStateAction<string>>;
  currentProjectId: string | null;
  dontShowSyncAgain: boolean;
  setDontShowSyncAgain: React.Dispatch<React.SetStateAction<boolean>>;
  dontShowSaveModalAgain: boolean;
  setDontShowSaveModalAgain: React.Dispatch<React.SetStateAction<boolean>>;
  indexedDBProjects: StoredProject[];
  setIndexedDBProjects: React.Dispatch<React.SetStateAction<StoredProject[]>>;

  // Project state
  projectName: string;
  setProjectName: React.Dispatch<React.SetStateAction<string>>;

  // Cloud audio files
  cloudAudioFiles: CloudAudioFile[];
  setCloudAudioFiles: React.Dispatch<React.SetStateAction<CloudAudioFile[]>>;

  // Vendor UI
  showVendorUI: boolean;
  setShowVendorUI: React.Dispatch<React.SetStateAction<boolean>>;

  // Audio setup
  audioSetupMenuAnchor: { x: number; y: number } | null;
  setAudioSetupMenuAnchor: React.Dispatch<React.SetStateAction<{ x: number; y: number } | null>>;
  selectedRecordingDevice: string;
  selectedPlaybackDevice: string;
  selectedRecordingDeviceId: string | null;
  selectedPlaybackDeviceId: string | null;
  selectRecordingDevice: (device: MediaDeviceInfo) => void;
  selectPlaybackDevice: (device: MediaDeviceInfo) => Promise<void>;
  rescanAudioDevices: () => Promise<void>;
  availableAudioInputs: MediaDeviceInfo[];
  availableAudioOutputs: MediaDeviceInfo[];

  // Plugins
  plugins: Plugin[];
  setPlugins: React.Dispatch<React.SetStateAction<Plugin[]>>;

  // Export
  initialExportType: string;
  alertDialogTitle: string;
  setAlertDialogTitle: React.Dispatch<React.SetStateAction<string>>;
  alertDialogMessage: string;
  setAlertDialogMessage: React.Dispatch<React.SetStateAction<string>>;

  // Preferences
  zoomToggleLevel1: string;
  setZoomToggleLevel1: React.Dispatch<React.SetStateAction<string>>;
  zoomToggleLevel2: string;
  setZoomToggleLevel2: React.Dispatch<React.SetStateAction<string>>;

  // Scroll container ref (for save-to-cloud thumbnail)
  scrollContainerRef: React.RefObject<HTMLDivElement | null>;

  // Save to computer handler
  handleSaveToComputer: () => Promise<void>;

  // OS preference
  os: 'windows' | 'macos';
  updatePreference: <K extends keyof PreferencesState>(key: K, value: PreferencesState[K]) => void;
  // Track selection model (debug-only for now)
  trackSelectionMode: 'classic' | 'follows-focus';
  // Lane click behavior exploration (debug-only)
  laneClickBehavior: 'playhead-only' | 'select-track' | 'select-and-collapse';

  // Debug panel
  debugTrackCount: number;
  setDebugTrackCount: React.Dispatch<React.SetStateAction<number>>;
  showFocusDebug: boolean;
  setShowFocusDebug: React.Dispatch<React.SetStateAction<boolean>>;
  showHitAreas: boolean;
  setShowHitAreas: React.Dispatch<React.SetStateAction<boolean>>;
  showInspector: boolean;
  setShowInspector: React.Dispatch<React.SetStateAction<boolean>>;
  activeProfile: AccessibilityProfile;
  profiles: AccessibilityProfile[];
  setProfile: (id: string) => void;
  useSplitRecordButton: boolean;
  setUseSplitRecordButton: React.Dispatch<React.SetStateAction<boolean>>;
  useVarispeedSlider: boolean;
  setUseVarispeedSlider: React.Dispatch<React.SetStateAction<boolean>>;
  /** Debug › Toolbars: groups as islands (2026-11-18) */
  toolbarGroupStyle: 'lines' | 'islands' | 'filled' | 'stroked' | 'open';
  onToolbarGroupStyleChange: (value: 'lines' | 'islands' | 'filled' | 'stroked' | 'open') => void;
  editorIsland: boolean;
  joinBrokenGroups: boolean;
  onJoinBrokenGroupsChange: (value: boolean) => void;
  toolbarIslandGap: 4 | 6 | 8;
  onToolbarIslandGapChange: (value: 4 | 6 | 8) => void;
  figmaButtons: boolean;
  onFigmaButtonsChange: (value: boolean) => void;
  selectionMeasureStyle: 'line' | 'dimension';
  onSelectionMeasureStyleChange: (value: 'line' | 'dimension') => void;
  onEditorIslandChange: (value: boolean) => void;
  /** Debug › Slow media: how long Save project as… blocks (s; 0 = none) */
  slowMediaSeconds: number;
  setSlowMediaSeconds: (seconds: number) => void;
  showMixer: boolean;
  setShowMixer: React.Dispatch<React.SetStateAction<boolean>>;
  // Active menu item (for debug panel close)
  setActiveMenuItem: React.Dispatch<React.SetStateAction<'home' | 'project' | 'export' | 'debug'>>;

}

export function AppDialogs(props: AppDialogsProps) {
  const { theme } = useTheme();
  const { state, dispatch } = useTracks();
  const { tracks, masterEffects } = state;
  const { audioManagerRef } = usePlayback();
  const { loopRegionEnabled, loopRegionStart, loopRegionEnd } = useLoopRegionContext();
  const dialogs = useDialogs();
  const macrosCtx = useMacros();
  const { runOnProject: runMacroOnProject } = useMacroRunner();
  const { openRunOnFiles: runMacroOnFiles, runOnFilesDialog: macroRunOnFilesDialog } = useRunMacroOnFiles();
  const { effectDialog, setEffectDialog, effectContextMenu, setEffectContextMenu } = useContextMenus();
  const {
    signedIn: adieuSignedIn,
    user: adieuUser,
    signIn: adieuSignIn,
    signOut: adieuSignOut,
    refreshProjects: adieuRefreshProjects,
  } = useAdieu();
  const { legacyAuthDialogsEnabled, setLegacyAuthDialogsEnabled } = useMuseId();

  // B1 — "Save as a new project" checkbox state for the Save-to-Cloud dialog.
  // Reset whenever the dialog closes so it doesn't leak across opens.
  const [saveAsNew, setSaveAsNew] = React.useState(false);
  React.useEffect(() => {
    if (!dialogs.isSaveToCloudDialogOpen) setSaveAsNew(false);
  }, [dialogs.isSaveToCloudDialogOpen]);
  const {
    welcomeDialog, audioEngine,
    isCloudProject, setIsCloudProject, isCloudUploading, setIsCloudUploading,
    cloudProjectName, setCloudProjectName, currentProjectId,
    dontShowSyncAgain, setDontShowSyncAgain,
    dontShowSaveModalAgain, setDontShowSaveModalAgain,
    indexedDBProjects, setIndexedDBProjects,
    projectName, setProjectName,
    cloudAudioFiles: _cloudAudioFiles, setCloudAudioFiles,
    showVendorUI, setShowVendorUI,
    audioSetupMenuAnchor, setAudioSetupMenuAnchor,
    selectedRecordingDevice, selectedPlaybackDevice,
    selectedRecordingDeviceId, selectedPlaybackDeviceId,
    selectRecordingDevice, selectPlaybackDevice, rescanAudioDevices,
    availableAudioInputs, availableAudioOutputs,
    plugins, setPlugins,
    initialExportType,
    alertDialogTitle, setAlertDialogTitle, alertDialogMessage, setAlertDialogMessage,
    zoomToggleLevel1, setZoomToggleLevel1, zoomToggleLevel2, setZoomToggleLevel2,
    scrollContainerRef, handleSaveToComputer,
    os, updatePreference, trackSelectionMode, laneClickBehavior,
    debugTrackCount, setDebugTrackCount,
    showFocusDebug, setShowFocusDebug,
    showHitAreas, setShowHitAreas,
    showInspector, setShowInspector,
    activeProfile, profiles, setProfile,
    useSplitRecordButton, setUseSplitRecordButton,
    useVarispeedSlider, setUseVarispeedSlider,
    toolbarGroupStyle, onToolbarGroupStyleChange, editorIsland, onEditorIslandChange, joinBrokenGroups, onJoinBrokenGroupsChange, toolbarIslandGap, onToolbarIslandGapChange, figmaButtons, onFigmaButtonsChange, selectionMeasureStyle, onSelectionMeasureStyleChange,
    slowMediaSeconds, setSlowMediaSeconds,
    showMixer, setShowMixer,
    setActiveMenuItem,
  } = props;

  // THE AUDIO SETUP MENU CLOSES ON A PRESS ANYWHERE ELSE, AND ON ESCAPE
  // (2026-11-11): it closed only when the pointer LEFT it, so one never
  // entered stayed open beside the next menu opened
  const audioSetupMenuRef = React.useRef<HTMLDivElement | null>(null);
  React.useEffect(() => {
    if (!audioSetupMenuAnchor) return;
    const onPress = (e: MouseEvent) => {
      const target = e.target as Node;
      if (audioSetupMenuRef.current?.contains(target)) return;
      // (its own button re-opens it; leave that press to the button)
      if ((target as HTMLElement).closest?.('[aria-label="Audio setup"]')) return;
      setAudioSetupMenuAnchor(null);
    };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setAudioSetupMenuAnchor(null); };
    const timer = window.setTimeout(() => document.addEventListener('mousedown', onPress, true), 0);
    document.addEventListener('keydown', onKey);
    return () => { window.clearTimeout(timer); document.removeEventListener('mousedown', onPress, true); document.removeEventListener('keydown', onKey); };
  }, [audioSetupMenuAnchor, setAudioSetupMenuAnchor]);

  return (
    <>
      {/* Welcome Dialog */}
      <WelcomeDialog
        isOpen={welcomeDialog.isOpen}
        onClose={welcomeDialog.onClose}
      />

      {/* Effect Dialog */}
      {effectDialog && !isSpectrumAnalyzerEffect({ id: effectDialog.effectId, name: effectDialog.effectName }) && (() => {
        const effect = effectDialog.trackIndex !== undefined
          ? tracks[effectDialog.trackIndex]?.effects?.[effectDialog.effectIndex]
          : masterEffects[effectDialog.effectIndex];

        return (
          <EffectDialog
            effectName={effectDialog.effectName}
            isOpen={effectDialog.isOpen}
            onClose={() => {
              const trigger = effectDialog.triggerElement;
              setEffectDialog(null);
              if (trigger) {
                setTimeout(() => trigger.focus(), 0);
              }
            }}
            headerSlot={
              <EffectHeader
                automationEnabled={effect?.enabled ?? true}
                onToggleAutomation={(enabled) => {
                  if (effectDialog.trackIndex !== undefined) {
                    dispatch({
                      type: 'UPDATE_TRACK_EFFECT',
                      payload: {
                        trackIndex: effectDialog.trackIndex,
                        effectIndex: effectDialog.effectIndex,
                        updates: { enabled }
                      }
                    });
                  } else {
                    dispatch({
                      type: 'UPDATE_MASTER_EFFECT',
                      payload: {
                        effectIndex: effectDialog.effectIndex,
                        updates: { enabled }
                      }
                    });
                  }
                }}
                presetName="Default preset"
                onSavePreset={() => {}}
                onUndo={() => {}}
                onDeletePreset={() => {}}
                onMoreOptions={(e) => {
                  const rect = e.currentTarget.getBoundingClientRect();
                  setEffectContextMenu({
                    isOpen: true,
                    x: rect.right,
                    y: rect.bottom,
                  });
                }}
              />
            }
            onOk={() => {
            }}
            onPreview={() => {
            }}
            hideFooter={effectDialog.effectName === 'Reverb'}
          >
            {effectDialog.effectName === 'Reverb' && (() => {
              const effectId = effectDialog.trackIndex !== undefined
                ? `track-${effectDialog.trackIndex}-effect-${effectDialog.effectIndex}`
                : `master-effect-${effectDialog.effectIndex}`;

              // ITS KNOBS FOLLOW THEIR AUTOMATION (2026-12-15, "I was
              // expecting the pan knob … to move"): a parameter with a
              // curve shows the curve's value at the playhead, in the
              // knob's own units (the lanes keep pre-delay in ms and
              // Wet/Dry as a percentage)
              // THE MASTER'S EFFECTS TOO (2026-12-16): its lanes are the
              // master's own, under the master row
              const isMaster = effectDialog.trackIndex === undefined;
              const track = isMaster
                ? { automation: state.masterAutomation, automationLanes: state.masterLanes, automationLanesCollapsed: state.masterLanesCollapsed }
                : tracks[effectDialog.trackIndex as number];
              const at = (paramId: string, scale: number): number | undefined => {
                if (!track || typeof effect?.instanceId !== 'number') return undefined;
                const value = automatedValue(track, effectParam(effect.instanceId, paramId), state.playheadPosition);
                return value === undefined ? undefined : value * scale;
              };
              const automated = { decay: at('decay', 1), preDelay: at('preDelay', 1 / 1000), wet: at('wet', 1 / 100) };

              // RIGHT-CLICK A KNOB › AUTOMATE (2026-12-15, "we need to be
              // able to open an effect, right click a parameter and
              // automate that"): the parameter gets a lane under its
              // track — the lane it already has is SHOWN (unhidden)
              // rather than a second one made. A master effect's lane
              // goes under the master row, which is shown for it.
              const trackIndex: LaneOwner | undefined = isMaster ? MASTER_LANES : effectDialog.trackIndex;
              const instanceId = effect?.instanceId;
              const laneOf = (paramId: string) => (typeof instanceId === 'number'
                ? track?.automationLanes?.find((l) => l.param === effectParam(instanceId, paramId))
                : undefined);
              const canAutomate = track !== undefined && trackIndex !== undefined && typeof instanceId === 'number';
              const automate = (paramId: ReverbParam) => {
                if (!canAutomate) return;
                if (isMaster && !state.showMasterTrack) dispatch({ type: 'SET_SHOW_MASTER_TRACK', payload: true });
                const lane = laneOf(paramId);
                if (!lane) dispatch({ type: 'ADD_AUTOMATION_LANE', payload: { trackIndex, param: effectParam(instanceId, paramId) } });
                // Hidden on its own, or with the track's lanes folded away: shown
                else if (lane.hidden || track.automationLanesCollapsed) dispatch({ type: 'SET_AUTOMATION_LANE_HIDDEN', payload: { trackIndex, laneId: lane.id, hidden: false } });
              };

              return (
                <ReverbEffect
                  automated={automated}
                  onAutomate={canAutomate ? automate : undefined}
                  hasLane={{ decay: !!laneOf('decay'), preDelay: !!laneOf('preDelay'), wet: !!laneOf('wet') }}
                  onChange={(params) => {
                    audioEngine.updateReverbParams(effectId, params);
                  }}
                />
              );
            })()}
            {effectDialog.effectName === 'Compressor' && <AmplifyEffect />}
            {effectDialog.effectName === 'Limiter' && <AmplifyEffect />}
          </EffectDialog>
        );
      })()}

      {/* Effect Dialog Context Menu */}
      {effectDialog && !isSpectrumAnalyzerEffect({ id: effectDialog.effectId, name: effectDialog.effectName }) && (() => {
        const allEffects = Object.values(EFFECT_REGISTRY).flat();
        const effectDef = allEffects.find(e => e.name === effectDialog.effectName);
        const isThirdParty = effectDef?.provider !== 'Audacity';


        return (
          <EffectDialogContextMenu
            isOpen={effectContextMenu.isOpen}
            x={effectContextMenu.x}
            y={effectContextMenu.y}
            onClose={() => setEffectContextMenu({ ...effectContextMenu, isOpen: false })}
            onSavePreset={() => {
            }}
            onDeletePreset={() => {
            }}
            canDelete={false}
            factoryPresets={['Default', 'Heavy', 'Light', 'Room', 'Hall', 'Cathedral']}
            onSelectFactoryPreset={() => {
            }}
            onImport={() => {
            }}
            onExport={() => {
            }}
            onShowVendorUI={() => {
              setShowVendorUI(!showVendorUI);
            }}
            showVendorUI={showVendorUI}
            onOptions={() => {
              dialogs.setIsVSTOptionsDialogOpen(true);
            }}
            isThirdParty={isThirdParty}
            aboutInfo={effectDef ? {
              type: effectDef.type ?? 'Built-in',
              name: effectDef.name,
              version: effectDef.version ?? '3.7.5',
              vendor: effectDef.provider,
              description: effectDef.description ?? '',
            } : undefined}
          />
        );
      })()}

      {/* Share Audio Dialog */}
      <Dialog
        isOpen={dialogs.isShareDialogOpen}
        title="Share audio to Cloud"
        os={os}
        onClose={() => dialogs.setIsShareDialogOpen(false)}
        width={400}
        minHeight={0}
        headerContent={
          // Cloud sign-in state belongs to adieu. Show its actual user/state
          // rather than the legacy hardcoded local flag.
          <SignInActionBar
            signedIn={adieuSignedIn}
            userName={adieuSignedIn ? (adieuUser.name || adieuUser.email) : 'Not signed in'}
            onSignOut={() => { void adieuSignOut(); }}
          />
        }
        footer={
          <DialogFooter
            primaryText="Done"
            secondaryText="Cancel"
            onPrimaryClick={() => {
              if (!projectName.trim()) {
                toast.error('Title needed', 'Give the track a title before sharing it');
                return;
              }
              if (!adieuSignedIn) {
                void adieuSignIn();
                return;
              }
              {
                const title = projectName.trim();
                dialogs.setIsShareDialogOpen(false);
                dialogs.setIsSyncingDialogOpen(true);

                const mixdownToastId = toast.progress('Mixing down audio…');

                (async () => {
                  try {
                    const { blob, duration, waveformData } = await audioManagerRef.current.mixdown(tracks, state.masterEnvelope);

                    toast.updateProgress(mixdownToastId, 50, 'Uploading to audio.com…');

                    await new Promise(resolve => setTimeout(resolve, 1500));

                    toast.updateProgress(mixdownToastId, 100, 'Done');

                    const mins = Math.floor(duration / 60);
                    const secs = Math.floor(duration % 60);
                    const durationStr = `${mins}:${secs.toString().padStart(2, '0')}`;

                    const sizeKB = blob.size / 1024;
                    const sizeStr = sizeKB > 1024
                      ? `${(sizeKB / 1024).toFixed(1)} MB`
                      : `${Math.round(sizeKB)} KB`;

                    const blobUrl = URL.createObjectURL(blob);

                    setCloudAudioFiles(prev => [{
                      id: `audio-${Date.now()}`,
                      title,
                      dateText: 'TODAY',
                      duration: durationStr,
                      size: sizeStr,
                      blobUrl,
                      waveformData,
                    }, ...prev]);

                    setTimeout(() => {
                      toast.dismiss(mixdownToastId);
                      toast.success(
                        'Audio shared',
                        'The mixdown is in Cloud audio files on audio.com',
                        [{ label: 'View on audio.com', onClick: () => openAdieu('/projects') }],
                        0
                      );
                    }, 200);
                  } catch (err) {
                    toast.dismiss(mixdownToastId);
                    toast.error('Share failed', err instanceof Error ? err.message : 'Try again');
                  }
                })();
              }
            }}
            onSecondaryClick={() => {
              dialogs.setIsShareDialogOpen(false);
              setProjectName('');
            }}
            primaryDisabled={!projectName.trim()}
          />
        }
      >
        <LabeledInput
          label="Track title"
          value={projectName}
          onChange={setProjectName}
          placeholder="Enter track title"
          width="100%"
        />
      </Dialog>

      {/* Save Project to Cloud Dialog */}
      <Dialog
        isOpen={dialogs.isSaveToCloudDialogOpen}
        title="Save project to Cloud"
        os={os}
        onClose={() => dialogs.setIsSaveToCloudDialogOpen(false)}
        width={400}
        minHeight={0}
        headerContent={
          // Cloud sign-in state belongs to adieu. Show its actual user/state
          // rather than the legacy hardcoded local flag.
          <SignInActionBar
            signedIn={adieuSignedIn}
            userName={adieuSignedIn ? (adieuUser.name || adieuUser.email) : 'Not signed in'}
            onSignOut={() => { void adieuSignOut(); }}
          />
        }
        footer={
          <DialogFooter
            primaryText="Done"
            secondaryText="Cancel"
            onPrimaryClick={async () => {
              const title = cloudProjectName.trim();
              if (!title) {
                toast.error('Name needed', 'Give the project a name before saving it');
                return;
              }

              // S1 — Sign-in is a Promise. If not signed in, pause the
              // save flow, await the AuthDialog, then keep going. User
              // cancels (Esc / X / backdrop) → SignInCancelledError → bail.
              if (!adieuSignedIn) {
                try {
                  await adieuSignIn();
                } catch (err) {
                  if (err instanceof SignInCancelledError) return;
                  toast.error('Sign-in failed', err instanceof Error ? err.message : 'Try again');
                  return;
                }
              }

              // F2 — Reuse the current project id (so re-saves overwrite the
              // same cloud row); mint a fresh one if there's no current id,
              // OR if the user opted into Save As (B1 — preserves the
              // original cloud project, creates a new one with this title).
              const projectId =
                saveAsNew || !currentProjectId ? crypto.randomUUID() : currentProjectId;

              dialogs.setIsSaveToCloudDialogOpen(false);
              dialogs.setIsSyncingDialogOpen(true);
              setIsCloudUploading(true);

              const uploadToastId = toast.progress('Uploading to audio.com…');

              try {
                // 1. Capture thumbnail (best-effort).
                toast.updateProgress(uploadToastId, 10, 'Capturing preview…');
                let thumbnailDataUrl: string | undefined;
                if (scrollContainerRef.current) {
                  try {
                    const domtoimage = (await import('dom-to-image-more')).default;
                    thumbnailDataUrl = await domtoimage.toJpeg(scrollContainerRef.current, {
                      quality: 0.8,
                      bgcolor: '#F5F5F7',
                      width: 448,
                      height: 252,
                      style: { transform: 'scale(1)', transformOrigin: 'top left' },
                    });
                  } catch {
                    // Thumbnail is optional.
                  }
                }

                // 2. F1 — Export per-clip WAV buffers and base64-encode for
                // shipping as JSON. Without this, cloud-saved projects
                // reload silent (track structure but no audio).
                toast.updateProgress(uploadToastId, 30, 'Packaging audio…');
                const audioBuffersRaw: Record<string, ArrayBuffer> = {};
                const audioManager = audioManagerRef.current;
                if (audioManager) {
                  const exported = audioManager.exportBuffersAsWav();
                  for (const [clipId, wav] of exported) {
                    audioBuffersRaw[clipId] = wav;
                  }
                }
                const audioBuffers = encodeBufferMap(audioBuffersRaw);

                // 3. PUT to adieu.
                toast.updateProgress(uploadToastId, 60, 'Uploading…');
                await adieuSaveProject(projectId, {
                  title,
                  data: { tracks, masterEffects, masterTrack: masterTrackOf(state), playheadPosition: 0, audioBuffers },
                  thumbnailDataUrl,
                });

                // 4. F3 — Mirror to IndexedDB so the home tab thumbnail +
                // cache stay in sync. We keep ArrayBuffers locally; only the
                // cloud transit needs base64.
                toast.updateProgress(uploadToastId, 85, 'Saving locally…');
                await saveProjectLocal({
                  id: projectId,
                  title,
                  dateCreated: Date.now(),
                  dateModified: Date.now(),
                  isCloudProject: true,
                  isUploading: false,
                  thumbnailUrl: thumbnailDataUrl,
                  data: {
                    tracks,
                    masterEffects,
                    masterTrack: masterTrackOf(state),
                    playheadPosition: 0,
                    audioBuffers: audioBuffersRaw,
                  },
                });
                const updated = await getProjectsLocal();
                setIndexedDBProjects(updated);

                // 5. Refresh adieu's cloud-projects state so the home tab
                // picks up the new card.
                await adieuRefreshProjects().catch(() => {});

                toast.updateProgress(uploadToastId, 100, 'Done');
                setTimeout(() => toast.dismiss(uploadToastId), 200);

                // F4 — Close BOTH the syncing dialog and the upload state.
                setIsCloudUploading(false);
                setIsCloudProject(true);
                dialogs.setIsSyncingDialogOpen(false);

                toast.success(
                  'Project saved',
                  'Saves now sync to audio.com, so you can open it on any device',
                  [{
                    label: 'View on audio.com',
                    onClick: () => openAdieu(`/projects/${encodeURIComponent(projectId)}`),
                  }],
                  0,
                );
              } catch (err) {
                toast.dismiss(uploadToastId);
                setIsCloudUploading(false);
                dialogs.setIsSyncingDialogOpen(false); // F4 — error path too
                toast.error('Upload failed', err instanceof Error ? err.message : 'Try again');
              }
            }}
            onSecondaryClick={() => {
              dialogs.setIsSaveToCloudDialogOpen(false);
              setCloudProjectName('');
            }}
            primaryDisabled={!cloudProjectName.trim()}
          />
        }
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <LabeledInput
            label="Project name"
            value={cloudProjectName}
            onChange={setCloudProjectName}
            placeholder="Enter project name"
            width="100%"
          />
          {/* B1 — Save As. Only meaningful if the current session is already
              backed by a cloud project; otherwise every save is necessarily
              "new" and the checkbox would be confusing. */}
          {isCloudProject && currentProjectId && (
            <LabeledCheckbox
              label="Save as a new project (keeps the original)"
              checked={saveAsNew}
              onChange={setSaveAsNew}
            />
          )}
        </div>
      </Dialog>

      {/* Legacy CreateAccount dialog removed — sign-in flows through
          AdieuContext's AuthDialog (rose) and MuseHubContext's AuthDialog
          (violet). */}

      {/* Syncing Your Project Dialog */}
      <Dialog
        isOpen={dialogs.isSyncingDialogOpen}
        os={os}
        onClose={() => {
          dialogs.setIsSyncingDialogOpen(false);
          dialogs.setIsShareDialogOpen(false);
          setProjectName('');
        }}
        title="Share audio to Cloud"
        width={400}
        footer={
          <div style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '8px',
            width: '100%',
            boxSizing: 'border-box',
            backgroundColor: 'var(--background-surface-bg-surface-primary-idle, #f8f8f9)',
            borderTop: '1px solid var(--stroke-main-stroke-primary, #d4d5d9)',
            flexShrink: 0
          }}>
            <LabeledCheckbox
              label="Don't show this again"
              checked={dontShowSyncAgain}
              onChange={setDontShowSyncAgain}
            />

            <Button
              variant="primary"
              size="default"
              onClick={() => {
                dialogs.setIsSyncingDialogOpen(false);
                setProjectName('');
              }}
            >
              OK
            </Button>
          </div>
        }
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
          <div style={{
            fontFamily: 'Inter, sans-serif',
            fontSize: 'var(--font-size-body-bold, 12px)',
            fontWeight: 600,
            lineHeight: '16px',
            color: 'var(--text-txt-primary, #14151a)'
          }}>
            Uploading audio to cloud
          </div>
          <div style={{
            fontFamily: 'Inter, sans-serif',
            fontSize: 'var(--font-size-body, 12px)',
            fontWeight: 400,
            lineHeight: '16px',
            color: 'var(--text-txt-primary, #14151a)'
          }}>
            Your audio is being mixed down and uploaded to the cloud. You can check the upload status in the bottom right corner of Audacity at any time.
          </div>
        </div>
      </Dialog>

      {/* Save Project Modal */}
      <SaveProjectModal
        isOpen={dialogs.isSaveProjectModalOpen}
        onClose={() => dialogs.setIsSaveProjectModalOpen(false)}
        onSaveToCloud={() => {
          dialogs.setIsSaveProjectModalOpen(false);
          const currentTitle = indexedDBProjects.find(p => p.id === currentProjectId)?.title ?? '';
          setCloudProjectName(currentTitle);
          dialogs.setIsSaveToCloudDialogOpen(true);
        }}
        onSaveToComputer={async () => {
          dialogs.setIsSaveProjectModalOpen(false);
          await handleSaveToComputer();
        }}
        dontShowAgain={dontShowSaveModalAgain}
        onDontShowAgainChange={setDontShowSaveModalAgain}
        cloudImageUrl="/saveToCloud.png"
        computerImageUrl="/saveToComputer.png"
        os={os}
      />

      {/* Preferences Modal */}
      <PreferencesModal
        isOpen={dialogs.isPreferencesModalOpen}
        onClose={() => dialogs.setIsPreferencesModalOpen(false)}
        os={os}
        zoomToggleLevel1={zoomToggleLevel1}
        onZoomToggleLevel1Change={setZoomToggleLevel1}
        zoomToggleLevel2={zoomToggleLevel2}
        onZoomToggleLevel2Change={setZoomToggleLevel2}
        onResetWarnings={() => {
          setDontShowSaveModalAgain(false);
        }}
        onOpenPluginManager={() => {
          dialogs.setIsPreferencesModalOpen(false);
          dialogs.setIsPluginManagerOpen(true);
        }}
        accountsContent={<MuseIdAccountsPage />}
      />

      {/* Plugin Browser Dialog */}
      <PluginBrowserDialog
        isOpen={dialogs.isPluginBrowserOpen}
        onClose={() => dialogs.setIsPluginBrowserOpen(false)}
        os={os}
      />

      {/* Macro builder — NON-MODAL window (test as you edit: the timeline
          stays interactive and Run executes on the project). The
          MuseScore-inspired layout: category rail + always-visible
          command search + step list in ONE window, no stacked picker. */}
      <MacroBuilderDialog
        isOpen={macrosCtx.editingMacroId !== null}
        projectName={indexedDBProjects.find((p) => p.id === currentProjectId)?.title}
        macro={macrosCtx.macros.find((m) => m.id === macrosCtx.editingMacroId) ?? null}
        onClose={() => {
          // Hand focus back to the macro the window was opened from —
          // but only if focus was IN the window. It is non-modal: a
          // user who has moved on to the project must not be pulled
          // back to the panel by the window closing.
          const closing = macrosCtx.editingMacroId;
          const focusWasInside = !!document.activeElement?.closest('.macro-builder');
          macrosCtx.setEditingMacroId(null);
          if (closing !== null && focusWasInside) {
            // A timeout, not a frame: frames stop while the window is in
            // the background, and focus would arrive whenever it woke
            window.setTimeout(() => findMacroRowButton(document, closing)?.focus(), 0);
          }
        }}
        onRun={runMacroOnProject}
        onRunFiles={runMacroOnFiles}
        onRenameMacro={macrosCtx.renameMacro}
        onDeleteMacro={(macroId) => {
          // The window closes with its macro. Focus goes to the macro
          // that takes its place in the Macro manager, not to the page.
          const at = macrosCtx.macros.findIndex((m) => m.id === macroId);
          const neighbour = macrosCtx.macros[at + 1] ?? macrosCtx.macros[at - 1];
          macrosCtx.deleteMacro(macroId);
          window.setTimeout(() => {
            (neighbour ? findMacroRowButton(document, neighbour.id) : null)?.focus();
          }, 0);
        }}
        onExportMacro={(macroId) => {
          const macro = macrosCtx.macros.find((m) => m.id === macroId);
          if (macro) exportMacroFile(macro);
        }}
        onAddCommand={(macroId, command, parameters, atIndex) => {
          macrosCtx.addCommandToMacro(macroId, command, parameters ?? getDefaultParameters(command.name), atIndex);
        }}
        onEditStep={macrosCtx.updateStepParameters}
        onDeleteStep={macrosCtx.deleteStep}
        onClearSteps={macrosCtx.clearSteps}
        onMoveStep={macrosCtx.moveStep}
        onReorderStep={macrosCtx.reorderStep}
        getCommandParameters={getCommandParameters}
        availableCommands={availableCommands}
        os={os}
      />
      {/* Batch progress window for the editor's "Apply to files…" */}
      {macroRunOnFilesDialog}

      {/* Audio Setup Context Menu */}
      {audioSetupMenuAnchor && (
        <div
          ref={audioSetupMenuRef}
          data-audio-setup-menu
          style={{
            position: 'fixed',
            top: audioSetupMenuAnchor.y,
            left: audioSetupMenuAnchor.x,
            zIndex: 10000,
            minWidth: '220px',
          }}
          onMouseLeave={() => setAudioSetupMenuAnchor(null)}
        >
          <div
            // The theme's menu surface and border, as ContextMenu's (2026-11-11,
            // "the audio setup flyout is not rendering in dark mode" — it was
            // a fixed white box with a light grey border)
            style={{
              background: theme.background.menu.background,
              border: `1px solid ${theme.border.default}`,
              borderRadius: '4px',
              boxShadow: '0 2px 8px rgba(0, 0, 0, 0.15)',
              padding: '4px 0',
              colorScheme: 'inherit',
            }}
          >
            <ContextMenuItem
              label="Host"
              hasSubmenu
              onClick={() => {}}
            />
            <ContextMenuItem
              label={`Playback device: ${selectedPlaybackDevice}`}
              hasSubmenu
              onClick={() => {}}
            >
              {availableAudioOutputs.map((device) => (
                <ContextMenuItem
                  key={device.deviceId}
                  label={device.label || 'Unknown device'}
                  checked={(selectedPlaybackDeviceId ?? 'default') === device.deviceId}
                  onClick={() => {
                    setAudioSetupMenuAnchor(null);
                    void selectPlaybackDevice(device);
                  }}
                />
              ))}
            </ContextMenuItem>
            <ContextMenuItem
              label={`Recording device: ${selectedRecordingDevice}`}
              hasSubmenu
              onClick={() => {}}
            >
              {availableAudioInputs.map((device) => (
                <ContextMenuItem
                  key={device.deviceId}
                  label={device.label || 'Unknown device'}
                  checked={(selectedRecordingDeviceId ?? 'default') === device.deviceId}
                  onClick={() => {
                    setAudioSetupMenuAnchor(null);
                    selectRecordingDevice(device);
                  }}
                />
              ))}
            </ContextMenuItem>
            <ContextMenuItem
              label="Recording channels"
              hasSubmenu
              onClick={() => {}}
            />
            <div style={{ borderTop: `1px solid ${theme.border.divider}`, margin: '4px 0' }} />
            <ContextMenuItem
              label="Rescan audio devices"
              onClick={() => {
                void rescanAudioDevices();
              }}
            />
            <ContextMenuItem
              label="Audio settings"
              onClick={() => {
                setAudioSetupMenuAnchor(null);
              }}
            />
          </div>
        </div>
      )}

      {/* Export Modal */}
      <ExportModal
        isOpen={dialogs.isExportModalOpen}
        onClose={() => dialogs.setIsExportModalOpen(false)}
        onExport={(_settings: ExportSettings) => {
        }}
        onEditMetadata={() => {
        }}
        os={os}
        initialExportType={initialExportType}
        hasLoopRegion={loopRegionEnabled && loopRegionStart !== null && loopRegionEnd !== null}
        tracks={tracks.map(track => ({ id: track.id, name: track.name }))}
        onValidationError={(title, message) => {
          setAlertDialogTitle(title);
          setAlertDialogMessage(message);
          dialogs.setAlertDialogOpen(true);
        }}
      />

      {/* Label Editor */}
      <LabelEditor
        isOpen={dialogs.isLabelEditorOpen}
        labels={tracks.flatMap((track) =>
          (track.labels || []).map((label) => ({ ...label, id: String(label.id) }))
        )}
        tracks={[
          ...tracks
            .map((track, index) => ({ track, index }))
            .filter(({ track }) => track.clips.length === 0)
            .map(({ track, index }) => ({
              value: index.toString(),
              label: track.name,
            })),
          { value: '__NEW__', label: 'New Label Track...' },
        ]}
        playheadPosition={state.playheadPosition}
        onChange={(updatedLabels) => {
          const labelsByTrack = new Map<number, typeof updatedLabels>();
          updatedLabels.forEach(label => {
            if (!labelsByTrack.has(label.trackIndex)) {
              labelsByTrack.set(label.trackIndex, []);
            }
            labelsByTrack.get(label.trackIndex)!.push(label);
          });

          tracks.forEach((_track, trackIndex) => {
            if (labelsByTrack.has(trackIndex)) {
              const newLabels = labelsByTrack.get(trackIndex)!.map(label => ({
                ...label,
                id: parseInt(label.id, 10),
              }));
              dispatch({
                type: 'UPDATE_TRACK',
                payload: {
                  index: trackIndex,
                  track: { labels: newLabels }
                }
              });
            }
          });
        }}
        onClose={() => dialogs.setIsLabelEditorOpen(false)}
        onImport={() => {}}
        onExport={() => {}}
        onAddLabel={async () => {
          const labelTrackIndex = tracks.findIndex((t) => t.clips.length === 0);

          if (labelTrackIndex === -1) {
            const trackName = window.prompt('Enter label track name:', 'Label Track');
            if (!trackName) return;

            const newTrackIndex = tracks.length;
            const maxId = Math.max(...tracks.map((t) => t.id), 0);
            const newTrackId = maxId + 1;

            const newTrack = {
              id: newTrackId,
              name: trackName,
              type: 'label' as const,
              height: 76,
              clips: [],
              labels: [],
            };

            dispatch({
              type: 'ADD_TRACK',
              payload: newTrack,
            });

            const newLabel = {
              id: Date.now(),
              trackIndex: newTrackIndex,
              text: '',
              startTime: state.timeSelection?.startTime ?? state.playheadPosition,
              endTime: state.timeSelection?.endTime ?? state.playheadPosition,
            };

            dispatch({
              type: 'ADD_LABEL',
              payload: {
                trackIndex: newTrackIndex,
                label: newLabel,
              },
            });

          } else {
            const newLabel = {
              id: Date.now(),
              trackIndex: labelTrackIndex,
              text: '',
              startTime: state.timeSelection?.startTime ?? state.playheadPosition,
              endTime: state.timeSelection?.endTime ?? state.playheadPosition,
            };

            dispatch({
              type: 'ADD_LABEL',
              payload: {
                trackIndex: labelTrackIndex,
                label: newLabel,
              },
            });
          }
        }}
        onNewTrackRequest={async (labelId) => {
          const trackName = window.prompt('Enter label track name:', 'Label Track');

          if (!trackName) {
            return null;
          }

          const newTrackIndex = tracks.length;

          const maxId = Math.max(...tracks.map((t) => t.id), 0);
          const newTrackId = maxId + 1;

          if (!labelId) {
            const newTrack = {
              id: newTrackId,
              name: trackName,
              type: 'label' as const,
              height: 76,
              clips: [],
              labels: [],
            };

            dispatch({
              type: 'ADD_TRACK',
              payload: newTrack,
            });

            return newTrackIndex;
          }

          let sourceTrackIndex = -1;
          let labelToMove: Label | null = null;

          tracks.forEach((track, trackIndex) => {
            const label = track.labels?.find((l) => l.id === parseInt(labelId, 10));
            if (label) {
              sourceTrackIndex = trackIndex;
              labelToMove = label;
            }
          });

          if (!labelToMove || sourceTrackIndex === -1) {
            return null;
          }

          const newTrack = {
            id: newTrackId,
            name: trackName,
            type: 'label' as const,
            height: 76,
            clips: [],
            labels: [{ ...labelToMove, trackIndex: newTrackIndex }],
          };

          const sourceTrack = tracks[sourceTrackIndex];
          const updatedSourceLabels = sourceTrack.labels?.filter((l) => l.id !== labelToMove!.id) || [];

          dispatch({
            type: 'UPDATE_TRACK',
            payload: {
              index: sourceTrackIndex,
              track: { labels: updatedSourceLabels }
            }
          });

          dispatch({
            type: 'ADD_TRACK',
            payload: newTrack,
          });

          return newTrackIndex;
        }}
        os={os}
      />

      {/* Plugin Manager Dialog */}
      <PluginManagerDialog
        isOpen={dialogs.isPluginManagerOpen}
        plugins={plugins}
        onChange={setPlugins}
        onClose={() => dialogs.setIsPluginManagerOpen(false)}
        os={os}
      />

      {/* VST Effect Options Dialog */}
      <VSTEffectOptionsDialog
        isOpen={dialogs.isVSTOptionsDialogOpen}
        onClose={() => dialogs.setIsVSTOptionsDialogOpen(false)}
        onConfirm={() => {
        }}
      />

      {/* Missing Plugins Modal */}
      <MissingPluginsModal
        isOpen={dialogs.isMissingPluginsModalOpen}
        onClose={() => dialogs.setIsMissingPluginsModalOpen(false)}
        pluginNames={dialogs.missingPluginNames}
        os={os}
      />

      {/* Alert Dialog */}
      <AlertDialog
        isOpen={dialogs.alertDialogOpen}
        onClose={() => dialogs.setAlertDialogOpen(false)}
        title={alertDialogTitle}
        message={alertDialogMessage}
        os={os}
      />

      {/* Debug Panel */}
      <DebugPanel
        isOpen={dialogs.isDebugPanelOpen}
        onClose={() => {
          dialogs.setIsDebugPanelOpen(false);
          setActiveMenuItem('project');
        }}
        isSignedIn={adieuSignedIn}
        onSignedInChange={(next: boolean) => {
          if (next) void adieuSignIn();
          else void adieuSignOut();
        }}
        isCloudProject={isCloudProject}
        onCloudProjectChange={setIsCloudProject}
        isCloudUploading={isCloudUploading}
        onCloudUploadingChange={setIsCloudUploading}
        operatingSystem={os}
        onOperatingSystemChange={(osVal) => updatePreference('operatingSystem', osVal)}
        trackCount={debugTrackCount}
        onTrackCountChange={setDebugTrackCount}
        onGenerateTracks={() => {
          const newTracks = Array.from({ length: debugTrackCount }, (_, i) => ({
            id: i + 1,
            name: `Track ${i + 1}`,
            height: 114,
            clips: [
              {
                id: i * 10 + 1,
                name: `Clip ${i + 1}`,
                start: Math.random() * 3,
                duration: 2 + Math.random() * 3,
                waveform: generateWaveform(2 + Math.random() * 3),
                envelopePoints: [],
              },
            ],
            effects: i === 0 ? [
              { id: 't0-1', name: 'Reverb', enabled: true },
              { id: 't0-2', name: 'Compressor', enabled: true },
            ] : i === 1 ? [
              { id: 't1-1', name: 'EQ', enabled: true },
              { id: 't1-2', name: 'Delay', enabled: false },
            ] : i === 2 ? [
              { id: 't2-1', name: 'Chorus', enabled: true },
            ] : [],
            effectsEnabled: true,
          }));
          dispatch({ type: 'SET_TRACKS', payload: newTracks });

          dispatch({ type: 'ADD_MASTER_EFFECT', payload: { id: 'm1', name: 'Limiter', enabled: true } });
          dispatch({ type: 'ADD_MASTER_EFFECT', payload: { id: 'm2', name: 'Mastering EQ', enabled: true } });

        }}
        onClearAllTracks={() => {
          dispatch({ type: 'SET_TRACKS', payload: [] });
        }}
        onTestMissingPlugins={() => {
          dialogs.showMissingPlugins([
            'MuseFX Reverb Pro',
            'TapeSat 1973',
            'CinemaVerb Spaces',
          ]);
        }}
        onLoadColorTest={() => {
          const colors = ['cyan', 'blue', 'violet', 'magenta', 'red', 'orange', 'yellow', 'green', 'teal'] as const;
          const colorTracks = colors.map((color, i) => ({
            id: i + 1,
            name: color.charAt(0).toUpperCase() + color.slice(1),
            height: 114,
            clips: [
              {
                id: i * 10 + 1,
                name: color.charAt(0).toUpperCase() + color.slice(1),
                start: 0.5,
                duration: 5.0,
                waveform: generateWaveform(5.0),
                envelopePoints: [
                  { time: 0.5, db: -3 },
                  { time: 2.0, db: -12 },
                  { time: 3.5, db: -1 },
                  { time: 4.5, db: -6 },
                ],
                color,
              },
            ],
          }));
          dispatch({ type: 'SET_TRACKS', payload: colorTracks });
        }}
        showFocusDebug={showFocusDebug}
        onShowFocusDebugChange={setShowFocusDebug}
        showHitAreas={showHitAreas}
        onShowHitAreasChange={setShowHitAreas}
        showInspector={showInspector}
        onShowInspectorChange={setShowInspector}
        accessibilityProfileId={activeProfile.id}
        accessibilityProfiles={profiles.map((p) => ({ id: p.id, name: p.name, description: p.description }))}
        onAccessibilityProfileChange={setProfile}
        cutMode={state.cutMode}
        onCutModeChange={(mode) => dispatch({ type: 'SET_CUT_MODE', payload: mode })}
        useSplitRecordButton={useSplitRecordButton}
        onUseSplitRecordButtonChange={setUseSplitRecordButton}
        useVarispeedSlider={useVarispeedSlider}
        onUseVarispeedSliderChange={setUseVarispeedSlider}
        toolbarGroupStyle={toolbarGroupStyle}
        onToolbarGroupStyleChange={onToolbarGroupStyleChange}
        editorIsland={editorIsland}
        onEditorIslandChange={onEditorIslandChange}
        joinBrokenGroups={joinBrokenGroups}
        onJoinBrokenGroupsChange={onJoinBrokenGroupsChange}
        toolbarIslandGap={toolbarIslandGap}
        onToolbarIslandGapChange={onToolbarIslandGapChange}
        figmaButtons={figmaButtons}
        onFigmaButtonsChange={onFigmaButtonsChange}
        selectionMeasureStyle={selectionMeasureStyle}
        onSelectionMeasureStyleChange={onSelectionMeasureStyleChange}
        slowMediaSeconds={slowMediaSeconds}
        onSlowMediaSecondsChange={setSlowMediaSeconds}
        showMixer={showMixer}
        onShowMixerChange={setShowMixer}
        trackSelectionMode={trackSelectionMode}
        onTrackSelectionModeChange={(mode) => updatePreference('trackSelectionMode', mode)}
        laneClickBehavior={laneClickBehavior}
        onLaneClickBehaviorChange={(mode) => updatePreference('laneClickBehavior', mode)}
        legacyAuthDialogsEnabled={legacyAuthDialogsEnabled}
        onLegacyAuthDialogsEnabledChange={setLegacyAuthDialogsEnabled}
      />
    </>
  );
}
