import { render, fireEvent, act, cleanup } from '@testing-library/react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import React from 'react';
import { TrackNew } from '../TrackNew';
import { AccessibilityProfileProvider } from '../../contexts/AccessibilityProfileContext';
import { ThemeProvider } from '../../ThemeProvider/ThemeProvider';

afterEach(cleanup);

function Providers({ children }: { children: React.ReactNode }) {
  return (
    <ThemeProvider>
      <AccessibilityProfileProvider initialProfileId="au4-tab-groups">{children}</AccessibilityProfileProvider>
    </ThemeProvider>
  );
}

const renderTrack = (props: Record<string, unknown> = {}) => {
  const result = render(
    <Providers>
      <TrackNew clips={[{ id: 1, name: 'Clip 1', start: 0, duration: 2 }]} width={800} trackIndex={0} {...props} />
    </Providers>,
  );
  return {
    track: () => result.container.querySelector('.track') as HTMLElement,
    wrapper: () => result.container.querySelector('.track-wrapper') as HTMLElement,
  };
};

// What the stylesheets paint is pinned beside the sandbox's tests
// (apps/sandbox/src/__tests__/trackFocusStyles.test.ts): this package's
// tests cannot read a sheet's text
describe('THE TRACK HAS NO PERSISTENT FOCUS OUTLINE (2026-12-07): only keyboard focus on the track draws one', () => {
  it('a track reached with the ARROW KEYS wears the keyboard outline, even after a click', () => {
    const onContainerFocusChange = vi.fn();
    const { track, wrapper } = renderTrack({ isFocused: true, onContainerFocusChange });
    fireEvent.mouseDown(document); // the last input was the mouse…
    // …then the host's arrow navigation lands on this row
    track().setAttribute('data-focus-from-nav', '1');
    act(() => { track().focus(); });
    expect(onContainerFocusChange).toHaveBeenLastCalledWith(true);
    expect(wrapper().classList.contains('track-wrapper--container-focused')).toBe(true);
    fireEvent.keyDown(document, { key: 'Tab' });
  });

  it('a track focused by a click wears none', () => {
    const onContainerFocusChange = vi.fn();
    const { track, wrapper } = renderTrack({ isFocused: true, onContainerFocusChange });
    fireEvent.mouseDown(track());
    act(() => { track().focus(); });
    expect(onContainerFocusChange).toHaveBeenLastCalledWith(false);
    expect(wrapper().classList.contains('track-wrapper--container-focused')).toBe(false);
    fireEvent.keyDown(document, { key: 'Tab' });
  });

  it('a track tabbed onto wears it, and loses it when the focus leaves', () => {
    const { track, wrapper } = renderTrack({ isFocused: true });
    fireEvent.keyDown(document, { key: 'Tab' });
    act(() => { track().focus(); });
    expect(wrapper().classList.contains('track-wrapper--container-focused')).toBe(true);
    act(() => { track().blur(); });
    expect(wrapper().classList.contains('track-wrapper--container-focused')).toBe(false);
  });
});

describe('A RUN OF SELECTED TRACKS WEARS ONE FRAME (2026-12-07): the lane says which selected neighbours it joins', () => {
  it('a selected lane on its own joins nothing', () => {
    const { track } = renderTrack({ isSelected: true });
    expect(track().className).not.toMatch(/track--joins-/);
  });

  it('a lane in the middle of a run joins both ways', () => {
    const { track } = renderTrack({ isSelected: true, selectionJoinsAbove: true, selectionJoinsBelow: true });
    expect(track().classList.contains('track--joins-above')).toBe(true);
    expect(track().classList.contains('track--joins-below')).toBe(true);
  });
});
