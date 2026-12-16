/** The master row's parts: the lane that edits the automation, the header, the strip. */
import { describe, it, expect, afterEach, vi } from 'vitest';
import { render, cleanup, fireEvent } from '@testing-library/react';
import { PreferencesProvider, ThemeProvider } from '@audacity-ui/components';
import { MasterLane } from '../MasterLane';
import { MasterTrackHeader } from '../MasterTrackHeader';
import { MasterAutomationStrip } from '../MasterAutomationStrip';

afterEach(cleanup);

const wrap = (ui: React.ReactElement) => render(<PreferencesProvider><ThemeProvider>{ui}</ThemeProvider></PreferencesProvider>);

// The envelope's 0 dB line in a 114px lane (the layer's own curve:
// 111 usable px, 0 dB at (60/72)³ of the way up)
const ZERO_DB_Y = 111 - ((60 / 72) ** 3) * 111;
const lane = (over: Partial<React.ComponentProps<typeof MasterLane>> = {}) => {
  const props: React.ComponentProps<typeof MasterLane> = {
    points: [], onPointsChange: vi.fn(), pixelsPerSecond: 100,
    contentWidth: 2000, scrollLeft: 0, height: 114, playheadPosition: 0, ...over,
  };
  return { props, ...wrap(<MasterLane {...props} />) };
};

describe('the master lane', () => {
  it('a click on the line adds a point in project seconds — no tool needed', () => {
    const { props, container } = lane();
    const layer = container.querySelector('[data-automation-lane-editor] > div') as HTMLElement;
    fireEvent.mouseDown(layer, { clientX: 500, clientY: ZERO_DB_Y });
    fireEvent.mouseUp(document, { clientX: 500, clientY: ZERO_DB_Y });
    expect(props.onPointsChange).toHaveBeenCalledTimes(1);
    const [[points]] = (props.onPointsChange as ReturnType<typeof vi.fn>).mock.calls;
    expect(points).toHaveLength(1);
    expect(points[0].time).toBeCloseTo(5, 3);
    expect(points[0].db).toBeCloseTo(0, 0);
  });

  // 2026-12-16, clearing envelope points
  it('a right-click in the lane offers Clear envelope points: it empties the line, and is dimmed with no points', () => {
    const find = () => Array.from(document.querySelectorAll<HTMLElement>('.context-menu-item')).find((i) => i.textContent?.includes('Clear envelope points'))!;
    const { props, container } = lane({ points: [{ time: 1, db: -6 }] });
    fireEvent.contextMenu(container.querySelector('[data-master-lane]') as HTMLElement, { clientX: 300, clientY: 40 });
    fireEvent.click(find());
    expect(props.onPointsChange).toHaveBeenCalledWith([]);
    cleanup();
    const empty = lane();
    fireEvent.contextMenu(empty.container.querySelector('[data-master-lane]') as HTMLElement, { clientX: 300, clientY: 40 });
    expect(find().getAttribute('aria-disabled')).toBe('true');
  });

  it('a point dragged to the project\'s start keeps the other points (no clip-origin wipe)', () => {
    const points = [{ time: 0.5, db: 0 }, { time: 3, db: 0 }];
    const { props, container } = lane({ points });
    const layer = container.querySelector('[data-automation-lane-editor] > div') as HTMLElement;
    fireEvent.mouseDown(layer, { clientX: 50, clientY: ZERO_DB_Y });
    fireEvent.mouseMove(document, { clientX: 20, clientY: ZERO_DB_Y });
    fireEvent.mouseMove(document, { clientX: 0, clientY: ZERO_DB_Y });
    fireEvent.mouseUp(document, { clientX: 0, clientY: ZERO_DB_Y });
    const calls = (props.onPointsChange as ReturnType<typeof vi.fn>).mock.calls;
    const last = calls[calls.length - 1][0] as { time: number }[];
    expect(last.map((p) => p.time).sort((a, b) => a - b)).toEqual([0, 3]);
  });

  it('moves with the canvas scroll', () => {
    const { container } = lane({ scrollLeft: 300 });
    const content = container.querySelector('[data-master-lane-content]') as HTMLElement;
    expect(content.style.transform).toBe('translateX(-300px)');
  });

  it('its playhead is the tracks\' own cursor (white, edged in black), at the playhead\'s place', () => {
    const { container } = lane({ playheadPosition: 2 });
    const cursor = container.querySelector('[data-master-lane-content] .playhead-cursor') as HTMLElement;
    expect(cursor).not.toBeNull();
    expect(cursor.style.left).toBe(`${12 + 2 * 100}px`);
    expect(cursor.querySelector('.playhead-cursor__line')).not.toBeNull();
    expect(container.querySelector('.master-lane__playhead')).toBeNull();
  });
});

describe('the master header', () => {
  const header = (over: Partial<React.ComponentProps<typeof MasterTrackHeader>> = {}) => {
    const props: React.ComponentProps<typeof MasterTrackHeader> = {
      volume: 0.5, onVolumeChange: vi.fn(), level: 0, height: 64, muted: false, onMuteToggle: vi.fn(),
      onOpenEffects: vi.fn(), onCollapse: vi.fn(), onExpand: vi.fn(), onResetHeight: vi.fn(), onHide: vi.fn(), ...over,
    };
    return { props, ...wrap(<MasterTrackHeader {...props} />) };
  };

  it('is named Master and carries no track index', () => {
    const { container } = header();
    const el = container.querySelector('[data-master-header]') as HTMLElement;
    expect(el.textContent).toContain('Master');
    expect(container.querySelector('[data-track-panel-index]')).toBeNull();
  });

  it('is drawn by the track header itself: no Solo, no pan knob, the gold as its colour edge', () => {
    const { container } = header({ height: 114 });
    const panel = container.querySelector('[data-master-header] > .track-control-panel') as HTMLElement;
    expect(panel).not.toBeNull();
    expect(panel.querySelector('button[aria-label="Solo"]')).toBeNull();
    expect(panel.querySelector('[data-tcp-slot="pan"]')).toBeNull();
    expect(panel.querySelector('[data-tcp-slot="volume"]')).not.toBeNull();
    expect(panel.querySelector('[data-track-colour-edge]')).not.toBeNull();
  });

  it('the card sits as far below the line as it does in from the left (12px each)', () => {
    const { container } = header();
    const rail = container.querySelector('[data-master-header]') as HTMLElement;
    expect(rail.style.paddingTop).toBe('12px');
    expect(rail.style.paddingLeft).toBe('12px');
  });

  it('at the default 64 it is one row, as a collapsed track is: Master, M, fx and the menu', () => {
    const { container } = header({ height: 64 });
    const row = container.querySelector('.track-control-panel__header') as HTMLElement;
    expect(row.textContent).toContain('Master');
    expect(row.querySelector('button[aria-label="Mute"]')).not.toBeNull();
    expect(row.querySelector('button[aria-label="Effects"]')).not.toBeNull();
    expect(row.querySelector('button[aria-label="Track menu"]')).not.toBeNull();
    expect(container.querySelector('[data-tcp-slot="volume"]')).toBeNull();
  });

  it('its menu has Clear envelope points, dimmed until the line has points', () => {
    const find = () => Array.from(document.querySelectorAll<HTMLElement>('.context-menu-item')).find((i) => i.textContent?.includes('Clear envelope points'))!;
    const first = header({ hasPoints: false, onClearPoints: vi.fn() });
    fireEvent.click(first.container.querySelector('button[aria-label="Track menu"]') as HTMLElement);
    expect(find().getAttribute('aria-disabled')).toBe('true');
    cleanup();
    const { props, container } = header({ hasPoints: true, onClearPoints: vi.fn() });
    fireEvent.click(container.querySelector('button[aria-label="Track menu"]') as HTMLElement);
    fireEvent.click(find());
    expect(props.onClearPoints).toHaveBeenCalledTimes(1);
  });

  it('its menu has Track height and Hide master track; Hide hides', () => {
    const { props, container } = header();
    fireEvent.click(container.querySelector('button[aria-label="Track menu"]') as HTMLElement);
    const labels = Array.from(document.querySelectorAll('.context-menu-item-label')).map((l) => l.textContent);
    expect(labels).toEqual(expect.arrayContaining(['Track height', 'Hide master track']));
    const hide = Array.from(document.querySelectorAll<HTMLElement>('.context-menu-item')).find((i) => i.textContent?.includes('Hide master track'))!;
    fireEvent.click(hide);
    expect(props.onHide).toHaveBeenCalled();
  });

  it('taller, its volume slider shows the master volume and reports a change', () => {
    const { props, container } = header({ volume: 0.5, height: 114 });
    const slider = container.querySelector('[data-tcp-slot="volume"] input[type="range"], [data-tcp-slot="volume"] [role="slider"]') as HTMLElement;
    expect(slider.getAttribute('aria-valuenow') ?? (slider as HTMLInputElement).value).toBe('50');
    fireEvent.change(slider, { target: { value: '60' } });
    expect(props.onVolumeChange).toHaveBeenLastCalledWith(0.6);
  });

  it('M reports the press and shows the muted state', () => {
    const { container, props } = header();
    const mute = container.querySelector('[data-master-header] button[aria-label="Mute"]') as HTMLElement;
    expect(mute.textContent).toBe('M');
    expect(mute.getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(mute);
    expect(props.onMuteToggle).toHaveBeenCalled();
    cleanup();
    const muted = header({ muted: true }).container.querySelector('button[aria-label="Mute"]') as HTMLElement;
    expect(muted.getAttribute('aria-pressed')).toBe('true');
  });

  it('the fx button opens the effects panel', () => {
    const { props, container } = header();
    const fx = container.querySelector('button[aria-label="Effects"]') as HTMLElement;
    expect(fx.textContent).toBe('fx');
    fireEvent.click(fx);
    expect(props.onOpenEffects).toHaveBeenCalled();
  });
});

describe('the hidden-automation strip', () => {
  it('says the automation is on, and Show shows the row', () => {
    const onShow = vi.fn();
    const { container } = wrap(<MasterAutomationStrip onShow={onShow} />);
    const strip = container.querySelector('[data-master-automation-strip]') as HTMLElement;
    expect(strip.textContent).toContain('Master volume automation is on');
    fireEvent.click(strip.querySelector('button') as HTMLElement);
    expect(onShow).toHaveBeenCalled();
  });
});
