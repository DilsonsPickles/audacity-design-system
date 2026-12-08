import { WINDOW_FUNCTIONS, SPECTRUM_SIZES, SPECTRUM_ALGORITHMS, isCorrelation, type Spectrum, type WindowFunctionId, type SpectrumAlgorithmId } from './spectrum';

/**
 * THE PLOT SPECTRUM FILE (2026-12-08, the spec's AC14 and its import row):
 * Export writes Audacity 3.7.9's text format — for a spectrum
 * "Frequency (Hz)" and "Level (dB)" separated by a tab, one row per bin from
 * 1 to size/2 − 1 (Audacity 3 leaves out DC and Nyquist, its issue #2961);
 * for the four correlations "Lag (seconds)", "Frequency (Hz)" (1 / lag) and
 * "Level", lags 1 to size/2 − 1 — six decimals — with the settings the curve
 * was plotted with ABOVE it, in lines that start with '#', so Import can
 * label the curve and set the window to match. Import also reads a plain
 * Audacity 3 file, with no settings; a plain correlation file does not say
 * which of the four it is, and reads as Standard autocorrelation.
 */
export const SPECTRUM_FILE_HEADER = 'Frequency (Hz)\tLevel (dB)';
export const CORRELATION_FILE_HEADER = 'Lag (seconds)\tFrequency (Hz)\tLevel';

export interface SpectrumFileMeta {
  sampleRate: number;
  size: number;
  /** the algorithm; a spectrum when not said */
  algorithm?: SpectrumAlgorithmId;
  /** unknown for a plain Audacity 3 file brought in by Import: no Function line then */
  windowFn?: WindowFunctionId;
  linear: boolean;
  track?: string;
  startTime?: number;
  endTime?: number;
}

export interface SpectrumFileRead {
  spectrum: Spectrum;
  sampleRate: number;
  /** the settings the file names; a plain Audacity 3 spectrum names none, a
   *  plain correlation only its (assumed) algorithm */
  settings: { algorithm?: SpectrumAlgorithmId; size?: number; windowFn?: WindowFunctionId; linear?: boolean };
  track?: string;
  startTime?: number;
  endTime?: number;
}

const NOT_A_SPECTRUM = 'This file isn’t a Plot spectrum export';

export function spectrumExportText(spectrum: Spectrum, meta: SpectrumFileMeta): string {
  const algorithm = meta.algorithm ?? 'spectrum';
  const correlation = isCorrelation(algorithm);
  const fn = WINDOW_FUNCTIONS.find((w) => w.id === meta.windowFn)?.label;
  const lines = [
    '# Audacity Plot spectrum',
    `# Algorithm: ${SPECTRUM_ALGORITHMS.find((a) => a.id === algorithm)?.label ?? 'Spectrum'}`,
    ...(fn ? [`# Function: ${fn}`] : []),
    `# Size: ${meta.size}`,
    // a correlation's lag axis is always linear: no Axis line
    ...(correlation ? [] : [`# Axis: ${meta.linear ? 'Linear frequency' : 'Log frequency'}`]),
    `# Sample rate (Hz): ${meta.sampleRate}`,
  ];
  if (meta.track !== undefined) lines.push(`# Track: ${meta.track}`);
  if (meta.startTime !== undefined) lines.push(`# Start (s): ${meta.startTime.toFixed(6)}`);
  if (meta.endTime !== undefined) lines.push(`# End (s): ${meta.endTime.toFixed(6)}`);
  if (correlation) {
    lines.push(CORRELATION_FILE_HEADER);
    for (let k = 1; k < spectrum.db.length; k++) {
      const lag = k * spectrum.binHz;
      lines.push(`${lag.toFixed(6)}\t${(1 / lag).toFixed(6)}\t${spectrum.db[k].toFixed(6)}`);
    }
  } else {
    lines.push(SPECTRUM_FILE_HEADER);
    for (let k = 1; k < spectrum.db.length - 1; k++) {
      lines.push(`${(k * spectrum.binHz).toFixed(6)}\t${spectrum.db[k].toFixed(6)}`);
    }
  }
  return `${lines.join('\n')}\n`;
}

export function parseSpectrumFile(text: string): SpectrumFileRead | { error: string } {
  const fields = new Map<string, string>();
  const xs: number[] = [];
  const values: number[] = [];
  let kind: 'spectrum' | 'correlation' | null = null;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (line === '') continue;
    if (line.startsWith('#')) {
      const at = line.indexOf(':');
      if (at > 0) fields.set(line.slice(1, at).trim().toLowerCase(), line.slice(at + 1).trim());
      continue;
    }
    if (kind === null) {
      if (/^lag/i.test(line)) kind = 'correlation';
      else if (/^frequency/i.test(line)) kind = 'spectrum';
      else return { error: NOT_A_SPECTRUM };
      continue;
    }
    const cells = line.split(/[\t,; ]+/);
    if (cells.length !== (kind === 'correlation' ? 3 : 2)) return { error: NOT_A_SPECTRUM };
    const x = Number(cells[0]);
    const v = Number(cells[cells.length - 1]);
    if (!Number.isFinite(x) || !Number.isFinite(v)) return { error: NOT_A_SPECTRUM };
    xs.push(x);
    values.push(v);
  }
  if (kind === null || xs.length < 2) return { error: NOT_A_SPECTRUM };
  // the rows are bins (or lags) 1, 2, 3 … — evenly spaced from one step
  const step = xs[0];
  const tolerance = Math.max(kind === 'correlation' ? 2e-6 : 1e-4, step * 1e-4);
  if (!(step > 0) || xs.some((x, i) => Math.abs(x - (i + 1) * step) > tolerance * (i + 1))) {
    return { error: NOT_A_SPECTRUM };
  }
  const half = xs.length + 1;
  let levels: Float32Array;
  if (kind === 'correlation') {
    // lags 0 … half − 1, lag 0 standing in for its neighbour (Audacity 3 leaves it out)
    levels = new Float32Array(half);
    levels.set(values, 1);
    levels[0] = values[0];
  } else {
    // bins 0 … half, DC and Nyquist standing in for their neighbours
    levels = new Float32Array(half + 1);
    levels.set(values, 1);
    levels[0] = values[0];
    levels[half] = values[values.length - 1];
  }

  const settings: SpectrumFileRead['settings'] = {};
  const named = fields.get('algorithm');
  const algorithm = SPECTRUM_ALGORITHMS.find((a) => a.label === named || a.id === named)?.id;
  if (kind === 'correlation') settings.algorithm = algorithm && isCorrelation(algorithm) ? algorithm : 'std-autocorrelation';
  else if (algorithm === 'spectrum') settings.algorithm = 'spectrum';
  const size = Number(fields.get('size'));
  if (SPECTRUM_SIZES.includes(size)) settings.size = size;
  const fn = fields.get('function');
  const windowFn = WINDOW_FUNCTIONS.find((w) => w.label === fn || w.id === fn)?.id;
  if (windowFn) settings.windowFn = windowFn;
  const axis = fields.get('axis')?.toLowerCase();
  if (axis?.startsWith('linear')) settings.linear = true;
  else if (axis?.startsWith('log')) settings.linear = false;

  const statedRate = Number(fields.get('sample rate (hz)'));
  const read: SpectrumFileRead = {
    spectrum: { binHz: step, db: levels },
    sampleRate: statedRate > 0
      ? statedRate
      : kind === 'correlation' ? Math.round(1 / step) : 2 * half * step,
    settings,
  };
  const track = fields.get('track');
  if (track) read.track = track;
  const start = Number(fields.get('start (s)'));
  const end = Number(fields.get('end (s)'));
  if (fields.has('start (s)') && Number.isFinite(start)) read.startTime = start;
  if (fields.has('end (s)') && Number.isFinite(end)) read.endTime = end;
  return read;
}
