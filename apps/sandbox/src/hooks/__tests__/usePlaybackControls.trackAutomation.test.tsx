/** AUTOMATION LANES (2026-12-15): each track's Volume lane reaches the engine. */
import { renderHook, cleanup } from '@testing-library/react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { audioMockFactory, getLastAudioManager } from '../../__tests__/audioMock';
import { usePlaybackControls } from '../usePlaybackControls';
import { initialState, type TracksState, type Track } from '../../contexts/TracksContext';

vi.mock('@audacity-ui/audio', () => audioMockFactory());

afterEach(cleanup);

const render = (state: TracksState) => renderHook(
  ({ s }) => usePlaybackControls({
    state: s,
    dispatch: () => {},
    recordingManagerRef: { current: null },
    scrollContainerRef: { current: null },
    pixelsPerSecond: 100,
    updateDisplayWhilePlaying: true,
    pinnedPlayHead: false,
    isProgrammaticScrollRef: { current: false },
  }),
  { initialProps: { s: state } },
);

const fade = [{ time: 1, db: 0 }, { time: 3, db: -Infinity }];
const withTracks = (tracks: Track[]): TracksState => ({ ...initialState, tracks });
const track = (id: number, over: Partial<Track> = {}): Track => ({ id, name: `T${id}`, clips: [], ...over });

describe('the tracks\' Volume lanes reach the engine', () => {
  it('per track index, empty where a track has none; a hidden lane still plays', () => {
    const spy = () => getLastAudioManager()!.proxy.setTrackAutomation;
    const { rerender } = render(withTracks([track(1), track(2)]));
    expect(spy()).toHaveBeenLastCalledWith([[], []]);
    rerender({ s: withTracks([track(1), track(2, { automationLanes: [{ param: 'volume', points: fade, hidden: true }] })]) });
    expect(spy()).toHaveBeenLastCalledWith([[], fade]);
  });

  it('is not sent again when a track changes in some other way', () => {
    const spy = () => getLastAudioManager()!.proxy.setTrackAutomation;
    const lanes = [{ param: 'volume' as const, points: fade }];
    const { rerender } = render(withTracks([track(1, { automationLanes: lanes })]));
    const calls = spy().mock.calls.length;
    rerender({ s: withTracks([track(1, { automationLanes: lanes, name: 'Renamed' })]) });
    expect(spy().mock.calls.length).toBe(calls);
  });

  it('each track\'s Pan lane goes too, by track index', () => {
    const spy = () => getLastAudioManager()!.proxy.setTrackPanAutomation;
    const sweep = [{ time: 1, db: -100 }, { time: 2, db: 100 }];
    const { rerender } = render(withTracks([track(1), track(2)]));
    expect(spy()).toHaveBeenLastCalledWith([[], []]);
    rerender({ s: withTracks([track(1, { automationLanes: [{ param: 'pan', points: sweep }] }), track(2)]) });
    expect(spy()).toHaveBeenLastCalledWith([sweep, []]);
  });

  it('the knob\'s pan reaches the engine as it turns', () => {
    const spy = () => getLastAudioManager()!.proxy.setTrackPan;
    const { rerender } = render(withTracks([track(1), track(2)]));
    rerender({ s: withTracks([track(1), track(2, { pan: -40 })]) });
    expect(spy()).toHaveBeenCalledWith(1, -40);
  });
});
