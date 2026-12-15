import { render, cleanup, fireEvent } from '@testing-library/react';
import { describe, it, expect, afterEach, vi } from 'vitest';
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

const buttons = (c: HTMLElement, label: string) => c.querySelectorAll(`button[aria-label="${label}"]`);

describe('TrackControlPanel — the master row\'s options (2026-12-15)', () => {
  it('by default a track keeps its pan knob, Solo and Effects row', () => {
    const { container } = render(<Providers><TrackControlPanel trackName="Mono 1" trackHeight={114} /></Providers>);
    expect(buttons(container, 'Solo').length).toBe(1);
    expect(container.querySelector('[data-tcp-slot="pan"]')).not.toBeNull();
    expect(container.textContent).toContain('Effects');
  });

  it('showSolo false: no S, tall or short', () => {
    const tall = render(<Providers><TrackControlPanel trackName="Master" trackHeight={114} showSolo={false} /></Providers>);
    expect(buttons(tall.container, 'Solo').length).toBe(0);
    expect(buttons(tall.container, 'Mute').length).toBe(1);
    cleanup();
    const short = render(<Providers><TrackControlPanel trackName="Master" trackHeight={64} showSolo={false} /></Providers>);
    expect(buttons(short.container, 'Solo').length).toBe(0);
    expect(buttons(short.container, 'Mute').length).toBe(1);
  });

  it('showPan false: no pan knob, the volume slider stays', () => {
    const { container } = render(<Providers><TrackControlPanel trackName="Master" trackHeight={114} showPan={false} /></Providers>);
    expect(container.querySelector('[data-tcp-slot="pan"]')).toBeNull();
    expect(container.querySelector('[data-tcp-slot="volume"]')).not.toBeNull();
  });

  it('headerEffects: an fx button in the header row at every height, in place of the Effects row', () => {
    const onEffectsClick = vi.fn();
    for (const h of [64, 114]) {
      const { container } = render(<Providers><TrackControlPanel trackName="Master" trackHeight={h} headerEffects onEffectsClick={onEffectsClick} /></Providers>);
      const fx = container.querySelector('.track-control-panel__header-right button[aria-label="Effects"]') as HTMLElement;
      expect(fx.textContent).toBe('fx');
      expect(container.textContent).not.toContain('Effects');
      fireEvent.click(fx);
      cleanup();
    }
    expect(onEffectsClick).toHaveBeenCalledTimes(2);
  });
});
