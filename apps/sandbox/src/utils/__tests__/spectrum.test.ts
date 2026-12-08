import { describe, it, expect } from 'vitest';
import { computeSpectrum, spectrumDbAt, noteName, formatPlotTime, spectrumCsv, fft, refinePeak, frequencyTicks, formatHzTick, createLiveSpectrum, spectrumColumns, columnDb, SPECTRUM_FLOOR_DB,
  zoomFrequencyView, panFrequencyView, frequencyToAxis, axisToFrequency, MAX_FREQUENCY_ZOOM,
  zoomDbView, rangeDbView, panDbView, dbAxisTicks, DB_MIN_RANGE, DB_MAX_RANGE, frequencyViewShare, climbToSummit,
  frequencyViewSpan, frequencyViewAt, dbViewSpan, scrollDbView, SPECTRUM_SIZES, WINDOW_FUNCTIONS, windowCoefficients, type WindowFunctionId } from '../spectrum';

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

  // ── parity with Audacity 3.7.9 (2026-12-08, the Plot Spectrum spec, AC5 / AC6) ──
  it('offers the eleven sizes from 128 to 131,072', () => {
    expect(SPECTRUM_SIZES).toEqual([128, 256, 512, 1024, 2048, 4096, 8192, 16384, 32768, 65536, 131072]);
  });

  it('offers all ten window functions, the three Gaussians last, in Audacity 3\'s order', () => {
    expect(WINDOW_FUNCTIONS.map((w) => w.id)).toEqual([
      'rectangular', 'bartlett', 'hamming', 'hann', 'blackman', 'blackman-harris', 'welch', 'gaussian-2.5', 'gaussian-3.5', 'gaussian-4.5',
    ]);
    expect(WINDOW_FUNCTIONS.slice(7).map((w) => w.label)).toEqual(['Gaussian window (a=2.5)', 'Gaussian window (a=3.5)', 'Gaussian window (a=4.5)']);
  });

  it('a Gaussian window is 1 in the middle and exp(-a²/2) at its ends; a larger a is narrower', () => {
    for (const a of [2.5, 3.5, 4.5]) {
      const w = windowCoefficients(`gaussian-${a}` as WindowFunctionId, 1025);
      expect(w[512]).toBeCloseTo(1, 6);
      expect(w[0]).toBeCloseTo(Math.exp(-(a * a) / 2), 6);
      expect(w[1024]).toBeCloseTo(w[0], 6);
    }
    expect(windowCoefficients('gaussian-4.5', 1025)[256]).toBeLessThan(windowCoefficients('gaussian-2.5', 1025)[256]);
  });

  it('a full-scale sine reads about 0 dB through a Gaussian window too', () => {
    for (const fn of ['gaussian-2.5', 'gaussian-3.5', 'gaussian-4.5'] as const) {
      const s = computeSpectrum(sine(1500, 1, 48000, 48000), 48000, 2048, fn);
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

// Zooming the level axis (2026-12-03): Option + scroll, or a scroll over the dB scale
describe('zooming the dB axis', () => {
  const start = { top: null, range: 96 };

  it('keeps the level under the pointer where it is', () => {
    // the graph's own top is 0 dB: the middle of a 96 dB graph is -48 dB
    const v = zoomDbView(start, 0, 0.5, 0.5);
    expect(v.range).toBeCloseTo(48, 6);
    expect(v.top).toBeCloseTo(-24, 6);
    // three quarters down is -72 dB, before and after
    const w = zoomDbView(start, 0, 0.75, 0.5);
    expect((w.top as number) - 0.75 * w.range).toBeCloseTo(-72, 6);
  });

  it('never rises above the graph\'s own top, and a view back at the top is the graph\'s own again', () => {
    const top = zoomDbView(start, 0, 0, 0.5);
    expect(top).toEqual({ top: null, range: 48 });
    const down = zoomDbView(start, 6, 0.5, 0.5); // a graph whose own top is +6 dB
    const out = zoomDbView(down, 6, 1, 4);
    expect(out.top).toBeNull();
  });

  it('shows no less than 12 dB and no more than 144, and never below the floor', () => {
    let v = start;
    for (let i = 0; i < 30; i++) v = zoomDbView(v, 0, 0.9, 0.5);
    expect(v.range).toBe(DB_MIN_RANGE);
    for (let i = 0; i < 30; i++) v = zoomDbView(v, 0, 0, 2);
    expect(v).toEqual({ top: null, range: DB_MAX_RANGE });
    // zoomed in low down, then out with the pointer at the top: the bottom stops at the floor
    const low = zoomDbView(start, 0, 1, 0.25); // -72 … -96
    const wide = zoomDbView(low, 0, 0, 4); // wants -72 … -168
    expect((wide.top as number) - wide.range).toBeGreaterThanOrEqual(-DB_MAX_RANGE - 1e-6);
  });

  it('the magnifier steps keep a zoomed view\'s top, held above the floor', () => {
    const low = zoomDbView(start, 0, 1, 0.25); // top -72, 24 dB
    expect(rangeDbView(low, 0, 48)).toEqual({ top: -72, range: 48 });
    expect(rangeDbView(low, 0, 144)).toEqual({ top: null, range: 144 });
    expect(rangeDbView(start, 0, 72)).toEqual({ top: null, range: 72 });
  });

  it('the graph\'s own axis is marked from its top; a zoomed one on round levels', () => {
    expect(dbAxisTicks(0, 96, 320, true)).toEqual([0, -12, -24, -36, -48, -60, -72, -84, -96]);
    expect(dbAxisTicks(6, 96, 320, true)[0]).toBe(6);
    const zoomed = dbAxisTicks(-21.7, 52.6, 320, false);
    expect(zoomed).toEqual([-24, -30, -36, -42, -48, -54, -60, -66, -72]);
    // closer than 24 dB the marks go finer than 3 dB
    const close = dbAxisTicks(-40.5, 12, 320, false);
    expect(close.every((d) => Number.isInteger(d) && d <= -40.5 && d >= -52.5)).toBe(true);
    expect(close.length).toBeGreaterThanOrEqual(6);
  });
});

describe('dragging a spectrum graph', () => {
  const start = { top: null, range: 96 };

  it('moves the dB axis by a share of what shows, between the graph\'s own top and its floor', () => {
    // a quarter of the graph toward the lower levels
    expect(panDbView(start, 0, -0.25)).toEqual({ top: -24, range: 96 });
    // never above the graph's own top
    expect(panDbView(start, 0, 0.25)).toEqual(start);
    // never below the floor: 144 dB under that top
    expect(panDbView(start, 0, -2)).toEqual({ top: -48, range: 96 });
    // back up at the top is the graph's own again
    expect(panDbView({ top: -24, range: 96 }, 0, 0.25)).toEqual({ top: null, range: 96 });
    // all 144 dB showing: nowhere to go
    expect(panDbView({ top: null, range: 144 }, 0, -0.5)).toEqual({ top: null, range: 144 });
  });

  it('says how much of the frequency axis shows', () => {
    const full = { min: 0, max: 24000 };
    expect(frequencyViewShare(full, full, true)).toBe(1);
    expect(frequencyViewShare({ min: 6000, max: 12000 }, full, true)).toBeCloseTo(0.25, 9);
    const log = { min: 10, max: 10000 };
    expect(frequencyViewShare({ min: 100, max: 1000 }, log, false)).toBeCloseTo(1 / 3, 9);
  });
});

describe('the dot climbs to the nearest summit of the drawn line', () => {
  const lineOf = (values: number[]) => (x: number) => values[x];

  it('walks uphill from the pointer to the top', () => {
    const line = [0, 1, 2, 5, 3, 2, 4, 6, 1];
    expect(climbToSummit(lineOf(line), 1, 8)).toEqual({ x: 3, value: 5 });
    expect(climbToSummit(lineOf(line), 4, 8)).toEqual({ x: 3, value: 5 });
    expect(climbToSummit(lineOf(line), 6, 8)).toEqual({ x: 7, value: 6 });
  });

  it('crosses flat steps: a zoomed-in curve is a staircase, and a step is not a summit', () => {
    //            0  1  2  3  4  5  6  7  8  9 10 11
    const line = [1, 1, 1, 3, 3, 3, 7, 7, 7, 4, 4, 4];
    // from the middle of a lower step, on either side, to the middle of the flat top
    expect(climbToSummit(lineOf(line), 1, 11)).toEqual({ x: 7, value: 7 });
    expect(climbToSummit(lineOf(line), 4, 11)).toEqual({ x: 7, value: 7 });
    expect(climbToSummit(lineOf(line), 10, 11)).toEqual({ x: 7, value: 7 });
    // anywhere on the flat top is its middle
    expect(climbToSummit(lineOf(line), 6, 11)).toEqual({ x: 7, value: 7 });
  });

  it('from a flat valley floor it goes to the nearer side', () => {
    //            0  1  2  3  4  5  6  7  8
    const line = [9, 9, 2, 2, 2, 2, 2, 8, 8];
    expect(climbToSummit(lineOf(line), 3, 8)).toEqual({ x: 0.5, value: 9 });
    expect(climbToSummit(lineOf(line), 5, 8)).toEqual({ x: 7.5, value: 8 });
  });

  it('a flat line has no summit to go to: the dot stays under the pointer', () => {
    expect(climbToSummit(() => -60, 3, 10)).toEqual({ x: 3, value: -60 });
  });
});

describe('the scrollbars of a zoomed graph', () => {
  const full = { min: 0, max: 24000 };

  it('the frequency bar: where what shows starts and how much of the axis it is, and back', () => {
    expect(frequencyViewSpan({ min: 6000, max: 12000 }, full, true)).toEqual({ start: 0.25, share: 0.25 });
    expect(frequencyViewAt(0.5, 0.25, full, true)).toEqual({ min: 12000, max: 18000 });
    // never past either end
    expect(frequencyViewAt(0.9, 0.25, full, true)).toEqual({ min: 18000, max: 24000 });
    expect(frequencyViewAt(-1, 0.25, full, true)).toEqual({ min: 0, max: 6000 });
    // on a log axis the bar is in decades
    const log = { min: 10, max: 10000 };
    const span = frequencyViewSpan({ min: 100, max: 1000 }, log, false);
    expect(span.start).toBeCloseTo(1 / 3, 9);
    expect(span.share).toBeCloseTo(1 / 3, 9);
  });

  it('the level bar: the 144 dB under the graph\'s own top', () => {
    expect(dbViewSpan({ top: null, range: 48 }, 0)).toEqual({ start: 0, share: 48 / 144 });
    expect(dbViewSpan({ top: -24, range: 48 }, 0)).toEqual({ start: 24 / 144, share: 48 / 144 });
    expect(scrollDbView({ top: null, range: 48 }, 0, 0.5)).toEqual({ top: -72, range: 48 });
    // never below the floor, and back at the top is the graph's own again
    expect(scrollDbView({ top: null, range: 48 }, 0, 1)).toEqual({ top: -96, range: 48 });
    expect(scrollDbView({ top: -72, range: 48 }, 0, 0)).toEqual({ top: null, range: 48 });
  });
});
