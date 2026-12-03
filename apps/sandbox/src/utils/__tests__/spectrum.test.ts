import { describe, it, expect } from 'vitest';
import { computeSpectrum, spectrumDbAt, noteName, formatPlotTime, spectrumCsv, fft, refinePeak, frequencyTicks, formatHzTick, createLiveSpectrum, spectrumColumns, columnDb, SPECTRUM_FLOOR_DB,
  zoomFrequencyView, panFrequencyView, frequencyToAxis, axisToFrequency, MAX_FREQUENCY_ZOOM } from '../spectrum';

// Plot spectrum's maths (2026-11-16)
const sine = (hz: number, amp: number, rate: number, n: number) =>
  Float32Array.from({ length: n }, (_, i) => amp * Math.sin((2 * Math.PI * hz * i) / rate));

describe('spectrum', () => {
  it('the FFT of an impulse is flat', () => {
    const re = new Float64Array(8); const im = new Float64Array(8);
    re[0] = 1;
    fft(re, im);
    expect([...re]).toEqual([1, 1, 1, 1, 1, 1, 1, 1]);
  });

  it('a full-scale sine peaks at its frequency, at about 0 dB, whatever the window', () => {
    for (const fn of ['hann', 'rectangular', 'blackman'] as const) {
      const rate = 48000;
      const s = computeSpectrum(sine(1500, 1, rate, rate), rate, 2048, fn);
      let peak = 1;
      for (let k = 1; k < s.db.length; k++) if (s.db[k] > s.db[peak]) peak = k;
      expect(Math.abs(peak * s.binHz - 1500)).toBeLessThan(s.binHz);
      expect(s.db[peak]).toBeGreaterThan(-2);
      expect(s.db[peak]).toBeLessThan(0.5);
    }
  });

  it('half amplitude reads 6 dB down; far from the tone it is far down', () => {
    const rate = 44100;
    const s = computeSpectrum(sine(1000, 0.5, rate, rate), rate, 4096, 'hann');
    expect(spectrumDbAt(s, 1000)).toBeGreaterThan(-9);
    expect(spectrumDbAt(s, 10000)).toBeLessThan(-80);
  });

  it('a selection shorter than the size is padded into one window', () => {
    const s = computeSpectrum(sine(440, 1, 44100, 300), 44100, 2048, 'hann');
    expect(s.db.length).toBe(1025);
  });

  it('notes and times read as the design shows them', () => {
    expect(noteName(440)).toBe('A4');
    expect(noteName(261.63)).toBe('C4');
    expect(formatPlotTime(300)).toBe('0:05:00.00');
    expect(formatPlotTime(3661.5)).toBe('1:01:01.50');
  });

  it('the CSV has one frequency column and one dB column per curve', () => {
    const rate = 8000;
    const a = computeSpectrum(sine(500, 1, rate, 1024), rate, 256, 'hann');
    const csv = spectrumCsv([{ name: 'Plot 1', spectrum: a }, { name: 'Plot 2', spectrum: a }]).split('\n');
    expect(csv[0]).toBe('Frequency (Hz),Plot 1 (dB),Plot 2 (dB)');
    expect(csv.length).toBe(129);
    expect(csv[1].split(',').length).toBe(3);
  });

  it('the Peak reading is refined between bins: a 1012 Hz tone reads within a few Hz, not the bin grid', () => {
    const rate = 48000;
    const s = computeSpectrum(sine(1012, 1, rate, rate), rate, 2048, 'hann');
    let k = 1;
    for (let i = 1; i < s.db.length; i++) if (s.db[i] > s.db[k]) k = i;
    const peak = refinePeak(s, k);
    expect(Math.abs(peak.hz - 1012)).toBeLessThan(3);
    expect(Math.abs(k * s.binHz - 1012)).toBeGreaterThan(Math.abs(peak.hz - 1012));
  });

  it('a wider graph gets more grid lines and labels; labels never crowd', () => {
    const narrow = frequencyTicks(10, 22050, false, 400);
    const wide = frequencyTicks(10, 22050, false, 1400);
    expect(wide.grid.length).toBeGreaterThan(narrow.grid.length);
    expect(wide.labels.length).toBeGreaterThan(narrow.labels.length);
    // decades are labelled first
    expect(narrow.labels).toEqual(expect.arrayContaining([100, 1000, 10000]));
    for (const t of [narrow, wide]) {
      const xs = t.labels.map((h) => (Math.log10(h / 10) / Math.log10(22050 / 10)));
      for (let i = 1; i < xs.length; i++) expect(xs[i] - xs[i - 1]).toBeGreaterThan(0);
    }
    const linNarrow = frequencyTicks(0, 22050, true, 400);
    const linWide = frequencyTicks(0, 22050, true, 1400);
    expect(linWide.grid.length).toBeGreaterThan(linNarrow.grid.length);
    expect(formatHzTick(1500)).toBe('1.5k');
    expect(formatHzTick(500)).toBe('500');
  });
});

// The live spectrum (2026-12-03): one window a frame, with ballistics
describe('the live spectrum', () => {
  const rate = 48000;
  const size = 4096;
  const loudest = (db: Float32Array) => {
    let peak = 1;
    for (let k = 1; k < db.length; k++) if (db[k] > db[peak]) peak = k;
    return peak;
  };

  it('a full-scale sine settles at its frequency, at about 0 dB — as a plotted one reads', () => {
    const live = createLiveSpectrum(rate, size, 'hann');
    const frame = sine(1500, 1, rate, size);
    for (let i = 0; i < 30; i++) live.push(frame, 1 / 60);
    const peak = loudest(live.db);
    expect(Math.abs(peak * live.binHz - 1500)).toBeLessThan(live.binHz);
    expect(live.db[peak]).toBeGreaterThan(-2);
    expect(live.db[peak]).toBeLessThan(0.5);
    const plotted = computeSpectrum(frame, rate, size, 'hann');
    expect(Math.abs(live.db[peak] - plotted.db[peak])).toBeLessThan(0.5);
  });

  it('rises quickly and falls slowly: one frame of sound is most of the way up, one of silence barely down', () => {
    const live = createLiveSpectrum(rate, size, 'hann');
    const frame = sine(1500, 1, rate, size);
    live.push(frame, 1 / 60);
    const peak = loudest(live.db);
    expect(live.db[peak]).toBeGreaterThan(-6);
    for (let i = 0; i < 30; i++) live.push(frame, 1 / 60);
    const top = live.db[peak];
    live.push(new Float32Array(size), 1 / 60);
    expect(top - live.db[peak]).toBeGreaterThan(0.2);
    expect(top - live.db[peak]).toBeLessThan(2);
    // …and after a second of silence it is well down, evenly
    for (let i = 0; i < 60; i++) live.push(new Float32Array(size), 1 / 60);
    expect(top - live.db[peak]).toBeGreaterThan(20);
    expect(top - live.db[peak]).toBeLessThan(40);
  });

  it('holds the peaks through the fall, until reset', () => {
    const live = createLiveSpectrum(rate, size, 'hann');
    const frame = sine(1500, 1, rate, size);
    for (let i = 0; i < 30; i++) live.push(frame, 1 / 60);
    const peak = loudest(live.db);
    const held = live.peakDb[peak];
    for (let i = 0; i < 120; i++) live.push(new Float32Array(size), 1 / 60);
    expect(live.db[peak]).toBeLessThan(held - 20);
    expect(live.peakDb[peak]).toBe(held);
    live.reset();
    expect(live.peakDb[peak]).toBe(SPECTRUM_FLOOR_DB);
    expect(live.db[peak]).toBe(SPECTRUM_FLOOR_DB);
  });

  it('silence reads the floor, never NaN or -Infinity', () => {
    const live = createLiveSpectrum(rate, 1024, 'hann');
    live.push(new Float32Array(1024), 0);
    live.push(new Float32Array(1024), 1 / 60);
    for (const v of live.db) expect(v).toBe(SPECTRUM_FLOOR_DB);
  });

  it('a column draws the loudest bin in it, and reads between bins where a bin is wider than a column', () => {
    const live = createLiveSpectrum(rate, size, 'hann');
    for (let i = 0; i < 30; i++) live.push(sine(1500, 1, rate, size), 1 / 60);
    const width = 600;
    const fMin = 10; const fMax = rate / 2;
    const xToHz = (x: number) => fMin * 10 ** ((x / width) * Math.log10(fMax / fMin));
    const columns = spectrumColumns(live.db.length, live.binHz, width, xToHz);
    // the column holding 1500 Hz draws the sine's peak
    const x = Math.floor((Math.log10(1500 / fMin) / Math.log10(fMax / fMin)) * width);
    expect(columnDb(live, live.db, columns, x)).toBeGreaterThan(-2);
    // the first column (10 Hz) is narrower than a bin: read between bins 0 and 1
    expect(columns.hi[0]).toBeLessThan(columns.lo[0]);
    const pos = xToHz(0) / live.binHz;
    expect(columnDb(live, live.db, columns, 0)).toBeCloseTo(live.db[0] * (1 - pos) + live.db[1] * pos, 3);
    // every column has a finite reading
    for (let c = 0; c <= width; c++) expect(Number.isFinite(columnDb(live, live.db, columns, c))).toBe(true);
  });
});

// Zooming the frequency axis (2026-12-03): scroll or pinch over the graph
describe('zooming the frequency axis', () => {
  const fullOf = (linear: boolean) => ({ min: linear ? 0 : 10, max: 24000 });
  const share = (v: { min: number; max: number }, linear: boolean) =>
    frequencyToAxis(v.max, fullOf(linear), linear) - frequencyToAxis(v.min, fullOf(linear), linear);

  it('keeps the frequency under the pointer where it is, on a log or a linear axis', () => {
    for (const linear of [false, true]) {
      const full = fullOf(linear);
      const anchor = 0.6;
      const hz = axisToFrequency(anchor, full, linear);
      const v = zoomFrequencyView(full, full, linear, anchor, 0.5);
      expect(frequencyToAxis(hz, v, linear)).toBeCloseTo(anchor, 6);
      // half of the axis shows
      expect(share(v, linear)).toBeCloseTo(0.5, 6);
      // and zooming back out by as much, on the same spot, is the whole axis again
      const back = zoomFrequencyView(v, full, linear, anchor, 2);
      expect(back.min).toBeCloseTo(full.min, 6);
      expect(back.max).toBeCloseTo(full.max, 3);
    }
  });

  it('never shows more than the whole axis, nor less than a 32nd of it', () => {
    for (const linear of [false, true]) {
      const full = fullOf(linear);
      // out from everything is still everything — the same view, untouched
      expect(zoomFrequencyView(full, full, linear, 0.3, 4)).toBe(full);
      let v = full;
      for (let i = 0; i < 40; i++) v = zoomFrequencyView(v, full, linear, 0.5, 0.5);
      expect(share(v, linear)).toBeCloseTo(1 / MAX_FREQUENCY_ZOOM, 6);
    }
  });

  it('stays inside the axis when zooming out beside an end', () => {
    const full = fullOf(false);
    const low = zoomFrequencyView(full, full, false, 0, 0.25);
    expect(low.min).toBeCloseTo(10, 6);
    // out again with the pointer at the far side: the low end cannot go below 10 Hz
    const out = zoomFrequencyView(low, full, false, 1, 2);
    expect(out.min).toBeCloseTo(10, 6);
    expect(share(out, false)).toBeCloseTo(0.5, 6);
  });

  it('pans by a share of what shows, and stops at the ends', () => {
    const full = fullOf(true);
    const v = zoomFrequencyView(full, full, true, 0.5, 0.25); // 9–15 kHz
    expect(v.min).toBeCloseTo(9000, 3);
    const right = panFrequencyView(v, full, true, 0.5);
    expect(right.min).toBeCloseTo(12000, 3);
    expect(right.max).toBeCloseTo(18000, 3);
    const end = panFrequencyView(v, full, true, 10);
    expect(end.max).toBeCloseTo(24000, 3);
    expect(end.min).toBeCloseTo(18000, 3);
    // the whole axis has nowhere to go
    expect(panFrequencyView(full, full, true, 0.5)).toBe(full);
  });

  it('a zoomed axis still has its grid: lines inside what shows, enough of them to read', () => {
    const log = frequencyTicks(880, 1130, false, 560);
    expect(log.grid.length).toBeGreaterThanOrEqual(4);
    expect(log.grid.every((h) => h > 880 && h < 1130)).toBe(true);
    expect(log.labels.length).toBeGreaterThanOrEqual(2);
    // its longer labels ("1.02kHz") never touch: each pair has both halves' room and a gap
    const xs = log.labels.map((h) => frequencyToAxis(h, { min: 880, max: 1130 }, false) * 560);
    for (let i = 1; i < xs.length; i++) {
      const room = ((formatHzTick(log.labels[i]).length + 2) * 6 + (formatHzTick(log.labels[i - 1]).length + 2) * 6) / 2 + 8;
      expect(xs[i] - xs[i - 1]).toBeGreaterThanOrEqual(room - 1e-6);
    }
    const lin = frequencyTicks(12000, 12750, true, 560);
    expect(lin.grid.length).toBeGreaterThanOrEqual(4);
    expect(lin.grid.every((h) => h > 12000 && h < 12750)).toBe(true);
    expect(lin.labels.length).toBeGreaterThanOrEqual(2);
  });
});
