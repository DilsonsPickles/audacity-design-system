import { WINDOW_FUNCTIONS, SPECTRUM_SIZES, type Spectrum, type WindowFunctionId } from './spectrum';

/**
 * THE PLOT SPECTRUM FILE (2026-12-08, the spec's AC14 and its import row):
 * Export writes Audacity 3.7.9's text format — "Frequency (Hz)" and
 * "Level (dB)" separated by a tab, one row per bin from 1 to size/2 − 1
 * (Audacity 3 leaves out DC and Nyquist, its issue #2961), six decimals —
 * with the settings the curve was plotted with ABOVE it, in lines that
 * start with '#', so Import can label the curve and set the window to
 * match. Import also reads a plain Audacity 3 file, with no settings.
 */
export const SPECTRUM_FILE_HEADER = 'Frequency (Hz)\tLevel (dB)';

export interface SpectrumFileMeta {
  sampleRate: number;
  size: number;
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
  /** the settings the file names; a plain Audacity 3 file names none */
  settings: { size?: number; windowFn?: WindowFunctionId; linear?: boolean };
  track?: string;
  startTime?: number;
  endTime?: number;
}

const NOT_A_SPECTRUM = 'This file isn’t a Plot spectrum export';
const AUTOCORRELATION = 'This file holds an autocorrelation, which Plot spectrum can’t show yet';

export function spectrumExportText(spectrum: Spectrum, meta: SpectrumFileMeta): string {
  const fn = WINDOW_FUNCTIONS.find((w) => w.id === meta.windowFn)?.label;
  const lines = [
    '# Audacity Plot spectrum',
    '# Algorithm: Spectrum',
    ...(fn ? [`# Function: ${fn}`] : []),
    `# Size: ${meta.size}`,
    `# Axis: ${meta.linear ? 'Linear frequency' : 'Log frequency'}`,
    `# Sample rate (Hz): ${meta.sampleRate}`,
  ];
  if (meta.track !== undefined) lines.push(`# Track: ${meta.track}`);
  if (meta.startTime !== undefined) lines.push(`# Start (s): ${meta.startTime.toFixed(6)}`);
  if (meta.endTime !== undefined) lines.push(`# End (s): ${meta.endTime.toFixed(6)}`);
  lines.push(SPECTRUM_FILE_HEADER);
  for (let k = 1; k < spectrum.db.length - 1; k++) {
    lines.push(`${(k * spectrum.binHz).toFixed(6)}\t${spectrum.db[k].toFixed(6)}`);
  }
  return `${lines.join('\n')}\n`;
}

export function parseSpectrumFile(text: string): SpectrumFileRead | { error: string } {
  const fields = new Map<string, string>();
  const hz: number[] = [];
  const db: number[] = [];
  let sawHeader = false;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (line === '') continue;
    if (line.startsWith('#')) {
      const at = line.indexOf(':');
      if (at > 0) fields.set(line.slice(1, at).trim().toLowerCase(), line.slice(at + 1).trim());
      continue;
    }
    if (!sawHeader) {
      if (/^lag/i.test(line)) return { error: AUTOCORRELATION };
      if (!/^frequency/i.test(line)) return { error: NOT_A_SPECTRUM };
      sawHeader = true;
      continue;
    }
    const cells = line.split(/[\t,; ]+/);
    if (cells.length !== 2) return { error: NOT_A_SPECTRUM };
    const f = Number(cells[0]);
    const d = Number(cells[1]);
    if (!Number.isFinite(f) || !Number.isFinite(d)) return { error: NOT_A_SPECTRUM };
    hz.push(f);
    db.push(d);
  }
  if (hz.length < 2) return { error: NOT_A_SPECTRUM };
  // the rows are bins 1, 2, 3 … — evenly spaced from one bin's width
  const binHz = hz[0];
  if (!(binHz > 0) || hz.some((f, i) => Math.abs(f - (i + 1) * binHz) > Math.max(1e-4, binHz * 1e-4))) {
    return { error: NOT_A_SPECTRUM };
  }
  // bins 0 … half, DC and Nyquist standing in for their neighbours
  const half = hz.length + 1;
  const levels = new Float32Array(half + 1);
  levels.set(db, 1);
  levels[0] = db[0];
  levels[half] = db[db.length - 1];

  const settings: SpectrumFileRead['settings'] = {};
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
    spectrum: { binHz, db: levels },
    sampleRate: statedRate > 0 ? statedRate : 2 * half * binHz,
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
