import { describe, expect, it } from 'vitest';
import { planFilePlacement, placementStarts, trackForAdding, type DecodedClip } from '../planPlacement';
import type { Track } from '../../contexts/TracksContext';

const track = (id: number, over: Partial<Track> = {}): Track => ({ id, name: `T${id}`, height: 114, clips: [], ...over });
const file = (id: number, name: string, duration: number, channels = 1): DecodedClip => ({
  clip: { id, name, duration, envelopePoints: [] }, channels, sampleRate: 48000,
});

describe('planFilePlacement', () => {
  it('puts several files one after another on a lane', () => {
    const actions = planFilePlacement([track(1), track(2, { sampleRate: 44100 })], [file(10, 'a', 2), file(11, 'b', 3)], { trackIndex: 1, time: 4 });
    expect(actions).toMatchObject([
      { type: 'ADD_CLIP', payload: { trackIndex: 1, clip: { id: 10, start: 4 } } },
      { type: 'ADD_CLIP', payload: { trackIndex: 1, clip: { id: 11, start: 6 } } },
    ]);
  });
  it('an empty track takes the file rate; a track with a rate keeps it', () => {
    expect(planFilePlacement([track(1)], [file(10, 'a', 2)], { trackIndex: 0, time: 0 })[0]).toMatchObject({ type: 'UPDATE_TRACK', payload: { track: { sampleRate: 48000 } } });
  });
  it('below the tracks each file gets a track of its own, named after it, all starting together', () => {
    const actions = planFilePlacement([track(7)], [file(10, 'Kick', 2), file(11, 'Pad', 3, 2)], { trackIndex: null, time: 1 });
    expect(actions).toMatchObject([
      { type: 'ADD_TRACK', payload: { name: 'Kick', type: 'audio' } },
      { type: 'ADD_CLIP', payload: { trackIndex: 1, clip: { start: 1 } } },
      { type: 'ADD_TRACK', payload: { name: 'Pad', channelSplitRatio: 0.5 } },
      { type: 'ADD_CLIP', payload: { trackIndex: 2, clip: { start: 1 } } },
    ]);
    const ids = actions.filter((a) => a.type === 'ADD_TRACK').map((a) => (a.payload as Track).id);
    expect(new Set([7, ...ids]).size).toBe(3);
  });
  it('a label, MIDI or group row makes new tracks', () => {
    for (const type of ['label', 'midi', 'folder'] as const) {
      expect(planFilePlacement([track(1, { type })], [file(1, 'a', 1)], { trackIndex: 0, time: 0 })[0].type).toBe('ADD_TRACK');
    }
  });
  it('never starts before the project', () => {
    expect(placementStarts([1, 1], -3, true)).toEqual([0, 1]);
  });
});

describe('trackForAdding', () => {
  const tracks = [track(1, { type: 'label' }), track(2), track(3)];
  it('the focused audio track, else a selected one, else a new track', () => {
    expect(trackForAdding(tracks, 1, [2])).toBe(1);
    expect(trackForAdding(tracks, 0, [0, 2])).toBe(2);
    expect(trackForAdding(tracks, null, [])).toBeNull();
  });
});
