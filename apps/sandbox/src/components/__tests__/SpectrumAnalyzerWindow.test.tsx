import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { render, cleanup, act, fireEvent, createEvent } from '@testing-library/react';
import { PreferencesProvider, ThemeProvider } from '@audacity-ui/components';
import {
  SpectrumAnalyzerWindow, MASTER_SOURCE_ID, isSpectrumAnalyzerEffect,
  type SpectrumAnalyzerSource, type SpectrumAnalyzerTap,
} from '../SpectrumAnalyzerWindow';

// The spectrum analyzer (2026-12-03): Plot spectrum's graph, live

// Frames are stepped by hand: the window draws once per animation frame
let frames: FrameRequestCallback[] = [];
let clock = 0;
function step(count = 1, ms = 1000 / 60) {
  for (let i = 0; i < count; i++) {
    const due = frames;
    frames = [];
    clock += ms;
    act(() => { due.forEach((f) => f(clock)); });
  }
}
beforeEach(() => {
  frames = [];
  clock = 0;
  vi.spyOn(window, 'requestAnimationFrame').mockImplementation((f) => { frames.push(f); return frames.length; });
  vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => { frames = []; });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const RATE = 48000;
/** a tap that plays a sine of `hz` (0 = silence) */
function fakeTap(hz: number) {
  return {
    sampleRate: RATE,
    read: (out: Float32Array) => {
      for (let i = 0; i < out.length; i++) out[i] = hz ? Math.sin((2 * Math.PI * hz * i) / RATE) : 0;
    },
    close: vi.fn<() => void>(),
  } satisfies SpectrumAnalyzerTap;
}

const SOURCES: SpectrumAnalyzerSource[] = [
  { id: MASTER_SOURCE_ID, name: 'Master output' },
  { id: '7', name: 'Drums', color: 'violet' },
];

function renderWindow(over: Partial<React.ComponentProps<typeof SpectrumAnalyzerWindow>> = {}) {
  const taps: Record<string, ReturnType<typeof fakeTap>> = {};
  const openTap = vi.fn((id: string) => {
    taps[id] = fakeTap(id === MASTER_SOURCE_ID ? 1000 : 0);
    return taps[id];
  });
  const props = {
    isOpen: true, onClose: vi.fn(), sources: SOURCES, sourceId: MASTER_SOURCE_ID, onSourceChange: vi.fn(),
    openTap, isPlaying: false, osWindow: false, ...over,
  };
  const ui = (p: typeof props) => (
    <PreferencesProvider><ThemeProvider><SpectrumAnalyzerWindow {...p} /></ThemeProvider></PreferencesProvider>
  );
  const utils = render(ui(props));
  return { ...utils, props, taps, openTap, rerenderWith: (next: Partial<typeof props>) => utils.rerender(ui({ ...props, ...next })) };
}

/** the curve's highest point: [x, y] in the graph's own pixels */
function curveTop(): [number, number] {
  const d = document.querySelector('[data-analyzer-curve]')?.getAttribute('d') ?? '';
  const points = d.split('L').map((p) => p.replace('M', '').split(',').map(Number) as [number, number]);
  return points.reduce((best, p) => (p[1] < best[1] ? p : best), points[0]);
}

describe('SpectrumAnalyzerWindow', () => {
  it('listens to its source and draws what it hears: a 1 kHz sine peaks at 1 kHz, near the top', () => {
    const { openTap } = renderWindow({ isPlaying: true });
    expect(openTap).toHaveBeenCalledWith(MASTER_SOURCE_ID);
    step(30);
    const [x, y] = curveTop();
    // the default graph is 560 wide, log from 10 Hz to the Nyquist frequency
    const hz = 10 * 10 ** ((x / 560) * Math.log10(RATE / 2 / 10));
    expect(Math.abs(hz - 1000)).toBeLessThan(40);
    // full scale is the top of the graph: a full-scale sine draws within a few pixels of it
    expect(y).toBeLessThan(8);
    expect(document.querySelector('[data-analyzer-state]')?.textContent).toBe('Live');
    expect(document.querySelector('[data-analyzer-fill]')?.getAttribute('d')).toMatch(/Z$/);
  });

  it('a stopped, silent analyzer says how to start; a playing, silent one reads Silent', () => {
    const { rerenderWith } = renderWindow({ sourceId: '7' });
    step(3);
    expect(document.querySelector('[data-analyzer-state]')?.textContent).toBe('Stopped');
    expect(document.querySelector('[data-analyzer-graph]')?.textContent).toContain('Press Play to see the spectrum');
    rerenderWith({ sourceId: '7', isPlaying: true });
    step(3);
    expect(document.querySelector('[data-analyzer-state]')?.textContent).toBe('Silent');
    expect(document.querySelector('[data-analyzer-graph]')?.textContent).not.toContain('Press Play');
  });

  it('a new source closes the old tap, opens its own and starts from nothing', () => {
    const { rerenderWith, taps, openTap } = renderWindow({ isPlaying: true });
    step(30);
    expect(curveTop()[1]).toBeLessThan(8);
    rerenderWith({ sourceId: '7', isPlaying: true });
    expect(taps[MASTER_SOURCE_ID].close).toHaveBeenCalledTimes(1);
    expect(openTap).toHaveBeenLastCalledWith('7');
    step(2);
    // the silent track's curve is on the floor at once — the sine's is not left to fall
    expect(curveTop()[1]).toBe(320);
    // the legend names the source
    expect(document.querySelector('.plot-spectrum__legend')?.textContent).toContain('Drums');
  });

  it('closing the window closes its tap', () => {
    const { rerenderWith, taps } = renderWindow();
    step(2);
    rerenderWith({ isOpen: false });
    expect(taps[MASTER_SOURCE_ID].close).toHaveBeenCalledTimes(1);
    expect(document.querySelector('[data-spectrum-analyzer]')).toBeNull();
  });

  it('Hold peaks keeps the highest the curve has been, through silence', () => {
    let hz = 1000;
    const tap: SpectrumAnalyzerTap = {
      sampleRate: RATE,
      read: (out) => { for (let i = 0; i < out.length; i++) out[i] = hz ? Math.sin((2 * Math.PI * hz * i) / RATE) : 0; },
      close: () => {},
    };
    renderWindow({ isPlaying: true, openTap: vi.fn(() => tap) });
    const hold = document.querySelector('[data-spectrum-analyzer] [role="checkbox"][aria-label="Hold peaks"], [data-spectrum-analyzer] input[aria-label="Hold peaks"]') as HTMLElement
      ?? Array.from(document.querySelectorAll('[data-spectrum-analyzer] *')).find((el) => el.children.length === 0 && el.textContent === 'Hold peaks') as HTMLElement;
    act(() => { hold.click(); });
    expect(document.querySelector('[data-analyzer-peak]')).not.toBeNull();
    step(30);
    hz = 0;
    step(240);
    // the live curve has fallen away; the held line is still at the top
    expect(curveTop()[1]).toBeGreaterThan(200);
    const held = document.querySelector('[data-analyzer-peak]')?.getAttribute('d') ?? '';
    const top = held.split('L').map((p) => Number(p.replace('M', '').split(',')[1])).reduce((a, b) => Math.min(a, b), Infinity);
    expect(top).toBeLessThan(8);
  });

  it('draws with no animation frames at all: a window the system calls hidden gets none, and must not go blank', async () => {
    // (the desktop app's analyzer window reported itself hidden and got
    // zero frames, so a loop on its frames alone never drew — 2026-12-03)
    renderWindow({ isPlaying: true });
    expect(document.querySelector('[data-analyzer-curve]')?.getAttribute('d')).toBeNull();
    // no frame is ever stepped: only time passes
    await act(async () => { await new Promise((r) => setTimeout(r, 250)); });
    expect(document.querySelector('[data-analyzer-curve]')?.getAttribute('d')).toMatch(/^M0,/);
    expect(document.querySelector('[data-analyzer-state]')?.textContent).toBe('Live');
  });

  // ── ⌘ + scroll or a pinch over the graph zooms the frequency axis (2026-12-03; the modifier since 2026-12-08) ──
  const graph = () => document.querySelector('[data-analyzer-graph]') as HTMLElement;
  const axis = () => Array.from(document.querySelectorAll('[data-spectrum-analyzer] .plot-spectrum__hz-axis span')).map((s) => s.textContent);

  it('opens all the way zoomed out: every frequency and the whole 144 dB, with no scrollbars (2026-12-08)', () => {
    renderWindow({ isPlaying: true });
    step(3);
    expect(dbAxis()).toContain('0dB');
    expect(dbAxis()).toContain('-144dB');
    expect(axis()).toContain('10kHz');
    expect(document.querySelector('[data-spectrum-analyzer] [data-spectrum-scrollbar]')).toBeNull();
    expect((document.querySelector('[data-spectrum-analyzer] [aria-label="Zoom out"]') as HTMLButtonElement).disabled).toBe(true);
  });

  it('⌘ + scroll over the graph zooms the frequency axis in on the pointer: the peak under it stays put', () => {
    renderWindow({ isPlaying: true });
    step(30);
    const [x0] = curveTop();
    expect(axis()).toContain('10kHz');
    for (let i = 0; i < 6; i++) fireEvent.wheel(graph(), { deltaY: -100, metaKey: true, clientX: x0 });
    step(30);
    // the 1 kHz peak is still under the pointer, and the far decades are off the axis
    expect(Math.abs(curveTop()[0] - x0)).toBeLessThanOrEqual(2);
    expect(axis()).not.toContain('10kHz');
    expect(axis()).not.toContain('100Hz');
    expect(axis().length).toBeGreaterThanOrEqual(2);
    // scrolling the other way comes back out to everything
    for (let i = 0; i < 12; i++) fireEvent.wheel(graph(), { deltaY: 100, metaKey: true, clientX: x0 });
    expect(axis()).toContain('10kHz');
    expect(axis()).toContain('100Hz');
  });

  it('the readout gives the CURSOR and the PEAK, live: the summit the dot is on (2026-12-08)', () => {
    renderWindow({ isPlaying: true });
    step(30);
    const [x0] = curveTop();
    const g = graph();
    g.getBoundingClientRect = () => ({ left: 0, top: 0, right: 560, bottom: 320, width: 560, height: 320, x: 0, y: 0, toJSON: () => ({}) });
    fireEvent.mouseMove(g, { clientX: x0 + 6, clientY: 240 });
    step(5);
    const cursor = document.querySelector('[data-analyzer-cursor-reading]') as HTMLElement;
    const peak = document.querySelector('[data-analyzer-peak-reading]') as HTMLElement;
    expect(cursor.textContent).toMatch(/^Cursor/);
    expect(peak.textContent).toMatch(/^Peak/);
    // the 1 kHz sine, to within a bin (4096 at 48 kHz: 11.7 Hz)
    expect(Math.abs(Number(peak.dataset.hz) - 1000)).toBeLessThan(12);
    expect(Number(cursor.dataset.hz)).toBeGreaterThan(Number(peak.dataset.hz));
    expect(Number(peak.dataset.db)).toBeGreaterThan(Number(cursor.dataset.db) + 20);
    // THE PEAK LINE (2026-12-08, the spec's AC12, "dot + line"): a thin
    // line down the graph through the dot
    const dot = document.querySelector('[data-analyzer-dot]') as HTMLElement;
    const line = document.querySelector('[data-analyzer-peak-line]') as HTMLElement;
    expect(line).toBeTruthy();
    expect(line.style.left).toBe(dot.style.left);
    // its own colour, not the curve's (2026-12-08, "something with good
    // contrast across all track colors"): the class draws it, nothing inline
    expect(line.style.background).toBe('');
    expect(line.classList.contains('plot-spectrum__peak-line')).toBe(true);
    // no crosshair for the mouse (2026-12-08): the pointer is the cursor's mark
    expect(document.querySelectorAll('.plot-spectrum__crosshair')).toHaveLength(0);
  });

  it('the readout steps down out of the way when the dot or the pointer is under it (2026-12-08)', () => {
    const openTap = vi.fn(() => fakeTap(60));
    renderWindow({ isPlaying: true, openTap });
    step(30);
    const g = graph();
    g.getBoundingClientRect = () => ({ left: 0, top: 0, right: 560, bottom: 320, width: 560, height: 320, x: 0, y: 0, toJSON: () => ({}) });
    const readout = () => document.querySelector('[data-analyzer-readout]') as HTMLElement;
    // a low tone's summit sits under the readout's corner
    const [x0] = curveTop();
    fireEvent.mouseMove(g, { clientX: x0 + 4, clientY: 300 });
    step(5);
    expect(readout().hasAttribute('data-dodged')).toBe(true);
    cleanup();
    // the 1 kHz tone's summit is in the middle: the readout stays in its corner…
    renderWindow({ isPlaying: true });
    step(30);
    const g2 = graph();
    g2.getBoundingClientRect = () => ({ left: 0, top: 0, right: 560, bottom: 320, width: 560, height: 320, x: 0, y: 0, toJSON: () => ({}) });
    const [x1] = curveTop();
    fireEvent.mouseMove(g2, { clientX: x1 + 4, clientY: 300 });
    step(5);
    expect(readout().hasAttribute('data-dodged')).toBe(false);
    // …until the pointer goes under it
    fireEvent.mouseMove(g2, { clientX: 60, clientY: 20 });
    step(5);
    expect(readout().hasAttribute('data-dodged')).toBe(true);
  });

  it('a pinch zooms too, and never reaches the page', () => {
    renderWindow({ isPlaying: true });
    step(3);
    const pinch = createEvent.wheel(graph(), { deltaY: -40, ctrlKey: true, clientX: 300 });
    for (let i = 0; i < 4; i++) fireEvent(graph(), createEvent.wheel(graph(), { deltaY: -40, ctrlKey: true, clientX: 300 }));
    fireEvent(graph(), pinch);
    expect(pinch.defaultPrevented).toBe(true);
    expect(axis()).not.toContain('100Hz');
  });

  it('Shift + a vertical scroll moves sideways along a zoomed axis and leaves the levels alone, as on the canvas (2026-12-08)', () => {
    renderWindow({ isPlaying: true });
    step(30);
    const [x0] = curveTop();
    for (let i = 0; i < 6; i++) fireEvent.wheel(graph(), { deltaY: -100, metaKey: true, clientX: x0 });
    // the levels zoomed too, so they could move if the scroll were taken as up/down
    fireEvent.wheel(graph(), { deltaY: -300, metaKey: true, altKey: true, clientX: x0, clientY: 0 });
    step(5);
    const before = curveTop()[0];
    const db = dbAxis();
    fireEvent.wheel(graph(), { deltaX: 2, deltaY: 60, shiftKey: true, clientX: x0, clientY: 160 });
    step(5);
    expect(curveTop()[0]).toBeLessThan(before - 40);
    expect(dbAxis()).toEqual(db);
  });

  it('a sideways scroll moves along a zoomed axis, and a double-click shows all of it again', () => {
    renderWindow({ isPlaying: true });
    step(30);
    const [x0] = curveTop();
    for (let i = 0; i < 6; i++) fireEvent.wheel(graph(), { deltaY: -100, metaKey: true, clientX: x0 });
    step(5);
    const before = curveTop()[0];
    // content follows the fingers: scrolling toward the right shows higher frequencies, so the peak moves left
    fireEvent.wheel(graph(), { deltaX: 60, deltaY: 0, clientX: x0 });
    step(5);
    expect(curveTop()[0]).toBeLessThan(before - 40);
    fireEvent.doubleClick(graph());
    step(5);
    expect(axis()).toContain('10kHz');
    expect(Math.abs(curveTop()[0] - x0)).toBeLessThanOrEqual(1);
  });

  // ── ⌘ Option + scroll, or ⌘ + scroll over the dB scale, zooms the level axis (2026-12-03; the modifier since 2026-12-08) ──
  const dbAxis = () => Array.from(document.querySelectorAll('[data-spectrum-analyzer] .plot-spectrum__db-axis span')).map((s) => s.textContent);
  const dbScale = () => document.querySelector('[data-spectrum-analyzer] .plot-spectrum__db-axis') as HTMLElement;
  // the graph opens with the whole 144 dB (2026-12-08), so the levels move only once zoomed: ⌘ Option + scroll at the top edge
  const zoomLevelsFromTop = () => fireEvent.wheel(graph(), { deltaY: -300, metaKey: true, altKey: true, clientX: 200, clientY: 0 });
  const dbMarks = () => dbAxis().map((t) => parseFloat(t ?? ''));

  it('⌘ Option + scroll over the graph zooms the dB axis in on the level under the pointer, and leaves the frequencies alone', () => {
    renderWindow({ isPlaying: true });
    step(30);
    expect(dbAxis()).toContain('0dB');
    expect(dbAxis()).toContain('-144dB');
    const hz = axis();
    // the pointer is half way down: -72 dB
    fireEvent.wheel(graph(), { deltaY: -300, metaKey: true, altKey: true, clientX: 200, clientY: 160 });
    step(5);
    expect(dbAxis()).toContain('-72dB');
    expect(dbAxis()).not.toContain('0dB');
    expect(dbAxis()).not.toContain('-144dB');
    expect(axis()).toEqual(hz);
    // the full-scale sine is above what shows now: its line is held at the top edge
    expect(curveTop()[1]).toBe(0);
    // ⌘ + scroll without Option zooms the frequencies, not the levels
    const db = dbAxis();
    fireEvent.wheel(graph(), { deltaY: -300, metaKey: true, clientX: 200, clientY: 160 });
    expect(dbAxis()).toEqual(db);
    expect(axis()).not.toEqual(hz);
  });

  it('⌘ + scroll over the dB scale zooms the levels too, and never reaches the page', () => {
    renderWindow({ isPlaying: true });
    step(3);
    const hz = axis();
    const scroll = createEvent.wheel(dbScale(), { deltaY: -300, metaKey: true, clientY: 160 });
    fireEvent(dbScale(), scroll);
    expect(scroll.defaultPrevented).toBe(true);
    expect(dbAxis()).toContain('-72dB');
    expect(dbAxis()).not.toContain('0dB');
    expect(axis()).toEqual(hz);
  });

  // ── a plain two-finger scroll PANS, never zooms (2026-12-08, "zoom should happen on pinch and modifier, not on two finger pan") ──
  it('a plain scroll up or down moves the levels with the fingers and leaves the frequencies alone', () => {
    renderWindow({ isPlaying: true });
    step(3);
    const hz = axis();
    zoomLevelsFromTop();
    const before = dbMarks();
    expect(before[0]).toBe(0);
    // fingers up 80px (a positive deltaY, natural scrolling): the content goes up with them, to lower levels — by a quarter of what shows
    const scroll = createEvent.wheel(graph(), { deltaY: 80, clientX: 200, clientY: 160 });
    fireEvent(graph(), scroll);
    expect(scroll.defaultPrevented).toBe(true);
    expect(dbAxis()).not.toContain('0dB');
    expect(Math.min(...dbMarks())).toBeLessThan(Math.min(...before));
    expect(axis()).toEqual(hz);
    // a graph as it opens shows every level: a plain scroll has nowhere to take them
    fireEvent.doubleClick(graph());
    const all = dbAxis();
    fireEvent.wheel(graph(), { deltaY: 80, clientX: 200, clientY: 160 });
    expect(dbAxis()).toEqual(all);
  });

  it('Option with a plain scroll is still a pan, not a zoom: the levels keep their span', () => {
    renderWindow({ isPlaying: true });
    step(3);
    const hz = axis();
    zoomLevelsFromTop();
    const before = dbMarks();
    fireEvent.wheel(graph(), { deltaY: 200, altKey: true, clientX: 200, clientY: 160 });
    expect(dbAxis()).not.toContain('0dB');
    // moved, not zoomed: the same span shows, give or take the round marks (a zoom by this scroll would add 39 dB)
    const span = (m: number[]) => Math.max(...m) - Math.min(...m);
    expect(Math.abs(span(dbMarks()) - span(before))).toBeLessThanOrEqual(12);
    expect(axis()).toEqual(hz);
  });

  it('a plain scroll over the dB scale moves the levels too', () => {
    renderWindow({ isPlaying: true });
    step(3);
    zoomLevelsFromTop();
    const before = dbMarks();
    fireEvent.wheel(dbScale(), { deltaY: 80, clientY: 160 });
    expect(dbAxis()).not.toContain('0dB');
    expect(Math.min(...dbMarks())).toBeLessThan(Math.min(...before));
  });

  it('the magnifiers step a zoomed dB axis, and a double-click puts both axes back', () => {
    renderWindow({ isPlaying: true });
    step(3);
    fireEvent.wheel(graph(), { deltaY: -300, metaKey: true, altKey: true, clientX: 200, clientY: 160 });
    fireEvent.wheel(graph(), { deltaY: -300, metaKey: true, clientX: 200, clientY: 160 });
    const zoomOut = document.querySelector('[data-spectrum-analyzer] [aria-label="Zoom out"]') as HTMLButtonElement;
    for (let i = 0; i < 6; i++) fireEvent.click(zoomOut);
    // all the way out is the whole range again, from the top
    expect(dbAxis()).toContain('0dB');
    expect(dbAxis()).toContain('-144dB');
    expect(zoomOut.disabled).toBe(true);
    fireEvent.doubleClick(graph());
    expect(dbAxis()).toContain('0dB');
    expect(dbAxis()).toContain('-144dB');
    expect(axis()).toContain('10kHz');
  });

  // ── a drag moves the graph, and the magnifiers zoom both axes (2026-12-03) ──
  it('a drag moves a zoomed graph with the pointer, along both axes', () => {
    renderWindow({ isPlaying: true });
    step(30);
    const [x0] = curveTop();
    for (let i = 0; i < 6; i++) fireEvent.wheel(graph(), { deltaY: -100, metaKey: true, clientX: x0 });
    step(5);
    // where the 1 kHz mark sits, as a percentage of the 560px graph
    const mark = () => parseFloat((Array.from(document.querySelectorAll('[data-spectrum-analyzer] .plot-spectrum__hz-axis span'))
      .find((s) => s.textContent === '1kHz') as HTMLElement).style.left);
    const before = mark();
    zoomLevelsFromTop();
    expect(dbAxis()).toContain('0dB');
    const levels = dbMarks();
    // 40px to the right and 80px up: the content goes with the pointer, to lower levels
    fireEvent.mouseDown(graph(), { button: 0, clientX: 300, clientY: 200 });
    expect(document.body.hasAttribute('data-spectrum-panning')).toBe(true);
    fireEvent.mouseMove(document, { clientX: 340, clientY: 120 });
    step(5);
    expect(mark() - before).toBeCloseTo((40 / 560) * 100, 6);
    expect(dbAxis()).not.toContain('0dB');
    expect(Math.min(...dbMarks())).toBeLessThan(Math.min(...levels));
    fireEvent.mouseUp(document, { clientX: 340, clientY: 120 });
    expect(document.body.hasAttribute('data-spectrum-panning')).toBe(false);
    // let go: the pointer moves nothing more
    const hz = axis();
    const db = dbAxis();
    fireEvent.mouseMove(document, { clientX: 100, clientY: 300 });
    expect(axis()).toEqual(hz);
    expect(dbAxis()).toEqual(db);
  });

  it('a drag past the end of an axis and back to where it began leaves the graph where it was', () => {
    renderWindow({ isPlaying: true });
    step(30);
    const [x0] = curveTop();
    for (let i = 0; i < 6; i++) fireEvent.wheel(graph(), { deltaY: -100, metaKey: true, clientX: x0 });
    const hz = axis();
    const db = dbAxis();
    fireEvent.mouseDown(graph(), { button: 0, clientX: 300, clientY: 200 });
    fireEvent.mouseMove(document, { clientX: 9000, clientY: -9000 });
    expect(axis()).not.toEqual(hz);
    fireEvent.mouseMove(document, { clientX: 300, clientY: 200 });
    fireEvent.mouseUp(document, { clientX: 300, clientY: 200 });
    expect(axis()).toEqual(hz);
    expect(dbAxis()).toEqual(db);
  });

  it('the middle button drags too; a graph showing everything has nowhere to go sideways and wears no hand', () => {
    renderWindow({ isPlaying: true });
    step(3);
    const hz = axis();
    expect(graph().hasAttribute('data-pannable')).toBe(false);
    const press = createEvent.mouseDown(graph(), { button: 1, clientX: 300, clientY: 200 });
    fireEvent(graph(), press);
    expect(press.defaultPrevented).toBe(true);
    fireEvent.mouseMove(document, { clientX: 200, clientY: 200 });
    fireEvent.mouseUp(document, { button: 1 });
    expect(axis()).toEqual(hz);
    // the right button is the menu's, never a drag
    fireEvent.mouseDown(graph(), { button: 2, clientX: 300, clientY: 200 });
    expect(document.body.hasAttribute('data-spectrum-panning')).toBe(false);
    // zoomed, the graph says it can be moved
    fireEvent.wheel(graph(), { deltaY: -300, metaKey: true, clientX: 200, clientY: 160 });
    expect(graph().hasAttribute('data-pannable')).toBe(true);
    fireEvent.doubleClick(graph());
    expect(graph().hasAttribute('data-pannable')).toBe(false);
  });

  it('the magnifiers zoom both axes: the levels a step, the frequencies about the middle', () => {
    renderWindow({ isPlaying: true });
    step(3);
    const zoomIn = document.querySelector('[data-spectrum-analyzer] [aria-label="Zoom in"]') as HTMLButtonElement;
    const zoomOut = document.querySelector('[data-spectrum-analyzer] [aria-label="Zoom out"]') as HTMLButtonElement;
    const hz = axis();
    // the graph opens all the way out (2026-12-08): zoom out is dimmed
    expect(zoomOut.disabled).toBe(true);
    fireEvent.click(zoomIn);
    expect(dbAxis()).toContain('-120dB');
    expect(dbAxis()).not.toContain('-144dB');
    expect(axis()).not.toContain('10kHz');
    expect(axis()).not.toContain('10Hz');
    fireEvent.click(zoomOut);
    expect(dbAxis()).toContain('-144dB');
    expect(axis()).toEqual(hz);
    // 144 → 24 dB is five steps, and five halvings is the frequencies' closest: the button dims on the fifth press
    for (let i = 0; i < 4; i++) fireEvent.click(zoomIn);
    expect(zoomIn.disabled).toBe(false);
    fireEvent.click(zoomIn);
    expect(zoomIn.disabled).toBe(true);
  });

  // ── zoomed in, scrollbars lie over the graph (2026-12-03) ──
  const bar = (axis: 'frequency' | 'level') => document.querySelector(`[data-spectrum-analyzer] [data-spectrum-scrollbar="${axis}"]`) as HTMLElement | null;
  const thumb = (axis: 'frequency' | 'level') => bar(axis)?.querySelector('.spectrum-scrollbar__thumb') as HTMLElement;
  const at = (axis: 'frequency' | 'level') => Number(bar(axis)?.getAttribute('aria-valuenow'));

  it('a graph as it opens has no scrollbars; zoomed in it has one for each axis that is', () => {
    renderWindow({ isPlaying: true });
    step(3);
    expect(bar('frequency')).toBeNull();
    expect(bar('level')).toBeNull();
    // the frequencies alone
    fireEvent.wheel(graph(), { deltaY: -300, metaKey: true, clientX: 280, clientY: 160 });
    expect(bar('frequency')?.getAttribute('role')).toBe('scrollbar');
    expect(bar('level')).toBeNull();
    // and the levels
    fireEvent.wheel(graph(), { deltaY: -300, metaKey: true, altKey: true, clientX: 280, clientY: 160 });
    expect(bar('level')?.getAttribute('aria-orientation')).toBe('vertical');
    // back as it opened: gone
    fireEvent.doubleClick(graph());
    expect(bar('frequency')).toBeNull();
    expect(bar('level')).toBeNull();
  });

  it('dragging a scrollbar\'s thumb moves that axis alone, and never drags or resets the graph', () => {
    renderWindow({ isPlaying: true });
    step(3);
    fireEvent.click(document.querySelector('[data-spectrum-analyzer] [aria-label="Zoom in"]') as HTMLButtonElement);
    // half the axis shows, from its middle
    expect(at('frequency')).toBe(50);
    expect(at('level')).toBe(0);
    const db = dbAxis();
    const press = createEvent.mouseDown(thumb('frequency'), { button: 0, clientX: 200, clientY: 310 });
    fireEvent(thumb('frequency'), press);
    expect(press.defaultPrevented).toBe(true);
    expect(document.body.hasAttribute('data-spectrum-panning')).toBe(false);
    // to the right, and wildly down: the frequencies move, the levels do not
    fireEvent.mouseMove(document, { clientX: 5000, clientY: 900 });
    expect(at('frequency')).toBe(100);
    expect(axis()).toContain('20kHz');
    expect(dbAxis()).toEqual(db);
    // back where the press was: where it began
    fireEvent.mouseMove(document, { clientX: 200, clientY: 310 });
    expect(at('frequency')).toBe(50);
    fireEvent.mouseUp(document);
    fireEvent.mouseMove(document, { clientX: 0, clientY: 0 });
    expect(at('frequency')).toBe(50);
    // the level bar, downward: lower levels
    fireEvent.mouseDown(thumb('level'), { button: 0, clientX: 550, clientY: 40 });
    fireEvent.mouseMove(document, { clientX: 550, clientY: 5000 });
    fireEvent.mouseUp(document);
    expect(at('level')).toBe(100);
    expect(dbAxis()).toContain('-144dB');
    // a double-click on a bar is not the graph's reset
    fireEvent.doubleClick(thumb('level'));
    expect(dbAxis()).toContain('-144dB');
  });

  it('a press on a scrollbar\'s track brings the thumb there', () => {
    renderWindow({ isPlaying: true });
    step(3);
    fireEvent.click(document.querySelector('[data-spectrum-analyzer] [aria-label="Zoom in"]') as HTMLButtonElement);
    fireEvent.click(document.querySelector('[data-spectrum-analyzer] [aria-label="Zoom in"]') as HTMLButtonElement);
    const before = at('frequency');
    // the far left end of the track
    fireEvent.mouseDown(bar('frequency') as HTMLElement, { button: 0, clientX: 0, clientY: 310 });
    fireEvent.mouseUp(document);
    expect(at('frequency')).toBe(0);
    expect(before).toBeGreaterThan(0);
    // the low end of the axis: nothing above the first hundred hertz
    expect(axis().length).toBeGreaterThan(0);
    expect(axis().every((l) => /^\d\dHz$/.test(l ?? ''))).toBe(true);
  });

  it('knows its own effect, by the registry id or by name', () => {
    expect(isSpectrumAnalyzerEffect({ id: 'spectrum-analyzer', name: 'x' })).toBe(true);
    expect(isSpectrumAnalyzerEffect({ id: 't0-1', name: 'Spectrum analyzer' })).toBe(true);
    expect(isSpectrumAnalyzerEffect({ id: 'reverb', name: 'Reverb' })).toBe(false);
    expect(isSpectrumAnalyzerEffect(null)).toBe(false);
  });
});
