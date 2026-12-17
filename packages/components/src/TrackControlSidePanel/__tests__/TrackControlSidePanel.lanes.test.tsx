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

// 2026-12-15, "I should be able to reorder the automation lanes"
describe('TrackControlSidePanel — a lane row drags to reorder', () => {
  // jsdom lays nothing out: give each lane row the box its order and height imply
  const layOut = (c: HTMLElement) => {
    let top = 200;
    for (const row of Array.from(c.querySelectorAll<HTMLElement>('[data-track-lane-row]'))) {
      const height = parseFloat(row.style.height);
      const y = top;
      row.getBoundingClientRect = () => ({ top: y, bottom: y + height, left: 0, right: 268, width: 268, height, x: 0, y, toJSON: () => ({}) });
      top += height;
    }
  };
  type Row = { id: number; height: number };
  const Host = ({ initial, handlers }: {
    initial: Row[];
    handlers: { onLaneMove: (t: number, id: string | number, before: string | number | null) => void; onLaneMoveStart?: () => void; onLaneMoveEnd?: () => void; onClick?: () => void };
  }) => {
    const [rows, setRows] = React.useState(initial);
    const ref = React.useRef<HTMLDivElement>(null);
    React.useLayoutEffect(() => { if (ref.current) layOut(ref.current); });
    return (
      <div ref={ref}>
        <TrackControlSidePanel
          trackHeights={[114 + rows.reduce((n, r) => n + r.height, 0)]}
          onLaneMove={(t, id, before) => {
            handlers.onLaneMove(t, id, before);
            setRows((was) => {
              const moving = was.find((r) => r.id === id)!;
              const rest = was.filter((r) => r.id !== id);
              const at = before === null ? rest.length : rest.findIndex((r) => r.id === before);
              return [...rest.slice(0, at), moving, ...rest.slice(at)];
            });
          }}
          onLaneMoveStart={handlers.onLaneMoveStart}
          onLaneMoveEnd={handlers.onLaneMoveEnd}
          trackLanes={[{ height: rows.reduce((n, r) => n + r.height, 0), rows: rows.map((r) => ({ id: r.id, height: r.height, content: <div><span data-test-lane-grip aria-hidden="true">::</span>lane {r.id}<button data-test-lane-button>menu</button></div> })) }]}
        >
          <TrackControlPanel trackName="A" trackIndex={0} trackType="mono" onClick={handlers.onClick} />
        </TrackControlSidePanel>
      </div>
    );
  };
  const setup = (initial: Row[], extra: { onLaneMoveStart?: () => void; onLaneMoveEnd?: () => void; onClick?: () => void } = {}) => {
    const onLaneMove = vi.fn();
    const utils = render(
      <ThemeProvider theme={lightTheme}>
        <AccessibilityProfileProvider initialProfileId="au4-tab-groups">
          <Host initial={initial} handlers={{ onLaneMove, ...extra }} />
        </AccessibilityProfileProvider>
      </ThemeProvider>,
    );
    const main = (id: number) => utils.container.querySelector(`[data-track-lane-row][data-track-lane-id="${id}"] [data-track-lane-main]`) as HTMLElement;
    const order = () => Array.from(utils.container.querySelectorAll('[data-track-lane-row]')).map((r) => Number(r.getAttribute('data-track-lane-id')));
    return { ...utils, onLaneMove, main, order };
  };
  // Three 64px lanes: 200–264, 264–328, 328–392
  const three = [{ id: 1, height: 64 }, { id: 2, height: 64 }, { id: 3, height: 64 }];

  it('a press that does not travel moves nothing; past 4px the row is in hand and says so', () => {
    const onLaneMoveStart = vi.fn();
    const { main, onLaneMove, container } = setup(three, { onLaneMoveStart });
    fireEvent.mouseDown(main(1), { button: 0, clientY: 230 });
    fireEvent.mouseMove(document, { clientY: 233 });
    expect(onLaneMoveStart).not.toHaveBeenCalled();
    expect(container.querySelector('[data-lane-dragging]')).toBeNull();
    fireEvent.mouseMove(document, { clientY: 240 });
    expect(onLaneMoveStart).toHaveBeenCalledTimes(1);
    expect(container.querySelector('[data-lane-dragging]')?.getAttribute('data-track-lane-id')).toBe('1');
    expect(onLaneMove).not.toHaveBeenCalled();
    fireEvent.mouseUp(document);
    expect(container.querySelector('[data-lane-dragging]')).toBeNull();
  });

  it('the order follows the pointer live: past a neighbour\'s middle the lane lands on its far side, and back again', () => {
    const onLaneMoveEnd = vi.fn();
    const { main, onLaneMove, order } = setup(three, { onLaneMoveEnd });
    fireEvent.mouseDown(main(1), { button: 0, clientY: 230 });
    fireEvent.mouseMove(document, { clientY: 290 });   // short of lane 2's middle (296)
    expect(onLaneMove).not.toHaveBeenCalled();
    fireEvent.mouseMove(document, { clientY: 300 });   // past it
    expect(onLaneMove).toHaveBeenLastCalledWith(0, 1, 3);
    expect(order()).toEqual([2, 1, 3]);
    fireEvent.mouseMove(document, { clientY: 380 });   // past lane 3's middle (360)
    expect(onLaneMove).toHaveBeenLastCalledWith(0, 1, null);
    expect(order()).toEqual([2, 3, 1]);
    fireEvent.mouseMove(document, { clientY: 210 });   // all the way back up
    expect(onLaneMove).toHaveBeenLastCalledWith(0, 1, 2);
    expect(order()).toEqual([1, 2, 3]);
    expect(onLaneMove).toHaveBeenCalledTimes(3);
    fireEvent.mouseUp(document);
    expect(onLaneMoveEnd).toHaveBeenCalledTimes(1);
    onLaneMove.mockClear();
    fireEvent.mouseMove(document, { clientY: 380 });
    expect(onLaneMove).not.toHaveBeenCalled();
  });

  it('lanes of different heights do not flicker: one swap as the pointer crosses, none while it rests', () => {
    // A short lane over a tall one: 200–244, 244–444
    const { main, onLaneMove, order } = setup([{ id: 1, height: 44 }, { id: 2, height: 200 }]);
    fireEvent.mouseDown(main(1), { button: 0, clientY: 220 });
    fireEvent.mouseMove(document, { clientY: 350 });   // past the tall lane's middle (344)
    expect(order()).toEqual([2, 1]);
    fireEvent.mouseMove(document, { clientY: 351 });
    fireEvent.mouseMove(document, { clientY: 352 });
    expect(onLaneMove).toHaveBeenCalledTimes(1);
    fireEvent.mouseUp(document);
  });

  it('a press on one of the lane\'s controls starts no drag; the click after a drag does not select the track', async () => {
    const onClick = vi.fn();
    const { main, onLaneMove, container } = setup(three, { onClick });
    fireEvent.mouseDown(main(1).querySelector('[data-test-lane-button]') as HTMLElement, { button: 0, clientY: 230 });
    fireEvent.mouseMove(document, { clientY: 380 });
    fireEvent.mouseUp(document);
    expect(onLaneMove).not.toHaveBeenCalled();
    fireEvent.mouseDown(main(1), { button: 0, clientY: 230 });
    fireEvent.mouseMove(document, { clientY: 300 });
    fireEvent.mouseUp(document);
    fireEvent.click(container.querySelector('[data-track-lane-main]') as HTMLElement);
    expect(onClick).not.toHaveBeenCalled();
  });

  // 2026-12-16: "I don't want to drag the lane using the empty meter space…
  // Drag should happen in empty space. OR in grip icon" — the cell under
  // the meter strip is empty AND is not a handle
  it('the cell under the meter strip is empty and starts no drag; the main cell\'s bare space does', () => {
    const { container, onLaneMove, order, main } = setup(three);
    const strips = Array.from(container.querySelectorAll('[data-track-lane-row] [data-track-lane-strip]')) as HTMLElement[];
    expect(strips.map((s) => s.childElementCount)).toEqual([0, 0, 0]);
    fireEvent.mouseDown(strips[0], { button: 0, clientY: 230 });
    fireEvent.mouseMove(document, { clientY: 300 });
    fireEvent.mouseUp(document);
    expect(onLaneMove).not.toHaveBeenCalled();
    expect(container.querySelector('[data-lane-dragging]')).toBeNull();
    fireEvent.mouseDown(main(1), { button: 0, clientY: 230 });
    fireEvent.mouseMove(document, { clientY: 300 });
    expect(onLaneMove).toHaveBeenLastCalledWith(0, 1, 3);
    expect(order()).toEqual([2, 1, 3]);
    fireEvent.mouseUp(document);
  });

  it('a press on something the host drew in the row that is not a control — its grip — drags too', () => {
    const { container, onLaneMove } = setup(three);
    const grip = container.querySelector('[data-track-lane-row] [data-test-lane-grip]') as HTMLElement;
    fireEvent.mouseDown(grip, { button: 0, clientY: 230 });
    fireEvent.mouseMove(document, { clientY: 300 });
    expect(onLaneMove).toHaveBeenLastCalledWith(0, 1, 3);
    fireEvent.mouseUp(document);
  });

  it('a track with one lane has nothing to reorder', () => {
    const { main, onLaneMove } = setup([{ id: 1, height: 64 }]);
    fireEvent.mouseDown(main(1), { button: 0, clientY: 230 });
    fireEvent.mouseMove(document, { clientY: 500 });
    fireEvent.mouseUp(document);
    expect(onLaneMove).not.toHaveBeenCalled();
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

// 2026-12-16, a TRIAL ("for organisation I'm leaning towards C" → "Yes, build
// C as a trial"): the lanes get a HEADING ROW of their own in the card —
// "Automation · 2 lanes" — which folds them away and brings them back, in
// place of the chevron in the track's header.
describe('TrackControlSidePanel — the lanes\' heading row', () => {
  function renderHeading(over: { collapsed?: boolean; shown?: number; onAdd?: (() => void) | null } = {}) {
    const onToggle = vi.fn();
    const onAdd = over.onAdd === null ? undefined : (over.onAdd ?? vi.fn());
    const trackClick = vi.fn();
    const collapsed = over.collapsed ?? false;
    const utils = render(
      <ThemeProvider theme={lightTheme}>
        <AccessibilityProfileProvider initialProfileId="au4-tab-groups">
          <TrackControlSidePanel
            trackHeights={[114 + 24 + (collapsed ? 0 : 128), 114]}
            trackLanes={[{
              height: 24 + (collapsed ? 0 : 128),
              heading: { height: 24, count: 2, shown: over.shown ?? 2, collapsed, onToggle, onAdd },
              rows: collapsed ? [] : [
                { id: 1, height: 64, content: <div>Volume</div> },
                { id: 2, height: 64, content: <div>Pan</div> },
              ],
            }, undefined]}
          >
            <TrackControlPanel trackName="A" trackIndex={0} trackColor="#50a5ff" onClick={trackClick} />
            <TrackControlPanel trackName="B" trackIndex={1} />
          </TrackControlSidePanel>
        </AccessibilityProfileProvider>
      </ThemeProvider>,
    );
    const heading = () => utils.container.querySelector('[data-track-row-with-lanes="0"] [data-track-lanes-heading]') as HTMLElement;
    const toggle = () => heading().querySelector('[data-track-lanes-toggle]') as HTMLButtonElement;
    return { ...utils, onToggle, onAdd, trackClick, heading, toggle };
  }

  it('is the first row of the lanes, 24px with the 1px seam, above every lane row', () => {
    const { container, heading } = renderHeading();
    const stack = container.querySelector('[data-track-row-with-lanes="0"] [data-track-lane-headers]') as HTMLElement;
    expect(stack.style.height).toBe('152px');
    expect(stack.firstElementChild).toBe(heading());
    expect(heading().style.height).toBe('24px');
    expect(heading().style.paddingTop).toBe('1px');
    expect(container.querySelectorAll('[data-track-row-with-lanes="0"] [data-track-lane-row]')).toHaveLength(2);
    // The header keeps the track's own height
    expect((container.querySelector('[data-track-row-with-lanes="0"] .resizable-panel') as HTMLElement).style.height).toBe('114px');
  });

  it('names the lanes and their count, and its button says whether they show', () => {
    const open = renderHeading();
    expect(open.toggle().textContent).toBe('Automation2 lanes');
    expect(open.toggle().getAttribute('aria-expanded')).toBe('true');
    expect(open.toggle().getAttribute('aria-label')).toBe('Hide automation lanes');
    cleanup();
    const folded = renderHeading({ collapsed: true });
    expect(folded.toggle().getAttribute('aria-expanded')).toBe('false');
    expect(folded.toggle().getAttribute('aria-label')).toBe('Show 2 automation lanes');
    expect(folded.container.querySelectorAll('[data-track-lane-row]')).toHaveLength(0);
    cleanup();
    // One lane hidden from its own menu: the count says so
    const some = renderHeading({ shown: 1 });
    expect(some.toggle().textContent).toBe('Automation1 of 2 lanes');
  });

  it('a click anywhere on the row folds or unfolds — never selecting the track', () => {
    const { heading, toggle, onToggle, trackClick } = renderHeading();
    fireEvent.click(toggle());
    expect(onToggle).toHaveBeenCalledTimes(1);
    fireEvent.click(heading().querySelector('[data-track-lanes-heading-main]') as HTMLElement);
    expect(onToggle).toHaveBeenCalledTimes(2);
    expect(trackClick).not.toHaveBeenCalled();
  });

  it('its + adds a lane and does not fold; a host with no add draws none', () => {
    const { heading, onToggle, onAdd } = renderHeading();
    const add = heading().querySelector('button[aria-label="Add automation lane"]') as HTMLElement;
    fireEvent.click(add);
    expect(onAdd).toHaveBeenCalledTimes(1);
    expect(onToggle).not.toHaveBeenCalled();
    cleanup();
    const none = renderHeading({ onAdd: null });
    expect(none.heading().querySelector('button[aria-label="Add automation lane"]')).toBeNull();
  });

  it('the cell under the meter strip is empty, and the heading is no lane: it does not drag', () => {
    const onLaneMove = vi.fn();
    const { heading } = renderHeading();
    expect((heading().querySelector('[data-track-lane-strip]') as HTMLElement).childElementCount).toBe(0);
    expect(heading().hasAttribute('data-track-lane-row')).toBe(false);
    fireEvent.mouseDown(heading(), { button: 0, clientY: 10 });
    fireEvent.mouseMove(document, { clientY: 200 });
    fireEvent.mouseUp(document);
    expect(onLaneMove).not.toHaveBeenCalled();
  });
});

// 2026-12-16, "an issue I'm having is fighting the urge to click a lane to
// select it" → "Try it": a plain click on a lane's row selects THAT LANE
// (its track with it); the row says so.
describe('TrackControlSidePanel — a lane is selected by a click on its row', () => {
  function renderSelectable(selectedLane?: { trackIndex: number; laneId: number }) {
    const onLaneSelect = vi.fn();
    const header = { onClick: vi.fn(), onRangeSelection: vi.fn(), onToggleSelection: vi.fn() };
    const utils = render(
      <ThemeProvider theme={lightTheme}>
        <AccessibilityProfileProvider initialProfileId="au4-tab-groups">
          <TrackControlSidePanel
            trackHeights={[114 + 128, 114]}
            onLaneSelect={onLaneSelect}
            selectedLane={selectedLane}
            trackLanes={[{
              height: 128,
              rows: [
                { id: 1, height: 64, content: <div>Volume<button data-test-lane-button>menu</button></div> },
                { id: 2, height: 64, content: <div>Pan</div> },
              ],
            }, undefined]}
          >
            <TrackControlPanel trackName="A" trackIndex={0} {...header} />
            <TrackControlPanel trackName="B" trackIndex={1} />
          </TrackControlSidePanel>
        </AccessibilityProfileProvider>
      </ThemeProvider>,
    );
    const rows = () => Array.from(utils.container.querySelectorAll('[data-track-row-with-lanes="0"] [data-track-lane-row]')) as HTMLElement[];
    return { ...utils, onLaneSelect, header, rows };
  }

  it('a plain click on the row\'s bare space, or the cell under the meter strip, selects the lane — after the track\'s own click', () => {
    const { rows, onLaneSelect, header } = renderSelectable();
    fireEvent.click(rows()[1].querySelector('[data-track-lane-main]') as HTMLElement);
    expect(header.onClick).toHaveBeenCalledTimes(1);
    expect(onLaneSelect).toHaveBeenCalledWith(0, 2);
    // The track's click runs first: it lets go of whatever was selected
    expect(header.onClick.mock.invocationCallOrder[0]).toBeLessThan(onLaneSelect.mock.invocationCallOrder[0]);
    fireEvent.click(rows()[0].querySelector('[data-track-lane-strip]') as HTMLElement);
    expect(onLaneSelect).toHaveBeenLastCalledWith(0, 1);
  });

  it('Shift and Cmd clicks stay the track\'s, and a click on one of the lane\'s controls selects nothing', () => {
    const { rows, onLaneSelect, header } = renderSelectable();
    const main = rows()[0].querySelector('[data-track-lane-main]') as HTMLElement;
    fireEvent.click(main, { shiftKey: true });
    fireEvent.click(main, { metaKey: true });
    fireEvent.click(rows()[0].querySelector('[data-test-lane-button]') as HTMLElement);
    expect(header.onRangeSelection).toHaveBeenCalledTimes(1);
    expect(header.onToggleSelection).toHaveBeenCalledTimes(1);
    expect(onLaneSelect).not.toHaveBeenCalled();
  });

  it('the selected lane\'s row is marked, and only it', () => {
    const { rows } = renderSelectable({ trackIndex: 0, laneId: 2 });
    expect(rows().map((r) => r.hasAttribute('data-lane-selected'))).toEqual([false, true]);
    cleanup();
    const other = renderSelectable({ trackIndex: 1, laneId: 2 });
    expect(other.rows().some((r) => r.hasAttribute('data-lane-selected'))).toBe(false);
  });
});


// THE MASTER'S LANES (2026-12-16): the pinned footer — the master row's
// header — takes lanes under it as a track's header does: the same heading
// row and lane rows, in one card with the footer's header
describe('TrackControlSidePanel — lanes under the pinned footer', () => {
  function renderFooter(props: { selectedLane?: { trackIndex: number; laneId: number } | null; lanes?: boolean } = {}) {
    const onLaneSelect = vi.fn();
    const onLaneResize = vi.fn();
    const onToggle = vi.fn();
    const utils = render(
      <ThemeProvider theme={lightTheme}>
        <AccessibilityProfileProvider initialProfileId="au4-tab-groups">
          <TrackControlSidePanel
            trackHeights={[114]}
            onLaneSelect={onLaneSelect}
            onLaneResize={onLaneResize}
            selectedLane={props.selectedLane}
            footer={<div data-test-footer style={{ height: 64 }}>Master</div>}
            footerLanes={props.lanes === false ? undefined : {
              height: 32 + 64 + 80,
              colour: '#cc8800',
              heading: { height: 32, count: 2, shown: 2, collapsed: false, onToggle },
              rows: [
                { id: 1, height: 64, content: <div data-test-lane>Wet/Dry<button data-test-lane-button>menu</button></div> },
                { id: 2, height: 80, content: <div data-test-lane>Decay</div> },
              ],
            }}
          >
            <TrackControlPanel trackName="A" trackIndex={0} onClick={onClick} />
          </TrackControlSidePanel>
        </AccessibilityProfileProvider>
      </ThemeProvider>,
    );
    const card = () => utils.container.querySelector('[data-track-row-with-lanes="footer"]') as HTMLElement;
    const rows = () => Array.from(card().querySelectorAll('[data-track-lane-row]')) as HTMLElement[];
    return { ...utils, onLaneSelect, onLaneResize, onToggle, card, rows };
  }

  it('the footer and its lanes are one card, outside the scrolling list: the heading row, then a row per lane', () => {
    const { container, card, rows } = renderFooter();
    expect(card().closest('.track-control-side-panel__footer')).not.toBeNull();
    expect(card().closest('.track-control-side-panel__list')).toBeNull();
    expect(card().querySelector('[data-test-footer]')).not.toBeNull();
    expect((card().querySelector('[data-track-lane-headers]') as HTMLElement).style.height).toBe('176px');
    expect(card().querySelector('[data-track-lanes-heading]')).not.toBeNull();
    expect(rows().map((r) => r.style.height)).toEqual(['64px', '80px']);
    // Its colour edge runs down the lanes
    expect(card().querySelector('[data-track-lane-colour-edge]')).not.toBeNull();
    // The track above has no lanes of its own
    expect(container.querySelector('[data-track-row-with-lanes="0"]')).toBeNull();
  });

  it('no lanes, no card: the footer is drawn as it was', () => {
    const { container } = renderFooter({ lanes: false });
    expect(container.querySelector('[data-track-row-with-lanes="footer"]')).toBeNull();
    expect(container.querySelector('.track-control-side-panel__footer [data-test-footer]')).not.toBeNull();
  });

  it('a click on a lane\'s row selects it — the footer\'s index, -1 — and never a track; a control selects nothing', () => {
    const { rows, onLaneSelect } = renderFooter();
    onClick.mockClear();
    fireEvent.click(rows()[1].querySelector('[data-track-lane-main]') as HTMLElement);
    expect(onLaneSelect).toHaveBeenCalledWith(-1, 2);
    expect(onClick).not.toHaveBeenCalled();
    onLaneSelect.mockClear();
    fireEvent.click(rows()[0].querySelector('[data-test-lane-button]') as HTMLElement);
    expect(onLaneSelect).not.toHaveBeenCalled();
  });

  it('the selected footer lane is marked, and a track\'s lane of the same id is not it', () => {
    expect(renderFooter({ selectedLane: { trackIndex: -1, laneId: 2 } }).rows().map((r) => r.hasAttribute('data-lane-selected'))).toEqual([false, true]);
    cleanup();
    expect(renderFooter({ selectedLane: { trackIndex: 0, laneId: 2 } }).rows().some((r) => r.hasAttribute('data-lane-selected'))).toBe(false);
  });

  // THE MASTER PANEL (2026-12-16, "could it be in a panel?"): a header
  // pinned above the footer's lanes, and the lanes in a viewport of a
  // given height that the host scrolls
  it('a footer header sits above the lanes, outside their viewport; the viewport is the height it is given and clips', () => {
    const bodyRef = React.createRef<HTMLDivElement>();
    const { container } = render(
      <ThemeProvider theme={lightTheme}>
        <AccessibilityProfileProvider initialProfileId="au4-tab-groups">
          <TrackControlSidePanel
            trackHeights={[114]}
            footerHeader={<div data-test-bar>Master</div>}
            footerBodyHeight={90}
            footerBodyRef={bodyRef}
            footerLanes={{ height: 144, rows: [{ id: 'volume', height: 64, content: <div>Volume</div> }, { id: 2, height: 80, content: <div>Decay</div> }] }}
          >
            <TrackControlPanel trackName="A" trackIndex={0} />
          </TrackControlSidePanel>
        </AccessibilityProfileProvider>
      </ThemeProvider>,
    );
    const footer = container.querySelector('.track-control-side-panel__footer') as HTMLElement;
    const bar = footer.querySelector('[data-test-bar]') as HTMLElement;
    const viewport = footer.querySelector('[data-footer-lanes-viewport]') as HTMLElement;
    expect(bar).not.toBeNull();
    expect(viewport.contains(bar)).toBe(false);
    expect(viewport.style.height).toBe('90px');
    expect(viewport.style.overflow).toBe('hidden');
    expect(bodyRef.current).toBe(viewport);
    // No heading row was asked for: the rows alone, the first a string id
    expect(viewport.querySelector('[data-track-lanes-heading]')).toBeNull();
    expect(Array.from(viewport.querySelectorAll('[data-track-lane-row]')).map((r) => r.getAttribute('data-track-lane-id'))).toEqual(['volume', '2']);
  });

  // THE MASTER HEADER (2026-12-17): the pinned block is drawn in its own
  // tone, which the host hands over as CSS variables
  it('the pinned block takes the host\'s style — its own colours, as CSS variables', () => {
    const { container } = render(
      <ThemeProvider theme={lightTheme}>
        <AccessibilityProfileProvider initialProfileId="au4-tab-groups">
          <TrackControlSidePanel
            trackHeights={[114]}
            footerHeader={<div data-test-footer-header />}
            footerStyle={{ ['--test-tone' as string]: '#212433' } as React.CSSProperties}
          >
            <TrackControlPanel trackName="A" trackIndex={0} />
          </TrackControlSidePanel>
        </AccessibilityProfileProvider>
      </ThemeProvider>,
    );
    const pinned = container.querySelector('.track-control-side-panel__footer') as HTMLElement;
    expect(pinned.style.getPropertyValue('--test-tone')).toBe('#212433');
  });

  it('the heading row folds, and a lane resizes by its bottom edge, reported with the footer\'s index', () => {
    const { card, rows, onToggle, onLaneResize } = renderFooter();
    fireEvent.click(card().querySelector('[data-track-lanes-heading]') as HTMLElement);
    expect(onToggle).toHaveBeenCalled();
    const edge = rows()[0].querySelector('[data-track-lane-resize]') as HTMLElement;
    fireEvent.mouseDown(edge, { button: 0, clientY: 100 });
    fireEvent.mouseMove(document, { clientY: 130 });
    fireEvent.mouseUp(document, { clientY: 130 });
    expect(onLaneResize).toHaveBeenCalledWith(-1, 1, 94);
  });
});
