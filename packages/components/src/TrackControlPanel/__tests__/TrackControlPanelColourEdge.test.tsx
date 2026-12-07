import { render, cleanup } from '@testing-library/react';
import { describe, it, expect, afterEach } from 'vitest';
import React from 'react';
import { TrackControlPanel } from '../TrackControlPanel';
import { ThemeProvider } from '../../ThemeProvider/ThemeProvider';
import { AccessibilityProfileProvider } from '../../contexts/AccessibilityProfileContext';

afterEach(cleanup);

function Providers({ children }: { children: React.ReactNode }) {
  return (
    <ThemeProvider>
      <AccessibilityProfileProvider initialProfileId="au4-tab-groups">{children}</AccessibilityProfileProvider>
    </ThemeProvider>
  );
}

describe('TrackControlPanel — NO coloured bar on its left edge (2026-12-07, "remove the coloured bar from the left edge of the track panel header" — the 2026-11-19 strip is gone)', () => {
  it('draws no colour strip, selected or not, even for a host that still hands it a track colour', () => {
    // a prop the panel no longer has: an older host's
    const stale = { trackColor: '#50A5FF' } as object;
    const { container, rerender } = render(<Providers><TrackControlPanel trackName="Mono 1" state="idle" {...stale} /></Providers>);
    expect(container.querySelector('[data-track-colour-edge], .track-control-panel__colour-edge')).toBeNull();
    rerender(<Providers><TrackControlPanel trackName="Mono 1" state="active" {...stale} /></Providers>);
    expect(container.querySelector('[data-track-colour-edge], .track-control-panel__colour-edge')).toBeNull();
  });
});
