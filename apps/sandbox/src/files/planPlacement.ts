import type { Track, TracksAction, Clip } from '../contexts/TracksContext';
import { buildNewTrack } from '../utils/trackManagement';

/** A decoded file, ready to be a clip (its id, start and colour excepted) */
export interface DecodedClip {
  clip: Omit<Clip, 'start'>;
  channels: number;
  sampleRate: number;
}

/** Where files land: a lane at a time; `trackIndex` null = tracks of their own */
export interface FilePlacement { trackIndex: number | null; time: number }

const takesAudio = (track: Track | undefined): boolean => !!track && (!track.type || track.type === 'audio');

/** Whether the files land on that lane: an audio row. A group header, a
 *  label or MIDI row and the empty space below the tracks make new tracks. */
export const landsOnTrack = (tracks: Track[], trackIndex: number | null): trackIndex is number =>
  trackIndex !== null && takesAudio(tracks[trackIndex]);

/** On a lane the files follow one another; on tracks of their own they all
 *  start together. Returns each file's start, in order. */
export function placementStarts(durations: number[], time: number, onTrack: boolean): number[] {
  const at = Math.max(0, time);
  let next = at;
  return durations.map((d) => {
    const start = onTrack ? next : at;
    next += d;
    return start;
  });
}

/** The actions that put the files in the project, in order. The host wraps
 *  them in one undo gesture, so a drop is one undo step. */
export function planFilePlacement(tracks: Track[], files: DecodedClip[], at: FilePlacement): TracksAction[] {
  const onTrack = landsOnTrack(tracks, at.trackIndex);
  const starts = placementStarts(files.map((f) => f.clip.duration), at.time, onTrack);
  const actions: TracksAction[] = [];
  if (onTrack) {
    const trackIndex = at.trackIndex as number;
    const track = tracks[trackIndex];
    // An EMPTY track takes the first file's rate, as File › Import's does
    if (track.clips.length === 0 && track.sampleRate === undefined && files.length > 0) {
      actions.push({ type: 'UPDATE_TRACK', payload: { index: trackIndex, track: { sampleRate: files[0].sampleRate } } });
    }
    files.forEach((f, i) => actions.push({ type: 'ADD_CLIP', payload: { trackIndex, clip: { ...f.clip, start: starts[i] } as Clip } }));
    return actions;
  }
  let grown = tracks;
  files.forEach((f, i) => {
    const track: Track = {
      ...buildNewTrack(f.channels >= 2 ? 'stereo' : 'mono', grown),
      name: f.clip.name,
      sampleRate: f.sampleRate,
    };
    actions.push({ type: 'ADD_TRACK', payload: track });
    actions.push({ type: 'ADD_CLIP', payload: { trackIndex: grown.length, clip: { ...f.clip, start: starts[i] } as Clip } });
    grown = [...grown, track];
  });
  return actions;
}

/** The track "Add to project" uses: the one you are on, else a selected
 *  one — null (a new track) when neither takes audio */
export function trackForAdding(tracks: Track[], focused: number | null, selected: number[]): number | null {
  if (landsOnTrack(tracks, focused)) return focused;
  return selected.find((i) => landsOnTrack(tracks, i)) ?? null;
}
