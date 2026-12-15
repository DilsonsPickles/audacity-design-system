/**
 * The master volume automation's curve: the gain at a time, the ramps
 * playback schedules, and the curve applied to an exported buffer.
 */
import { describe, it, expect } from 'vitest';
import { masterGainAt, planMasterRamps, applyMasterAutomation } from '@audacity-ui/audio';

describe('master automation', () => {
  const fade = [{ time: 10, db: 0 }, { time: 20, db: -Infinity }];

  it('no points is 0 dB everywhere', () => {
    expect(masterGainAt([], 5)).toBe(1);
  });

  it('holds the first value before and the last after', () => {
    expect(masterGainAt([{ time: 4, db: -6 }, { time: 8, db: 0 }], 0)).toBeCloseTo(10 ** (-6 / 20));
    expect(masterGainAt(fade, 30)).toBe(0);
  });

  it('is linear in dB between points', () => {
    expect(masterGainAt([{ time: 0, db: 0 }, { time: 10, db: -20 }], 5)).toBeCloseTo(10 ** (-10 / 20));
  });

  it('a −∞ point reaches silence and the approach to it is not NaN', () => {
    expect(masterGainAt(fade, 20)).toBe(0);
    const near = masterGainAt(fade, 19.9);
    expect(Number.isFinite(near)).toBe(true);
    expect(near).toBeGreaterThan(0);
    expect(near).toBeLessThan(masterGainAt(fade, 15));
  });

  it('takes unsorted points in time order', () => {
    expect(masterGainAt([{ time: 10, db: -20 }, { time: 0, db: 0 }], 5)).toBeCloseTo(10 ** (-10 / 20));
  });

  it('plans from the start position, not the first point', () => {
    const r = planMasterRamps(fade, 15, 40);
    expect(r[0].time).toBe(15);
    expect(r[0].gain).toBeCloseTo(masterGainAt(fade, 15));
    expect(r.map((p) => p.time)).toEqual([15, 20, 40]);
  });

  it('stops at the end it is given — a loop end', () => {
    const r = planMasterRamps(fade, 0, 12);
    expect(r.map((p) => p.time)).toEqual([0, 10, 12]);
    expect(r[2].gain).toBeCloseTo(masterGainAt(fade, 12));
  });

  it('applies the curve to a rendered buffer', () => {
    const ch = new Float32Array(4).fill(1); // sampleRate 1: t = 0, 1, 2, 3
    applyMasterAutomation([ch], 1, [{ time: 0, db: 0 }, { time: 2, db: -Infinity }]);
    expect(ch[0]).toBe(1);
    expect(ch[1]).toBeGreaterThan(0);
    expect(ch[1]).toBeLessThan(1);
    expect(ch[2]).toBe(0);
    expect(ch[3]).toBe(0);
  });

  it('leaves a buffer alone with no points', () => {
    const ch = new Float32Array([0.5, -0.5]);
    applyMasterAutomation([ch], 1, []);
    expect(Array.from(ch)).toEqual([0.5, -0.5]);
  });
});
