import React from 'react';
import { render, cleanup } from '@testing-library/react';
import { describe, it, expect, afterEach } from 'vitest';
import { Icon, isDrawnIcon } from '../Icon';

afterEach(cleanup);

describe('drawn icons — the track-height pair (2026-10-22)', () => {
  it('collapse and expand are drawn SVGs in currentColor: a bar with chevrons toward it / away from it', () => {
    for (const name of ['track-collapse', 'track-expand', 'track-fit-height'] as const) {
      expect(isDrawnIcon(name)).toBe(true);
      const { container } = render(<Icon name={name} size={16} />);
      const span = container.querySelector('.icon')!;
      expect(span.getAttribute('data-drawn-icon')).toBe(name);
      const svg = span.querySelector('svg')!;
      expect(svg.getAttribute('stroke')).toBe('currentColor');
      expect(svg.getAttribute('stroke-width')).toBe('1'); // the font's weight at 16px
      expect(svg.querySelector('rect')).not.toBeNull();
      expect(svg.querySelectorAll('path').length).toBeGreaterThanOrEqual(2);
      cleanup();
    }
  });

  it('the star is drawn, an outline or filled', () => {
    for (const [name, fill] of [['star', 'none'], ['star-filled', 'currentColor']] as const) {
      const { container } = render(<Icon name={name} />);
      expect(container.querySelector('svg')!.getAttribute('fill')).toBe(fill);
      cleanup();
    }
  });

  // IMPORT (2026-12-09, Plot spectrum v2's tool row): the font has the
  // export glyph (an arrow up out of a tray, EF24) and no download, so its
  // mirror — an arrow down into the tray — is drawn
  it('import is drawn: an arrow down into a tray', () => {
    expect(isDrawnIcon('import')).toBe(true);
    const { container } = render(<Icon name="import" />);
    const svg = container.querySelector('svg')!;
    expect(svg.getAttribute('stroke')).toBe('currentColor');
    expect(svg.querySelectorAll('path').length).toBeGreaterThanOrEqual(2);
  });

  it('a font icon is still the glyph, with no drawing', () => {
    expect(isDrawnIcon('play')).toBe(false);
    const { container } = render(<Icon name="play" />);
    expect(container.querySelector('svg')).toBeNull();
    expect(container.querySelector('.icon')!.hasAttribute('data-drawn-icon')).toBe(false);
  });
});
