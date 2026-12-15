// @vitest-environment jsdom
/**
 * THE EXTENDED TRACK HEADER (2026-12-15): a lane is part of its track, so
 * it is divided from what is above it by the lane's 1px seam — the canvas
 * floor showing through, never a bright line — and its body lines up with
 * its row of the header card.
 */
import { describe, it, expect, afterEach, vi } from 'vitest';
import { render, cleanup } from '@testing-library/react';
import { PreferencesProvider, ThemeProvider } from '@audacity-ui/components';
import { AutomationLanesCanvas } from '../AutomationLaneCanvas';

afterEach(cleanup);

describe('a track\'s lanes in the canvas', () => {
  it('each lane keeps its 1px seam at its top and draws its body under it, with no border', () => {
    const { container } = render(
      <PreferencesProvider><ThemeProvider>
        <AutomationLanesCanvas
          lanes={[{ id: 1, param: 'volume' }, { id: 2 }]}
          automation={undefined}
          trackIndex={0}
          top={114}
          pixelsPerSecond={100}
          width={1000}
          dispatch={vi.fn()}
        />
      </ThemeProvider></PreferencesProvider>,
    );
    const lanes = Array.from(container.querySelectorAll('[data-automation-lane]')) as HTMLElement[];
    expect(lanes.map((l) => [l.style.top, l.style.height])).toEqual([['114px', '64px'], ['178px', '64px']]);
    for (const lane of lanes) {
      expect(lane.style.borderTop).toBe('');
      expect(lane.style.background).toBe('');
      const body = lane.querySelector('[data-automation-lane-body]') as HTMLElement;
      expect(body.style.top).toBe('1px');
      expect(body.style.height).toBe('63px');
    }
  });

  it('a selected track\'s lanes take the selected track tone', () => {
    const lanes = (selected: boolean) => {
      const { container } = render(
        <PreferencesProvider><ThemeProvider>
          <AutomationLanesCanvas lanes={[{ id: 1 }]} automation={undefined} trackIndex={0} top={114} pixelsPerSecond={100} width={1000} dispatch={vi.fn()} selected={selected} />
        </ThemeProvider></PreferencesProvider>,
      );
      const bg = (container.querySelector('[data-automation-lane-body]') as HTMLElement).style.background;
      cleanup();
      return bg;
    };
    expect(lanes(true)).not.toBe(lanes(false));
  });
});
