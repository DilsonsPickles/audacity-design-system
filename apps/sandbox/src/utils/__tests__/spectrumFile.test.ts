import { describe, it, expect } from 'vitest';
import { computeSpectrum } from '../spectrum';
import { spectrumExportText, parseSpectrumFile, SPECTRUM_FILE_HEADER } from '../spectrumFile';

const sine = (hz: number, amp: number, rate: number, n: number) =>
  Float32Array.from({ length: n }, (_, i) => amp * Math.sin((2 * Math.PI * hz * i) / rate));

const rate = 8000;
const size = 256;
const spectrum = computeSpectrum(sine(500, 1, rate, 2048), rate, size, 'hann');
const meta = { sampleRate: rate, size, windowFn: 'hann' as const, linear: false, track: 'Drums', startTime: 1, endTime: 3.5 };

// THE EXPORT FILE (2026-12-08, the Plot spectrum spec's AC14 and its
// import row): Audacity 3.7.9's text format — a tab-separated
// "Frequency (Hz) / Level (dB)" table, bins 1 … size/2 − 1 at six
// decimals — with the settings it was plotted with in '#' lines above it,
// so an imported curve can be labelled and lined up
describe('spectrum export file', () => {
  it("writes Audacity 3's table under a settings header", () => {
    const lines = spectrumExportText(spectrum, meta).split('\n');
    const head = lines.findIndex((l) => l === SPECTRUM_FILE_HEADER);
    expect(SPECTRUM_FILE_HEADER).toBe('Frequency (Hz)\tLevel (dB)');
    expect(lines.slice(0, head).every((l) => l.startsWith('#'))).toBe(true);
    expect(lines.slice(0, head)).toEqual(expect.arrayContaining([
      '# Algorithm: Spectrum',
      '# Function: Hann window',
      '# Size: 256',
      '# Axis: Log frequency',
      '# Sample rate (Hz): 8000',
      '# Track: Drums',
      '# Start (s): 1.000000',
      '# End (s): 3.500000',
    ]));
    const rows = lines.slice(head + 1).filter((l) => l !== '');
    // Audacity 3 leaves out DC and Nyquist (its issue #2961)
    expect(rows).toHaveLength(size / 2 - 1);
    expect(rows[0]).toBe(`${(rate / size).toFixed(6)}\t${spectrum.db[1].toFixed(6)}`);
    expect(rows[rows.length - 1].split('\t')[0]).toBe(((size / 2 - 1) * rate / size).toFixed(6));
  });

  it('reads its own file back: the same curve, the settings and the source', () => {
    const read = parseSpectrumFile(spectrumExportText(spectrum, meta));
    if ('error' in read) throw new Error(read.error);
    expect(read.spectrum.binHz).toBeCloseTo(rate / size, 6);
    expect(read.spectrum.db.length).toBe(size / 2 + 1);
    for (let k = 1; k < size / 2; k++) expect(read.spectrum.db[k]).toBeCloseTo(spectrum.db[k], 5);
    expect(read.sampleRate).toBe(rate);
    expect(read.settings).toEqual({ size, windowFn: 'hann', linear: false });
    expect(read.track).toBe('Drums');
    expect(read.startTime).toBe(1);
    expect(read.endTime).toBe(3.5);
  });

  it("reads a plain Audacity 3 file, with no settings: the bin width from the rows, the rate from the last", () => {
    const rows = ['Frequency (Hz)\tLevel (dB)', '10.000000\t-20.000000', '20.000000\t-10.500000', '30.000000\t-30.000000'];
    const read = parseSpectrumFile(rows.join('\r\n'));
    if ('error' in read) throw new Error(read.error);
    expect(read.spectrum.binHz).toBeCloseTo(10, 6);
    expect(Array.from(read.spectrum.db.subarray(1, 4))).toEqual([-20, -10.5, -30]);
    // rows 1 … half − 1, so Nyquist is the next bin
    expect(read.sampleRate).toBe(80);
    expect(read.settings).toEqual({});
    expect(read.track).toBeUndefined();
  });

  it('a curve whose window function is unknown (a plain Audacity 3 import) is written with no Function line', () => {
    const text = spectrumExportText(spectrum, { ...meta, windowFn: undefined });
    expect(text).not.toContain('# Function');
    expect(text).toContain('# Size: 256');
  });

  it('refuses an autocorrelation export, which Plot spectrum cannot draw yet', () => {
    const read = parseSpectrumFile('Lag (seconds)\tFrequency (Hz)\tLevel\n0.001\t1000\t0.5\n0.002\t500\t0.4');
    expect(read).toEqual({ error: 'This file holds an autocorrelation, which Plot spectrum can’t show yet' });
  });

  it('refuses a file that is not a spectrum export', () => {
    expect(parseSpectrumFile('hello\nworld')).toEqual({ error: 'This file isn’t a Plot spectrum export' });
    // rows that are not evenly spaced bins
    expect(parseSpectrumFile('Frequency (Hz)\tLevel (dB)\n10\t-1\n25\t-2\n30\t-3')).toEqual({ error: 'This file isn’t a Plot spectrum export' });
  });
});
