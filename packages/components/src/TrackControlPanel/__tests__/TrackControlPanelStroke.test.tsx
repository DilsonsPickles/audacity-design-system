import { render, cleanup } from '@testing-library/react';
import { describe, it, expect, afterEach } from 'vitest';
import React from 'react';
import { TrackControlPanel } from '../TrackControlPanel';
import { ThemeProvider } from '../../ThemeProvider/ThemeProvider';
import { AccessibilityProfileProvider } from '../../contexts/AccessibilityProfileContext';

afterEach(cleanup);

const panel = (props: Record<string, unknown>) => render(
  <ThemeProvider>
    <AccessibilityProfileProvider initialProfileId="au4-tab-groups">
      <TrackControlPanel trackName="Mono 1" {...props} />
    </AccessibilityProfileProvider>
  </ThemeProvider>,
).container;

describe('TrackControlPanel — the stroke round a track\'s header (2026-12-07)', () => {
  it('a track\'s header carries the stroke, which takes no clicks and is hidden from assistive tech', () => {
    const stroke = panel({}).querySelector('.track-control-panel__stroke');
    expect(stroke).not.toBeNull();
    expect(stroke!.getAttribute('aria-hidden')).toBe('true');
  });

  it('a group row has none', () => {
    expect(panel({ trackType: 'folder' }).querySelector('.track-control-panel__stroke')).toBeNull();
  });
});
