import React from 'react';
import { render, cleanup, fireEvent } from '@testing-library/react';
import { describe, it, expect, afterEach, vi } from 'vitest';
import { ThemeProvider } from '../../ThemeProvider/ThemeProvider';
import { AccessibilityProfileProvider } from '../../contexts/AccessibilityProfileContext';
import { TrackControlPanel } from '../TrackControlPanel';

afterEach(cleanup);

const wrap = (ui: React.ReactElement) => render(
  <ThemeProvider><AccessibilityProfileProvider initialProfileId="au4-tab-groups">{ui}</AccessibilityProfileProvider></ThemeProvider>,
);

// 2026-12-15, "how can I collapse the lanes to save height?": a track with
// automation lanes has a chevron in its header, as a group's row has, that
// folds them away and brings them back
describe('TrackControlPanel — the automation lanes chevron', () => {
  const chevron = (c: HTMLElement) => c.querySelector('[data-lanes-chevron]') as HTMLElement | null;

  it('a track with no lanes has none', () => {
    const { container } = wrap(<TrackControlPanel trackName="A" trackIndex={0} />);
    expect(chevron(container)).toBeNull();
  });

  it('a track with lanes has one, first in its header row, saying what a press does', () => {
    const { container, rerender } = wrap(<TrackControlPanel trackName="A" trackIndex={0} automationLanes={{ count: 3, collapsed: false, onToggle: vi.fn() }} />);
    const button = chevron(container)!;
    expect(button.getAttribute('aria-label')).toBe('Hide automation lanes');
    expect(button.getAttribute('aria-expanded')).toBe('true');
    expect(container.querySelector('.track-control-panel__track-name')!.firstElementChild).toBe(button);
    rerender(
      <ThemeProvider><AccessibilityProfileProvider initialProfileId="au4-tab-groups">
        <TrackControlPanel trackName="A" trackIndex={0} automationLanes={{ count: 3, collapsed: true, onToggle: vi.fn() }} />
      </AccessibilityProfileProvider></ThemeProvider>,
    );
    expect(chevron(container)!.getAttribute('aria-label')).toBe('Show 3 automation lanes');
    expect(chevron(container)!.getAttribute('aria-expanded')).toBe('false');
  });

  it('a press folds or unfolds, and does not select the track', () => {
    const onToggle = vi.fn();
    const onClick = vi.fn();
    const { container } = wrap(<TrackControlPanel trackName="A" trackIndex={0} onClick={onClick} automationLanes={{ count: 1, collapsed: false, onToggle }} />);
    fireEvent.click(chevron(container)!);
    expect(onToggle).toHaveBeenCalledTimes(1);
    expect(onClick).not.toHaveBeenCalled();
  });
});
