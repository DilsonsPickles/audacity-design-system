import { describe, it, expect } from 'vitest';
import { computeAnalysis, isCorrelation, linearTicks, SPECTRUM_ALGORITHMS, computeSpectrum } from '../spectrum';

// THE OTHER FOUR ALGORITHMS (2026-12-08, the spec's AC4: Spectrum, Standard,
// Cuberoot and Enhanced autocorrelation, Cepstrum) — Audacity 3.7.9's
// SpectrumAnalyst: windowed, FFT'd, the power's root (square or cube) or log
// transformed again, half a window of LAGS in seconds; Enhanced prunes the
// time-doubled copy (Tolonen and Karjalainen 2000)
const rate = 44100;
const size = 2048;
// 441 Hz: a period of exactly 100 samples
const sine = Float32Array.from({ length: 8192 }, (_, i) => Math.sin((2 * Math.PI * 441 * i) / rate));
// a pulse every 100 samples: every harmonic of 441 Hz, the cepstrum's case
const pulses = Float32Array.from({ length: 8192 }, (_, i) => (i % 100 === 0 ? 1 : 0));

const argmax = (v: Float32Array, from: number, to: number) => {
  let best = from;
  for (let k = from + 1; k <= to; k++) if (v[k] > v[best]) best = k;
  return best;
};

describe('the other algorithms', () => {
  it('all five are offered and built; four are correlations', () => {
    expect(SPECTRUM_ALGORITHMS.map((a) => [a.label, a.built])).toEqual([
      ['Spectrum', true],
      ['Standard autocorrelation', true],
      ['Cuberoot autocorrelation', true],
      ['Enhanced autocorrelation', true],
      ['Cepstrum', true],
    ]);
    expect(isCorrelation('spectrum')).toBe(false);
    expect(['std-autocorrelation', 'cuberoot-autocorrelation', 'enhanced-autocorrelation', 'cepstrum'].every((a) => isCorrelation(a as never))).toBe(true);
  });

  it('Spectrum is the spectrum', () => {
    expect(computeAnalysis(sine, rate, size, 'hann', 'spectrum')).toEqual(computeSpectrum(sine, rate, size, 'hann'));
  });

  it('a correlation is half a window of lags, one sample apart, in seconds', () => {
    const a = computeAnalysis(sine, rate, size, 'hann', 'std-autocorrelation');
    expect(a.db.length).toBe(size / 2);
    expect(a.binHz).toBeCloseTo(1 / rate, 12);
  });

  it('Standard and Cuberoot autocorrelation peak at the period, lag 0 the highest', () => {
    for (const alg of ['std-autocorrelation', 'cuberoot-autocorrelation'] as const) {
      const a = computeAnalysis(sine, rate, size, 'hann', alg);
      expect(Math.abs(argmax(a.db, 50, 150) - 100)).toBeLessThanOrEqual(1);
      expect(argmax(a.db, 0, a.db.length - 1)).toBe(0);
    }
  });

  it('Enhanced autocorrelation is never below zero and prunes the peak at twice the period', () => {
    const a = computeAnalysis(sine, rate, size, 'hann', 'enhanced-autocorrelation');
    expect(Math.min(...a.db)).toBeGreaterThanOrEqual(0);
    expect(Math.abs(argmax(a.db, 50, 150) - 100)).toBeLessThanOrEqual(1);
    const plain = computeAnalysis(sine, rate, size, 'hann', 'cuberoot-autocorrelation');
    // the plain one has a second peak at 200; the enhanced one has (almost) none
    expect(plain.db[argmax(plain.db, 180, 220)]).toBeGreaterThan(plain.db[100] * 0.5);
    expect(a.db[argmax(a.db, 180, 220)]).toBeLessThan(a.db[argmax(a.db, 50, 150)] * 0.1);
  });

  it('Cepstrum peaks at the period of a harmonic sound', () => {
    const c = computeAnalysis(pulses, rate, size, 'hann', 'cepstrum');
    expect(c.db.length).toBe(size / 2);
    expect(Math.abs(argmax(c.db, 20, 500) - 100)).toBeLessThanOrEqual(1);
  });

  it('linear ticks fall on round steps at least the gap apart, on any range', () => {
    // a lag axis of about 23 ms across 560px
    const lags = linearTicks(0, 0.0232, 560, 40);
    expect(lags[0]).toBe(0);
    const step = lags[1] - lags[0];
    expect([0.001, 0.002, 0.005].some((s) => Math.abs(step - s) < 1e-12)).toBe(true);
    expect((step / 0.0232) * 560).toBeGreaterThanOrEqual(40);
    // a level axis that crosses zero
    expect(linearTicks(-2.5, 7.5, 320, 22)).toContain(0);
  });
});
