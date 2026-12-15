// @vitest-environment jsdom
import { describe, it, expect, afterEach, vi } from 'vitest';
import { render, cleanup, fireEvent } from '@testing-library/react';
import { PreferencesProvider, ThemeProvider } from '@audacity-ui/components';
import { AutomationLaneLine } from '../AutomationLaneLine';

afterEach(cleanup);

const wrap = (ui: React.ReactElement) => render(<PreferencesProvider><ThemeProvider>{ui}</ThemeProvider></PreferencesProvider>);
// The envelope's 0 dB line in a 114px lane: 111 usable px, 0 dB (60/72)³ of the way up
const ZERO_DB_Y = 111 - ((60 / 72) ** 3) * 111;

describe('an automation lane\'s line (2026-12-15)', () => {
  it('is always editable — no tool: a click on the line adds a point in project seconds', () => {
    const onPointsChange = vi.fn();
    const { container } = wrap(
      <AutomationLaneLine points={[]} onPointsChange={onPointsChange} pixelsPerSecond={100} width={2000} height={114} />,
    );
    const layer = container.querySelector('[data-automation-lane-editor] > div') as HTMLElement;
    fireEvent.mouseDown(layer, { clientX: 500, clientY: ZERO_DB_Y });
    fireEvent.mouseUp(document, { clientX: 500, clientY: ZERO_DB_Y });
    expect(onPointsChange).toHaveBeenCalledTimes(1);
    const [[points]] = onPointsChange.mock.calls;
    expect(points[0].time).toBeCloseTo(5, 3);
    expect(points[0].db).toBeCloseTo(0, 0);
  });

  it('a point dragged to the project\'s start keeps the other points', () => {
    const onPointsChange = vi.fn();
    const { container } = wrap(
      <AutomationLaneLine points={[{ time: 0.5, db: 0 }, { time: 3, db: 0 }]} onPointsChange={onPointsChange} pixelsPerSecond={100} width={2000} height={114} />,
    );
    const layer = container.querySelector('[data-automation-lane-editor] > div') as HTMLElement;
    fireEvent.mouseDown(layer, { clientX: 50, clientY: ZERO_DB_Y });
    fireEvent.mouseMove(document, { clientX: 20, clientY: ZERO_DB_Y });
    fireEvent.mouseMove(document, { clientX: 0, clientY: ZERO_DB_Y });
    fireEvent.mouseUp(document, { clientX: 0, clientY: ZERO_DB_Y });
    const calls = onPointsChange.mock.calls;
    expect((calls[calls.length - 1][0] as { time: number }[]).map((p) => p.time).sort((a, b) => a - b)).toEqual([0, 3]);
  });

  it('a Pan lane edits on the pan scale: a click on the empty line is centre', () => {
    const onPointsChange = vi.fn();
    const { container } = wrap(
      <AutomationLaneLine param="pan" points={[]} onPointsChange={onPointsChange} pixelsPerSecond={100} width={2000} height={103} />,
    );
    const layer = container.querySelector('[data-automation-lane-editor] > div') as HTMLElement;
    // The pan scale keeps 5px clear at each end: centre = 5 + (103 − 10) / 2
    fireEvent.mouseDown(layer, { clientX: 500, clientY: 51.5 });
    fireEvent.mouseUp(document, { clientX: 500, clientY: 51.5 });
    const [[points]] = onPointsChange.mock.calls;
    expect(points[0].time).toBeCloseTo(5, 3);
    expect(points[0].db).toBeCloseTo(0, 3);
  });
});
