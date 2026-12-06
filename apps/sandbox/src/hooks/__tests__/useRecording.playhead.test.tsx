import React from 'react';
import { renderHook, act, cleanup } from '@testing-library/react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import type { AudioPlaybackManager } from '@audacity-ui/audio';
import { useRecording } from '../useRecording';
import { initialState, type TracksAction, type TracksState } from '../../contexts/TracksContext';
import type { RecordingManager, RecordingManagerCallbacks } from '../../utils/RecordingManager';

// The recorder at its module boundary (the integration tests' way): each
// manager keeps its callbacks, so a test plays the recorder's part
const managers = vi.hoisted(() => [] as Array<{ callbacks: RecordingManagerCallbacks; stop: () => Promise<void> }>);
vi.mock('../../utils/RecordingManager', () => ({
  RecordingManager: class RecordingManagerMock {
    callbacks: RecordingManagerCallbacks;
    stop: () => Promise<void> = async () => {};
    constructor(callbacks: RecordingManagerCallbacks) {
      this.callbacks = callbacks;
      managers.push(this);
    }
    async startMonitoring(): Promise<void> {}
    async startRecording(): Promise<void> {}
    stopRecording(): Promise<void> { return this.stop(); }
    dispose(): void {}
    static describeMicError(): string { return ''; }
  },
}));

afterEach(() => { cleanup(); managers.length = 0; });

const audioBufferOf = (seconds: number): AudioBuffer => ({
  duration: seconds,
  getChannelData: () => new Float32Array(8),
} as unknown as AudioBuffer);

describe('useRecording: where the playhead rests when a recording stops (2026-12-07)', () => {
  it('rests on the END OF THE CLIP, not where the clock had run on to while the recording was read back', async () => {
    const state: TracksState = {
      ...initialState,
      tracks: [{ id: 1, name: 'Track 1', clips: [] }] as unknown as TracksState['tracks'],
      focusedTrackIndex: 0,
      playheadPosition: 4,
    };
    const actions: TracksAction[] = [];
    const dispatch = (action: TracksAction) => { actions.push(action); };
    const audioManagerRef = { current: { addClipBuffer: vi.fn(), getIsPlaying: () => false, stop: vi.fn() } as unknown as AudioPlaybackManager };
    const recordingManagerRef: React.MutableRefObject<RecordingManager | null> = { current: null };

    const { result, rerender } = renderHook(
      ({ s }) => useRecording({ state: s, dispatch, audioManagerRef, recordingManagerRef }),
      { initialProps: { s: state } },
    );
    await act(async () => { await result.current.handleRecord(); });
    const recorder = managers.find((m) => m === (recordingManagerRef.current as unknown))!;
    expect(recorder).toBeDefined();
    rerender({ s: { ...state, isRecording: true, recordingTrackIndex: 0 } });

    // the recording runs to 6.5 s by the wall clock …
    act(() => { recorder.callbacks.onPlayheadUpdate(6.5); });
    // … and the audio that comes back is 2.3 s long
    recorder.stop = async () => { recorder.callbacks.onRecordingComplete(audioBufferOf(2.3)); };
    await act(async () => { await result.current.handleStopRecording(); });

    const playheads = actions.filter((a) => a.type === 'SET_PLAYHEAD_POSITION');
    expect(playheads[playheads.length - 1]).toEqual({ type: 'SET_PLAYHEAD_POSITION', payload: 4 + 2.3 });
  });
});
