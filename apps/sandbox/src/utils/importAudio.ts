import type React from 'react';
import { buildFileClip, decodeAudio } from '../files/decodeAudio';
import { clipNameOf } from '../files/audioFileTypes';
import type { TracksState, TracksAction } from '../contexts/TracksContext';
import type { AudioPlaybackManager } from '@audacity-ui/audio';
import { toast } from '@audacity-ui/components';

export interface ImportAudioDeps {
  state: TracksState;
  dispatch: React.Dispatch<TracksAction>;
  audioManagerRef: React.MutableRefObject<AudioPlaybackManager>;
}

export function importAudio({ state, dispatch, audioManagerRef }: ImportAudioDeps): void {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = 'audio/*,.aif,.aiff,.aifc';
  input.onchange = async () => {
    const file = input.files?.[0];
    if (!file) return;

    const toastId = toast.progress(`Importing ${file.name}…`);

    try {
      const audioManager = audioManagerRef.current;
      await audioManager.initialize();

      toast.updateProgress(toastId, 20, 'Reading file…');
      const arrayBuffer = await file.arrayBuffer();

      toast.updateProgress(toastId, 40, 'Decoding audio…');
      const audioBuffer = await decodeAudio(arrayBuffer);

      toast.updateProgress(toastId, 70, 'Building waveform…');
      const duration = audioBuffer.duration;

      // Pick a target track — use first selected audio track, or first audio track
      let trackIndex = state.selectedTrackIndices.find(
        i => !state.tracks[i]?.type || state.tracks[i]?.type === 'audio'
      );
      if (trackIndex === undefined) {
        trackIndex = state.tracks.findIndex(t => !t.type || t.type === 'audio');
      }
      if (trackIndex === -1) {
        toast.dismiss(toastId);
        toast.error('Import failed', 'There is no audio track to put it on. Add one, then import again');
        return;
      }

      const newClipId = Date.now();
      audioManager.addClipBuffer(newClipId, audioBuffer);

      const startTime = state.playheadPosition;
      const clipName = clipNameOf(file.name);
      const newClip = { ...buildFileClip(newClipId, clipName, audioBuffer), start: startTime };

      toast.updateProgress(toastId, 100, 'Done');

      // An EMPTY track takes the file's sample rate, as Audacity 3's new
      // track does (2026-10-20): the clip properties panel shows it
      const target = state.tracks[trackIndex];
      if (target && target.clips.length === 0 && target.sampleRate === undefined) {
        dispatch({ type: 'UPDATE_TRACK', payload: { index: trackIndex, track: { sampleRate: audioBuffer.sampleRate } } });
      }

      dispatch({
        type: 'ADD_CLIP',
        payload: { trackIndex, clip: newClip },
      });

      setTimeout(() => {
        toast.dismiss(toastId);
        const mins = Math.floor(duration / 60);
        const secs = Math.floor(duration % 60);
        toast.success('Audio imported', `${clipName} (${mins}:${secs.toString().padStart(2, '0')}) on ${state.tracks[trackIndex]?.name ?? 'the track'}`);
      }, 500);
    } catch (err) {
      toast.dismiss(toastId);
      toast.error('Import failed', err instanceof Error ? err.message : 'The file could not be read as audio');
    }
  };
  input.click();
}
