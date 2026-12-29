import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { render, cleanup, fireEvent, waitFor, act } from '@testing-library/react';
import { PreferencesProvider, ThemeProvider, lightTheme } from '@audacity-ui/components';
import { PlotSpectrumWindow, MAX_ANALYSED_SAMPLES, STRETCHED_WARNING, type PlotSpectrumSource } from '../PlotSpectrumWindow';
import { downloadBlob } from '../../utils/downloadBlob';
import { computeSpectrum } from '../../utils/spectrum';
import { spectrumExportText } from '../../utils/spectrumFile';

vi.mock('../../utils/downloadBlob', () => ({ downloadBlob: vi.fn() }));

// the window keeps its settings in the preferences (2026-12-08): each test starts from the defaults
afterEach(() => { cleanup(); localStorage.clear(); });

// Plot spectrum (2026-11-16): click-to-focus
const tone = Float32Array.from({ length: 8192 }, (_, i) => Math.sin((2 * Math.PI * 1000 * i) / 44100));

function renderWindow(selection: PlotSpectrumSource | null, region: Float32Array | null = tone, rates?: number[]) {
  const readRegion = vi.fn(() => (region ? { samples: region, sampleRate: 44100, rates } : null));
  const props = { isOpen: true, onClose: vi.fn(), selection, readRegion, osWindow: false };
  const utils = render(
    <PreferencesProvider><ThemeProvider><PlotSpectrumWindow {...props} /></ThemeProvider></PreferencesProvider>,
  );
  const plotButton = () => Array.from(document.querySelectorAll('[data-plot-selection] button')).find((b) => b.textContent === 'Plot spectrum') as HTMLButtonElement;
  return { ...utils, props, plotButton, rerenderWith: (sel: PlotSpectrumSource | null, open = true) => utils.rerender(
    <PreferencesProvider><ThemeProvider><PlotSpectrumWindow {...props} selection={sel} isOpen={open} /></ThemeProvider></PreferencesProvider>,
  ) };
}

const A: PlotSpectrumSource = { startTime: 300, endTime: 330, tracks: [{ id: 1, name: 'Track 1' }] };
const B: PlotSpectrumSource = { startTime: 600, endTime: 616, tracks: [{ id: 2, name: 'Track 2' }] };
// three tracks at once: merged into one curve (2026-12-29)
const ABC: PlotSpectrumSource = { startTime: 10, endTime: 20, tracks: [{ id: 1, name: 'Drums', color: 'blue' }, { id: 2, name: 'Bass', color: 'violet' }, { id: 3, name: 'Vox', color: 'red' }] };

// SHOW GRID IS IN THE TOOL ROW'S ⋯ (2026-12-28): read it from the graph's
// grid lines, turn it by the menu item
const gridShown = () => document.querySelectorAll('.plot-spectrum__grid').length > 0;
// LINEAR FREQUENCY SCALE TOO (2026-12-28): the ⋯ item, its state its checkmark
const moreItem = (label: string) => {
  fireEvent.click(document.querySelector('[data-plot-more]') as HTMLElement);
  return Array.from(document.querySelectorAll('.plot-spectrum__more-menu [role="menuitem"]'))
    .find((i) => i.querySelector('.context-menu-item-label')?.textContent === label) as HTMLElement;
};
const linearOn = () => {
  const item = moreItem('Linear frequency scale');
  const on = !!item.querySelector('.context-menu-item-checkmark svg, .context-menu-item-checkmark span');
  fireEvent.keyDown(document, { key: 'Escape' });
  return on;
};
const toggleLinear = () => fireEvent.click(moreItem('Linear frequency scale'));

const toggleGrid = () => {
  fireEvent.click(document.querySelector('[data-plot-more]') as HTMLElement);
  const item = Array.from(document.querySelectorAll('.plot-spectrum__more-menu [role="menuitem"]'))
    .find((i) => i.querySelector('.context-menu-item-label')?.textContent === 'Show grid') as HTMLElement;
  fireEvent.click(item);
};

// THE ROW'S ⋯ HOLDS EXPORT AND REMOVE (2026-12-09, "let's tuck the export
// and delete into the 3dot menu on the table line items"): open it and pick
const rowMenu = (id: number, label: string) => {
  fireEvent.click(document.querySelector(`[data-plot-menu="${id}"]`) as HTMLElement);
  const item = Array.from(document.querySelectorAll('.plot-spectrum__colour-menu [role="menuitem"]'))
    .find((i) => i.querySelector('.context-menu-item-label')?.textContent === label) as HTMLElement;
  fireEvent.click(item);
};

describe('PlotSpectrumWindow', () => {
  it('with no selection there is nothing to plot', () => {
    const { plotButton } = renderWindow(null);
    expect(plotButton().disabled).toBe(true);
    expect(document.querySelector('[data-plot-selection]')?.textContent).toContain('None');
  });

  it('opening with a selection plots it at once; a reopen adds no duplicate', () => {
    const { rerenderWith, props } = renderWindow(A);
    // no button press — the open itself plotted the selection
    expect(props.readRegion).toHaveBeenCalledWith([1], 300, 330);
    expect(document.querySelectorAll('[data-plot-row]')).toHaveLength(1);
    // close and reopen with the same selection: the curve is already there
    rerenderWith(A, false);
    rerenderWith(A, true);
    expect(document.querySelectorAll('[data-plot-row]')).toHaveLength(1);
    // reopen with a NEW selection plots it
    rerenderWith(B, false);
    rerenderWith(B, true);
    expect(document.querySelectorAll('[data-plot-row]')).toHaveLength(2);
  });

  it('grid lines are on by default', () => {
    renderWindow(A);
    expect(gridShown()).toBe(true);
  });

  it('each Plot selection adds a curve and a row; the second shows the tracks it spans', () => {
    const { plotButton, rerenderWith, props } = renderWindow(A);
    // the open auto-plotted A; a new selection is plotted by the button
    rerenderWith(B);
    fireEvent.click(plotButton());
    expect(props.readRegion).toHaveBeenLastCalledWith([2], 600, 616);
    const rows = document.querySelectorAll('[data-plot-row]');
    expect(rows).toHaveLength(2);
    // two curves: both filled, the fills fainter
    expect(document.querySelectorAll('[data-plot-fill][data-several]')).toHaveLength(2);
    expect(rows[0].textContent).toContain('0:05:00.00');
    // the row names its curve's track
    expect(rows[1].textContent).toContain('Track 2');
    expect(document.querySelectorAll('[data-plot-curve]')).toHaveLength(2);
  });

  // ONE CURVE IS ALWAYS SELECTED (2026-12-03): the one the readout reads
  const selectedRows = () => Array.from(document.querySelectorAll('[data-plot-row][data-focused]')).map((r) => r.getAttribute('data-plot-row'));
  const selectedCurves = () => Array.from(document.querySelectorAll('[data-plot-curve][data-focused]')).map((r) => r.getAttribute('data-plot-curve'));

  it('one curve is always selected: the newest at first, then the row clicked; nothing dims and the project is not touched', () => {
    const { plotButton, rerenderWith } = renderWindow(A);
    // a lone curve is the selected one
    expect(selectedRows()).toEqual(['1']);
    rerenderWith(B);
    fireEvent.click(plotButton());
    // a new plot takes the selection
    expect(selectedRows()).toEqual(['2']);
    expect(selectedCurves()).toEqual(['2']);
    fireEvent.click(document.querySelector('[data-plot-row="1"]') as HTMLElement);
    expect(selectedRows()).toEqual(['1']);
    expect(selectedCurves()).toEqual(['1']);
    expect(document.querySelector('[data-plot-row="1"]')?.getAttribute('aria-selected')).toBe('true');
    expect(document.querySelector('[data-plot-row="2"]')?.getAttribute('aria-selected')).toBe('false');
    // the selected curve is drawn last, on top
    const order = Array.from(document.querySelectorAll('[data-plot-curve]')).map((c) => c.getAttribute('data-plot-curve'));
    expect(order[order.length - 1]).toBe('1');
    // the others keep their full strength: the window is for comparing
    expect(document.querySelectorAll('[data-dimmed]')).toHaveLength(0);
    // a second click does not let go, nor do Enter and Space
    fireEvent.click(document.querySelector('[data-plot-row="1"]') as HTMLElement);
    expect(selectedRows()).toEqual(['1']);
    fireEvent.keyDown(document.querySelector('[data-plot-row="1"]') as HTMLElement, { key: 'Enter' });
    expect(selectedRows()).toEqual(['1']);
    fireEvent.keyDown(document.querySelector('[data-plot-row="2"]') as HTMLElement, { key: ' ' });
    expect(selectedRows()).toEqual(['2']);
  });

  it('removing the selected curve hands the selection to the next row, else the one before', () => {
    const { plotButton, rerenderWith } = renderWindow(A);
    rerenderWith(B);
    fireEvent.click(plotButton());
    rerenderWith(A);
    fireEvent.click(plotButton());
    expect(selectedRows()).toEqual(['3']);
    fireEvent.click(document.querySelector('[data-plot-row="2"]') as HTMLElement);
    rowMenu(2, 'Remove');
    expect(selectedRows()).toEqual(['3']);
    rowMenu(3, 'Remove');
    expect(selectedRows()).toEqual(['1']);
    // removing a row that is not the selected one leaves the selection alone
    rerenderWith(B);
    fireEvent.click(plotButton());
    fireEvent.click(document.querySelector('[data-plot-row="1"]') as HTMLElement);
    rowMenu(4, 'Remove');
    expect(selectedRows()).toEqual(['1']);
  });

  // NO SELECT ACTION (2026-12-08, "we can remove the 'Select' functionality
  // where the User can press select to reselect the original selection"):
  // a row's action is its ⋯ menu (Export and Remove in it since 2026-12-09)
  it("a row has no Select action: the ⋯ menu alone", () => {
    renderWindow(A);
    // a single curve is filled
    expect(document.querySelector('[data-plot-fill="1"]')).not.toBeNull();
    const actions = document.querySelector('[data-plot-row="1"] .plot-spectrum__actions')!;
    expect(actions.querySelector('[data-plot-select]')).toBeNull();
    expect(Array.from(actions.querySelectorAll('button')).map((b) => b.getAttribute('aria-label') ?? b.textContent)).toEqual(['Curve 1 options']);
  });

  // AC9 for the HEIGHT only since 2026-12-09 ("so this window can be nice and
  // skinny", then "400 min is fine"): it narrows to 400px, and is never shorter than it opened
  it("narrows to 400px, and can't be made shorter than it opened", () => {
    renderWindow(A);
    const dialog = document.querySelector('.plot-spectrum-window') as HTMLElement;
    dialog.getBoundingClientRect = () => ({ top: 50, bottom: 810, left: 100, right: 900, width: 800, height: 760, x: 100, y: 50, toJSON: () => ({}) });
    fireEvent.mouseDown(dialog.querySelector('.dialog__resize-handle--right')!, { clientX: 900, clientY: 300 });
    fireEvent.mouseMove(document, { clientX: 300, clientY: 300 });
    fireEvent.mouseUp(document);
    expect(dialog.style.width).toBe('400px');
    fireEvent.mouseDown(dialog.querySelector('.dialog__resize-handle--bottom')!, { clientX: 400, clientY: 810 });
    fireEvent.mouseMove(document, { clientX: 400, clientY: 600 });
    fireEvent.mouseUp(document);
    expect(dialog.style.height).toBe('760px');
  });

  it("the curves' table is the design system's Table, the plugin manager's", () => {
    const { plotButton, rerenderWith } = renderWindow(A);
    rerenderWith(B);
    fireEvent.click(plotButton());
    const table = document.querySelector('[data-plot-table]') as HTMLElement;
    expect(table.classList.contains('table')).toBe(true);
    expect(table.getAttribute('role')).toBe('table');
    const head = table.querySelector('.table__header-row')!;
    expect(head.getAttribute('role')).toBe('row');
    // the eye has a column of its own at the left, named for screen readers, no text (2026-12-09)
    expect(Array.from(head.querySelectorAll('.table__header-cell')).map((c) => [c.getAttribute('role'), c.textContent]))
      .toEqual(['', '', 'Curve', 'Start time', 'Finish time', 'Duration', 'Actions'].map((h) => ['columnheader', h]));
    // …and the lock one beside it (2026-12-28)
    expect(Array.from(head.querySelectorAll('.table__header-cell')).slice(0, 2).map((c) => c.getAttribute('aria-label'))).toEqual(['Visible', 'Settings locked']);
    const rows = Array.from(table.querySelectorAll('.table__body .table__row')) as HTMLElement[];
    expect(rows.map((r) => r.getAttribute('data-plot-row'))).toEqual(['1', '2']);
    rows.forEach((r) => {
      expect(r.getAttribute('role')).toBe('row');
      expect(r.querySelectorAll('.table__cell[role="cell"]')).toHaveLength(7);
      // the first cell is the eye's alone
      const first = r.querySelector('.table__cell[role="cell"]')!;
      expect(first.classList.contains('plot-spectrum__eye-cell')).toBe(true);
      expect(first.querySelector('[data-plot-eye]')).not.toBeNull();
      expect(r.querySelector('.plot-spectrum__curve-cell [data-plot-eye]')).toBeNull();
    });
    // the selected curve's row wears the table's selected look
    expect(rows[1].classList.contains('table__row--selected')).toBe(true);
    expect(rows[0].classList.contains('table__row--selected')).toBe(false);
  });

  it("an empty table says what will appear there, in the table's own row", () => {
    renderWindow(null);
    const empty = document.querySelector('[data-plot-table] .table__body .table__row') as HTMLElement;
    expect(empty.textContent).toBe('Plotted curves appear here');
  });

  it("the row's ⋯ groups Duplicate and Remove, then Export and Plot color ▸", () => {
    renderWindow(A);
    fireEvent.click(document.querySelector('[data-plot-menu="1"]') as HTMLElement);
    const labels = Array.from(document.querySelectorAll('.plot-spectrum__colour-menu .context-menu-item-label')).map((l) => l.textContent);
    expect(labels.slice(0, 4)).toEqual(['Duplicate', 'Remove', 'Export', 'Plot color']);
    // one divider, between the two groups
    const menu = document.querySelector('.plot-spectrum__colour-menu') as HTMLElement;
    const seps = menu.querySelectorAll(':scope > [role="separator"], :scope [role="separator"]');
    expect(seps.length).toBe(1);
    const sep = seps[0];
    const remove = Array.from(menu.querySelectorAll('[role="menuitem"]')).find((i) => i.querySelector('.context-menu-item-label')?.textContent === 'Remove') as HTMLElement;
    expect(remove.compareDocumentPosition(sep) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("the row's ⋯ is a filled button, the toolbar's ToolButton; a press on it is the button's, not the row's", () => {
    renderWindow(A);
    const menu = document.querySelector('[data-plot-menu="1"]') as HTMLButtonElement;
    expect(menu.tagName).toBe('BUTTON');
    expect(menu.classList.contains('tool-button')).toBe(true);
    expect(menu.getAttribute('aria-haspopup')).toBe('menu');
    rowMenu(1, 'Remove');
    expect(document.querySelector('[data-plot-row="1"]')).toBeNull();
  });

  it('Remove, and Delete on a row, take the curve away', () => {
    const { plotButton, rerenderWith } = renderWindow(A);
    rerenderWith(B);
    fireEvent.click(plotButton());
    rowMenu(1, 'Remove');
    fireEvent.keyDown(document.querySelector('[data-plot-row="2"]') as HTMLElement, { key: 'Delete' });
    expect(document.querySelectorAll('[data-plot-row]')).toHaveLength(0);
  });

  it("a plot takes its track's colour; the row's ⋯ menu changes it", () => {
    const V: PlotSpectrumSource = { startTime: 10, endTime: 20, tracks: [{ id: 1, name: 'Track 1', color: 'violet' }] };
    renderWindow(V);
    // the auto-plotted curve wears the track's clip-header hex
    expect(document.querySelector('[data-plot-curve="1"]')?.getAttribute('stroke'))
      .toBe(lightTheme.audio.clip.violet.header);
    // the ⋯ menu's Plot color ▸ lists the palette; picking Red recolours the curve
    fireEvent.click(document.querySelector('[data-plot-menu="1"]') as HTMLElement);
    const parent = Array.from(document.querySelectorAll('.plot-spectrum__colour-menu [role="menuitem"]'))
      .find((i) => i.querySelector('.context-menu-item-label')?.textContent === 'Plot color') as HTMLElement;
    fireEvent.mouseEnter(parent);
    fireEvent.click(parent);
    const red = Array.from(document.querySelectorAll('.plot-spectrum__colour-menu [role="menuitem"]'))
      .find((i) => i.querySelector('.context-menu-item-label')?.textContent === 'Red') as HTMLElement;
    fireEvent.click(red);
    expect(document.querySelector('[data-plot-curve="1"]')?.getAttribute('stroke'))
      .toBe(lightTheme.audio.clip.red.header);
  });

  it('a selection with no audio says so and plots nothing', () => {
    renderWindow(A, null);
    // the auto-plot at open already found nothing
    expect(document.querySelector('[data-plot-message]')?.textContent ?? '').toContain('No audio in the selection');
    expect(document.querySelectorAll('[data-plot-row]')).toHaveLength(0);
  });

  it('opens all the way zoomed out: every frequency and the whole 144 dB (2026-12-08)', () => {
    renderWindow(A);
    const dbAxis = () => Array.from(document.querySelectorAll('.plot-spectrum__db-axis span')).map((s) => s.textContent);
    const marks = dbAxis().map((t) => parseFloat(t ?? ''));
    expect(Math.max(...marks) - Math.min(...marks)).toBeGreaterThanOrEqual(132);
    expect(Array.from(document.querySelectorAll('.plot-spectrum__hz-axis span')).map((s) => s.textContent)).toContain('10kHz');
    expect(document.querySelector('[data-spectrum-scrollbar]')).toBeNull();
    expect((document.querySelector('[aria-label="Zoom out"]') as HTMLButtonElement).disabled).toBe(true);
  });

  it('⌘ + scroll or a pinch over the graph zooms the frequency axis; a double-click shows all of it again', () => {
    renderWindow(A);
    const graph = document.querySelector('[data-plot-spectrum-graph]') as HTMLElement;
    const axis = () => Array.from(document.querySelectorAll('.plot-spectrum__hz-axis span')).map((s) => s.textContent);
    expect(axis()).toContain('10kHz');
    for (let i = 0; i < 6; i++) fireEvent.wheel(graph, { deltaY: -100, metaKey: true, clientX: 280 });
    expect(axis()).not.toContain('10kHz');
    expect(axis().length).toBeGreaterThanOrEqual(2);
    fireEvent.doubleClick(graph);
    expect(axis()).toContain('10kHz');
    for (let i = 0; i < 5; i++) fireEvent.wheel(graph, { deltaY: -40, ctrlKey: true, clientX: 280 });
    expect(axis()).not.toContain('10kHz');
  });

  it('⌘ Option + scroll over the graph, or ⌘ + scroll over the dB scale, zooms the dB axis', () => {
    renderWindow(A);
    const graph = document.querySelector('[data-plot-spectrum-graph]') as HTMLElement;
    const scale = document.querySelector('.plot-spectrum__db-axis') as HTMLElement;
    const dbAxis = () => Array.from(document.querySelectorAll('.plot-spectrum__db-axis span')).map((s) => s.textContent);
    const hzAxis = () => Array.from(document.querySelectorAll('.plot-spectrum__hz-axis span')).map((s) => s.textContent);
    const own = dbAxis();
    const hz = hzAxis();
    fireEvent.wheel(graph, { deltaY: -300, metaKey: true, altKey: true, clientX: 280, clientY: 160 });
    const zoomed = dbAxis();
    expect(zoomed).not.toEqual(own);
    expect(zoomed).not.toContain(own[0]);
    expect(hzAxis()).toEqual(hz);
    fireEvent.wheel(scale, { deltaY: -300, metaKey: true, clientY: 160 });
    expect(dbAxis()).not.toEqual(zoomed);
    fireEvent.doubleClick(graph);
    expect(dbAxis()).toEqual(own);
  });

  it('a plain two-finger scroll never zooms: it moves what shows (2026-12-08, "not on two finger pan")', () => {
    renderWindow(A);
    const graph = document.querySelector('[data-plot-spectrum-graph]') as HTMLElement;
    const dbAxis = () => Array.from(document.querySelectorAll('.plot-spectrum__db-axis span')).map((s) => s.textContent);
    const hzAxis = () => Array.from(document.querySelectorAll('.plot-spectrum__hz-axis span')).map((s) => s.textContent);
    const hz = hzAxis();
    // as it opens every level shows, so there is nowhere to move them: zoom the levels first, from the top edge
    const all = dbAxis();
    fireEvent.wheel(graph, { deltaY: 300, clientX: 280, clientY: 160 });
    expect(dbAxis()).toEqual(all);
    fireEvent.wheel(graph, { deltaY: -300, metaKey: true, altKey: true, clientX: 280, clientY: 0 });
    const own = dbAxis();
    fireEvent.wheel(graph, { deltaY: 200, clientX: 280, clientY: 160 });
    // the frequencies are untouched; the levels moved, not zoomed: the same span, give or take the round marks
    expect(hzAxis()).toEqual(hz);
    expect(dbAxis()).not.toEqual(own);
    const span = (marks: (string | null)[]) => { const n = marks.map((t) => parseFloat(t ?? '')); return Math.max(...n) - Math.min(...n); };
    expect(Math.abs(span(dbAxis()) - span(own))).toBeLessThanOrEqual(12);
  });

  it('a drag moves a zoomed graph, and the magnifiers zoom both axes', () => {
    renderWindow(A);
    const graph = document.querySelector('[data-plot-spectrum-graph]') as HTMLElement;
    const dbAxis = () => Array.from(document.querySelectorAll('.plot-spectrum__db-axis span')).map((s) => s.textContent);
    const hzAxis = () => Array.from(document.querySelectorAll('.plot-spectrum__hz-axis span')).map((s) => s.textContent);
    const ownHz = hzAxis();
    const ownDb = dbAxis();
    const zoomIn = document.querySelector('[aria-label="Zoom in"]') as HTMLButtonElement;
    fireEvent.click(zoomIn);
    const hz = hzAxis();
    const db = dbAxis();
    expect(hz).not.toEqual(ownHz);
    expect(db).not.toEqual(ownDb);
    expect(graph.hasAttribute('data-pannable')).toBe(true);
    // up and to the left: higher frequencies and lower levels come into view
    fireEvent.mouseDown(graph, { button: 0, clientX: 300, clientY: 200 });
    fireEvent.mouseMove(document, { clientX: 200, clientY: 120 });
    expect(hzAxis()).not.toEqual(hz);
    expect(dbAxis()).not.toEqual(db);
    // back where the press was: where it began
    fireEvent.mouseMove(document, { clientX: 300, clientY: 200 });
    fireEvent.mouseUp(document);
    expect(hzAxis()).toEqual(hz);
    expect(dbAxis()).toEqual(db);
    fireEvent.click(document.querySelector('[aria-label="Zoom out"]') as HTMLButtonElement);
    expect(hzAxis()).toEqual(ownHz);
    expect(dbAxis()).toEqual(ownDb);
  });

  it("a row's eye hides its curve and shows it again; the row, the axes and the other curves stay", () => {
    const { plotButton, rerenderWith } = renderWindow(A);
    rerenderWith(B);
    fireEvent.click(plotButton());
    const eye = (id: number) => document.querySelector(`[data-plot-eye="${id}"]`) as HTMLButtonElement;
    const row = (id: number) => document.querySelector(`[data-plot-row="${id}"]`) as HTMLElement;
    const curve = (id: number) => document.querySelector(`[data-plot-curve="${id}"]`);
    const fill = (id: number) => document.querySelector(`[data-plot-fill="${id}"]`);
    // no legend (the v2 design): the curves on the graph are the record
    const onGraph = () => Array.from(document.querySelectorAll('[data-plot-curve]')).map((c) => c.getAttribute('data-plot-curve')).sort();
    const dbAxis = () => Array.from(document.querySelectorAll('.plot-spectrum__db-axis span')).map((s) => s.textContent);
    const db = dbAxis();
    expect(eye(1).getAttribute('aria-label')).toBe('Hide Curve 1');
    expect(fill(2)?.hasAttribute('data-several')).toBe(true);
    // select plot 1, then hide it: the press on the eye is not a press on the row
    fireEvent.click(row(1));
    expect(selectedRows()).toEqual(['1']);
    fireEvent.click(eye(1));
    expect(curve(1)).toBeNull();
    expect(fill(1)).toBeNull();
    expect(document.querySelectorAll('[data-plot-row]')).toHaveLength(2);
    expect(row(1).hasAttribute('data-hidden')).toBe(true);
    expect(eye(1).getAttribute('aria-label')).toBe('Show Curve 1');
    expect(onGraph()).toEqual(['2']);
    // hiding the selected curve hands the selection to the next row, and the one curve left is drawn as a lone curve is
    expect(selectedRows()).toEqual(['2']);
    expect(fill(2)?.hasAttribute('data-several')).toBe(false);
    // the axes hold still, so curves can be compared by flicking one off and on
    expect(dbAxis()).toEqual(db);
    // a hidden curve cannot be selected
    fireEvent.click(row(1));
    expect(selectedRows()).toEqual(['2']);
    // shown again, it does not take the selection back
    fireEvent.click(eye(1));
    expect(curve(1)).not.toBeNull();
    expect(row(1).hasAttribute('data-hidden')).toBe(false);
    expect(selectedRows()).toEqual(['2']);
    // the last row hidden: the selection goes to the row before; everything hidden: none
    fireEvent.click(eye(2));
    expect(selectedRows()).toEqual(['1']);
    fireEvent.click(eye(1));
    expect(selectedRows()).toEqual([]);
    fireEvent.click(eye(2));
    expect(selectedRows()).toEqual(['2']);
    fireEvent.click(eye(1));
    expect(onGraph()).toEqual(['1', '2']);
  });

  it('the readout gives the CURSOR and the PEAK: where the pointer is, and the summit the dot is on (2026-12-08)', () => {
    renderWindow(A);
    const graph = document.querySelector('[data-plot-spectrum-graph]') as HTMLElement;
    graph.getBoundingClientRect = () => ({ left: 0, top: 0, right: 560, bottom: 320, width: 560, height: 320, x: 0, y: 0, toJSON: () => ({}) });
    const points = () => (document.querySelector('[data-plot-curve="1"]')?.getAttribute('d') ?? '')
      .split('L').map((p) => p.replace('M', '').split(',').map(Number) as [number, number]);
    const tone = points().reduce((best, p) => (p[1] < best[1] ? p : best))[0];
    // a little to the right of the 1 kHz tone, low on the graph
    fireEvent.mouseMove(graph, { clientX: tone + 6, clientY: 240 });
    const cursor = document.querySelector('[data-plot-cursor-reading]') as HTMLElement;
    const peak = document.querySelector('[data-plot-peak-reading]') as HTMLElement;
    expect(cursor.textContent).toMatch(/^Cursor/);
    expect(peak.textContent).toMatch(/^Peak/);
    // the peak is the tone, to within half a bin (1,024 at 44.1 kHz: 43 Hz)
    expect(Math.abs(Number(peak.dataset.hz) - 1000)).toBeLessThan(22);
    expect(peak.textContent).toContain('Hz');
    // the cursor is the pointer's own place: higher than the tone, and far below its level
    expect(Number(cursor.dataset.hz)).toBeGreaterThan(Number(peak.dataset.hz));
    expect(Number(peak.dataset.db)).toBeGreaterThan(Number(cursor.dataset.db) + 20);
    // the dot is on the tone's summit: the middle of its flat top, a bin a few pixels wide
    const line = points();
    const topY = Math.min(...line.map((p) => p[1]));
    const flat = line.filter((p) => p[1] === topY).map((p) => p[0]);
    const middle = (flat[0] + flat[flat.length - 1]) / 2;
    const dot = document.querySelector('[data-plot-line-dot]') as HTMLElement;
    const dotLeft = parseFloat(dot.style.left);
    expect(Math.abs((dotLeft / 100) * 560 - middle)).toBeLessThanOrEqual(1);
    // THE PEAK LINE (2026-12-08, the spec's AC12, "dot + line"): a thin
    // line down the graph through the dot
    const peakLine = document.querySelector('[data-plot-peak-line]') as HTMLElement;
    expect(peakLine).toBeTruthy();
    expect(peakLine.style.left).toBe(dot.style.left);
    // its own colour, not the curve's (2026-12-08, "something with good
    // contrast across all track colors"): the class draws it, nothing inline
    expect(peakLine.style.background).toBe('');
    expect(peakLine.classList.contains('plot-spectrum__peak-line')).toBe(true);
    // NO CROSSHAIR FOR THE MOUSE (2026-12-08, "perhaps we don't need the
    // cross hair lines"): the pointer is the cursor's mark
    expect(document.querySelectorAll('.plot-spectrum__crosshair')).toHaveLength(0);
  });

  it('zoomed in, where the curve is a staircase, the dot still snaps to the nearest peak', () => {
    renderWindow(A);
    const graph = document.querySelector('[data-plot-spectrum-graph]') as HTMLElement;
    graph.getBoundingClientRect = () => ({ left: 0, top: 0, right: 560, bottom: 320, width: 560, height: 320, x: 0, y: 0, toJSON: () => ({}) });
    const points = () => (document.querySelector('[data-plot-curve="1"]')?.getAttribute('d') ?? '')
      .split('L').map((p) => p.replace('M', '').split(',').map(Number) as [number, number]);
    const tone = () => points().reduce((best, p) => (p[1] < best[1] ? p : best))[0];
    // as close as the axis goes, on the 1 kHz tone: each bin is tens of pixels wide
    for (let i = 0; i < 40; i++) fireEvent.wheel(graph, { deltaY: -100, metaKey: true, clientX: tone() });
    const line = points();
    const top = Math.min(...line.map((p) => p[1]));
    const flat = line.filter((p) => p[1] === top).map((p) => p[0]);
    const from = flat[0];
    const to = flat[flat.length - 1];
    expect(to - from).toBeGreaterThan(20);
    const middle = ((from + to) / 2 / 560) * 100;
    const dotLeft = () => parseFloat((document.querySelector('[data-plot-line-dot]') as HTMLElement).style.left);
    // from the lower steps either side of the tone, and from on it, the dot sits on the middle of its flat top
    for (const x of [from - 20, to + 20, from + 5]) {
      fireEvent.mouseMove(graph, { clientX: x, clientY: 200 });
      expect(dotLeft()).toBeCloseTo(middle, 3);
    }
  });

  it('zoomed in, scrollbars lie over the graph and move it', () => {
    renderWindow(A);
    const graph = document.querySelector('[data-plot-spectrum-graph]') as HTMLElement;
    const bar = (axis: string) => document.querySelector(`[data-spectrum-scrollbar="${axis}"]`) as HTMLElement | null;
    const hzAxis = () => Array.from(document.querySelectorAll('.plot-spectrum__hz-axis span')).map((s) => s.textContent);
    const dbAxis = () => Array.from(document.querySelectorAll('.plot-spectrum__db-axis span')).map((s) => s.textContent);
    expect(bar('frequency')).toBeNull();
    expect(bar('level')).toBeNull();
    fireEvent.click(document.querySelector('[aria-label="Zoom in"]') as HTMLButtonElement);
    const hz = hzAxis();
    const db = dbAxis();
    fireEvent.mouseDown(bar('frequency')?.querySelector('.spectrum-scrollbar__thumb') as HTMLElement, { button: 0, clientX: 200, clientY: 310 });
    fireEvent.mouseMove(document, { clientX: 260, clientY: 310 });
    fireEvent.mouseUp(document);
    expect(hzAxis()).not.toEqual(hz);
    expect(dbAxis()).toEqual(db);
    fireEvent.mouseDown(bar('level')?.querySelector('.spectrum-scrollbar__thumb') as HTMLElement, { button: 0, clientX: 550, clientY: 40 });
    fireEvent.mouseMove(document, { clientX: 550, clientY: 90 });
    fireEvent.mouseUp(document);
    expect(dbAxis()).not.toEqual(db);
    fireEvent.doubleClick(graph);
    expect(bar('frequency')).toBeNull();
    expect(bar('level')).toBeNull();
  });
});

// ── parity with Audacity 3.7.9 (2026-12-08, the Plot Spectrum spec) ──
describe('PlotSpectrumWindow — the spec\'s settings', () => {
  // a trigger's text ends in its caret, an icon-font character: read without it
  const text = (el: Element) => (el.textContent ?? '').replace(/[\uE000-\uF8FF]/g, '').trim();
  const triggers = () => { return Array.from(document.querySelectorAll('.plot-spectrum__settings .dropdown__trigger')).map(text); };
  const pick = (current: string, option: string) => {
    const trigger = Array.from(document.querySelectorAll('.dropdown__trigger')).find((t) => text(t) === current) as HTMLElement;
    fireEvent.click(trigger);
    fireEvent.click(Array.from(document.body.querySelectorAll('.dropdown__option')).find((o) => text(o) === option) as HTMLElement);
  };

  it('opens at size 1,024 and offers sizes up to 131,072 (AC6)', () => {
    renderWindow(A);
    expect(triggers()).toContain('1024');
    const trigger = Array.from(document.querySelectorAll('.dropdown__trigger')).find((t) => text(t) === '1024') as HTMLElement;
    fireEvent.click(trigger);
    expect(Array.from(document.body.querySelectorAll('.dropdown__option')).map(text)).toContain('131072');
  });

  it('remembers size, window function, axis and grid lines between sessions (AC15)', () => {
    renderWindow(A);
    pick('1024', '4096');
    pick('Hann window', 'Gaussian window (a=2.5)');
    toggleLinear();
    toggleGrid();
    cleanup();
    renderWindow(A);
    expect(triggers()).toContain('4096');
    expect(triggers()).toContain('Gaussian window (a=2.5)');
    expect(linearOn()).toBe(true);
    expect(gridShown()).toBe(false);
  });

  it('a locked curve keeps its size and window function; the others follow the settings (AC28)', () => {
    const { plotButton } = renderWindow(A);
    const path = (id: number) => document.querySelector(`[data-plot-curve="${id}"]`)?.getAttribute('d');
    const lock = (id: number) => document.querySelector(`[data-plot-lock="${id}"]`) as HTMLButtonElement;
    const label = (id: number) => document.querySelector(`[data-plot-row="${id}"] .plot-spectrum__curve-cell`)?.textContent ?? '';
    // the same selection plotted twice: one curve drawn twice
    fireEvent.click(plotButton());
    expect(path(2)).toBe(path(1));
    expect(lock(1).getAttribute('aria-pressed')).toBe('false');
    expect(lock(1).getAttribute('aria-label')).toBe('Lock settings for Curve 1');
    fireEvent.click(lock(1));
    expect(lock(1).getAttribute('aria-pressed')).toBe('true');
    // the locked curve's label names its settings; the other's does not
    expect(label(1)).toContain('1,024 · Hann');
    expect(document.querySelector('[data-plot-row="2"] [data-plot-settings]')).toBeNull();
    // the press on the lock is not a press on the row
    expect(document.querySelector('[data-plot-row="2"]')?.hasAttribute('data-focused')).toBe(true);
    const locked = path(1);
    pick('1024', '4096');
    expect(path(1)).toBe(locked);
    expect(path(2)).not.toBe(locked);
    // unlocked, it follows the settings again
    fireEvent.click(lock(1));
    expect(path(1)).toBe(path(2));
    expect(label(1)).not.toContain('Hann');
  });

  it("a row's Duplicate copies the curve, lock included, right below it, in its own colour", () => {
    const { plotButton } = renderWindow(A);
    fireEvent.click(plotButton());
    const lock = (id: number) => document.querySelector(`[data-plot-lock="${id}"]`) as HTMLButtonElement;
    const path = (id: number) => document.querySelector(`[data-plot-curve="${id}"]`)?.getAttribute('d');
    fireEvent.click(lock(1));
    fireEvent.click(document.querySelector('[data-plot-menu="1"]') as HTMLElement);
    const item = Array.from(document.body.querySelectorAll('.context-menu-item')).find((el) => el.querySelector('.context-menu-item-label')?.textContent === 'Duplicate') as HTMLElement;
    fireEvent.click(item);
    // the copy sits right below its original and takes the selection
    expect(Array.from(document.querySelectorAll('[data-plot-row]')).map((r) => r.getAttribute('data-plot-row'))).toEqual(['1', '3', '2']);
    expect(document.querySelector('[data-plot-row="3"]')?.hasAttribute('data-focused')).toBe(true);
    // the same curve, the same lock, a colour of its own
    expect(path(3)).toBe(path(1));
    expect(lock(3).getAttribute('aria-pressed')).toBe('true');
    const colour = (id: number) => (document.querySelector(`[data-plot-row="${id}"] .plot-spectrum__swatch i`) as HTMLElement).style.background;
    expect(colour(3)).not.toBe(colour(1));
  });

  it('tracks of different sample rates are not plotted together, and the window says why (AC16)', () => {
    renderWindow(A, tone, [44100, 48000]);
    expect(document.querySelectorAll('[data-plot-row]')).toHaveLength(0);
    expect(document.querySelector('[data-plot-message]')?.textContent ?? '').toContain('the same sample rate');
  });

  it('a selection too long to analyse is cut to its start, and the window says so (AC17)', () => {
    const long = new Float32Array(MAX_ANALYSED_SAMPLES + 44100);
    long[0] = 1;
    renderWindow(A, long);
    expect(document.querySelectorAll('[data-plot-row]')).toHaveLength(1);
    const seconds = (MAX_ANALYSED_SAMPLES / 44100).toFixed(1);
    expect(document.querySelector('[data-plot-message]')?.textContent ?? '').toContain(`Only the first ${seconds} seconds`);
  });
});

// EXPORT AND IMPORT (2026-12-08, the spec's AC14 and its import row)
describe('the spectrum file', () => {
  const footerButton = (label: string) => Array.from(document.querySelectorAll('button')).find((b) => b.textContent === label) as HTMLButtonElement;
  const text = (el: Element | null) => (el?.textContent ?? '').replace(/[\uE000-\uF8FF]/g, '').trim();
  const blobText = (blob: Blob) => new Promise<string>((resolve) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.readAsText(blob);
  });

  it("Export saves EACH VISIBLE CURVE as its own file, named after it, in Audacity 3's format under its settings", async () => {
    vi.mocked(downloadBlob).mockClear();
    const { rerenderWith, plotButton } = renderWindow(A);
    rerenderWith(B);
    fireEvent.click(plotButton());
    fireEvent.click(footerButton('Export'));
    expect(vi.mocked(downloadBlob).mock.calls.map(([, name]) => name)).toEqual(['Curve 1.txt', 'Curve 2.txt']);
    const lines = (await blobText(vi.mocked(downloadBlob).mock.calls[0][0])).split('\n');
    expect(lines).toContain('# Track: Track 1');
    expect(lines).toContain('# Start (s): 300.000000');
    expect(lines).toContain('# Size: 1024');
    expect(lines).toContain('Frequency (Hz)\tLevel (dB)');
    // bins 1 … 511 of a 1024 window
    expect(lines.filter((l) => /^\d/.test(l))).toHaveLength(511);
    // the second file is the second curve
    expect((await blobText(vi.mocked(downloadBlob).mock.calls[1][0])).split('\n')).toContain('# Track: Track 2');
  });

  it('a hidden curve is not exported; with every curve hidden, Export is dimmed', () => {
    vi.mocked(downloadBlob).mockClear();
    const { rerenderWith, plotButton } = renderWindow(A);
    rerenderWith(B);
    fireEvent.click(plotButton());
    fireEvent.click(document.querySelector('[data-plot-eye="1"]')!);
    fireEvent.click(footerButton('Export'));
    expect(vi.mocked(downloadBlob).mock.calls.map(([, name]) => name)).toEqual(['Curve 2.txt']);
    fireEvent.click(document.querySelector('[data-plot-eye="2"]')!);
    expect(footerButton('Export').disabled).toBe(true);
  });

  it('two curves of one name get files of different names', () => {
    vi.mocked(downloadBlob).mockClear();
    renderWindow(A);
    const input = document.querySelector('[data-plot-import-input]') as HTMLInputElement;
    expect(input.multiple).toBe(true);
    return (async () => {
      const spectrum = computeSpectrum(tone, 44100, 1024, 'hann');
      const body = spectrumExportText(spectrum, { sampleRate: 44100, size: 1024, windowFn: 'hann', linear: false });
      fireEvent.change(input, { target: { files: [new File([body], 'Curve 1.txt'), new File([body], 'mix: final.txt')] } });
      await waitFor(() => expect(document.querySelectorAll('[data-plot-row]')).toHaveLength(3));
      fireEvent.click(footerButton('Export'));
      // a name a file system refuses has its characters replaced
      expect(vi.mocked(downloadBlob).mock.calls.map(([, name]) => name)).toEqual(['Curve 1.txt', 'Curve 1 (2).txt', 'mix- final.txt']);
    })();
  });

  it("Import adds the file's curve, named after the file, and sets the window to the file's settings", async () => {
    renderWindow(A);
    const spectrum = computeSpectrum(tone, 44100, 4096, 'blackman');
    const file = new File([spectrumExportText(spectrum, { sampleRate: 44100, size: 4096, windowFn: 'blackman', linear: true, track: 'Reference', startTime: 2, endTime: 4 })], 'reference mix.txt', { type: 'text/plain' });
    // Import is the toolbar's download button, not a footer button (the v2 design)
    expect(footerButton('Import…')).toBeUndefined();
    expect(document.querySelector('[data-plot-import]')?.getAttribute('aria-label')).toBe('Import');
    const input = document.querySelector('[data-plot-import-input]') as HTMLInputElement;
    fireEvent.change(input, { target: { files: [file] } });
    await waitFor(() => expect(document.querySelectorAll('[data-plot-row]')).toHaveLength(2));
    const row = document.querySelector('[data-plot-row="2"]')!;
    expect(row.textContent).toContain('reference mix');
    // the imported curve is the selected one, on the graph
    expect(document.querySelector('[data-plot-curve="2"][data-focused]')).toBeTruthy();
    // the window takes the file's settings, so the curves compare fairly
    const triggers = Array.from(document.querySelectorAll('.plot-spectrum__settings .dropdown__trigger')).map(text);
    expect(triggers).toEqual(['Spectrum', 'Blackman window', '4096']);
    expect(linearOn()).toBe(true);
    // and the bar names what changed
    expect(document.querySelector('[data-plot-message]')?.textContent ?? '').toContain("Settings set to the file's: Blackman window, size 4096, linear frequency");
    expect(document.querySelector('[data-plot-message]')?.getAttribute('data-plot-message')).toBe('info');
  });

  it('Import takes several files at once, adding a curve for each', async () => {
    renderWindow(A);
    const spectrum = computeSpectrum(tone, 44100, 1024, 'hann');
    const body = spectrumExportText(spectrum, { sampleRate: 44100, size: 1024, windowFn: 'hann', linear: false });
    const input = document.querySelector('[data-plot-import-input]') as HTMLInputElement;
    fireEvent.change(input, { target: { files: [new File([body], 'left.txt'), new File([body], 'right.txt')] } });
    await waitFor(() => expect(document.querySelectorAll('[data-plot-row]')).toHaveLength(3));
    const rows = Array.from(document.querySelectorAll('[data-plot-row]')).map(text);
    expect(rows[1]).toContain('left');
    expect(rows[2]).toContain('right');
    // the last one is selected
    expect(document.querySelector('[data-plot-curve="3"][data-focused]')).toBeTruthy();
  });

  it('a file that cannot be read among several is named; the others still come in', async () => {
    renderWindow(A);
    const spectrum = computeSpectrum(tone, 44100, 1024, 'hann');
    const body = spectrumExportText(spectrum, { sampleRate: 44100, size: 1024, windowFn: 'hann', linear: false });
    const input = document.querySelector('[data-plot-import-input]') as HTMLInputElement;
    fireEvent.change(input, { target: { files: [new File([body], 'good.txt'), new File(['nope'], 'notes.txt')] } });
    await waitFor(() => expect(document.querySelectorAll('[data-plot-row]')).toHaveLength(2));
    expect(document.querySelector('[data-plot-message]')?.textContent ?? '').toContain('notes.txt: This file isn’t a Plot spectrum export');
  });

  it('an unreadable file adds nothing and says why', async () => {
    renderWindow(A);
    const input = document.querySelector('[data-plot-import-input]') as HTMLInputElement;
    fireEvent.change(input, { target: { files: [new File(['not a spectrum'], 'notes.txt')] } });
    await waitFor(() => expect(document.querySelector('[data-plot-message]')?.textContent ?? '').toContain('isn’t a Plot spectrum export'));
    expect(document.querySelectorAll('[data-plot-row]')).toHaveLength(1);
  });
});

// THE KEYBOARD AND THE SCREEN READER (2026-12-08, the spec's section 11:
// "Arrow keys move the cursor across the graph"; "the current cursor and
// peak readouts are announced"): the graph is a SLIDER over frequency — a
// Tab stop whose value text is the two readings, which a screen reader
// speaks as the cursor moves
describe('the graph from the keyboard', () => {
  const graph = () => document.querySelector('[data-plot-spectrum-graph]') as HTMLElement;
  const hz = () => Number(graph().getAttribute('aria-valuenow'));
  const key = (k: string, extra: Record<string, unknown> = {}) => fireEvent.keyDown(graph(), { key: k, ...extra });

  it('is a Tab stop, a slider named Spectrum cursor that says how to use it', () => {
    renderWindow(A);
    expect(graph().getAttribute('role')).toBe('slider');
    expect(graph().tabIndex).toBe(0);
    expect(graph().getAttribute('aria-label')).toBe('Spectrum cursor');
    expect(graph().getAttribute('aria-valuetext')).toBe('Use the arrow keys to move the cursor');
  });

  it('the arrows move the cursor along the frequencies; Home and End go to the ends', () => {
    renderWindow(A);
    act(() => { graph().focus(); });
    key('ArrowRight');
    // the first press puts the cursor on the graph, with the readout and ONE
    // faint vertical line — with no pointer on the graph, the cursor's only mark
    expect(document.querySelector('[data-plot-readout]')).toBeTruthy();
    const marks = Array.from(document.querySelectorAll('.plot-spectrum__crosshair'));
    expect(marks).toHaveLength(1);
    expect(marks[0].getAttribute('x1')).toBe(marks[0].getAttribute('x2'));
    const first = hz();
    key('ArrowRight');
    expect(hz()).toBeGreaterThan(first);
    key('ArrowLeft');
    key('ArrowLeft');
    expect(hz()).toBeLessThan(first);
    // Shift takes a bigger step
    const before = hz();
    key('ArrowRight');
    const small = hz() - before;
    key('ArrowRight', { shiftKey: true });
    expect(hz() - before - small).toBeGreaterThan(small * 3);
    key('Home');
    expect(hz()).toBeLessThanOrEqual(11);
    key('End');
    // the last column of the graph, which reaches Nyquist
    expect(hz()).toBeGreaterThan(21500);
  });

  it('presses that arrive before the window redraws each move the cursor on from the last', () => {
    renderWindow(A);
    act(() => { graph().focus(); });
    key('Home');
    key('ArrowRight');
    const one = hz();
    key('Home');
    // two presses handled in one batch, before a render
    act(() => {
      graph().dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
      graph().dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    });
    expect(hz()).toBeGreaterThan(one);
  });

  it('the value text is the two readings, the cursor on the curve', () => {
    renderWindow(A);
    act(() => { graph().focus(); });
    key('ArrowRight');
    const cursor = document.querySelector('[data-plot-cursor-reading]') as HTMLElement;
    const peak = document.querySelector('[data-plot-peak-reading]') as HTMLElement;
    const text = graph().getAttribute('aria-valuetext')!;
    // the strip reads "Cursor: <place> = <level>"; the value text "Cursor <place>, <level>"
    const place = (el: HTMLElement) => el.textContent!.replace(/^\w+:\s*/, '').replace(/ = .*$/, '');
    expect(text).toContain(`Cursor ${place(cursor)}, ${Number(cursor.dataset.db).toFixed(1)} dB`);
    expect(text).toContain(`Peak ${place(peak)}, ${Number(peak.dataset.db).toFixed(1)} dB`);
    // from the keyboard the cursor sits on the line, so its level is the curve's there
    expect(Math.abs(Number(cursor.dataset.db) - Number(peak.dataset.db))).toBeLessThan(150);
  });

  it('with several curves the value text names the selected one', () => {
    const { rerenderWith, plotButton } = renderWindow(A);
    rerenderWith(B);
    fireEvent.click(plotButton());
    act(() => { graph().focus(); });
    key('ArrowRight');
    expect(graph().getAttribute('aria-valuetext')!.startsWith('Curve 2: Cursor')).toBe(true);
  });

  it('the keys stay with the graph, and leaving it takes the keyboard cursor away', () => {
    renderWindow(A);
    const outside = vi.fn();
    document.addEventListener('keydown', outside);
    act(() => { graph().focus(); });
    key('ArrowRight');
    expect(outside).not.toHaveBeenCalled();
    document.removeEventListener('keydown', outside);
    act(() => { graph().blur(); });
    expect(document.querySelector('[data-plot-readout]')).toBeNull();
  });
});

// THE OTHER FOUR ALGORITHMS (2026-12-08, the spec's AC4): picked from the
// Algorithm menu, remembered with the settings; a correlation is drawn over
// LAG in seconds on a linear level, read as Audacity 3 reads it — the lag,
// the frequency it stands for, the note, the plain value
describe('the algorithms', () => {
  const text = (el: Element | null) => (el?.textContent ?? '').replace(/[-]/g, '').trim();
  const triggers = () => { return Array.from(document.querySelectorAll('.plot-spectrum__settings .dropdown__trigger')).map(text); };
  const pick = (current: string, option: string) => {
    const trigger = Array.from(document.querySelectorAll('.dropdown__trigger')).find((t) => text(t) === current) as HTMLElement;
    fireEvent.click(trigger);
    fireEvent.click(Array.from(document.body.querySelectorAll('.dropdown__option')).find((o) => text(o) === option) as HTMLElement);
  };
  const graph = () => document.querySelector('[data-plot-spectrum-graph]') as HTMLElement;
  const blobText = (blob: Blob) => new Promise<string>((resolve) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.readAsText(blob);
  });

  it('every algorithm can be picked, and the choice is remembered (AC4, AC15)', () => {
    renderWindow(A);
    const trigger = Array.from(document.querySelectorAll('.dropdown__trigger')).find((t) => text(t) === 'Spectrum') as HTMLElement;
    fireEvent.click(trigger);
    const options = Array.from(document.body.querySelectorAll('.dropdown__option'));
    expect(options.map(text)).toEqual(['Spectrum', 'Standard autocorrelation', 'Cuberoot autocorrelation', 'Enhanced autocorrelation', 'Cepstrum']);
    expect(options.every((o) => o.getAttribute('aria-disabled') !== 'true')).toBe(true);
    fireEvent.click(options[4]);
    cleanup();
    renderWindow(A);
    expect(triggers()[0]).toBe('Cepstrum');
  });

  it('a correlation is drawn over lag in seconds on a plain level, and the log scale does not apply', () => {
    renderWindow(A);
    pick('Spectrum', 'Standard autocorrelation');
    const hzAxis = Array.from(document.querySelectorAll('.plot-spectrum__hz-axis span')).map((s) => s.textContent);
    expect(hzAxis.length).toBeGreaterThan(2);
    expect(hzAxis.every((t) => t!.endsWith('s'))).toBe(true);
    const levels = Array.from(document.querySelectorAll('.plot-spectrum__db-axis span')).map((s) => s.textContent);
    expect(levels.length).toBeGreaterThan(2);
    expect(levels.some((t) => t!.includes('dB'))).toBe(false);
    // Linear frequency scale is a spectrum's: a press does nothing
    const linear = moreItem('Linear frequency scale');
    expect(linear.getAttribute('aria-disabled') === 'true' || linear.classList.contains('context-menu-item--disabled') || linear.hasAttribute('disabled')).toBe(true);
    fireEvent.click(linear);
    expect(linearOn()).toBe(false);
  });

  it("the Peak is the tone's period — 1 kHz, a millisecond — read as lag, frequency and note", () => {
    renderWindow(A);
    pick('Spectrum', 'Standard autocorrelation');
    graph().getBoundingClientRect = () => ({ left: 0, top: 0, right: 560, bottom: 320, width: 560, height: 320, x: 0, y: 0, toJSON: () => ({}) });
    // the lag axis runs 0 … 511 samples at 44.1 kHz: a millisecond is about 48px in
    fireEvent.mouseMove(graph(), { clientX: 46, clientY: 300 });
    const peak = document.querySelector('[data-plot-peak-reading]') as HTMLElement;
    expect(Math.abs(Number(peak.dataset.lag) - 0.001)).toBeLessThan(2 / 44100);
    expect(peak.textContent).toMatch(/^Peak: 0\.0010 s \(\d+ Hz, [A-G]#?\d\) = -?\d+\.\d{3}$/);
    expect(peak.textContent).not.toContain('dB');
  });

  it("a correlation exports as Audacity 3's Lag / Frequency / Level table", async () => {
    vi.mocked(downloadBlob).mockClear();
    renderWindow(A);
    pick('Spectrum', 'Enhanced autocorrelation');
    fireEvent.click(Array.from(document.querySelectorAll('button')).find((b) => b.textContent === 'Export')!);
    const lines = (await blobText(vi.mocked(downloadBlob).mock.calls[0][0])).split('\n');
    expect(lines).toContain('# Algorithm: Enhanced autocorrelation');
    expect(lines).toContain('Lag (seconds)\tFrequency (Hz)\tLevel');
    const rows = lines.filter((l) => /^\d/.test(l));
    expect(rows).toHaveLength(511);
    expect(rows.every((r) => r.split('\t').length === 3)).toBe(true);
  });

  it('an imported curve of another algorithm is off the graph, its row saying which it is', async () => {
    renderWindow(A);
    const reference = computeSpectrum(tone, 44100, 1024, 'hann');
    const file = new File([spectrumExportText(reference, { sampleRate: 44100, size: 1024, windowFn: 'hann', linear: false })], 'reference.txt');
    fireEvent.change(document.querySelector('[data-plot-import-input]') as HTMLInputElement, { target: { files: [file] } });
    await waitFor(() => expect(document.querySelectorAll('[data-plot-row]')).toHaveLength(2));
    expect(document.querySelectorAll('[data-plot-curve]')).toHaveLength(2);
    pick('Spectrum', 'Cepstrum');
    // the plotted curve is re-plotted as a cepstrum; the imported spectrum cannot be
    expect(Array.from(document.querySelectorAll('[data-plot-curve]')).map((c) => c.getAttribute('data-plot-curve'))).toEqual(['1']);
    const row = document.querySelector('[data-plot-row="2"]') as HTMLElement;
    expect(row.hasAttribute('data-other-algorithm')).toBe(true);
    expect(row.textContent).toContain('Spectrum only');
  });
});

// STRETCHED OR PITCHED CLIPS ARE ANALYSED AS HEARD (2026-12-08, the spec's
// AC18 / #5903): the host renders them first, so its reading of the range
// can arrive a moment later — the window waits for it, and Plot selection
// is dimmed meanwhile so one press makes one curve
describe('a reading that takes a moment', () => {
  it('plots when it arrives, with Plot selection dimmed until then', async () => {
    let resolve: (v: { samples: Float32Array; sampleRate: number }) => void = () => {};
    const readRegion = vi.fn(() => new Promise<{ samples: Float32Array; sampleRate: number }>((r) => { resolve = r; }));
    render(
      <PreferencesProvider><ThemeProvider>
        <PlotSpectrumWindow isOpen onClose={vi.fn()} selection={A} readRegion={readRegion} osWindow={false} />
      </ThemeProvider></PreferencesProvider>,
    );
    const plotButton = () => Array.from(document.querySelectorAll('[data-plot-selection] button')).find((b) => b.textContent === 'Plot spectrum') as HTMLButtonElement;
    expect(document.querySelectorAll('[data-plot-row]')).toHaveLength(0);
    expect(plotButton().disabled).toBe(true);
    await act(async () => { resolve({ samples: tone, sampleRate: 44100 }); });
    expect(document.querySelectorAll('[data-plot-row]')).toHaveLength(1);
    expect(plotButton().disabled).toBe(false);
  });
});

// THE V2 LAYOUT (2026-12-09, the Figma "Plot spectrum v2 — 8 curves,
// scrolling table", 44 - Analyzers 16780:4443 — "Yes, build it", keeping the
// row's eye and colour menu, which the frame does not draw)
describe('the v2 layout', () => {
  const order = (a: Element, b: Element) => !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);

  it('reads tool row → graph → table, top to bottom; the three dropdowns lead the tool row, before its buttons', () => {
    renderWindow(A);
    const bar = document.querySelector('.plot-spectrum__bar')!;
    const settings = bar.querySelector('.plot-spectrum__settings')!;
    const graph = document.querySelector('[data-plot-spectrum-graph]')!;
    const table = document.querySelector('[data-plot-table]')!;
    expect(order(settings, bar.querySelector('.plot-spectrum__bar-tools')!)).toBe(true);
    expect(order(bar, graph)).toBe(true);
    expect(order(graph, table)).toBe(true);
    expect(Array.from(settings.querySelectorAll('label > span:first-child')).map((s) => s.textContent)).toEqual(['Algorithm', 'Function', 'Size']);
    expect(document.querySelector('[data-plot-summary]')).toBeNull();
  });

  it('the tool row: the settings, then zoom in, zoom out, Import and ⋯ on the right, no checkboxes', () => {
    renderWindow(A);
    const bar = document.querySelector('.plot-spectrum__bar')!;
    expect(bar.querySelectorAll('[role="checkbox"]')).toHaveLength(0);
    expect(Array.from(bar.querySelectorAll('.plot-spectrum__bar-tools button')).map((b) => b.getAttribute('aria-label'))).toEqual(['Zoom in', 'Zoom out', 'Import', 'More options']);
    expect(bar.querySelector('[data-plot-import] [data-drawn-icon="import"]')).not.toBeNull();
  });

  it('Import is dimmed under any algorithm but Spectrum (a correlation export has no header in the real build)', () => {
    renderWindow(A);
    const importButton = () => document.querySelector('[data-plot-import]') as HTMLButtonElement;
    expect(importButton().disabled).toBe(false);
    const text = (el: Element) => (el.textContent ?? '').replace(/[\uE000-\uF8FF]/g, '').trim();
    fireEvent.click(document.querySelectorAll('.plot-spectrum__settings .dropdown__trigger')[0] as HTMLElement);
    fireEvent.click(Array.from(document.body.querySelectorAll('.dropdown__option')).find((o) => text(o) === 'Cepstrum') as HTMLElement);
    expect(importButton().disabled).toBe(true);
    const input = document.querySelector('[data-plot-import-input]') as HTMLInputElement;
    const click = vi.spyOn(input, 'click');
    fireEvent.click(importButton());
    expect(click).not.toHaveBeenCalled();
  });

  it('Import in the tool row opens the file picker', () => {
    renderWindow(A);
    const input = document.querySelector('[data-plot-import-input]') as HTMLInputElement;
    const click = vi.spyOn(input, 'click');
    fireEvent.click(document.querySelector('[data-plot-import]') as HTMLElement);
    expect(click).toHaveBeenCalled();
  });

  it('the tool row ⋯ offers Reset zoom, Show all curves and Remove all curves', () => {
    const { plotButton, rerenderWith } = renderWindow(A);
    rerenderWith(B);
    fireEvent.click(plotButton());
    fireEvent.click(document.querySelector('[data-plot-eye="1"]') as HTMLElement);
    fireEvent.click(document.querySelector('[data-plot-more]') as HTMLElement);
    const item = (label: string) => Array.from(document.querySelectorAll('.plot-spectrum__more-menu [role="menuitem"]'))
      .find((i) => i.textContent?.includes(label)) as HTMLElement;
    expect(Array.from(document.querySelectorAll('.plot-spectrum__more-menu .context-menu-item-label')).map((l) => l.textContent))
      .toEqual(['Show grid', 'Linear frequency scale', 'Outlined curves', 'Filled curves', 'Reset zoom', 'Show all curves', 'Remove all curves']);
    fireEvent.click(item('Show all curves'));
    expect(document.querySelector('[data-plot-curve="1"]')).not.toBeNull();
    fireEvent.click(document.querySelector('[data-plot-more]') as HTMLElement);
    fireEvent.click(item('Remove all curves'));
    expect(document.querySelectorAll('[data-plot-row]')).toHaveLength(0);
  });

  it('the readout sits on the graph, only while there is a reading: "Cursor:" and "Peak:"', () => {
    renderWindow(A);
    const graph = document.querySelector('[data-plot-spectrum-graph]') as HTMLElement;
    // no strip under the graph, and nothing on it until the pointer arrives
    expect(document.querySelector('[data-plot-readout-strip]')).toBeNull();
    expect(graph.querySelector('[data-plot-readout]')).toBeNull();
    graph.getBoundingClientRect = () => ({ left: 0, top: 0, right: 560, bottom: 320, width: 560, height: 320, x: 0, y: 0, toJSON: () => ({}) });
    fireEvent.mouseMove(graph, { clientX: 200, clientY: 200 });
    const readout = graph.querySelector('[data-plot-readout]')!;
    expect(readout.querySelector('[data-plot-cursor-reading]')!.textContent).toMatch(/^Cursor:\s*\d.*Hz \(.+\) = -?\d+\.\d dB$/);
    expect(readout.querySelector('[data-plot-peak-reading]')!.textContent).toMatch(/^Peak:\s*\d.*Hz \(.+\) = -?\d+\.\d dB$/);
    // it stays in its corner wherever the pointer is: it does not dodge
    fireEvent.mouseMove(graph, { clientX: 550, clientY: 10 });
    expect(graph.querySelector('[data-plot-readout]')!.getAttribute('style')).toBeNull();
    fireEvent.mouseLeave(graph);
    expect(graph.querySelector('[data-plot-readout]')).toBeNull();
  });

  it('both axes carry tick marks at their labels', () => {
    renderWindow(A);
    expect(document.querySelectorAll('.plot-spectrum__db-axis [data-tick]').length)
      .toBe(document.querySelectorAll('.plot-spectrum__db-axis span').length);
    expect(document.querySelectorAll('.plot-spectrum__hz-axis [data-tick]').length)
      .toBe(document.querySelectorAll('.plot-spectrum__hz-axis span').length);
  });

  it('the graph has no legend: the table is the key', () => {
    renderWindow(A);
    expect(document.querySelector('.plot-spectrum__legend')).toBeNull();
  });

  it("a plotted curve's row shows its number and its track beside a line swatch", () => {
    renderWindow(A);
    const cell = document.querySelector('[data-plot-row="1"] .plot-spectrum__curve-cell') as HTMLElement;
    expect(cell.textContent?.replace(/[-]/g, '')).toBe('1 · Track 1');
    expect(cell.querySelector('.plot-spectrum__swatch i')).not.toBeNull();
  });

  it("a row's Export saves that curve alone", () => {
    vi.mocked(downloadBlob).mockClear();
    const { plotButton, rerenderWith } = renderWindow(A);
    rerenderWith(B);
    fireEvent.click(plotButton());
    expect(document.querySelector('[data-plot-export]')).toBeNull();
    rowMenu(2, 'Export');
    expect(vi.mocked(downloadBlob).mock.calls.map(([, name]) => name)).toEqual(['Curve 2.txt']);
    // the press is the button's, not the row's
    expect(document.querySelector('[data-plot-row="2"][data-focused]')).not.toBeNull();
  });

  it('the footer is Export and Done', () => {
    renderWindow(A);
    const footer = document.querySelector('.plot-spectrum-window .footer') as HTMLElement;
    expect(Array.from(footer.querySelectorAll('button')).map((b) => b.textContent)).toEqual(['Export', 'Done']);
  });

  it('the table shows four rows before it scrolls', () => {
    renderWindow(A);
    const table = document.querySelector('[data-plot-table]') as HTMLElement;
    expect(table.style.getPropertyValue('--table-body-max-height')).toBe(`${4 * 41}px`);
  });
});

// ONE CURVE FOR THE SELECTION (2026-12-29, "Plotting a spectrum that spans
// multiple tracks should merge audio" — the spec's AC16)
describe('several tracks', () => {
  const rowText = (id: number) => (document.querySelector(`[data-plot-row="${id}"] .plot-spectrum__curve-cell`)?.textContent ?? '').replace(/[\uE000-\uF8FF]/g, '');

  it('a selection across three tracks is read together and plots one merged curve', () => {
    const { props } = renderWindow(ABC);
    expect(props.readRegion).toHaveBeenCalledTimes(1);
    expect(props.readRegion).toHaveBeenCalledWith([1, 2, 3], 10, 20);
    expect(document.querySelectorAll('[data-plot-row]')).toHaveLength(1);
    expect(rowText(1)).toBe('1 · 3 tracks');
  });

  it('a stored "a curve per track" choice from before no longer splits it', () => {
    localStorage.setItem('audacity-preferences', JSON.stringify({ plotSpectrumSettings: { size: 1024, windowFn: 'hann', linear: false, grid: true, mixTracks: false } }));
    renderWindow(ABC);
    expect(document.querySelectorAll('[data-plot-row]')).toHaveLength(1);
  });

  it('a reopen with the same selection adds no duplicate', () => {
    const { rerenderWith } = renderWindow(ABC);
    rerenderWith(ABC, false);
    rerenderWith(ABC, true);
    expect(document.querySelectorAll('[data-plot-row]')).toHaveLength(1);
  });

  it('tracks selected one by one plot as separate curves', () => {
    const one = (i: number): PlotSpectrumSource => ({ ...ABC, tracks: [ABC.tracks[i]] });
    const { rerenderWith, plotButton } = renderWindow(one(0));
    rerenderWith(one(1));
    fireEvent.click(plotButton());
    expect([1, 2].map(rowText)).toEqual(['1 · Drums', '2 · Bass']);
  });
});

// NICE AND SKINNY (2026-12-09): the window narrows to 400px, and what
// gives way goes by the content's own width — the TIER: wide (as designed),
// medium (Start and Finish go, settings in two rows, the readout two lines),
// narrow (each setting a row, the times a second line under the curve, the
// row's trash and export folded into its ⋯)
describe('the window narrowed', () => {
  // a ResizeObserver the test drives, and the content's width it reports
  const observers: (() => void)[] = [];
  const realRO = (window as unknown as { ResizeObserver?: unknown }).ResizeObserver;
  beforeEach(() => {
    observers.length = 0;
    (window as unknown as { ResizeObserver: unknown }).ResizeObserver = class {
      cb: () => void;
      constructor(cb: () => void) { this.cb = cb; observers.push(() => this.cb()); }
      observe() {}
      disconnect() {}
    };
  });
  afterEach(() => { (window as unknown as { ResizeObserver: unknown }).ResizeObserver = realRO; });
  const setWidth = (px: number) => {
    const root = document.querySelector('[data-plot-spectrum]') as HTMLElement;
    Object.defineProperty(root, 'clientWidth', { configurable: true, value: px });
    act(() => { observers.forEach((o) => o()); });
  };
  const headers = () => Array.from(document.querySelectorAll('[data-plot-table] .table__header-cell')).map((c) => c.textContent);
  const tier = () => document.querySelector('[data-plot-spectrum]')!.getAttribute('data-plot-width');

  it('is wide as it opens, medium under 688px of content, narrow under 488px', () => {
    renderWindow(A);
    expect(tier()).toBe('wide');
    setWidth(700);
    expect(tier()).toBe('wide');
    setWidth(600);
    expect(tier()).toBe('medium');
    setWidth(400);
    expect(tier()).toBe('narrow');
  });

  it('medium: the Start and Finish times give way, Duration stays', () => {
    renderWindow(A);
    setWidth(600);
    expect(headers()).toEqual(['', '', 'Curve', 'Duration', 'Actions']);
    expect(document.querySelectorAll('[data-plot-row="1"] .table__cell[role="cell"]')).toHaveLength(5);
    expect(document.querySelector('[data-plot-menu="1"]')).not.toBeNull();
  });

  it('narrow: eye, Curve and Actions; the times a second line under the curve; trash and export in the row\'s ⋯', () => {
    vi.mocked(downloadBlob).mockClear();
    renderWindow(A);
    setWidth(400);
    expect(headers()).toEqual(['', '', 'Curve', 'Actions']);
    expect(document.querySelector('[data-plot-row="1"] .plot-spectrum__curve-times')?.textContent).toBe('0:05:00.00 – 0:05:30.00 · 30.00 s');
    expect(document.querySelector('[data-plot-remove="1"]')).toBeNull();
    expect(document.querySelector('[data-plot-export="1"]')).toBeNull();
    const menuItem = (label: string) => Array.from(document.querySelectorAll('.plot-spectrum__colour-menu [role="menuitem"]'))
      .find((i) => i.querySelector('.context-menu-item-label')?.textContent === label) as HTMLElement;
    fireEvent.click(document.querySelector('[data-plot-menu="1"]') as HTMLElement);
    fireEvent.click(menuItem('Export'));
    expect(vi.mocked(downloadBlob).mock.calls.map(([, name]) => name)).toEqual(['Curve 1.txt']);
    fireEvent.click(document.querySelector('[data-plot-menu="1"]') as HTMLElement);
    fireEvent.click(menuItem('Remove'));
    expect(document.querySelector('[data-plot-row="1"]')).toBeNull();
  });

  it('wide, too, the row\'s ⋯ holds Export and Remove, and there are no row buttons beside it', () => {
    renderWindow(A);
    expect(document.querySelector('[data-plot-remove]')).toBeNull();
    fireEvent.click(document.querySelector('[data-plot-menu="1"]') as HTMLElement);
    const labels = Array.from(document.querySelectorAll('.plot-spectrum__colour-menu .context-menu-item-label')).map((l) => l.textContent);
    expect(labels).toContain('Export');
    expect(labels).toContain('Remove');
  });
});

// OUTLINED OR FILLED (2026-12-14, "add the option ... to change the curve from
// outlined to filled"): the tool row's ⋯ picks how every curve is drawn —
// outlined (the line over a faint body, as it always was) or filled (a solid
// body under the line) — and the choice is remembered
describe('the curve style', () => {
  const styleItem = (label: string) => Array.from(document.querySelectorAll('.plot-spectrum__more-menu [role="menuitem"]'))
    .find((i) => i.querySelector('.context-menu-item-label')?.textContent === label) as HTMLElement;
  const graphStyle = () => document.querySelector('[data-plot-fill="1"]')?.closest('svg')?.getAttribute('data-curve-style');

  it('curves are outlined at first, and Outlined curves is the one checked', () => {
    renderWindow(A);
    expect(graphStyle()).toBe('outlined');
    fireEvent.click(document.querySelector('[data-plot-more]') as HTMLElement);
    const checked = (label: string) => (styleItem(label).querySelector('.context-menu-item-checkmark')?.childElementCount ?? 0) > 0;
    expect(checked('Outlined curves')).toBe(true);
    expect(checked('Filled curves')).toBe(false);
  });

  it('Filled curves fills every curve, and the choice is remembered', () => {
    renderWindow(A);
    fireEvent.click(document.querySelector('[data-plot-more]') as HTMLElement);
    fireEvent.click(styleItem('Filled curves'));
    expect(graphStyle()).toBe('filled');
    expect(JSON.parse(localStorage.getItem('audacity-preferences')!).plotSpectrumSettings.curveStyle).toBe('filled');
    cleanup();
    renderWindow(A);
    expect(graphStyle()).toBe('filled');
    fireEvent.click(document.querySelector('[data-plot-more]') as HTMLElement);
    fireEvent.click(styleItem('Outlined curves'));
    expect(graphStyle()).toBe('outlined');
  });
});

// PRESETS (2026-12-28, "add the preset action bar into the plot spectrum",
// the spec's AC23): the effects' preset bar — save, apply, undo, delete
describe('PlotSpectrumWindow — presets (AC23)', () => {
  const text = (el: Element) => (el.textContent ?? '').replace(/[\uE000-\uF8FF]/g, '').trim();
  const presetTrigger = () => document.querySelector('[data-plot-presets] .dropdown__trigger') as HTMLElement;
  const pick = (current: string, option: string) => {
    const trigger = Array.from(document.querySelectorAll('.dropdown__trigger')).find((t) => text(t) === current) as HTMLElement;
    fireEvent.click(trigger);
    fireEvent.click(Array.from(document.body.querySelectorAll('.dropdown__option')).find((o) => text(o) === option) as HTMLElement);
  };
  const button = (label: string) => document.querySelector(`[data-plot-presets] button[aria-label="${label}"]`) as HTMLButtonElement;
  const sizeTrigger = () => { return text(document.querySelectorAll('.plot-spectrum__settings .dropdown__trigger')[2]); };
  const saveAs = (name: string) => {
    fireEvent.click(button('Save preset'));
    const input = document.querySelector('[data-plot-preset-name] input') as HTMLInputElement;
    fireEvent.change(input, { target: { value: name } });
    fireEvent.keyDown(input, { key: 'Enter' });
  };

  it('opens on the default preset; a changed setting reads as custom', () => {
    renderWindow(A);
    expect(text(presetTrigger())).toBe('Default preset');
    pick('1024', '4096');
    expect(text(presetTrigger())).toBe('Custom settings');
  });

  it('saves the settings under a name, kept in the preferences, and applies them again', () => {
    renderWindow(A);
    pick('1024', '4096');
    saveAs('Fine');
    expect(text(presetTrigger())).toBe('Fine');
    expect(JSON.parse(localStorage.getItem('audacity-preferences') ?? '{}').plotSpectrumPresets)
      .toEqual([{ name: 'Fine', settings: { algorithm: 'spectrum', size: 4096, windowFn: 'hann', linear: false, grid: true } }]);
    pick('Fine', 'Default preset');
    expect(sizeTrigger()).toBe('1024');
    pick('Default preset', 'Fine');
    expect(sizeTrigger()).toBe('4096');
  });

  it('Undo puts back the settings a pick replaced', () => {
    renderWindow(A);
    pick('1024', '2048');
    expect(button('Undo').disabled).toBe(true);
    pick('Custom settings', 'Default preset');
    expect(sizeTrigger()).toBe('1024');
    fireEvent.click(button('Undo'));
    expect(sizeTrigger()).toBe('2048');
    expect(button('Undo').disabled).toBe(true);
  });

  it('Delete removes the user preset shown, never the default', () => {
    renderWindow(A);
    expect(button('Delete preset').disabled).toBe(true);
    pick('1024', '4096');
    saveAs('Fine');
    expect(button('Delete preset').disabled).toBe(false);
    fireEvent.click(button('Delete preset'));
    expect(text(presetTrigger())).toBe('Custom settings');
    fireEvent.click(presetTrigger());
    expect(Array.from(document.body.querySelectorAll('.dropdown__option')).map(text)).toEqual(['Default preset']);
  });

  it('the default preset cannot be overwritten by name', () => {
    renderWindow(A);
    fireEvent.click(button('Save preset'));
    const input = document.querySelector('[data-plot-preset-name] input') as HTMLInputElement;
    fireEvent.change(input, { target: { value: 'default preset' } });
    expect(document.querySelector('[data-plot-preset-name-problem]')?.textContent).toBe('The default preset cannot be changed');
  });
});

// ONE CURVE OUTSIDE SPECTRUM (2026-12-28, the spec's AC29): curves are
// compared with the Spectrum algorithm only
describe('PlotSpectrumWindow — comparing is for the Spectrum algorithm', () => {
  const text = (el: Element) => (el.textContent ?? '').replace(/[\uE000-\uF8FF]/g, '').trim();
  const pick = (current: string, option: string) => {
    const trigger = Array.from(document.querySelectorAll('.dropdown__trigger')).find((t) => text(t) === current) as HTMLElement;
    fireEvent.click(trigger);
    fireEvent.click(Array.from(document.body.querySelectorAll('.dropdown__option')).find((o) => text(o) === option) as HTMLElement);
  };
  const drawn = () => Array.from(document.querySelectorAll('[data-plot-curve]')).map((c) => c.getAttribute('data-plot-curve'));

  it('draws the selected curve alone under another algorithm; a row click swaps it; Spectrum brings every curve back', () => {
    const { plotButton } = renderWindow(A);
    fireEvent.click(plotButton());
    const lock = document.querySelector('[data-plot-lock="1"]') as HTMLButtonElement;
    fireEvent.click(lock);
    fireEvent.click(document.querySelector('[data-plot-eye="2"]') as HTMLElement);
    fireEvent.click(document.querySelector('[data-plot-eye="2"]') as HTMLElement);
    // hiding curve 2 handed the selection to curve 1, drawn last (on top)
    expect(drawn()).toEqual(['2', '1']);
    pick('Spectrum', 'Standard autocorrelation');
    expect(drawn()).toEqual(['1']);
    fireEvent.click(document.querySelector('[data-plot-row="2"]') as HTMLElement);
    expect(drawn()).toEqual(['2']);
    // the eye and the lock rest: greyed, doing nothing, the lock still set
    const eye = document.querySelector('[data-plot-eye="2"]') as HTMLButtonElement;
    expect(eye.getAttribute('aria-disabled')).toBe('true');
    fireEvent.click(eye);
    expect(document.querySelector('[data-plot-row="2"]')?.hasAttribute('data-hidden')).toBe(false);
    fireEvent.click(lock);
    expect(lock.getAttribute('aria-pressed')).toBe('true');
    pick('Standard autocorrelation', 'Spectrum');
    expect(drawn()).toEqual(['1', '2']);
    expect(lock.getAttribute('aria-disabled')).toBeNull();
  });

  it('exports only the curve on the graph under another algorithm', () => {
    const { plotButton } = renderWindow(A);
    fireEvent.click(plotButton());
    pick('Spectrum', 'Cepstrum');
    vi.mocked(downloadBlob).mockClear();
    const exportButton = Array.from(document.querySelectorAll('button')).find((b) => b.textContent === 'Export') as HTMLButtonElement;
    fireEvent.click(exportButton);
    expect(vi.mocked(downloadBlob).mock.calls).toHaveLength(1);
  });
});

// SEVERAL ROWS (2026-12-28, "allow me to multiselect table rows so I can
// quickly remove multiple rows")
describe('PlotSpectrumWindow — picking several rows', () => {
  const rows = () => Array.from(document.querySelectorAll('[data-plot-row]')).map((r) => r.getAttribute('data-plot-row'));
  const picked = () => Array.from(document.querySelectorAll('[data-plot-row][data-picked]')).map((r) => r.getAttribute('data-plot-row'));
  const row = (id: number) => document.querySelector(`[data-plot-row="${id}"]`) as HTMLElement;
  const threeCurves = () => {
    const { plotButton } = renderWindow(A);
    fireEvent.click(plotButton());
    fireEvent.click(plotButton());
    expect(rows()).toEqual(['1', '2', '3']);
  };

  it('⌘-click adds and takes away a row; Delete removes every picked row', () => {
    threeCurves();
    fireEvent.click(row(1));
    fireEvent.click(row(3), { metaKey: true });
    expect(picked()).toEqual(['1', '3']);
    // the one clicked last is THE selected curve
    expect(row(3).hasAttribute('data-focused')).toBe(true);
    fireEvent.click(row(3), { metaKey: true });
    expect(picked()).toEqual(['1']);
    fireEvent.click(row(2), { ctrlKey: true });
    fireEvent.keyDown(row(2), { key: 'Delete' });
    expect(rows()).toEqual(['3']);
    expect(row(3).hasAttribute('data-focused')).toBe(true);
  });

  it('Shift-click picks the run from the selected curve; a plain click picks one again', () => {
    threeCurves();
    fireEvent.click(row(1));
    fireEvent.click(row(3), { shiftKey: true });
    expect(picked()).toEqual(['1', '2', '3']);
    fireEvent.click(row(2));
    expect(picked()).toEqual(['2']);
  });

  it("a picked row's ⋯ removes them all, and says how many", () => {
    threeCurves();
    fireEvent.click(row(1));
    fireEvent.click(row(2), { metaKey: true });
    fireEvent.click(document.querySelector('[data-plot-menu="2"]') as HTMLElement);
    const labels = Array.from(document.querySelectorAll('.plot-spectrum__colour-menu .context-menu-item-label')).map((l) => l.textContent);
    expect(labels).toContain('Remove 2 curves');
    const remove = Array.from(document.querySelectorAll('.plot-spectrum__colour-menu [role="menuitem"]'))
      .find((i) => i.querySelector('.context-menu-item-label')?.textContent === 'Remove 2 curves') as HTMLElement;
    fireEvent.click(remove);
    expect(rows()).toEqual(['3']);
  });

  it('⌘A on a row picks every row', () => {
    threeCurves();
    fireEvent.keyDown(row(1), { key: 'a', metaKey: true });
    expect(picked()).toEqual(['1', '2', '3']);
  });
});

// THE MESSAGE AREA (2026-12-28): one strip under the selection bar — info,
// warning or error — that stays until the next action
describe('PlotSpectrumWindow — the message area', () => {
  afterEach(cleanup);

  it('shows nothing until there is something to say', () => {
    renderWindow(A);
    expect(document.querySelector('[data-plot-message]')).toBeNull();
  });

  it('a selection with no audio is an error, announced as an alert, under the selection bar', () => {
    renderWindow(A, null); // the auto-plot at open finds nothing
    const msg = document.querySelector('[data-plot-message]') as HTMLElement;
    expect(msg.getAttribute('data-plot-message')).toBe('error');
    expect(msg.getAttribute('role')).toBe('alert');
    expect(msg.textContent).toContain('No audio in the selection to plot');
    // the selection bar keeps saying what is selected
    expect(document.querySelector('[data-plot-selection]')?.textContent).not.toContain('No audio');
  });

  it('stays (no timer) until dismissed, and its × dismisses it', () => {
    vi.useFakeTimers();
    try {
      renderWindow(A, null);
      act(() => { vi.advanceTimersByTime(20000); });
      expect(document.querySelector('[data-plot-message]')).not.toBeNull();
      fireEvent.click(document.querySelector('[data-plot-message-close]') as HTMLElement);
      expect(document.querySelector('[data-plot-message]')).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it('the next action clears it: a press elsewhere in the window, not on the message', () => {
    renderWindow(A, null); // the auto-plot at open finds nothing
    fireEvent.pointerDown(document.querySelector('[data-plot-message]') as HTMLElement);
    expect(document.querySelector('[data-plot-message]')).not.toBeNull();
    fireEvent.pointerDown(document.querySelector('[data-plot-table]') as HTMLElement);
    expect(document.querySelector('[data-plot-message]')).toBeNull();
  });

  it('a stretched or pitch-shifted clip plots from its original audio, with a note (info, blue) that says so (AC18)', () => {
    const readRegion = vi.fn(() => ({ samples: tone, sampleRate: 44100, altered: true }));
    render(
      <PreferencesProvider><ThemeProvider><PlotSpectrumWindow isOpen onClose={vi.fn()} selection={A} readRegion={readRegion} osWindow={false} /></ThemeProvider></PreferencesProvider>,
    );
    // it plots — never refused, never a dialog
    expect(document.querySelectorAll('[data-plot-row]')).toHaveLength(1);
    const msg = document.querySelector('[data-plot-message]') as HTMLElement;
    expect(msg.getAttribute('data-plot-message')).toBe('info');
    expect(msg.getAttribute('role')).toBe('status');
    expect(msg.textContent).toContain(STRETCHED_WARNING);
    expect(STRETCHED_WARNING).toContain('original audio');
    expect(STRETCHED_WARNING).toContain('what you hear');
  });

  it('a selection known to hold no audio: the bar says so, Plot spectrum is dimmed, nothing is read or plotted', () => {
    const readRegion = vi.fn(() => ({ samples: tone, sampleRate: 44100 }));
    render(
      <PreferencesProvider><ThemeProvider><PlotSpectrumWindow isOpen onClose={vi.fn()} selection={A} selectionHasAudio={false} readRegion={readRegion} osWindow={false} /></ThemeProvider></PreferencesProvider>,
    );
    const bar = document.querySelector('[data-plot-selection]') as HTMLElement;
    expect(bar.querySelector('[data-plot-no-audio]')?.textContent).toBe('No audio to plot');
    // the selection is still named
    expect(bar.textContent).toContain('Track 1');
    const button = Array.from(bar.querySelectorAll('button')).find((b) => b.textContent === 'Plot spectrum') as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    // no auto-plot at open, no error message
    expect(readRegion).not.toHaveBeenCalled();
    expect(document.querySelectorAll('[data-plot-row]')).toHaveLength(0);
    expect(document.querySelector('[data-plot-message]')).toBeNull();
  });

  it('a selection known to hold audio, or not known, plots as before', () => {
    for (const has of [true, undefined]) {
      cleanup();
      const readRegion = vi.fn(() => ({ samples: tone, sampleRate: 44100 }));
      render(
        <PreferencesProvider><ThemeProvider><PlotSpectrumWindow isOpen onClose={vi.fn()} selection={A} selectionHasAudio={has} readRegion={readRegion} osWindow={false} /></ThemeProvider></PreferencesProvider>,
      );
      expect(document.querySelector('[data-plot-no-audio]')).toBeNull();
      expect(document.querySelectorAll('[data-plot-row]')).toHaveLength(1);
    }
  });
});


describe('PlotSpectrumWindow — the table\'s tooltips', () => {
  it('the eye and the lock show the design system\'s tooltip after the delay, naming what a press does', () => {
    vi.useFakeTimers();
    try {
      render(
        <PreferencesProvider><ThemeProvider><PlotSpectrumWindow isOpen onClose={vi.fn()} selection={A} readRegion={() => ({ samples: tone, sampleRate: 44100 })} osWindow={false} /></ThemeProvider></PreferencesProvider>,
      );
      const eye = document.querySelector('[data-plot-eye]') as HTMLElement;
      const lock = document.querySelector('[data-plot-lock]') as HTMLElement;
      expect(eye.getAttribute('title')).toBeNull();
      expect(lock.getAttribute('title')).toBeNull();
      fireEvent.mouseOver(eye);
      expect(document.querySelector('.tooltip')).toBeNull();
      act(() => { vi.advanceTimersByTime(400); });
      expect(document.querySelector('.tooltip')?.textContent).toBe('Hide curve');
      fireEvent.mouseOut(eye, { relatedTarget: document.body });
      expect(document.querySelector('.tooltip')).toBeNull();
      fireEvent.mouseOver(lock);
      act(() => { vi.advanceTimersByTime(400); });
      expect(document.querySelector('.tooltip')?.textContent).toBe('Lock settings');
      fireEvent.mouseDown(lock);
      expect(document.querySelector('.tooltip')).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });
});

// ONCE PER OPENING, THEN THE ROW'S ⓘ (2026-12-29, "will the stretched audio
// info box appear every single time?")
describe('PlotSpectrumWindow — the stretched-clip note', () => {
  const ui = (readRegion: () => { samples: Float32Array; sampleRate: number; altered: boolean }, isOpen = true) => (
    <PreferencesProvider><ThemeProvider><PlotSpectrumWindow isOpen={isOpen} onClose={vi.fn()} selection={A} readRegion={readRegion} osWindow={false} /></ThemeProvider></PreferencesProvider>
  );
  const plot = () => fireEvent.click(Array.from(document.querySelectorAll('[data-plot-selection] button')).find((b) => b.textContent === 'Plot spectrum') as HTMLElement);
  const card = () => document.querySelector('[data-plot-message]');
  const marks = () => Array.from(document.querySelectorAll('[data-plot-altered]')).map((m) => m.getAttribute('data-plot-altered'));

  it('the card comes with the first such plot and not again until the window is reopened; every such row keeps its ⓘ', () => {
    let altered = true;
    const read = () => ({ samples: tone, sampleRate: 44100, altered });
    const { rerender } = render(ui(read));
    expect(card()?.textContent).toContain(STRETCHED_WARNING);
    plot();
    expect(card()).toBeNull();
    altered = false;
    plot();
    expect(marks()).toEqual(['1', '2']);
    // the ⓘ says the whole note, to the pointer and to a screen reader
    const mark = document.querySelector('[data-plot-altered="1"]') as HTMLElement;
    expect(mark.getAttribute('data-tooltip')).toBe(STRETCHED_WARNING);
    expect(mark.getAttribute('aria-label')).toBe(STRETCHED_WARNING);
    altered = true;
    rerender(ui(read, false));
    rerender(ui(read, true));
    plot();
    expect(card()?.textContent).toContain(STRETCHED_WARNING);
  });

  it('a plain first plot does not use the card up', () => {
    let altered = false;
    render(ui(() => ({ samples: tone, sampleRate: 44100, altered })));
    expect(card()).toBeNull();
    altered = true;
    plot();
    expect(card()?.getAttribute('data-plot-message')).toBe('info');
  });

  it('a duplicate of such a curve keeps the ⓘ', () => {
    render(ui(() => ({ samples: tone, sampleRate: 44100, altered: true })));
    fireEvent.click(document.querySelector('[data-plot-menu="1"]') as HTMLElement);
    fireEvent.click(Array.from(document.body.querySelectorAll('.context-menu-item')).find((el) => el.querySelector('.context-menu-item-label')?.textContent === 'Duplicate') as HTMLElement);
    expect(marks()).toEqual(['1', '2']);
  });
});
