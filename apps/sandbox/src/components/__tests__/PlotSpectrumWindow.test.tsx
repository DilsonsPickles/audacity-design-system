import { describe, it, expect, afterEach, vi } from 'vitest';
import { render, cleanup, fireEvent } from '@testing-library/react';
import { PreferencesProvider, ThemeProvider, lightTheme } from '@audacity-ui/components';
import { PlotSpectrumWindow, type PlotSpectrumSource } from '../PlotSpectrumWindow';

afterEach(cleanup);

// Plot spectrum (2026-11-16): click-to-focus, and a Select action
const tone = Float32Array.from({ length: 8192 }, (_, i) => Math.sin((2 * Math.PI * 1000 * i) / 44100));

function renderWindow(selection: PlotSpectrumSource | null, region: Float32Array | null = tone) {
  const readRegion = vi.fn(() => (region ? { samples: region, sampleRate: 44100 } : null));
  const onSelectRange = vi.fn();
  const props = { isOpen: true, onClose: vi.fn(), selection, readRegion, onSelectRange, osWindow: false };
  const utils = render(
    <PreferencesProvider><ThemeProvider><PlotSpectrumWindow {...props} /></ThemeProvider></PreferencesProvider>,
  );
  const plotButton = () => Array.from(document.querySelectorAll('[data-plot-selection] button')).find((b) => b.textContent === 'Plot selection') as HTMLButtonElement;
  return { ...utils, props, plotButton, rerenderWith: (sel: PlotSpectrumSource | null, open = true) => utils.rerender(
    <PreferencesProvider><ThemeProvider><PlotSpectrumWindow {...props} selection={sel} isOpen={open} /></ThemeProvider></PreferencesProvider>,
  ) };
}

const A: PlotSpectrumSource = { startTime: 300, endTime: 330, tracks: [{ id: 1, name: 'Track 1' }] };
const B: PlotSpectrumSource = { startTime: 600, endTime: 616, tracks: [{ id: 1, name: 'Track 1' }, { id: 2, name: 'Track 2' }] };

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
    const grid = document.querySelector('[role="checkbox"][aria-label="Grid lines"]');
    expect(grid?.getAttribute('aria-checked')).toBe('true');
  });

  it('each Plot selection adds a curve and a row; the second shows the tracks it spans', () => {
    const { plotButton, rerenderWith, props } = renderWindow(A);
    // the open auto-plotted A; a new selection is plotted by the button
    rerenderWith(B);
    fireEvent.click(plotButton());
    expect(props.readRegion).toHaveBeenLastCalledWith([1, 2], 600, 616);
    const rows = document.querySelectorAll('[data-plot-row]');
    expect(rows).toHaveLength(2);
    // two curves: both filled, the fills fainter
    expect(document.querySelectorAll('[data-plot-fill][data-several]')).toHaveLength(2);
    expect(rows[0].textContent).toContain('0:05:00.00');
    expect(rows[1].textContent).toContain('2 tracks');
    expect(document.querySelectorAll('[data-plot-curve]')).toHaveLength(2);
  });

  it('a click on a row FOCUSES its curve — the others dim — and never touches the project', () => {
    const { plotButton, rerenderWith, props } = renderWindow(A);
    rerenderWith(B);
    fireEvent.click(plotButton());
    fireEvent.click(document.querySelector('[data-plot-row="1"]') as HTMLElement);
    expect(document.querySelector('[data-plot-row="1"]')?.hasAttribute('data-focused')).toBe(true);
    expect(document.querySelector('[data-plot-curve="2"]')?.hasAttribute('data-dimmed')).toBe(true);
    expect(document.querySelector('[data-plot-curve="1"]')?.hasAttribute('data-dimmed')).toBe(false);
    expect(props.onSelectRange).not.toHaveBeenCalled();
    // a dimmed curve's fill dims with it
    expect(document.querySelector('[data-plot-fill="2"]')?.hasAttribute('data-dimmed')).toBe(true);
    // a second click lets go
    fireEvent.click(document.querySelector('[data-plot-row="1"]') as HTMLElement);
    expect(document.querySelector('[data-plot-curve="2"]')?.hasAttribute('data-dimmed')).toBe(false);
  });

  it('Select puts the project selection back to the plotted range, without focusing', () => {
    const { props } = renderWindow(A);
    // a single curve is filled
    expect(document.querySelector('[data-plot-fill="1"]')).not.toBeNull();
    fireEvent.click(document.querySelector('[data-plot-select="1"]') as HTMLElement);
    expect(props.onSelectRange).toHaveBeenCalledWith(A);
    expect(document.querySelector('[data-plot-row="1"]')?.hasAttribute('data-focused')).toBe(false);
  });

  it('Remove, and Delete on a row, take the curve away', () => {
    const { plotButton, rerenderWith } = renderWindow(A);
    rerenderWith(B);
    fireEvent.click(plotButton());
    fireEvent.click(document.querySelector('[data-plot-remove="1"]') as HTMLElement);
    fireEvent.keyDown(document.querySelector('[data-plot-row="2"]') as HTMLElement, { key: 'Delete' });
    expect(document.querySelectorAll('[data-plot-row]')).toHaveLength(0);
  });

  it("a plot takes its track's colour; the row's ⋯ menu changes it", () => {
    const V: PlotSpectrumSource = { startTime: 10, endTime: 20, tracks: [{ id: 1, name: 'Track 1', color: 'violet' }] };
    renderWindow(V);
    // the auto-plotted curve wears the track's clip-header hex
    expect(document.querySelector('[data-plot-curve="1"]')?.getAttribute('stroke'))
      .toBe(lightTheme.audio.clip.violet.header);
    // the ⋯ menu lists the palette; picking Red recolours the curve
    fireEvent.click(document.querySelector('[data-plot-menu="1"]') as HTMLElement);
    const red = Array.from(document.querySelectorAll('.plot-spectrum__colour-menu [role="menuitem"]'))
      .find((i) => i.textContent?.includes('Red')) as HTMLElement;
    fireEvent.click(red);
    expect(document.querySelector('[data-plot-curve="1"]')?.getAttribute('stroke'))
      .toBe(lightTheme.audio.clip.red.header);
  });

  it('a selection with no audio says so and plots nothing', () => {
    renderWindow(A, null);
    // the auto-plot at open already found nothing
    expect(document.querySelector('[data-plot-selection]')?.textContent).toContain('No audio in the selection');
    expect(document.querySelectorAll('[data-plot-row]')).toHaveLength(0);
  });

  it('scrolling or pinching over the graph zooms the frequency axis; a double-click shows all of it again', () => {
    renderWindow(A);
    const graph = document.querySelector('[data-plot-spectrum-graph]') as HTMLElement;
    const axis = () => Array.from(document.querySelectorAll('.plot-spectrum__hz-axis span')).map((s) => s.textContent);
    expect(axis()).toContain('10kHz');
    for (let i = 0; i < 6; i++) fireEvent.wheel(graph, { deltaY: -100, clientX: 280 });
    expect(axis()).not.toContain('10kHz');
    expect(axis().length).toBeGreaterThanOrEqual(2);
    fireEvent.doubleClick(graph);
    expect(axis()).toContain('10kHz');
    for (let i = 0; i < 5; i++) fireEvent.wheel(graph, { deltaY: -40, ctrlKey: true, clientX: 280 });
    expect(axis()).not.toContain('10kHz');
  });

  it('Option + scroll over the graph, or a scroll over the dB scale, zooms the dB axis', () => {
    renderWindow(A);
    const graph = document.querySelector('[data-plot-spectrum-graph]') as HTMLElement;
    const scale = document.querySelector('.plot-spectrum__db-axis') as HTMLElement;
    const dbAxis = () => Array.from(document.querySelectorAll('.plot-spectrum__db-axis span')).map((s) => s.textContent);
    const hzAxis = () => Array.from(document.querySelectorAll('.plot-spectrum__hz-axis span')).map((s) => s.textContent);
    const own = dbAxis();
    const hz = hzAxis();
    fireEvent.wheel(graph, { deltaY: -300, altKey: true, clientX: 280, clientY: 160 });
    const zoomed = dbAxis();
    expect(zoomed).not.toEqual(own);
    expect(zoomed).not.toContain(own[0]);
    expect(hzAxis()).toEqual(hz);
    fireEvent.wheel(scale, { deltaY: -300, clientY: 160 });
    expect(dbAxis()).not.toEqual(zoomed);
    fireEvent.doubleClick(graph);
    expect(dbAxis()).toEqual(own);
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
    const legend = () => Array.from(document.querySelectorAll('.plot-spectrum__legend li')).map((l) => l.textContent);
    const dbAxis = () => Array.from(document.querySelectorAll('.plot-spectrum__db-axis span')).map((s) => s.textContent);
    const db = dbAxis();
    expect(eye(1).getAttribute('aria-label')).toBe('Hide Plot 1');
    expect(fill(2)?.hasAttribute('data-several')).toBe(true);
    // focus plot 1, then hide it: the press on the eye is not a press on the row
    fireEvent.click(row(1));
    expect(curve(2)?.hasAttribute('data-dimmed')).toBe(true);
    fireEvent.click(eye(1));
    expect(curve(1)).toBeNull();
    expect(fill(1)).toBeNull();
    expect(document.querySelectorAll('[data-plot-row]')).toHaveLength(2);
    expect(row(1).hasAttribute('data-hidden')).toBe(true);
    expect(eye(1).getAttribute('aria-label')).toBe('Show Plot 1');
    expect(legend()).toEqual(['Plot 2']);
    // hiding the focused curve lets go of it, and the one curve left is drawn as a lone curve is
    expect(curve(2)?.hasAttribute('data-dimmed')).toBe(false);
    expect(fill(2)?.hasAttribute('data-several')).toBe(false);
    // the axes hold still, so curves can be compared by flicking one off and on
    expect(dbAxis()).toEqual(db);
    // a hidden curve cannot be brought to the front
    fireEvent.click(row(1));
    expect(curve(2)?.hasAttribute('data-dimmed')).toBe(false);
    fireEvent.click(eye(1));
    expect(curve(1)).not.toBeNull();
    expect(row(1).hasAttribute('data-hidden')).toBe(false);
    expect(legend()).toEqual(['Plot 1', 'Plot 2']);
  });
});
