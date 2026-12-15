import { render, cleanup } from '@testing-library/react';
import { describe, it, expect, afterEach } from 'vitest';
import React from 'react';
import { EnvelopeDbRuler } from '../EnvelopeDbRuler';
import { ThemeProvider } from '../../ThemeProvider/ThemeProvider';
import { dbToYNonLinear } from '../../utils/envelope';

afterEach(cleanup);

const labels = (c: HTMLElement) =>
  Array.from(c.querySelectorAll<HTMLElement>('.vertical-ruler__tick')).filter((t) => t.querySelector('.vertical-ruler__label'));

describe('EnvelopeDbRuler — the volume envelope\'s dB scale (2026-12-15)', () => {
  it('puts each label where the envelope draws that level', () => {
    const { container } = render(<ThemeProvider><EnvelopeDbRuler height={114} /></ThemeProvider>);
    const zero = labels(container).find((t) => t.textContent === '0')!;
    expect(zero).toBeTruthy();
    expect(parseFloat(zero.style.top)).toBeCloseTo(dbToYNonLinear(0, 0, 114), 3);
    const top = labels(container).find((t) => t.textContent === '+12')!;
    expect(parseFloat(top.style.top)).toBeCloseTo(0, 3);
  });

  it('labels the bottom −∞ and keeps labels apart on a short row, 0 dB first', () => {
    const { container } = render(<ThemeProvider><EnvelopeDbRuler height={64} /></ThemeProvider>);
    const ls = labels(container);
    const texts = ls.map((t) => t.textContent);
    expect(texts).toContain('0');
    expect(texts).toContain('-∞');
    // Where each label is drawn: the end ones are held 6px inside the row
    const bottom = dbToYNonLinear(-Infinity, 0, 64);
    const ys = ls.map((t) => Math.min(Math.max(parseFloat(t.style.top), 6), bottom - 6)).sort((a, b) => a - b);
    for (let i = 1; i < ys.length; i++) expect(ys[i] - ys[i - 1]).toBeGreaterThanOrEqual(14);
  });
});
