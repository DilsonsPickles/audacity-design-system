import React from 'react';
import { renderHook, act, cleanup } from '@testing-library/react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import type { AudioPlaybackManager } from '@audacity-ui/audio';
import { useRecording } from '../useRecording';
import { initialState, type TracksAction, type TracksState } from '../../contexts/TracksContext';
import type { RecordingManager, RecordingManagerCallbacks } from '../../utils/RecordingManager';
import { recordingMeters } from '../../utils/recordingMeterStore';

// The recorder at its module boundary: each manager keeps its callbacks, so a
// test plays the microphone's part
const managers = vi.hoisted(() => [] as Array<{ callbacks: RecordingManagerCallbacks }>);
vi.mock('../../utils/RecordingManager', () => ({
  RecordingManager: class RecordingManagerMock {
    callbacks: RecordingManagerCallbacks;
    constructor(callbacks: RecordingManagerCallbacks) {
      this.callbacks = callbacks;
      managers.push(this);
    }
    async startMonitoring(): Promise<void> {}
    async startRecording(): Promise<void> {}
    async stopRecording(): Promise<void> {}
    dispose(): void {}
    static describeMicError(): string { return ''; }
  },
}));

afterEach(() => { cleanup(); managers.length = 0; recordingMeters.reset(); });

const mount = async (focusedTrackIndex: number | null) => {
  const state: TracksState = {
    ...initialState,
    tracks: [{ id: 1, name: 'Track 1', clips: [] }] as unknown as TracksState['tracks'],
    focusedTrackIndex,
  };
  const actions: TracksAction[] = [];
  const dispatch = (action: TracksAction) => { actions.push(action); };
  const audioManagerRef = { current: { addClipBuffer: vi.fn(), getIsPlaying: () => false, stop: vi.fn() } as unknown as AudioPlaybackManager };
  const recordingManagerRef: React.MutableRefObject<RecordingManager | null> = { current: null };
  const hook = renderHook(() => useRecording({ state, dispatch, audioManagerRef, recordingManagerRef }));
  await act(async () => {}); // the mount's monitoring manager
  return { ...hook, actions, recordingManagerRef };
};

describe('useRecording: the mic meter stays out of the tracks state (2026-12-09)', () => {
  it('a monitoring reading goes to the meter store and dispatches NOTHING', async () => {
    const { actions } = await mount(0);
    const monitor = managers[managers.length - 1];
    act(() => { monitor.callbacks.onMeterUpdate(42, 50, 48); });
    expect(recordingMeters.get()).toEqual({ level: 42, peak: 50, recentPeak: 48 });
    expect(actions).toEqual([]);
  });

  it('with no focused track there is no meter to feed', async () => {
    await mount(null);
    const monitor = managers[managers.length - 1];
    act(() => { monitor.callbacks.onMeterUpdate(42, 50, 48); });
    expect(recordingMeters.get()).toEqual({ level: 0, peak: 0, recentPeak: 0 });
  });

  it('a RECORDING reading goes to the store too, and a new recording starts from a clean peak', async () => {
    const { result, actions, recordingManagerRef } = await mount(0);
    recordingMeters.set(10, 120, 10); // clipped while monitoring
    await act(async () => { await result.current.handleRecord(); });
    expect(recordingMeters.get().peak).toBe(0);
    const recorder = managers.find((m) => m === (recordingManagerRef.current as unknown))!;
    act(() => { recorder.callbacks.onMeterUpdate(30, 35, 33); });
    expect(recordingMeters.get()).toEqual({ level: 30, peak: 35, recentPeak: 33 });
    expect(actions.some((a) => (a.type as string) === 'UPDATE_RECORDING_METERS')).toBe(false);
  });
});

describe('useRecording: nothing reads the mic\'s live waveform, so nothing asks for it (2026-12-09)', () => {
  it('no manager is given a waveform callback: the 30-a-second loop never starts', async () => {
    const { result } = await mount(0);
    await act(async () => { await result.current.handleRecord(); });
    expect(managers.length).toBeGreaterThanOrEqual(2);
    for (const m of managers) expect(m.callbacks.onWaveformUpdate).toBeUndefined();
  });
});
