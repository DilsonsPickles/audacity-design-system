/**
 * AUTOMATION LANES (2026-12-15): pan. The engine had no pan at all — the
 * header's knob never reached the audio. A track now has a panner; its
 * value is the knob's, or the Pan lane's curve where the lane has points.
 */
import { describe, it, expect } from 'vitest';
import { panAt, schedulePan } from '@audacity-ui/audio';

const fakeParam = () => {
  const calls: string[] = [];
  return {
    calls,
    cancelAndHoldAtTime: (t: number) => calls.push(`hold@${t}`),
    setValueAtTime: (v: number, t: number) => calls.push(`set ${v.toFixed(2)}@${t}`),
    linearRampToValueAtTime: (v: number, t: number) => calls.push(`lin ${v.toFixed(2)}@${t}`),
  };
};

describe('the pan curve', () => {
  it('is linear between points, the ends held; none = no curve', () => {
    const pts = [{ time: 2, db: -100 }, { time: 4, db: 100 }];
    expect(panAt(pts, 0)).toBe(-100);
    expect(panAt(pts, 3)).toBe(0);
    expect(panAt(pts, 3.5)).toBe(50);
    expect(panAt(pts, 9)).toBe(100);
    expect(panAt([], 3)).toBeUndefined();
  });
});

describe('scheduling a track\'s panner', () => {
  it('with no lane points it holds the knob\'s pan, as −1…1', () => {
    const p = fakeParam();
    schedulePan(p, { points: [], base: -40, from: 0, to: 10, at: 5, speed: 1, playing: true });
    expect(p.calls).toEqual(['hold@5', 'set -0.40@5']);
  });

  it('with a lane, the curve: the value at the position, then a straight ramp to each point, speed× sooner', () => {
    const p = fakeParam();
    schedulePan(p, { points: [{ time: 2, db: -100 }, { time: 4, db: 100 }], base: 30, from: 1, to: 4, at: 10, speed: 2, playing: true });
    expect(p.calls).toEqual(['hold@10', 'set -1.00@10', 'lin -1.00@10.5', 'lin 1.00@11.5']);
  });

  it('stopped, only the value at the position', () => {
    const p = fakeParam();
    schedulePan(p, { points: [{ time: 2, db: -100 }, { time: 4, db: 100 }], base: 0, from: 3, to: 4, at: 1, speed: 1, playing: false });
    expect(p.calls).toEqual(['hold@1', 'set 0.00@1']);
  });
});
