import React from 'react';
import { render, cleanup } from '@testing-library/react';
import { describe, it, expect, afterEach } from 'vitest';
import { ThemeProvider } from '../../ThemeProvider/ThemeProvider';
import { AccessibilityProfileProvider } from '../../contexts/AccessibilityProfileContext';
import { VerticalRulerPanel } from '../VerticalRulerPanel';

afterEach(cleanup);

// AUTOMATION LANES (2026-12-15): the row's height includes the lanes; the
// track's ruler keeps the rest and each lane gets the envelope's dB scale.
describe('VerticalRulerPanel — automation lanes under a track', () => {
  it('draws the track\'s ruler at its own height and a dB ruler per lane under it', () => {
    const { container } = render(
      <ThemeProvider>
        <AccessibilityProfileProvider initialProfileId="au4-tab-groups">
          <VerticalRulerPanel
            tracks={[{ id: 'a', height: 114 + 64, lanes: [{ height: 64 }] }, { id: 'b', height: 114 }]}
          />
        </AccessibilityProfileProvider>
      </ThemeProvider>,
    );
    const row = container.querySelector('[data-track-ruler-index="0"]') as HTMLElement;
    expect(row.style.height).toBe('114px');
    const lanes = container.querySelectorAll('[data-ruler-lane]');
    expect(lanes).toHaveLength(1);
    expect((lanes[0] as HTMLElement).style.height).toBe('64px');
    expect(lanes[0].querySelector('[data-envelope-db-ruler]')).not.toBeNull();
    expect((container.querySelector('[data-track-ruler-index="1"]') as HTMLElement).style.height).toBe('114px');
  });

  it('a Pan lane gets the pan scale: L at the top, C in the middle, R at the bottom', () => {
    const { container } = render(
      <ThemeProvider>
        <AccessibilityProfileProvider initialProfileId="au4-tab-groups">
          <VerticalRulerPanel tracks={[{ id: 'a', height: 114 + 64 + 64, lanes: [{ height: 64 }, { height: 64, kind: 'pan' }] }]} />
        </AccessibilityProfileProvider>
      </ThemeProvider>,
    );
    const lanes = container.querySelectorAll('[data-ruler-lane]');
    expect(lanes[0].querySelector('[data-envelope-db-ruler]')?.getAttribute('data-ruler-kind')).toBe('db');
    const pan = lanes[1].querySelector('[data-envelope-db-ruler]') as HTMLElement;
    expect(pan.getAttribute('data-ruler-kind')).toBe('pan');
    expect(Array.from(pan.querySelectorAll('.vertical-ruler__label')).map((l) => l.textContent)).toEqual(['L', 'C', 'R']);
  });

  it('an empty lane gets a blank cell, no scale', () => {
    const { container } = render(
      <ThemeProvider>
        <AccessibilityProfileProvider initialProfileId="au4-tab-groups">
          <VerticalRulerPanel tracks={[{ id: 'a', height: 114 + 64, lanes: [{ height: 64, kind: 'none' }] }]} />
        </AccessibilityProfileProvider>
      </ThemeProvider>,
    );
    const lanes = container.querySelectorAll('[data-ruler-lane]');
    expect(lanes).toHaveLength(1);
    expect(lanes[0].querySelector('[data-envelope-db-ruler]')).toBeNull();
  });
});
