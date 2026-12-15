import React from 'react';
import { render, cleanup, fireEvent } from '@testing-library/react';
import { describe, it, expect, afterEach, vi } from 'vitest';
import { lightTheme } from '@audacity-ui/tokens';
import { ThemeProvider } from '../../ThemeProvider/ThemeProvider';
import { AccessibilityProfileProvider } from '../../contexts/AccessibilityProfileContext';
import { TrackControlSidePanel } from '../TrackControlSidePanel';
import { TrackControlPanel } from '../../TrackControlPanel';

afterEach(cleanup);

// AUTOMATION LANES (2026-12-15): THE EXTENDED TRACK HEADER — "the automation
// lane really ought to be PART of the track header". A track with lanes is
// ONE card: the header at the track's own height, then a row per lane inside
// the same card — one colour edge down the whole of it, one tone, one focus
// frame. The resize edge stays the header's: it sets the TRACK's height.
const onClick = vi.fn();
const onRangeSelection = vi.fn();
const onToggleSelection = vi.fn();

function renderPanel(props: { state?: 'idle' | 'active'; focusedTrackIndex?: number | null } = {}) {
  const onTrackResize = vi.fn();
  const utils = render(
    <ThemeProvider theme={lightTheme}>
      <AccessibilityProfileProvider initialProfileId="au4-tab-groups">
        <TrackControlSidePanel
          trackHeights={[114 + 64 + 80, 114]}
          onTrackResize={onTrackResize}
          focusedTrackIndex={props.focusedTrackIndex ?? null}
          trackLanes={[{
            height: 144,
            rows: [
              { id: 1, height: 64, content: <div data-test-lane>Volume<button data-test-lane-button>menu</button></div> },
              { id: 2, height: 80, content: <div data-test-lane>Pan</div> },
            ],
          }, undefined]}
        >
          <TrackControlPanel trackName="A" trackIndex={0} trackColor="#50a5ff" state={props.state ?? 'idle'} onClick={onClick} onRangeSelection={onRangeSelection} onToggleSelection={onToggleSelection} />
          <TrackControlPanel trackName="B" trackIndex={1} />
        </TrackControlSidePanel>
      </AccessibilityProfileProvider>
    </ThemeProvider>,
  );
  return { ...utils, onTrackResize };
}

describe('TrackControlSidePanel — the extended track header', () => {
  it('the row is the track\'s height plus its lanes; the header keeps the track\'s own height', () => {
    const { container } = renderPanel();
    const row = container.querySelector('[data-track-row-with-lanes="0"]') as HTMLElement;
    expect(row.style.height).toBe('258px');
    expect((row.querySelector('.resizable-panel') as HTMLElement).style.height).toBe('114px');
    expect((row.querySelector('[data-track-lane-headers]') as HTMLElement).style.height).toBe('144px');
  });

  it('each lane is a row of the card: a 1px seam, then a main cell with the host\'s controls and a cell under the meter strip', () => {
    const { container } = renderPanel();
    const rows = Array.from(container.querySelectorAll('[data-track-row-with-lanes="0"] [data-track-lane-row]')) as HTMLElement[];
    expect(rows.map((r) => r.style.height)).toEqual(['64px', '80px']);
    for (const row of rows) {
      expect(row.style.paddingTop).toBe('1px');
      expect(row.querySelector('[data-track-lane-main]')).not.toBeNull();
      expect(row.querySelector('[data-track-lane-strip]')).not.toBeNull();
    }
    expect(rows.map((r) => r.querySelector('[data-track-lane-main]')?.textContent)).toEqual(['Volumemenu', 'Pan']);
  });

  it('ONE colour edge runs down the lanes, in the track\'s colour: muted while the track is not selected, bright while it is', () => {
    const idle = renderPanel();
    const edge = idle.container.querySelector('[data-track-row-with-lanes="0"] [data-track-lane-colour-edge]') as HTMLElement;
    expect(edge.getAttribute('data-track-lane-colour-edge')).toBe('muted');
    expect(edge.style.getPropertyValue('--tcsp-lane-colour')).toBe('#50a5ff');
    cleanup();
    const selected = renderPanel({ state: 'active' });
    expect(selected.container.querySelector('[data-track-lane-colour-edge]')?.getAttribute('data-track-lane-colour-edge')).toBe('bright');
  });

  it('the focus frame is the whole card\'s: the row carries the focused state, not only the header', () => {
    const { container } = renderPanel({ focusedTrackIndex: 0 });
    const row = container.querySelector('[data-track-row-with-lanes="0"]') as HTMLElement;
    expect(row.classList.contains('track-control-side-panel__extended--focused')).toBe(true);
    cleanup();
    const other = renderPanel({ focusedTrackIndex: 1 });
    expect((other.container.querySelector('[data-track-row-with-lanes="0"]') as HTMLElement).classList.contains('track-control-side-panel__extended--focused')).toBe(false);
  });

  // 2026-12-15, "Clicking on a automation lane track header ought to select
  // the parent track header": a lane row is part of the header, so a click
  // on it is the header's click — plain, Shift and Cmd alike
  describe('a click on a lane row is the track header\'s click', () => {
    const laneMain = (c: HTMLElement) => c.querySelector('[data-track-row-with-lanes="0"] [data-track-lane-main]') as HTMLElement;

    it('plain selects the track; on the cell under the meter strip too', () => {
      onClick.mockClear();
      const { container } = renderPanel();
      fireEvent.click(laneMain(container));
      expect(onClick).toHaveBeenCalledTimes(1);
      fireEvent.click(container.querySelector('[data-track-row-with-lanes="0"] [data-track-lane-strip]') as HTMLElement);
      expect(onClick).toHaveBeenCalledTimes(2);
    });

    it('Shift is the range, Cmd / Ctrl the toggle', () => {
      onClick.mockClear(); onRangeSelection.mockClear(); onToggleSelection.mockClear();
      const { container } = renderPanel();
      fireEvent.click(laneMain(container), { shiftKey: true });
      fireEvent.click(laneMain(container), { metaKey: true });
      expect(onRangeSelection).toHaveBeenCalledTimes(1);
      expect(onToggleSelection).toHaveBeenCalledTimes(1);
      expect(onClick).not.toHaveBeenCalled();
    });

    it('a click on one of the lane\'s controls selects nothing', () => {
      onClick.mockClear();
      const { container } = renderPanel();
      fireEvent.click(container.querySelector('[data-test-lane-button]') as HTMLElement);
      expect(onClick).not.toHaveBeenCalled();
    });
  });

  it('a track with no lanes is drawn as before', () => {
    const { container } = renderPanel();
    expect(container.querySelector('[data-track-row-with-lanes="1"]')).toBeNull();
  });
});

// 2026-12-15, "Should I be able to resize each one?"
describe('TrackControlSidePanel — each lane resizes by its bottom edge', () => {
  const setup = (handlers: {
    onLaneResize?: (trackIndex: number, laneId: string | number, height: number) => void;
    onLaneResizeReset?: (trackIndex: number, laneId: string | number) => void;
    onClick?: () => void;
  }) => render(
    <ThemeProvider theme={lightTheme}>
      <AccessibilityProfileProvider initialProfileId="au4-tab-groups">
        <TrackControlSidePanel
          trackHeights={[114 + 64 + 80]}
          onLaneResize={handlers.onLaneResize}
          onLaneResizeReset={handlers.onLaneResizeReset}
          trackLanes={[{ height: 144, rows: [{ id: 1, height: 64, content: <div>Volume</div> }, { id: 2, height: 80, content: <div>Pan</div> }] }]}
        >
          <TrackControlPanel trackName="A" trackIndex={0} trackType="mono" onClick={handlers.onClick} />
        </TrackControlSidePanel>
      </AccessibilityProfileProvider>
    </ThemeProvider>,
  );
  const edges = (c: HTMLElement) => Array.from(c.querySelectorAll('[data-track-lane-row] [data-track-lane-resize]')) as HTMLElement[];

  it('every lane row has a resize edge when the host takes resizes, none when it does not', () => {
    expect(edges(setup({ onLaneResize: vi.fn() }).container)).toHaveLength(2);
    cleanup();
    expect(edges(setup({}).container)).toHaveLength(0);
  });

  it('a drag reports that lane\'s height from the press: down is taller, up shorter, and back is where it began', () => {
    const onLaneResize = vi.fn();
    const { container } = setup({ onLaneResize });
    const edge = edges(container)[1];
    fireEvent.mouseDown(edge, { button: 0, clientY: 300 });
    fireEvent.mouseMove(document, { clientY: 330 });
    expect(onLaneResize).toHaveBeenLastCalledWith(0, 2, 110);
    fireEvent.mouseMove(document, { clientY: 280 });
    expect(onLaneResize).toHaveBeenLastCalledWith(0, 2, 60);
    fireEvent.mouseMove(document, { clientY: 300 });
    expect(onLaneResize).toHaveBeenLastCalledWith(0, 2, 80);
    fireEvent.mouseUp(document);
    onLaneResize.mockClear();
    fireEvent.mouseMove(document, { clientY: 400 });
    expect(onLaneResize).not.toHaveBeenCalled();
  });

  it('a double-click on the edge resets that lane; neither gesture selects the track', async () => {
    const onLaneResize = vi.fn();
    const onLaneResizeReset = vi.fn();
    const onClick = vi.fn();
    const { container } = setup({ onLaneResize, onLaneResizeReset, onClick });
    const edge = edges(container)[0];
    fireEvent.doubleClick(edge);
    expect(onLaneResizeReset).toHaveBeenCalledWith(0, 1);
    fireEvent.click(edge);
    expect(onClick).not.toHaveBeenCalled();
    // The click the browser fires on the ROW after a drag let go off the edge
    fireEvent.mouseDown(edge, { button: 0, clientY: 100 });
    fireEvent.mouseMove(document, { clientY: 120 });
    fireEvent.mouseUp(document);
    fireEvent.click(container.querySelector('[data-track-lane-main]') as HTMLElement);
    expect(onClick).not.toHaveBeenCalled();
    // …and a plain click on the row afterwards still selects
    await new Promise((r) => setTimeout(r, 0));
    fireEvent.click(container.querySelector('[data-track-lane-main]') as HTMLElement);
    expect(onClick).toHaveBeenCalledTimes(1);
  });
});

// 2026-12-15, "how can I collapse the lanes to save height?"
describe('TrackControlSidePanel — hide and show a track\'s lanes from its menu', () => {
  const menuLabels = (lanes: Array<{ count: number; collapsed: boolean; hidden?: number } | undefined>, onToggle = vi.fn()) => {
    const utils = render(
      <ThemeProvider theme={lightTheme}>
        <AccessibilityProfileProvider initialProfileId="au4-tab-groups">
          <TrackControlSidePanel trackHeights={[114]} automation={{ onAdd: vi.fn(), lanes, onLanesShown: onToggle }}>
            <TrackControlPanel trackName="A" trackIndex={0} trackType="mono" />
          </TrackControlSidePanel>
        </AccessibilityProfileProvider>
      </ThemeProvider>,
    );
    fireEvent.contextMenu(utils.container.querySelector('.track-control-panel') as HTMLElement);
    const labels = Array.from(document.querySelectorAll('.context-menu-item-label')).map((l) => l.textContent);
    return { ...utils, labels, onToggle };
  };
  const item = (label: string) => Array.from(document.querySelectorAll('.context-menu-item')).find((i) => i.querySelector('.context-menu-item-label')?.textContent === label) as HTMLElement;

  it('a track with lanes showing offers to hide them, right under Add automation lane', () => {
    const { labels, onToggle } = menuLabels([{ count: 2, collapsed: false }]);
    expect(labels[labels.indexOf('Add automation lane') + 1]).toBe('Hide automation lanes');
    fireEvent.click(item('Hide automation lanes'));
    expect(onToggle).toHaveBeenCalledWith(0, false);
  });

  it('with them folded away it offers to show them', () => {
    const { labels, onToggle } = menuLabels([{ count: 2, collapsed: true }]);
    expect(labels).toContain('Show automation lanes');
    expect(labels).not.toContain('Hide automation lanes');
    fireEvent.click(item('Show automation lanes'));
    expect(onToggle).toHaveBeenCalledWith(0, true);
  });

  it('with some lanes hidden one by one it offers both: hide the rest, or bring the hidden ones back', () => {
    const { labels, onToggle } = menuLabels([{ count: 3, collapsed: false, hidden: 1 }]);
    expect(labels).toContain('Hide automation lanes');
    expect(labels).toContain('Show hidden automation lanes');
    fireEvent.click(item('Show hidden automation lanes'));
    expect(onToggle).toHaveBeenCalledWith(0, true);
  });

  it('a track with no lanes has neither', () => {
    const { labels } = menuLabels([undefined]);
    expect(labels).toContain('Add automation lane');
    expect(labels.some((l) => l === 'Hide automation lanes' || l === 'Show automation lanes')).toBe(false);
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

  it('Add automation lane is one item: it adds an empty lane, no parameter asked for', () => {
    const onAdd = vi.fn();
    const { item } = openMenu({ onAdd });
    const add = item('Add automation lane')!;
    expect(add).toBeTruthy();
    // A plain item, not a parent of parameters
    expect(add.querySelector('.context-menu-item-arrow, [data-submenu-arrow]')).toBeNull();
    expect(item('Volume')).toBeUndefined();
    fireEvent.click(add);
    expect(onAdd).toHaveBeenCalledWith(0);
  });

  it('no automation prop, no item', () => {
    const { item } = openMenu(undefined);
    expect(item('Add automation lane')).toBeUndefined();
  });
});
