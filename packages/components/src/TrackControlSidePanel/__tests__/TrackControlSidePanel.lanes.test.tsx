import React from 'react';
import { render, cleanup, fireEvent } from '@testing-library/react';
import { describe, it, expect, afterEach, vi } from 'vitest';
import { lightTheme } from '@audacity-ui/tokens';
import { ThemeProvider } from '../../ThemeProvider/ThemeProvider';
import { AccessibilityProfileProvider } from '../../contexts/AccessibilityProfileContext';
import { TrackControlSidePanel } from '../TrackControlSidePanel';
import { TrackControlPanel } from '../../TrackControlPanel';

afterEach(cleanup);

// AUTOMATION LANES (2026-12-15): a track's row holds its header at the
// track's own height and its lane headers under it; the resize edge is the
// header's, so dragging it sets the TRACK's height, never the lanes'.
function renderPanel(onTrackResize = vi.fn()) {
  const utils = render(
    <ThemeProvider theme={lightTheme}>
      <AccessibilityProfileProvider initialProfileId="au4-tab-groups">
        <TrackControlSidePanel
          trackHeights={[114 + 64, 114]}
          onTrackResize={onTrackResize}
          trackLanes={[{ height: 64, content: <div data-test-lane-header>Volume</div> }, undefined]}
        >
          <TrackControlPanel trackName="A" trackIndex={0} />
          <TrackControlPanel trackName="B" trackIndex={1} />
        </TrackControlSidePanel>
      </AccessibilityProfileProvider>
    </ThemeProvider>,
  );
  return { ...utils, onTrackResize };
}

describe('TrackControlSidePanel — automation lanes under a track', () => {
  it('the row is the track\'s height plus its lanes; the header keeps the track\'s own height', () => {
    const { container } = renderPanel();
    const row = container.querySelector('[data-track-row-with-lanes="0"]') as HTMLElement;
    expect(row).not.toBeNull();
    expect(row.style.height).toBe('178px');
    const header = row.querySelector('.resizable-panel') as HTMLElement;
    expect(header.style.height).toBe('114px');
    const lanes = row.querySelector('[data-track-lane-headers]') as HTMLElement;
    expect(lanes.style.height).toBe('64px');
    expect(lanes.textContent).toBe('Volume');
  });

  it('a track with no lanes is drawn as before', () => {
    const { container } = renderPanel();
    expect(container.querySelector('[data-track-row-with-lanes="1"]')).toBeNull();
  });
});

describe('TrackControlSidePanel — Add automation in the track menu', () => {
  const openMenu = (automation: React.ComponentProps<typeof TrackControlSidePanel>['automation']) => {
    const utils = render(
      <ThemeProvider theme={lightTheme}>
        <AccessibilityProfileProvider initialProfileId="au4-tab-groups">
          <TrackControlSidePanel trackHeights={[114]} automation={automation}>
            <TrackControlPanel trackName="A" trackIndex={0} trackType="mono" />
          </TrackControlSidePanel>
        </AccessibilityProfileProvider>
      </ThemeProvider>,
    );
    fireEvent.click(utils.container.querySelector('button[aria-label="Track menu"]') as HTMLElement);
    const item = (label: string) =>
      Array.from(document.querySelectorAll<HTMLElement>('.context-menu-item')).find((i) => i.querySelector('.context-menu-item-label')?.textContent === label);
    return { ...utils, item };
  };

  it('offers the parameters under Add automation; a pick reports the track and parameter', () => {
    const onPick = vi.fn();
    const { item } = openMenu({
      params: [{ id: 'volume', label: 'Volume' }, { id: 'pan', label: 'Pan', disabled: true }],
      isOn: (_i, id) => id === 'volume',
      onPick,
    });
    expect(item('Add automation')).toBeTruthy();
    fireEvent.click(item('Add automation')!); // a click on the parent opens it
    const volume = item('Volume')!;
    expect(volume).toBeTruthy();
    expect(item('Pan')!.getAttribute('aria-disabled') ?? item('Pan')!.className).toMatch(/true|disabled/);
    fireEvent.click(volume);
    expect(onPick).toHaveBeenCalledWith(0, 'volume');
  });

  it('no automation prop, no item', () => {
    const { item } = openMenu(undefined);
    expect(item('Add automation')).toBeUndefined();
  });
});
