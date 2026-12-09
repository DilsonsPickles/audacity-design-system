import { useEffect, useRef } from 'react';
import type { AudioPlaybackManager } from '@audacity-ui/audio';
import type { Track } from '../contexts/TracksContext';
import { projectFilesApi } from '../utils/projectFileStore';
import { recoverNewClipAudio } from '../utils/audioRecovery';

export interface UseAudioRecoveryDeps {
  currentProjectId: string | null;
  tracks: Track[];
  audioManagerRef: React.RefObject<AudioPlaybackManager | null>;
  /** A recording in progress has no audio to write yet */
  isRecording: boolean;
  /** Off for a project kept in the cloud: its audio is the cloud's */
  enabled: boolean;
}

/** How long after the tracks last changed the new audio is written */
const RECOVERY_DELAY_MS = 800;

/**
 * THE RECOVERY FOLDER (2026-12-09; the desktop app — utils/audioRecovery.ts):
 * soon after the tracks change, the audio of any clip that is in no file
 * and not yet in the folder is written there — once per clip. Beside the
 * autosave, which keeps the tracks; together they are the project's draft.
 * The project being left has its audio written as it is left.
 */
export function useAudioRecovery(deps: UseAudioRecoveryDeps): void {
  const { currentProjectId, tracks, audioManagerRef, isRecording, enabled } = deps;
  const pendingRef = useRef<{ id: string; tracks: Track[] } | null>(null);

  useEffect(() => {
    if (!enabled || !currentProjectId || isRecording || !projectFilesApi()?.recoveryWrite) return;
    pendingRef.current = { id: currentProjectId, tracks };
    const handle = setTimeout(() => {
      const pending = pendingRef.current;
      pendingRef.current = null;
      if (pending) void write(pending.id, pending.tracks, audioManagerRef.current);
    }, RECOVERY_DELAY_MS);
    return () => clearTimeout(handle);
  }, [enabled, currentProjectId, tracks, isRecording, audioManagerRef]);

  useEffect(() => () => {
    const pending = pendingRef.current;
    if (pending && pending.id === currentProjectId) {
      pendingRef.current = null;
      void write(pending.id, pending.tracks, audioManagerRef.current);
    }
  }, [currentProjectId, audioManagerRef]);
}

async function write(projectId: string, tracks: Track[], manager: AudioPlaybackManager | null): Promise<void> {
  const recoveryWrite = projectFilesApi()?.recoveryWrite;
  if (!recoveryWrite || !manager) return;
  await recoverNewClipAudio(recoveryWrite, projectId, tracks, {
    ids: () => manager.clipBufferIds(),
    wav: (clipId) => manager.exportClipBufferAsWav(clipId),
  });
}
