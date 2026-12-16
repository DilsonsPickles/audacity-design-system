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

  it('an effect parameter\'s lane gets a linear scale: the maximum at the top, the middle, the minimum at the bottom', () => {
    const { container } = render(
      <ThemeProvider>
        <AccessibilityProfileProvider initialProfileId="au4-tab-groups">
          <VerticalRulerPanel tracks={[{ id: 'a', height: 114 + 64 + 64, lanes: [{ height: 64, kind: 'linear', min: -60, max: 0 }, { height: 64, kind: 'linear', min: 1, max: 20 }] }]} />
        </AccessibilityProfileProvider>
      </ThemeProvider>,
    );
    const rulers = Array.from(container.querySelectorAll('[data-ruler-lane] [data-envelope-db-ruler]')) as HTMLElement[];
    expect(rulers.map((r) => r.getAttribute('data-ruler-kind'))).toEqual(['linear', 'linear']);
    const labels = (r: HTMLElement) => Array.from(r.querySelectorAll('.vertical-ruler__label')).map((l) => l.textContent);
    expect(labels(rulers[0])).toEqual(['0', '-30', '-60']);
    expect(labels(rulers[1])).toEqual(['20', '10.5', '1']);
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

  it('a lane cell is divided from what is above it by the lane\'s 1px seam (the floor shows through), not a bright line', () => {
    const { container } = render(
      <ThemeProvider>
        <AccessibilityProfileProvider initialProfileId="au4-tab-groups">
          <VerticalRulerPanel tracks={[{ id: 'a', height: 114 + 64, lanes: [{ height: 64 }] }]} />
        </AccessibilityProfileProvider>
      </ThemeProvider>,
    );
    const lane = container.querySelector('[data-ruler-lane]') as HTMLElement;
    expect(lane.style.height).toBe('64px');
    expect(lane.style.borderTop).toBe('');
    expect(lane.style.paddingTop).toBe('1px');
    const body = lane.querySelector('[data-ruler-lane-body]') as HTMLElement;
    expect(body.style.height).toBe('63px');
  });

  it('a selected track\'s lanes take the selected tone, and a focused track\'s bottom bar is told to sit under them', () => {
    const { container } = render(
      <ThemeProvider>
        <AccessibilityProfileProvider initialProfileId="au4-tab-groups">
          <VerticalRulerPanel tracks={[
            { id: 'a', height: 114 + 64 + 80, selected: true, focused: true, lanes: [{ height: 64 }, { height: 80 }] },
            { id: 'b', height: 114 + 64, lanes: [{ height: 64 }] },
          ]} />
        </AccessibilityProfileProvider>
      </ThemeProvider>,
    );
    const bodies = Array.from(container.querySelectorAll('[data-ruler-lane-body]')) as HTMLElement[];
    expect(bodies[0].style.background).toBe('var(--panel-track-selected)');
    expect(bodies[2].style.background).toBe('var(--panel-track-idle)');
    const focused = container.querySelector('[data-track-ruler-index="0"]') as HTMLElement;
    expect(focused.style.getPropertyValue('--vrp-lanes-height')).toBe('144px');
    expect((container.querySelector('[data-track-ruler-index="1"]') as HTMLElement).style.getPropertyValue('--vrp-lanes-height')).toBe('64px');
  });

  // 2026-12-16, the lanes' HEADING ROW (a trial): a blank cell level with it
  it('keeps a blank cell for the lanes\' heading row, above the lanes — and alone when they are folded away', () => {
    const { container } = render(
      <ThemeProvider>
        <AccessibilityProfileProvider initialProfileId="au4-tab-groups">
          <VerticalRulerPanel
            tracks={[
              { id: 'a', height: 114 + 24 + 64, lanesHeading: 24, lanes: [{ height: 64 }] },
              { id: 'b', height: 114 + 24, lanesHeading: 24 },
              { id: 'c', height: 114 },
            ]}
          />
        </AccessibilityProfileProvider>
      </ThemeProvider>,
    );
    const rows = [0, 1, 2].map((i) => container.querySelector(`[data-track-ruler-index="${i}"]`) as HTMLElement);
    expect(rows.map((r) => r.style.height)).toEqual(['114px', '114px', '114px']);
    const headings = Array.from(container.querySelectorAll('[data-ruler-lanes-heading]')) as HTMLElement[];
    expect(headings.map((h) => h.style.height)).toEqual(['24px', '24px']);
    for (const h of headings) {
      expect(h.style.paddingTop).toBe('1px');
      expect((h.firstElementChild as HTMLElement).childElementCount).toBe(0);
    }
    // Above the first track's lane
    expect(headings[0].nextElementSibling?.hasAttribute('data-ruler-lane')).toBe(true);
    expect(container.querySelectorAll('[data-ruler-lane]')).toHaveLength(1);
  });

  // 2026-12-16, a selected lane: its ruler cell says so too
  it('marks the selected lane\'s cell', () => {
    const { container } = render(
      <ThemeProvider>
        <AccessibilityProfileProvider initialProfileId="au4-tab-groups">
          <VerticalRulerPanel tracks={[{ id: 'a', height: 114 + 128, lanes: [{ height: 64 }, { height: 64, selected: true }] }]} />
        </AccessibilityProfileProvider>
      </ThemeProvider>,
    );
    const lanes = Array.from(container.querySelectorAll('[data-ruler-lane]'));
    expect(lanes.map((l) => l.hasAttribute('data-lane-selected'))).toEqual([false, true]);
  });
});

