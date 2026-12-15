/** The master volume automation reaches the engine whenever it changes. */
import { renderHook, cleanup } from '@testing-library/react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { audioMockFactory, getLastAudioManager } from '../../__tests__/audioMock';
import { usePlaybackControls } from '../usePlaybackControls';
import { initialState, type TracksState } from '../../contexts/TracksContext';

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

describe('the master volume automation reaches the engine', () => {
  it('on mount, and again whenever the curve changes — whether or not the row is shown', () => {
    const spy = () => getLastAudioManager()!.proxy.setMasterAutomation;
    const { rerender } = render(initialState);
    expect(spy()).toHaveBeenLastCalledWith([]);
    const fade = [{ time: 1, db: 0 }, { time: 3, db: -Infinity }];
    rerender({ s: { ...initialState, masterEnvelope: fade, showMasterTrack: false } });
    expect(spy()).toHaveBeenLastCalledWith(fade);
    const calls = spy().mock.calls.length;
    rerender({ s: { ...initialState, masterEnvelope: fade, showMasterTrack: true } });
    expect(spy().mock.calls.length).toBe(calls);
  });
});
