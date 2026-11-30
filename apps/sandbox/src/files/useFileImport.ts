import React from 'react';
import { toast } from '@audacity-ui/components';
import type { AudioPlaybackManager } from '@audacity-ui/audio';
import type { TracksState, TracksAction } from '../contexts/TracksContext';
import { nextClipId } from '../utils/trackManagement';
import { buildFileClip, DecodeCache, type AudioFileItem } from './decodeAudio';
import { clipNameOf, formatFileDuration } from './audioFileTypes';
import { landsOnTrack, planFilePlacement, type DecodedClip, type FilePlacement } from './planPlacement';

export interface UseFileImportOptions {
  state: TracksState;
  dispatch: React.Dispatch<TracksAction>;
  audioManagerRef: React.MutableRefObject<AudioPlaybackManager>;
  /** The project in front: files still decoding when it changes are dropped */
  projectId: string | number | null;
}

/** The files that failed and how to say so */
export function importFailureText(failed: string[], total: number): string {
  if (failed.length === 1) return `${failed[0]} could not be read as audio`;
  return failed.length === total ? 'None of the files could be read as audio' : `${failed.length} of ${total} files could not be read as audio`;
}

/**
 * Files into the project (2026-11-30): decode them all, then place them in
 * ONE undo step. Where they land is planFilePlacement's; the lane is held
 * by the track's id while they decode, since rows may move meanwhile.
 */
export function useFileImport({ state, dispatch, audioManagerRef, projectId }: UseFileImportOptions) {
  const stateRef = React.useRef(state);
  stateRef.current = state;
  const projectRef = React.useRef(projectId);
  projectRef.current = projectId;
  const cacheRef = React.useRef<DecodeCache>();
  cacheRef.current ??= new DecodeCache();
  const cache = cacheRef.current;

  const placeFiles = React.useCallback(async (items: AudioFileItem[], at: FilePlacement) => {
    if (items.length === 0) {
      toast.error('Import failed', 'There are no audio files in what you dropped');
      return;
    }
    const project = projectRef.current;
    const onTrackId = landsOnTrack(stateRef.current.tracks, at.trackIndex) ? stateRef.current.tracks[at.trackIndex].id : null;
    const toastId = toast.progress(items.length === 1 ? `Importing ${items[0].name}…` : `Importing ${items.length} files…`);
    try {
      const decoded: Array<{ name: string; buffer: AudioBuffer }> = [];
      const failed: string[] = [];
      for (let i = 0; i < items.length; i++) {
        toast.updateProgress(toastId, Math.round((i / items.length) * 90), items.length === 1 ? 'Decoding audio…' : items[i].name);
        try {
          decoded.push({ name: items[i].name, buffer: await cache.get(items[i]) });
        } catch {
          failed.push(items[i].name);
        }
      }
      if (projectRef.current !== project) return;

      if (decoded.length > 0) {
        const { tracks } = stateRef.current;
        const firstId = Math.max(Date.now(), nextClipId(tracks));
        const files: DecodedClip[] = decoded.map(({ name, buffer }, i) => {
          audioManagerRef.current.addClipBuffer(firstId + i, buffer);
          return { clip: buildFileClip(firstId + i, clipNameOf(name), buffer), channels: buffer.numberOfChannels, sampleRate: buffer.sampleRate };
        });
        const trackIndex = onTrackId === null ? -1 : tracks.findIndex((t) => t.id === onTrackId);
        const target = { trackIndex: trackIndex < 0 ? null : trackIndex, time: at.time };
        dispatch({ type: 'BEGIN_UNDO_GESTURE' });
        planFilePlacement(tracks, files, target).forEach(dispatch);
        dispatch({ type: 'END_UNDO_GESTURE' });
        const where = target.trackIndex !== null
          ? tracks[target.trackIndex].name
          : decoded.length === 1 ? 'a new track' : 'new tracks';
        const what = decoded.length === 1
          ? `${files[0].clip.name} (${formatFileDuration(decoded[0].buffer.duration)})`
          : `${decoded.length} files`;
        toast.success('Audio imported', `${what} on ${where}`);
      }
      if (failed.length > 0) toast.error('Import failed', importFailureText(failed, items.length));
    } finally {
      toast.dismiss(toastId);
    }
  }, [audioManagerRef, cache, dispatch]);

  return { placeFiles, cache };
}
