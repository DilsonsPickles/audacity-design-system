import React from 'react';
import { render, cleanup, act } from '@testing-library/react';
import { describe, it, expect, afterEach } from 'vitest';
import { ThemeProvider, AccessibilityProfileProvider } from '@audacity-ui/components';
import { MeteredTrackControlPanel } from '../MeteredTrackControlPanel';
import { recordingMeters } from '../../../utils/recordingMeterStore';

afterEach(() => { cleanup(); recordingMeters.reset(); });

function Providers({ children }: { children: React.ReactNode }) {
  return (
    <ThemeProvider>
      <AccessibilityProfileProvider initialProfileId="au4-tab-groups">{children}</AccessibilityProfileProvider>
    </ThemeProvider>
  );
}

const peakLine = (root: Element) => root.querySelector<HTMLElement>('.track-meter__recent-peak');
const clipLamp = (root: Element) => root.querySelector('.track-meter__clipping--active');

describe('MeteredTrackControlPanel: the header that shows the mic reads the meter store (2026-12-09)', () => {
  it('the mic\'s row follows the store, reading by reading', () => {
    const { container } = render(<Providers><MeteredTrackControlPanel trackName="Mono 1" micMeter /></Providers>);
    expect(peakLine(container)).toBeNull();
    act(() => { recordingMeters.set(40, 48, 48); });
    expect(peakLine(container)!.style.top).toBe('52%');
    act(() => { recordingMeters.set(20, 30, 30); });
    expect(peakLine(container)!.style.top).toBe('70%');
  });

  it('another row keeps the meter it was handed and ignores the mic', () => {
    const { container } = render(<Providers><MeteredTrackControlPanel trackName="Mono 2" meterLevel={10} meterRecentPeak={25} /></Providers>);
    act(() => { recordingMeters.set(40, 48, 48); });
    expect(peakLine(container)!.style.top).toBe('75%');
  });

  it('a row that is not the mic\'s does not re-render for a reading; the mic\'s row does', () => {
    const commits = { other: 0, mic: 0 };
    render(
      <Providers>
        <React.Profiler id="other" onRender={() => { commits.other++; }}><MeteredTrackControlPanel trackName="Mono 2" /></React.Profiler>
        <React.Profiler id="mic" onRender={() => { commits.mic++; }}><MeteredTrackControlPanel trackName="Mono 1" micMeter /></React.Profiler>
      </Providers>,
    );
    const before = { ...commits };
    for (let i = 1; i <= 30; i++) act(() => { recordingMeters.set(i, i, i); });
    expect(commits.other).toBe(before.other);
    expect(commits.mic).toBeGreaterThanOrEqual(before.mic + 30);
  });

  it('every row lights its clip lamp once the mic has clipped, as the reducer\'s peak did', () => {
    const { container } = render(<Providers><MeteredTrackControlPanel trackName="Mono 2" /></Providers>);
    expect(clipLamp(container)).toBeNull();
    act(() => { recordingMeters.set(100, 120, 100); });
    expect(clipLamp(container)).not.toBeNull();
    act(() => { recordingMeters.reset(); });
    expect(clipLamp(container)).toBeNull();
  });
});
