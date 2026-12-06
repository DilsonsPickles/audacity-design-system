import { renderHook, cleanup } from '@testing-library/react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { audioMockFactory } from '../../__tests__/audioMock';
import { usePlaybackControls } from '../usePlaybackControls';
import { initialState, type TracksState } from '../../contexts/TracksContext';

vi.mock('@audacity-ui/audio', () => audioMockFactory());

afterEach(cleanup);

/** A scroll container 800px wide, scrolled to `scrollLeft` */
const viewport = (scrollLeft = 0) => {
  const el = document.createElement('div');
  Object.defineProperty(el, 'clientWidth', { value: 800 });
  el.scrollLeft = scrollLeft;
  return el;
};

const render = (state: TracksState, el: HTMLDivElement, pinnedPlayHead = false) => renderHook(
  ({ s }) => usePlaybackControls({
    state: s,
    dispatch: () => {},
    recordingManagerRef: { current: null },
    scrollContainerRef: { current: el },
    pixelsPerSecond: 100,
    updateDisplayWhilePlaying: true,
    pinnedPlayHead,
    isProgrammaticScrollRef: { current: false },
  }),
  { initialProps: { s: state } },
);

describe('the view follows the playhead WHILE RECORDING (2026-12-07), as it does while playing', () => {
  it('turns the page when the recording playhead runs off the right edge', () => {
    const el = viewport(0);
    const recording: TracksState = { ...initialState, isRecording: true, playheadPosition: 7.9 };
    const { rerender } = render(recording, el);
    expect(el.scrollLeft).toBe(0);

    // 8.1 s at 100 px/s is 810px: past the 800px viewport
    rerender({ s: { ...recording, playheadPosition: 8.1 } });
    expect(el.scrollLeft).toBe(800);
  });

  it('keeps a pinned playhead in the middle while recording', () => {
    const el = viewport(0);
    const recording: TracksState = { ...initialState, isRecording: true, playheadPosition: 6 };
    render(recording, el, true);
    // 600px, the middle at 400: scrolled by the difference
    expect(el.scrollLeft).toBe(200);
  });

  it('a playhead off screen with nothing playing or recording moves nothing', () => {
    const el = viewport(0);
    render({ ...initialState, playheadPosition: 20 }, el);
    expect(el.scrollLeft).toBe(0);
  });
});
