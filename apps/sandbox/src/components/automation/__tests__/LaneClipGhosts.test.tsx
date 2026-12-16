// @vitest-environment jsdom
import { describe, it, expect, afterEach } from 'vitest';
import { render, cleanup } from '@testing-library/react';
import { PreferencesProvider, ThemeProvider } from '@audacity-ui/components';
import { LaneClipGhosts, laneGhostWaveforms } from '../LaneClipGhosts';
import type { Clip } from '../../../contexts/TracksContext';

afterEach(cleanup);

const wrap = (ui: React.ReactElement) => render(<PreferencesProvider><ThemeProvider>{ui}</ThemeProvider></PreferencesProvider>);
const clip = (over: Partial<Clip>): Clip => ({ id: 1, name: 'Take', start: 1, duration: 2, waveform: [0, 0.5, -0.5, 0.25], envelopePoints: [], ...over } as Clip);
const ghosts = (c: HTMLElement) => Array.from(c.querySelectorAll<HTMLElement>('[data-lane-clip-ghost]'));

// 2026-12-16, "can we try adding a ghost clip on each lane so that the User
// has a reference to the audio?"
describe('the ghost clips behind an automation lane\'s line', () => {
  it('draws one per clip of the track, where the clip is in time and as tall as the lane\'s body', () => {
    const { container } = wrap(
      <LaneClipGhosts clips={[clip({ id: 1, start: 1, duration: 2 }), clip({ id: 2, start: 4, duration: 0.5 })]} trackColor="blue" pixelsPerSecond={100} height={63} />,
    );
    const [a, b] = ghosts(container);
    expect(ghosts(container)).toHaveLength(2);
    expect(a.getAttribute('data-lane-clip-ghost')).toBe('1');
    expect([a.style.left, a.style.width, a.style.height, a.style.top]).toEqual(['100px', '200px', '63px', '0px']);
    expect([b.style.left, b.style.width]).toEqual(['400px', '50px']);
  });

  it('is the clip\'s own body — its waveform, in its colour — faint, and takes no pointer and no screen reader', () => {
    const { container } = wrap(
      <LaneClipGhosts clips={[clip({ id: 1 }), clip({ id: 2, start: 5, ownColor: 'red' })]} trackColor="violet" pixelsPerSecond={100} height={63} />,
    );
    const [a, b] = ghosts(container);
    expect(a.querySelector('.clip-body')?.getAttribute('data-color')).toBe('violet');
    expect(b.querySelector('.clip-body')?.getAttribute('data-color')).toBe('red');
    expect(a.querySelector('canvas.clip-body__waveform')).toBeTruthy();
    expect(Number(a.style.opacity)).toBeGreaterThan(0);
    expect(Number(a.style.opacity)).toBeLessThan(0.5);
    expect(a.style.pointerEvents).toBe('none');
    expect(a.getAttribute('aria-hidden')).toBe('true');
  });

  it('a stereo clip ghosts both channels', () => {
    const { container } = wrap(
      <LaneClipGhosts clips={[clip({ waveform: undefined, waveformLeft: [0, 0.5], waveformRight: [0, -0.5] })]} trackColor="blue" pixelsPerSecond={100} height={63} />,
    );
    expect(ghosts(container)[0].querySelector('.clip-body')?.getAttribute('data-channel-mode')).toBe('stereo');
  });

  it('a clip with no waveform of its own is still a block the clip\'s length', () => {
    const { container } = wrap(<LaneClipGhosts clips={[clip({ waveform: undefined })]} trackColor="blue" pixelsPerSecond={100} height={63} />);
    expect(ghosts(container)).toHaveLength(1);
    expect(ghosts(container)[0].querySelector('canvas')).toBeNull();
  });

  it('a reversed clip\'s ghost reads its waveform mirrored, as its body does — the same mirrored array each time', () => {
    const data = [0, 0.1, 0.2, 0.3];
    const forward = laneGhostWaveforms(clip({ waveform: data }));
    expect(forward.mono).toBe(data);
    const reversed = laneGhostWaveforms(clip({ waveform: data, reversed: true }));
    expect(reversed.mono).toEqual([0.3, 0.2, 0.1, 0]);
    expect(laneGhostWaveforms(clip({ waveform: data, reversed: true })).mono).toBe(reversed.mono);
  });

  it('no clips, nothing', () => {
    const { container } = wrap(<LaneClipGhosts clips={[]} trackColor="blue" pixelsPerSecond={100} height={63} />);
    expect(ghosts(container)).toHaveLength(0);
  });
});
