import { useEffect, useRef } from 'react';
import { updateProject } from '../utils/projectDatabase';
import type { Track, Effect } from '../contexts/TracksContext';
import type { MasterTrackData } from '../utils/masterTrack';

export interface UseProjectAutoSaveDeps {
  currentProjectId: string | null;
  tracks: Track[];
  masterEffects: Effect[];
  /** The master row — memoised by the host, or every render saves */
  masterTrack: MasterTrackData;
  playheadPosition: number;
  /** Whether the project has edits its FILE does not (the desktop app's
   *  projects with a file, or not yet saved to one) — written with the
   *  draft, so a reload knows. Undefined: not such a project; left alone. */
  unsaved?: boolean;
}

export function useProjectAutoSave(deps: UseProjectAutoSaveDeps): void {
  const { currentProjectId, tracks, masterEffects, masterTrack, playheadPosition, unsaved } = deps;

  // Debounced auto-save: whenever the project state changes (tracks or
  // effects), persist it back to IndexedDB so navigating Home → Project and
  // re-opening the project picks up the latest edits.
  //
  // playheadPosition is deliberately NOT in the dependency list. Each save
  // structured-clones the full tracks payload (waveform arrays included)
  // through IndexedDB on the main thread, and keying on the playhead made
  // that fire 600 ms after every timeline click and every playback stop.
  // The playhead is still persisted — its latest value is read through a ref
  // whenever a tracks/effects change triggers a save.
  // The save not yet written — FLUSHED when the project changes (2026-11-12,
  // the project tabs: switching tabs changes the id, and cancelling the
  // pending save would drop the last 600 ms of the project left behind)
  const pendingRef = useRef<PendingSave | null>(null);
  const playheadRef = useRef(playheadPosition);
  playheadRef.current = playheadPosition;

  useEffect(() => {
    if (!currentProjectId) return;
    pendingRef.current = { id: currentProjectId, tracks, masterEffects, masterTrack, playheadPosition: playheadRef.current, unsaved };
    const handle = setTimeout(() => {
      const pending = pendingRef.current;
      pendingRef.current = null;
      if (pending) void writeProject({ ...pending, playheadPosition: playheadRef.current });
    }, 600);
    return () => clearTimeout(handle);
  // `unsaved` too: a save to file changes it and nothing else, and the
  // draft must not go on saying the file is behind
  }, [currentProjectId, tracks, masterEffects, masterTrack, unsaved]);

  useEffect(() => {
    return () => {
      const pending = pendingRef.current;
      if (pending && pending.id === currentProjectId) {
        pendingRef.current = null;
        void writeProject(pending);
      }
    };
  }, [currentProjectId]);
}

interface PendingSave { id: string; tracks: Track[]; masterEffects: Effect[]; masterTrack: MasterTrackData; playheadPosition: number; unsaved?: boolean }

async function writeProject(p: PendingSave): Promise<void> {
  try {
    // One step (updateProject): a save to file landing between a read and
    // a write here would have its path and its "saved" put back
    await updateProject(p.id, (existing) => ({
      ...existing,
      dateModified: Date.now(),
      ...(p.unsaved === undefined ? {} : { unsaved: p.unsaved }),
      data: {
        ...(existing.data ?? {}),
        tracks: p.tracks,
        masterEffects: p.masterEffects,
        masterTrack: p.masterTrack,
        playheadPosition: p.playheadPosition,
        audioBuffers: existing.data?.audioBuffers,
      },
    }));
  } catch (err) {
    console.error('Auto-save failed:', err);
  }
}
