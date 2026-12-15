/**
 * The master volume automation's curve: the gain at a time, the ramps
 * playback schedules, and the curve applied to an exported buffer.
 */
import { describe, it, expect } from 'vitest';
import { masterGainAt, planMasterRamps, applyMasterAutomation, scheduleMasterGain } from '@audacity-ui/audio';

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

  it('applies from a start time — a clip placed later in the project (track lanes, 2026-12-15)', () => {
    const ch = new Float32Array(4).fill(1);
    // sample i is at 10 + i/2 s: 10, 10.5, 11, 11.5 — the curve is silent from 11
    applyMasterAutomation([ch], 2, [{ time: 10, db: 0 }, { time: 11, db: -Infinity }], 10);
    expect(Array.from(ch)).toEqual([1, 0.5, 0, 0]);
  });

  it('leaves a buffer alone with no points', () => {
    const ch = new Float32Array([0.5, -0.5]);
    applyMasterAutomation([ch], 1, []);
    expect(Array.from(ch)).toEqual([0.5, -0.5]);
  });
});

describe('scheduling the master gain', () => {
  const fade = [{ time: 10, db: 0 }, { time: 20, db: -Infinity }];
  const fakeParam = () => {
    const calls: string[] = [];
    return {
      calls,
      cancelAndHoldAtTime: (t: number) => { calls.push(`hold@${t}`); },
      cancelScheduledValues: (t: number) => { calls.push(`cancel@${t}`); },
      setValueAtTime: (v: number, t: number) => { calls.push(`set ${v.toFixed(3)}@${t}`); },
      linearRampToValueAtTime: (v: number, t: number) => { calls.push(`lin ${v.toFixed(3)}@${t}`); },
      exponentialRampToValueAtTime: (v: number, t: number) => { calls.push(`exp ${v.toFixed(3)}@${t}`); },
    };
  };

  it('a replan HOLDS the ramp in progress, never cancels it whole (no jump back to a stale gain)', () => {
    const p = fakeParam();
    scheduleMasterGain(p, { points: fade, from: 15, to: 30, at: 100, speed: 1, volume: 1, playing: true });
    expect(p.calls[0]).toBe('hold@100');
    expect(p.calls.some((c) => c.startsWith('cancel@'))).toBe(false);
  });

  it('plays the curve from the position, speed× sooner, × the volume; linear to silence', () => {
    const p = fakeParam();
    scheduleMasterGain(p, { points: fade, from: 15, to: 30, at: 100, speed: 2, volume: 0.5, playing: true });
    expect(p.calls).toEqual([
      'hold@100',
      `set ${(0.5 * masterGainAt(fade, 15)).toFixed(3)}@100`,
      'lin 0.000@102.5',
    ]);
  });

  it('a flat stretch before a ramp holds: the ramp starts at its own first point, not at the press of Play', () => {
    // Found in the browser (2026-12-15): 0 dB at 3 s, silence at 5 s, played
    // from 0 — the fade ran from 0 s, because the flat 0–3 s scheduled
    // nothing and a ramp starts from the event before it
    const p = fakeParam();
    scheduleMasterGain(p, { points: [{ time: 3, db: 0 }, { time: 5, db: -Infinity }], from: 0, to: 5, at: 10, speed: 1, volume: 1, playing: true });
    expect(p.calls).toEqual(['hold@10', 'set 1.000@10', 'set 1.000@13', 'lin 0.000@15']);
  });

  it('between audible points the ramp is exponential (the dB line)', () => {
    const p = fakeParam();
    scheduleMasterGain(p, { points: [{ time: 0, db: 0 }, { time: 4, db: -20 }], from: 0, to: 4, at: 0, speed: 1, volume: 1, playing: true });
    expect(p.calls[2]).toBe('exp 0.100@4');
  });

  it('at volume 0 (muted) it holds silence and plans no exponential ramp, which cannot start from 0', () => {
    const p = fakeParam();
    scheduleMasterGain(p, { points: [{ time: 0, db: 0 }, { time: 4, db: -20 }], from: 0, to: 4, at: 0, speed: 1, volume: 0, playing: true });
    expect(p.calls).toEqual(['hold@0', 'set 0.000@0']);
  });

  it('stopped, it only sets the value at the position', () => {
    const p = fakeParam();
    scheduleMasterGain(p, { points: fade, from: 15, to: 30, at: 7, speed: 1, volume: 1, playing: false });
    expect(p.calls).toEqual(['hold@7', `set ${masterGainAt(fade, 15).toFixed(3)}@7`]);
  });
});
