/**
 * PLOT SPECTRUM's maths (2026-11-16, the Figma "Plot spectrum" flow in
 * 44 - Analyzers): Audacity 3's Frequency Analysis "Spectrum" algorithm —
 * the selection cut into windows of `size` samples, half overlapped, each
 * windowed and FFT'd, the power averaged (Welch), shown in dB.
 */

export type WindowFunctionId =
  | 'rectangular' | 'bartlett' | 'hamming' | 'hann' | 'blackman' | 'blackman-harris' | 'welch'
  | 'gaussian-2.5' | 'gaussian-3.5' | 'gaussian-4.5';

/** Audacity 3's window list, in its order — the three Gaussians since
 *  2026-12-08 (the Plot Spectrum spec, AC5; left out until then) */
export const WINDOW_FUNCTIONS: { id: WindowFunctionId; label: string }[] = [
  { id: 'rectangular', label: 'Rectangular window' },
  { id: 'bartlett', label: 'Bartlett window' },
  { id: 'hamming', label: 'Hamming window' },
  { id: 'hann', label: 'Hann window' },
  { id: 'blackman', label: 'Blackman window' },
  { id: 'blackman-harris', label: 'Blackman-Harris window' },
  { id: 'welch', label: 'Welch window' },
  { id: 'gaussian-2.5', label: 'Gaussian window (a=2.5)' },
  { id: 'gaussian-3.5', label: 'Gaussian window (a=3.5)' },
  { id: 'gaussian-4.5', label: 'Gaussian window (a=4.5)' },
];

/** Audacity 3's sizes, 128 to 131,072 (the spec's AC6, 2026-12-08; 65,536 was the top until then) */
export const SPECTRUM_SIZES = [128, 256, 512, 1024, 2048, 4096, 8192, 16384, 32768, 65536, 131072];

/** Audacity 3's algorithms; only Spectrum is built — the others dim */
export type SpectrumAlgorithmId = 'spectrum' | 'std-autocorrelation' | 'cuberoot-autocorrelation' | 'enhanced-autocorrelation' | 'cepstrum';

export const SPECTRUM_ALGORITHMS: { id: SpectrumAlgorithmId; label: string; built: boolean }[] = [
  { id: 'spectrum', label: 'Spectrum', built: true },
  { id: 'std-autocorrelation', label: 'Standard autocorrelation', built: true },
  { id: 'cuberoot-autocorrelation', label: 'Cuberoot autocorrelation', built: true },
  { id: 'enhanced-autocorrelation', label: 'Enhanced autocorrelation', built: true },
  { id: 'cepstrum', label: 'Cepstrum', built: true },
];

/** The four that are not a spectrum: plotted over LAG (seconds), on a linear level */
export function isCorrelation(alg: SpectrumAlgorithmId): boolean {
  return alg !== 'spectrum';
}

export function windowCoefficients(fn: WindowFunctionId, n: number): Float32Array {
  const w = new Float32Array(n);
  const m = n - 1 || 1;
  for (let i = 0; i < n; i++) {
    const x = i / m;
    switch (fn) {
      case 'rectangular': w[i] = 1; break;
      case 'bartlett': w[i] = 1 - Math.abs(2 * x - 1); break;
      case 'hamming': w[i] = 0.54 - 0.46 * Math.cos(2 * Math.PI * x); break;
      case 'hann': w[i] = 0.5 - 0.5 * Math.cos(2 * Math.PI * x); break;
      case 'blackman': w[i] = 0.42 - 0.5 * Math.cos(2 * Math.PI * x) + 0.08 * Math.cos(4 * Math.PI * x); break;
      case 'blackman-harris':
        w[i] = 0.35875 - 0.48829 * Math.cos(2 * Math.PI * x) + 0.14128 * Math.cos(4 * Math.PI * x) - 0.01168 * Math.cos(6 * Math.PI * x);
        break;
      case 'welch': w[i] = 1 - (2 * x - 1) ** 2; break;
      // Audacity 3's Gaussian: exp(-2a² (x − ½)²) — 1 in the middle, exp(-a²/2) at the ends
      case 'gaussian-2.5': w[i] = Math.exp(-2 * 2.5 * 2.5 * (x - 0.5) ** 2); break;
      case 'gaussian-3.5': w[i] = Math.exp(-2 * 3.5 * 3.5 * (x - 0.5) ** 2); break;
      case 'gaussian-4.5': w[i] = Math.exp(-2 * 4.5 * 4.5 * (x - 0.5) ** 2); break;
    }
  }
  return w;
}

/** In-place radix-2 FFT; `re.length` must be a power of two */
export function fft(re: Float64Array, im: Float64Array): void {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [re[i], re[j]] = [re[j], re[i]];
      [im[i], im[j]] = [im[j], im[i]];
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len;
    const wr = Math.cos(ang);
    const wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let cr = 1;
      let ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const a = i + k;
        const b = a + len / 2;
        const tr = re[b] * cr - im[b] * ci;
        const ti = re[b] * ci + im[b] * cr;
        re[b] = re[a] - tr;
        im[b] = im[a] - ti;
        re[a] += tr;
        im[a] += ti;
        const nr = cr * wr - ci * wi;
        ci = cr * wi + ci * wr;
        cr = nr;
      }
    }
  }
}

export interface Spectrum {
  /** Hz per bin; bin k is at k × binHz */
  binHz: number;
  /** dB per bin, 0 … size/2 (bin 0 is DC) */
  db: Float32Array;
}

/** The floor a silent bin reads */
export const SPECTRUM_FLOOR_DB = -150;

/**
 * The averaged power spectrum of `samples`, in dB. Scaled so a full-scale
 * sine reads about 0 dB at its frequency, whatever the window. A selection
 * shorter than `size` is zero-padded into one window.
 */
export function computeSpectrum(samples: Float32Array, sampleRate: number, size: number, fn: WindowFunctionId): Spectrum {
  const half = size / 2;
  const power = new Float64Array(half + 1);
  const win = windowCoefficients(fn, size);
  let winSum = 0;
  for (let i = 0; i < size; i++) winSum += win[i];
  const re = new Float64Array(size);
  const im = new Float64Array(size);
  const hop = half;
  let windows = 0;
  for (let start = 0; windows === 0 || start + size <= samples.length; start += hop) {
    for (let i = 0; i < size; i++) {
      re[i] = (samples[start + i] ?? 0) * win[i];
      im[i] = 0;
    }
    fft(re, im);
    for (let k = 0; k <= half; k++) power[k] += re[k] * re[k] + im[k] * im[k];
    windows++;
    if (start + size >= samples.length) break;
  }
  // amplitude of a sine of amplitude A at bin k ≈ A × winSum / 2
  const scale = 2 / winSum;
  const db = new Float32Array(half + 1);
  for (let k = 0; k <= half; k++) {
    const amp = Math.sqrt(power[k] / windows) * scale;
    db[k] = amp > 0 ? Math.max(SPECTRUM_FLOOR_DB, 20 * Math.log10(amp)) : SPECTRUM_FLOOR_DB;
  }
  return { binHz: sampleRate / size, db };
}

/**
 * THE OTHER FOUR ALGORITHMS (2026-12-08, the spec's AC4), Audacity 3.7.9's
 * SpectrumAnalyst: each window of Size, half overlapped and windowed, is
 * FFT'd; the power is then
 *  - Standard autocorrelation: square-rooted and FFT'd again (the real part),
 *  - Cuberoot / Enhanced autocorrelation: cube-rooted (Tolonen and
 *    Karjalainen's recommendation) and FFT'd again,
 *  - Cepstrum: logged (floored at 1e-20 × size²) and inverse-FFT'd,
 * averaged over the windows. Enhanced then clips at zero, subtracts the
 * time-doubled copy (linearly interpolated) and clips again — the peak at
 * twice the period goes. The result is half a window of LAGS: the same
 * `Spectrum` shape with `binHz` = seconds per lag (1 / rate) and `db` the
 * plain values. The transforms are unnormalised, as Audacity 3's are; how
 * its absolute values compare with these is not yet checked.
 */
export function computeAnalysis(samples: Float32Array, sampleRate: number, size: number, fn: WindowFunctionId, alg: SpectrumAlgorithmId): Spectrum {
  if (alg === 'spectrum') return computeSpectrum(samples, sampleRate, size, fn);
  const half = size / 2;
  const sum = new Float64Array(half);
  const win = windowCoefficients(fn, size);
  const re = new Float64Array(size);
  const im = new Float64Array(size);
  const minPower = 1e-20 * size * size;
  let windows = 0;
  for (let start = 0; windows === 0 || start + size <= samples.length; start += half) {
    for (let i = 0; i < size; i++) {
      re[i] = (samples[start + i] ?? 0) * win[i];
      im[i] = 0;
    }
    fft(re, im);
    for (let i = 0; i < size; i++) {
      const power = re[i] * re[i] + im[i] * im[i];
      re[i] = alg === 'std-autocorrelation' ? Math.sqrt(power)
        : alg === 'cepstrum' ? Math.log(Math.max(power, minPower))
          : Math.cbrt(power);
      im[i] = 0;
    }
    // the input is real and even, so the second transform's direction does
    // not change its real part (an inverse would also divide by the size)
    fft(re, im);
    for (let i = 0; i < half; i++) sum[i] += alg === 'cepstrum' ? re[i] / size : re[i];
    windows++;
    if (start + size >= samples.length) break;
  }
  const values = new Float32Array(half);
  for (let i = 0; i < half; i++) values[i] = sum[i] / windows;
  if (alg === 'enhanced-autocorrelation') {
    for (let i = 0; i < half; i++) if (values[i] < 0) values[i] = 0;
    const clipped = Float32Array.from(values);
    for (let i = 0; i < half; i++) {
      values[i] -= i % 2 === 0 ? clipped[i / 2] : (clipped[(i - 1) / 2] + clipped[Math.min(half - 1, (i + 1) / 2)]) / 2;
      if (values[i] < 0) values[i] = 0;
    }
  }
  return { binHz: 1 / sampleRate, db: values };
}

/**
 * THE READOUT STEPS ASIDE (2026-12-08, "a lot of the time the dot is being
 * blocked by the current and peak value indicators"): the readout is pinned
 * 10px / 8px into the graph's top-left corner; a point (the peak dot, the
 * pointer) within 8px of its box is under it, and the readout moves to the
 * bottom-left corner while one is. `width` / `height` are the readout's
 * measured size (an estimate before it is measured).
 */
export const READOUT_INSET = { left: 10, top: 8 };
export function underReadout(x: number, y: number, width: number, height: number, margin = 8): boolean {
  return x >= READOUT_INSET.left - margin && x <= READOUT_INSET.left + width + margin
    && y >= READOUT_INSET.top - margin && y <= READOUT_INSET.top + height + margin;
}

/** Round steps (1, 2 or 5 × a power of ten) at least `gapPx` apart across `px`, on any stretch */
export function linearTicks(min: number, max: number, px: number, gapPx: number): number[] {
  if (!(max > min) || px <= 0) return [];
  const span = max - min;
  const raw = (span * gapPx) / px;
  const pow = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 5, 10].map((m) => m * pow).find((st) => st >= raw - 1e-15) ?? 10 * pow;
  const ticks: number[] = [];
  for (let n = Math.ceil(min / step - 1e-9); n * step <= max + 1e-12; n++) {
    // rounded to the step's own precision, so 0.1 + 0.2 reads 0.3
    ticks.push(Number((n * step).toPrecision(12)));
  }
  return ticks;
}

/** The dB at a frequency, read between the two bins either side */
export function spectrumDbAt(spectrum: Spectrum, hz: number): number {
  const x = hz / spectrum.binHz;
  const k = Math.floor(x);
  if (k < 0) return spectrum.db[0];
  if (k >= spectrum.db.length - 1) return spectrum.db[spectrum.db.length - 1];
  const f = x - k;
  return spectrum.db[k] * (1 - f) + spectrum.db[k + 1] * f;
}

/**
 * A peak at bin k, refined between bins by a parabola through it and its
 * two neighbours (Audacity 3's Frequency Analysis does the same for its
 * Peak readout), so the frequency is not stuck to the bin grid.
 */
export function refinePeak(spectrum: Spectrum, k: number): { hz: number; db: number } {
  const { db, binHz } = spectrum;
  if (k <= 0 || k >= db.length - 1) return { hz: k * binHz, db: db[k] };
  const a = db[k - 1];
  const b = db[k];
  const c = db[k + 1];
  const denom = a - 2 * b + c;
  if (denom >= 0) return { hz: k * binHz, db: b };
  const p = Math.max(-0.5, Math.min(0.5, (0.5 * (a - c)) / denom));
  return { hz: (k + p) * binHz, db: b - 0.25 * (a - c) * p };
}

/**
 * The frequency grid for a graph `widthPx` wide (2026-11-16, "as modal
 * gets wider, more grid lines and frequencies should show up"): on a LOG
 * scale the multiples of each decade, denser as the decades get room —
 * 1·2·5, then 1·2·3·5·7, then every 1–9; on a LINEAR scale the nicest step
 * that keeps lines about 40px apart. LABELS go on as many lines as fit
 * MIN_LABEL_GAP_PX apart, decades first, then 5s, 2s, the rest.
 */
const MIN_LABEL_GAP_PX = 44;
/** 1 · 2 · 5 steps, for an axis zoomed in past what a decade's multiples can mark */
const NICE_STEPS = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000, 5000, 10000];
export function frequencyTicks(fMin: number, fMax: number, linear: boolean, widthPx: number): { grid: number[]; labels: number[] } {
  const view = { min: fMin, max: fMax };
  const xOf = (hz: number) => frequencyToAxis(hz, view, linear) * widthPx;
  const every = (step: number) => {
    const lines: number[] = [];
    for (let h = Math.ceil(fMin / step) * step; h < fMax; h += step) if (h > fMin) lines.push(h);
    return lines;
  };
  const byStep = (step: number) => (h: number) => {
    const n = Math.round(h / step);
    return n % 10 === 0 ? 0 : n % 5 === 0 ? 1 : n % 2 === 0 ? 2 : 3;
  };
  // a zoomed axis has longer labels ("1.02kHz"): they take the room they need
  const labelWidth = (h: number) => (formatHzTick(h).length + 2) * 6;
  let grid: number[] = [];
  let priority: (hz: number) => number;
  if (linear) {
    const steps = [1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000, 2000, 2500, 5000, 10000];
    const step = steps.find((st) => (st / (fMax - fMin)) * widthPx >= 40) ?? 10000;
    grid = every(step);
    priority = (h) => (h % (step * 4) === 0 ? 0 : h % (step * 2) === 0 ? 1 : 2);
  } else {
    const perDecade = widthPx / Math.log10(fMax / fMin);
    const mults = perDecade >= 320 ? [1, 2, 3, 4, 5, 6, 7, 8, 9] : perDecade >= 170 ? [1, 2, 3, 5, 7] : perDecade >= 90 ? [1, 2, 5] : [1, 3];
    for (let d = 10 ** Math.floor(Math.log10(fMin)); d < fMax; d *= 10) {
      for (const m of mults) {
        const h = m * d;
        if (h > fMin && h < fMax) grid.push(h);
      }
    }
    const lead = (h: number) => Math.round(h / 10 ** Math.floor(Math.log10(h) + 1e-9));
    priority = (h) => [1, 5, 2, 3, 4, 6, 7, 8, 9].indexOf(lead(h));
    // ZOOMED IN (2026-12-03), a decade's multiples run out — 880 to 1130 Hz
    // holds two of them — so the axis is marked in even steps instead, the
    // finest that keeps the lines 40px apart where the log axis packs them
    // tightest (its top); whichever marks more lines is used
    const least = fMax * (10 ** (40 / perDecade) - 1);
    const step = NICE_STEPS.find((st) => st >= least) ?? NICE_STEPS[NICE_STEPS.length - 1];
    const even = every(step);
    if (even.length > grid.length) {
      grid = even;
      priority = byStep(step);
    }
  }
  grid = grid.filter((h) => xOf(h) > 0 && xOf(h) < widthPx);
  const placed: number[] = [];
  for (const h of [...grid].sort((a, b) => priority(a) - priority(b) || a - b)) {
    const x = xOf(h);
    if (x < 14 || x > widthPx - 14) continue;
    if (placed.every((p) => Math.abs(xOf(p) - x) >= Math.max(MIN_LABEL_GAP_PX, (labelWidth(p) + labelWidth(h)) / 2 + 8))) placed.push(h);
  }
  return { grid, labels: placed.sort((a, b) => a - b) };
}

// ── the dot on the nearest peak ──

/**
 * THE DOT SNAPS TO THE NEAREST PEAK (2026-11-17, Audacity 3's; 2026-12-03,
 * "the dot that sits on the curve should snap to the nearest peak like in
 * AU3. Can we bring that back?"): from the pointer's column, walk uphill
 * along the drawn line (`valueAt(x)`, x from 0 to `width`) to the summit.
 *
 * FLAT STEPS ARE CROSSED. Zoomed in, a bin is many columns wide and the
 * line is a staircase; the first cut compared a column with its two
 * neighbours only, found them equal and stopped where it stood, so the
 * dot rode along under the pointer. A stretch of equal columns is one
 * step: it is left for whichever side is higher (from a flat valley floor,
 * the side nearer the pointer), and a step with nothing higher beside it
 * is the summit — the dot sits on its MIDDLE, which is the bin's own
 * frequency. A line flat from end to end has no summit: the dot stays
 * under the pointer.
 */
export function climbToSummit(valueAt: (x: number) => number, x0: number, width: number): { x: number; value: number } {
  const start = Math.max(0, Math.min(width, Math.round(x0)));
  let px = start;
  let value = valueAt(px);
  for (let guard = 0; guard <= width; guard++) {
    let from = px;
    while (from > 0 && valueAt(from - 1) === value) from--;
    let to = px;
    while (to < width && valueAt(to + 1) === value) to++;
    const left = from > 0 ? valueAt(from - 1) : -Infinity;
    const right = to < width ? valueAt(to + 1) : -Infinity;
    if (left <= value && right <= value) {
      return { x: from === 0 && to === width ? start : (from + to) / 2, value };
    }
    const goLeft = left > value && right > value
      ? (px - from === to - px ? left >= right : px - from < to - px)
      : left > value;
    if (goLeft) { px = from - 1; value = left; } else { px = to + 1; value = right; }
  }
  return { x: px, value };
}

// ── zooming the frequency axis (2026-12-03) ──

/** The stretch of the frequency axis a graph shows, in Hz */
export interface FrequencyView { min: number; max: number }

/** The closest zoom: a 32nd of the whole axis, in the axis's own scale */
export const MAX_FREQUENCY_ZOOM = 32;

/** Where `hz` sits along an axis showing `view`: 0 its start, 1 its end */
export function frequencyToAxis(hz: number, view: FrequencyView, linear: boolean): number {
  return linear
    ? (hz - view.min) / (view.max - view.min)
    : Math.log10(Math.max(hz, view.min) / view.min) / Math.log10(view.max / view.min);
}

/** The frequency at `t` (0–1) along an axis showing `view` */
export function axisToFrequency(t: number, view: FrequencyView, linear: boolean): number {
  return linear
    ? view.min + t * (view.max - view.min)
    : view.min * 10 ** (t * Math.log10(view.max / view.min));
}

/** `view` as a start and a share of the WHOLE axis, both 0–1 */
export function frequencyViewSpan(view: FrequencyView, full: FrequencyView, linear: boolean): { start: number; share: number } {
  return viewOnAxis(view, full, linear);
}

/** The stretch that starts at `start` and shows `share` of the whole axis (both 0–1), held inside it — the scrollbar's move */
export function frequencyViewAt(start: number, share: number, full: FrequencyView, linear: boolean): FrequencyView {
  return viewFromAxis(start, share, full, linear);
}

function viewOnAxis(view: FrequencyView, full: FrequencyView, linear: boolean): { start: number; share: number } {
  const start = Math.min(1, Math.max(0, frequencyToAxis(Math.max(view.min, full.min), full, linear)));
  const end = Math.min(1, Math.max(start, frequencyToAxis(Math.min(view.max, full.max), full, linear)));
  return { start, share: end - start };
}

function viewFromAxis(start: number, share: number, full: FrequencyView, linear: boolean): FrequencyView {
  if (share >= 1 - 1e-9) return full;
  const from = Math.min(1 - share, Math.max(0, start));
  return { min: axisToFrequency(from, full, linear), max: axisToFrequency(from + share, full, linear) };
}

/**
 * Zoom the axis about `anchor` (0–1 across the graph — the pointer): what
 * shows becomes `factor` times as much (under 1 = in), and the frequency
 * under the anchor stays under it. Never more than the whole axis (which
 * comes back as `full` itself), never less than a MAX_FREQUENCY_ZOOM-th.
 */
export function zoomFrequencyView(view: FrequencyView, full: FrequencyView, linear: boolean, anchor: number, factor: number): FrequencyView {
  const { start, share } = viewOnAxis(view, full, linear);
  const next = Math.min(1, Math.max(1 / MAX_FREQUENCY_ZOOM, share * factor));
  if (next === share) return share >= 1 - 1e-9 ? full : view;
  const at = start + anchor * share;
  return viewFromAxis(at - anchor * next, next, full, linear);
}

/** How much of the whole axis `view` shows, in the axis's own scale: 1 = all of it */
export function frequencyViewShare(view: FrequencyView, full: FrequencyView, linear: boolean): number {
  return viewOnAxis(view, full, linear).share;
}

/** Move along a zoomed axis by `by` of what shows (positive = higher), stopping at the ends */
export function panFrequencyView(view: FrequencyView, full: FrequencyView, linear: boolean, by: number): FrequencyView {
  const { start, share } = viewOnAxis(view, full, linear);
  if (share >= 1 - 1e-9) return full;
  return viewFromAxis(start + by * share, share, full, linear);
}

// ── zooming the level axis (2026-12-03) ──

/**
 * The stretch of the dB axis a graph shows: `range` dB down from `top`.
 * A null top is the graph's OWN (full scale on the live analyzer, the
 * loudest curve in Plot spectrum) — it goes on following it.
 */
export interface DbView { top: number | null; range: number }

/** The closest and the widest a dB axis goes (the widest is the magnifiers' 144) */
export const DB_MIN_RANGE = 12;
export const DB_MAX_RANGE = 144;

/** A view held under the graph's own top and above its floor, DB_MAX_RANGE below that top */
function heldDbView(top: number, range: number, ownTop: number): DbView {
  const held = Math.max(ownTop - DB_MAX_RANGE + range, Math.min(ownTop, top));
  return { top: held >= ownTop - 1e-6 ? null : held, range };
}

/**
 * Zoom the dB axis about `anchor` (0 the graph's top edge, 1 its bottom —
 * the pointer): what shows becomes `factor` times as much (under 1 = in)
 * and the level under the anchor stays under it.
 */
export function zoomDbView(view: DbView, ownTop: number, anchor: number, factor: number): DbView {
  const top = view.top ?? ownTop;
  const range = Math.min(DB_MAX_RANGE, Math.max(DB_MIN_RANGE, view.range * factor));
  if (range === view.range) return view;
  const at = top - anchor * view.range;
  return heldDbView(at + anchor * range, range, ownTop);
}

/**
 * Move the dB axis by `by` of what shows (positive = toward the higher
 * levels), held between the graph's own top and its floor. A drag passes
 * the view at the PRESS and the pointer's whole travel, so going past an
 * end and back returns to where it began.
 */
export function panDbView(view: DbView, ownTop: number, by: number): DbView {
  if (view.range >= DB_MAX_RANGE) return view;
  return heldDbView((view.top ?? ownTop) + by * view.range, view.range, ownTop);
}

/** `view` as a start and a share of the whole level axis — the DB_MAX_RANGE under the graph's own top — both 0–1 */
export function dbViewSpan(view: DbView, ownTop: number): { start: number; share: number } {
  return { start: (ownTop - (view.top ?? ownTop)) / DB_MAX_RANGE, share: view.range / DB_MAX_RANGE };
}

/** The same range, starting `start` (0–1) down the whole level axis — the scrollbar's move */
export function scrollDbView(view: DbView, ownTop: number, start: number): DbView {
  return heldDbView(ownTop - start * DB_MAX_RANGE, view.range, ownTop);
}

/** The magnifier buttons' step: another range, the top kept where it is */
export function rangeDbView(view: DbView, ownTop: number, range: number): DbView {
  return heldDbView(view.top ?? ownTop, range, ownTop);
}

/**
 * The dB lines of a graph `heightPx` tall, about 22px apart or more. The
 * graph's OWN axis is marked down from its top (as it always was); a
 * zoomed one, whose top is wherever the pointer left it, on round levels —
 * and finer than 3 dB once it shows less than 24.
 */
export function dbAxisTicks(top: number, range: number, heightPx: number, own: boolean): number[] {
  const steps = range < 24 ? [1, 2, 3, 6, 12, 24] : [3, 6, 12, 24];
  const step = steps.find((st) => (st / range) * heightPx >= 22) ?? 24;
  const ticks: number[] = [];
  const first = own ? top : Math.floor(top / step) * step;
  for (let d = first; d >= top - range - 1e-9; d -= step) ticks.push(d);
  return ticks;
}

/** "500", "1k", "1.5k", "20k" — the axis's compact labels */
export function formatHzTick(hz: number): string {
  return hz >= 1000 ? `${+(hz / 1000).toFixed(2)}k` : `${hz}`;
}

const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

/** "A4" for 440 Hz — the nearest equal-tempered note (Audacity 3 shows it beside the frequency) */
export function noteName(hz: number): string {
  if (!(hz > 0)) return '';
  const midi = Math.round(69 + 12 * Math.log2(hz / 440));
  return `${NOTE_NAMES[((midi % 12) + 12) % 12]}${Math.floor(midi / 12) - 1}`;
}

export function formatHz(hz: number): string {
  if (hz >= 1000) return `${(hz / 1000).toFixed(hz >= 10000 ? 1 : 2)} kHz`;
  return `${Math.round(hz)} Hz`;
}

/** "0:05:00.25" — h:mm:ss.cc */
export function formatPlotTime(seconds: number): string {
  const s = Math.max(0, seconds);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  return `${h}:${String(m).padStart(2, '0')}:${sec.toFixed(2).padStart(5, '0')}`;
}

/** "30.00 s" */
export function formatPlotDuration(seconds: number): string {
  return `${Math.max(0, seconds).toFixed(2)} s`;
}

/**
 * THE LIVE SPECTRUM (2026-12-03, the real-time spectrum analyzer): Plot
 * spectrum's maths one window at a time — the newest `size` samples,
 * windowed and FFT'd on every frame, scaled the same (a full-scale sine
 * reads about 0 dB) so a live curve and a plotted one agree.
 *
 * A raw frame flickers, so each bin has BALLISTICS, in power: it rises to
 * a louder reading over `LIVE_ATTACK_MS` and falls over `LIVE_RELEASE_MS`
 * (an even fall in dB, about 29 dB a second), and `peakDb` keeps the
 * highest each bin has read since `reset()` — the Hold peaks line.
 * Everything is allocated once: a frame allocates nothing.
 */
export const LIVE_ATTACK_MS = 30;
export const LIVE_RELEASE_MS = 150;

export interface LiveSpectrum extends Spectrum {
  size: number;
  /** the highest each bin has read since the last reset */
  peakDb: Float32Array;
  /** analyse the newest `size` samples, `dtSeconds` after the frame before */
  push(samples: Float32Array, dtSeconds: number): void;
  /** forget the ballistics and the held peaks */
  reset(): void;
}

export function createLiveSpectrum(sampleRate: number, size: number, fn: WindowFunctionId): LiveSpectrum {
  const half = size / 2;
  const win = windowCoefficients(fn, size);
  let winSum = 0;
  for (let i = 0; i < size; i++) winSum += win[i];
  // a sine of amplitude A reads A × winSum / 2 at its bin
  const scaleDb = 20 * Math.log10(2 / winSum);
  const floorPower = 10 ** ((SPECTRUM_FLOOR_DB - scaleDb) / 10);
  const re = new Float64Array(size);
  const im = new Float64Array(size);
  const power = new Float64Array(half + 1).fill(floorPower);
  const db = new Float32Array(half + 1).fill(SPECTRUM_FLOOR_DB);
  const peakDb = new Float32Array(half + 1).fill(SPECTRUM_FLOOR_DB);
  return {
    size,
    binHz: sampleRate / size,
    db,
    peakDb,
    push(samples, dtSeconds) {
      for (let i = 0; i < size; i++) {
        re[i] = (samples[i] ?? 0) * win[i];
        im[i] = 0;
      }
      fft(re, im);
      const dtMs = Math.max(0, dtSeconds * 1000);
      const up = 1 - Math.exp(-dtMs / LIVE_ATTACK_MS);
      const down = 1 - Math.exp(-dtMs / LIVE_RELEASE_MS);
      for (let k = 0; k <= half; k++) {
        const now = Math.max(floorPower, re[k] * re[k] + im[k] * im[k]);
        const was = power[k];
        const next = was + (now - was) * (now > was ? up : down);
        power[k] = next;
        const value = Math.max(SPECTRUM_FLOOR_DB, 10 * Math.log10(next) + scaleDb);
        db[k] = value;
        if (value > peakDb[k]) peakDb[k] = value;
      }
    },
    reset() {
      power.fill(floorPower);
      db.fill(SPECTRUM_FLOOR_DB);
      peakDb.fill(SPECTRUM_FLOOR_DB);
    },
  };
}

/**
 * Which bins fall in each pixel column of a graph `widthPx` wide: column x
 * draws the loudest of bins lo[x] … hi[x], or — where a bin is wider than
 * a column, at the low end of a log scale — reads between bins at at[x] Hz
 * (hi[x] is then below lo[x]). Worked out once per size, width and scale,
 * so a frame is one pass over the bins.
 */
export interface SpectrumColumns {
  lo: Int32Array;
  hi: Int32Array;
  at: Float32Array;
}

export function spectrumColumns(bins: number, binHz: number, widthPx: number, xToHz: (x: number) => number): SpectrumColumns {
  const lo = new Int32Array(widthPx + 1);
  const hi = new Int32Array(widthPx + 1);
  const at = new Float32Array(widthPx + 1);
  for (let x = 0; x <= widthPx; x++) {
    const from = xToHz(x);
    const to = xToHz(x + 1);
    const k0 = Math.max(1, Math.floor(from / binHz));
    const k1 = Math.min(bins - 1, Math.ceil(to / binHz));
    at[x] = from;
    if (k1 <= k0) {
      lo[x] = 0;
      hi[x] = -1;
    } else {
      lo[x] = k0;
      hi[x] = k1;
    }
  }
  return { lo, hi, at };
}

/** The dB a column draws: Plot spectrum's rule, the loudest bin in it */
export function columnDb(spectrum: Spectrum, values: Float32Array, columns: SpectrumColumns, x: number): number {
  const k0 = columns.lo[x];
  const k1 = columns.hi[x];
  if (k1 < k0) {
    const pos = columns.at[x] / spectrum.binHz;
    const k = Math.floor(pos);
    if (k < 0) return values[0];
    if (k >= values.length - 1) return values[values.length - 1];
    const f = pos - k;
    return values[k] * (1 - f) + values[k + 1] * f;
  }
  let best = values[k0];
  for (let k = k0 + 1; k <= k1; k++) if (values[k] > best) best = values[k];
  return best;
}

/** The bin `columnDb` draws in column `x` — the loudest of the column's
 *  bins — or -1 for a column narrower than a bin (drawn between two). For
 *  the PEAK reading (2026-12-08): the summit's bin, refined by `refinePeak` */
export function columnBin(values: Float32Array, columns: SpectrumColumns, x: number): number {
  const k0 = columns.lo[x];
  const k1 = columns.hi[x];
  if (k1 < k0) return -1;
  let best = k0;
  for (let k = k0 + 1; k <= k1; k++) if (values[k] > values[best]) best = k;
  return best;
}
