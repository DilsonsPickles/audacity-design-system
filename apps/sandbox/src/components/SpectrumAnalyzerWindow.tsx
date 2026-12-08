import React from 'react';
import { Dialog, DialogFooter, Dropdown, LabeledCheckbox, Button, ToolButton, useTheme } from '@audacity-ui/components';
import {
  createLiveSpectrum, spectrumColumns, columnDb, frequencyTicks, formatHzTick, noteName, formatHz,
  frequencyToAxis, axisToFrequency, zoomDbView, rangeDbView, panDbView, climbToSummit, refinePeak, columnBin, dbViewSpan, scrollDbView, DB_MAX_RANGE, dbAxisTicks, type DbView,
  WINDOW_FUNCTIONS, SPECTRUM_SIZES, type WindowFunctionId,
  underReadout,
} from '../utils/spectrum';
import { useSpectrumZoom } from '../hooks/useSpectrumZoom';
import { SpectrumScrollbar } from './SpectrumScrollbar';
import { PopoutPanel } from './editor/PopoutPanel';
import { DB_RANGES, PLOT_COLOURS } from './PlotSpectrumWindow';
import './PlotSpectrumWindow.css';
import './SpectrumAnalyzerWindow.css';

/**
 * THE SPECTRUM ANALYZER (2026-12-03, "a real-time effect analyzer that
 * does what Plot spectrum does but in real time"): Plot spectrum's graph —
 * the same axes, grid, zoom, Function and Size, the same readout — drawn
 * from what is PLAYING, frame by frame, instead of from a selection.
 *
 * It listens to a SOURCE: the master output, or one track after its fader
 * and effects. It is also an EFFECT (the registry's 'spectrum-analyzer'):
 * in a track's or the master's effect slots, opening it opens this window
 * on that source. It changes nothing you hear.
 *
 * The curve is drawn imperatively (the path's `d`, once a frame) — React
 * renders the frame around it, not the frames of it. The frames come from
 * the MAIN window's clock, never from the analyzer's own window alone.
 */

/** What the analyzer can listen to */
export interface SpectrumAnalyzerSource {
  /** 'master', or a track's id */
  id: string;
  name: string;
  /** a track's colour name from the clip palette; the curve takes it */
  color?: string;
}

/** A live tap on the mix — the audio package's `SpectrumTap` */
export interface SpectrumAnalyzerTap {
  sampleRate: number;
  read(out: Float32Array): void;
  close(): void;
}

export interface SpectrumAnalyzerWindowProps {
  isOpen: boolean;
  onClose: () => void;
  os?: 'macos' | 'windows';
  /** the master output first, then the audio tracks */
  sources: SpectrumAnalyzerSource[];
  sourceId: string;
  onSourceChange: (id: string) => void;
  /** open a live tap on a source; null when the engine cannot */
  openTap: (sourceId: string) => SpectrumAnalyzerTap | null;
  /** the project is playing — a stopped, silent analyzer says how to start */
  isPlaying: boolean;
  /** open as an OS window (the default); false = the in-app window */
  osWindow?: boolean;
}

export const MASTER_SOURCE_ID = 'master';

/** The analyzer as an effect: the registry's id and name (core's
 *  effectRegistry). A slot's effect is told by either — the picker stores
 *  the registry's id, older paths only the name. */
export const SPECTRUM_ANALYZER_EFFECT_ID = 'spectrum-analyzer';
export const SPECTRUM_ANALYZER_EFFECT_NAME = 'Spectrum analyzer';
export function isSpectrumAnalyzerEffect(effect: { id?: string; name?: string } | null | undefined): boolean {
  if (!effect) return false;
  return effect.id === SPECTRUM_ANALYZER_EFFECT_ID || (effect.name ?? '').includes(SPECTRUM_ANALYZER_EFFECT_NAME);
}

/** A live window is the newest samples: the tap holds 32768, so no larger */
export const LIVE_SIZES = SPECTRUM_SIZES.filter((s) => s >= 512 && s <= 32768);
/** 85 ms at 48 kHz: bins of 12 Hz, so the low end is not steps */
const DEFAULT_LIVE_SIZE = 4096;
/** The graph OPENS ALL THE WAY ZOOMED OUT, the whole 144 dB (2026-12-08, "the graph
 *  should start all the way zoomed out" — it opened at 96, Audacity 3's slider default) */
const DEFAULT_RANGE_INDEX = 0;
const DEFAULT_GRAPH_W = 560;
const DEFAULT_GRAPH_H = 320;
const LOG_MIN_HZ = 10;
/** two ticks closer than this are one frame (the three clocks overlap) */
const MIN_FRAME_GAP_MS = 4;
/** the timer's pace when no animation frame comes: about 30 a second */
const TIMER_FRAME_MS = 33;
/** the top of the graph: full scale, held still (a live axis must not jump) */
const DB_TOP = 0;

export function SpectrumAnalyzerWindow({
  isOpen, onClose, os, sources, sourceId, onSourceChange, openTap, isPlaying, osWindow = true,
}: SpectrumAnalyzerWindowProps) {
  const { theme } = useTheme();
  const [popupBlocked, setPopupBlocked] = React.useState(false);
  const [linear, setLinear] = React.useState(false);
  const [grid, setGrid] = React.useState(true);
  const [hold, setHold] = React.useState(false);
  // what the dB axis shows: all 144 dB down from full scale, until it is zoomed
  const [dbView, setDbView] = React.useState<DbView>({ top: null, range: DB_RANGES[DEFAULT_RANGE_INDEX] });
  const [dbAxisEl, setDbAxisEl] = React.useState<HTMLDivElement | null>(null);
  const [windowFn, setWindowFn] = React.useState<WindowFunctionId>('hann');
  const [size, setSize] = React.useState(DEFAULT_LIVE_SIZE);
  const [hover, setHover] = React.useState<{ x: number; y: number } | null>(null);
  const [hasSignal, setHasSignal] = React.useState(false);
  const [graphW, setGraphW] = React.useState(DEFAULT_GRAPH_W);
  const [graphH, setGraphH] = React.useState(DEFAULT_GRAPH_H);
  const [graphEl, setGraphEl] = React.useState<HTMLDivElement | null>(null);
  React.useEffect(() => {
    if (!graphEl) return;
    const measure = () => {
      const w = Math.round(graphEl.clientWidth);
      const h = Math.round(graphEl.clientHeight);
      if (w > 0) setGraphW(w);
      if (h > 0) setGraphH(h);
    };
    measure();
    const RO = graphEl.ownerDocument.defaultView?.ResizeObserver ?? (typeof ResizeObserver !== 'undefined' ? ResizeObserver : null);
    if (!RO) return;
    const ro = new RO(measure);
    ro.observe(graphEl);
    return () => ro.disconnect();
  }, [graphEl]);

  const source = sources.find((s) => s.id === sourceId) ?? sources[0];
  const clipHex: Record<string, string> = {
    blue: theme.audio.clip.blue.header,
    violet: theme.audio.clip.violet.header,
    magenta: theme.audio.clip.magenta.header,
    teal: theme.audio.clip.teal.header,
    cyan: theme.audio.clip.cyan.header,
    green: theme.audio.clip.green.header,
    orange: theme.audio.clip.orange.header,
    red: theme.audio.clip.red.header,
    yellow: theme.audio.clip.yellow.header,
  };
  // a track's curve is the track's colour, as a plot's is; the master's
  // is the graph's own green
  const colour = clipHex[source?.color ?? ''] ?? PLOT_COLOURS[0];

  // ── the tap: open while the window is, on the source it shows ──
  const openTapRef = React.useRef(openTap);
  openTapRef.current = openTap;
  const [tap, setTap] = React.useState<SpectrumAnalyzerTap | null>(null);
  const tapSourceId = source?.id;
  React.useEffect(() => {
    if (!isOpen || tapSourceId === undefined) return;
    const opened = openTapRef.current(tapSourceId);
    setTap(opened);
    return () => {
      opened?.close();
      setTap(null);
    };
  }, [isOpen, tapSourceId]);

  const sampleRate = tap?.sampleRate ?? 48000;
  const live = React.useMemo(() => createLiveSpectrum(sampleRate, size, windowFn), [sampleRate, size, windowFn]);

  // A new source starts from nothing: the last one's curve is not left to fall
  React.useEffect(() => {
    live.reset();
  }, [tap, live]);

  // ── axes: Plot spectrum's, with the top held at full scale ──
  // the stretch of each axis that shows: all of it, until a scroll or a
  // pinch over the graph zooms in (useSpectrumZoom)
  const dbPanFrom = React.useRef(dbView);
  const { fMin, fMax, zoomed, closest, zoomFrequency, span, scrollFrequency } = useSpectrumZoom({
    graphEl,
    dbAxisEl,
    full: { min: linear ? 0 : LOG_MIN_HZ, max: sampleRate / 2 },
    linear,
    widthPx: graphW,
    heightPx: graphH,
    onDbZoom: (anchor, factor) => setDbView((v) => zoomDbView(v, DB_TOP, anchor, factor)),
    onDbReset: () => setDbView({ top: null, range: DB_RANGES[DEFAULT_RANGE_INDEX] }),
    onDbPanStart: () => { dbPanFrom.current = dbView; },
    onDbPan: (by) => setDbView(panDbView(dbPanFrom.current, DB_TOP, by)),
  });
  const hzToX = (hz: number) => frequencyToAxis(hz, { min: fMin, max: fMax }, linear) * graphW;
  const xToHz = React.useCallback(
    (x: number) => axisToFrequency(x / graphW, { min: fMin, max: fMax }, linear),
    [linear, graphW, fMax, fMin],
  );
  // the top is full scale, held still, unless the dB axis was zoomed
  // somewhere lower (Option + scroll, or a scroll over the dB scale)
  const range = dbView.range;
  const dbTop = dbView.top ?? DB_TOP;
  const dbToY = (db: number) => ((dbTop - db) / range) * graphH;
  const dbTicks = dbAxisTicks(dbTop, range, graphH, dbView.top === null);
  // THE MAGNIFIERS ZOOM BOTH AXES (2026-12-03, "the zoom in/out buttons can we
  // make them both axes?"): the levels a step through the ranges, from wherever
  // the wheel left them, and the frequencies by half about the graph's middle;
  // each axis stops at its own limit and the button dims when both have
  const closerRange = DB_RANGES.find((r) => r < range - 1e-6);
  const widerRange = [...DB_RANGES].reverse().find((r) => r > range + 1e-6);
  const zoomIn = () => {
    if (closerRange !== undefined) setDbView((v) => rangeDbView(v, DB_TOP, closerRange));
    zoomFrequency(0.5);
  };
  const zoomOut = () => {
    if (widerRange !== undefined) setDbView((v) => rangeDbView(v, DB_TOP, widerRange));
    zoomFrequency(2);
  };
  // a graph that is not as it opened can be dragged about: it wears the hand
  const pannable = zoomed || dbView.top !== null || range < DB_RANGES[DEFAULT_RANGE_INDEX];
  // the levels wear a scrollbar once they are closer than the graph opens, or moved, with room left to scroll
  const levelsZoomed = range < DB_MAX_RANGE && (dbView.top !== null || range < DB_RANGES[DEFAULT_RANGE_INDEX]);
  const { grid: hzGrid, labels: hzTicks } = frequencyTicks(fMin, fMax, linear, graphW);
  const columns = React.useMemo(
    () => spectrumColumns(live.db.length, live.binHz, graphW, xToHz),
    [live, graphW, xToHz],
  );

  // ── the frame loop ──
  const lineRef = React.useRef<SVGPathElement | null>(null);
  const fillRef = React.useRef<SVGPathElement | null>(null);
  const peakRef = React.useRef<SVGPathElement | null>(null);
  const dotRef = React.useRef<HTMLSpanElement | null>(null);
  const peakLineRef = React.useRef<HTMLSpanElement | null>(null);
  const readoutRef = React.useRef<HTMLDivElement | null>(null);
  // the PEAK reading changes with every frame: written here, as the dot is
  const peakReadingRef = React.useRef<HTMLSpanElement | null>(null);
  const peakHzRef = React.useRef<HTMLSpanElement | null>(null);
  const peakDbRef = React.useRef<HTMLSpanElement | null>(null);
  // heard on the last frame — kept across the loop's restarts (a resize,
  // a new size), forgotten when the window closes
  const signalRef = React.useRef(false);
  React.useEffect(() => {
    if (isOpen) return;
    signalRef.current = false;
    setHasSignal(false);
  }, [isOpen]);
  const hoverRef = React.useRef(hover);
  hoverRef.current = hover;
  const holdRef = React.useRef(hold);
  holdRef.current = hold;
  // Hold peaks starts from now: what was heard before it was ticked is not held
  React.useEffect(() => {
    if (hold) live.peakDb.fill(-150);
  }, [hold, live]);

  React.useEffect(() => {
    if (!isOpen || !graphEl) return;
    // THREE CLOCKS, WHICHEVER TICKS (2026-12-03, "it's not picking up
    // audio": in the desktop app the analyzer's own OS window reports
    // itself hidden and gets NO animation frames, so a loop on its frames
    // alone never drew): the MAIN window's frames, the frames of the
    // window it is shown in when that is another one, and a timer for when
    // neither comes (the main window covered, a hidden pane). All three
    // are read on the main window's clock, and a tick that lands within
    // a few milliseconds of the last draw is dropped.
    const view = graphEl.ownerDocument.defaultView ?? window;
    const samples = new Float32Array(live.size);
    let mainRaf = 0;
    let viewRaf = 0;
    let last = 0;
    const yOf = (db: number) => Math.min(graphH, Math.max(0, ((dbTop - db) / range) * graphH));
    const pathOf = (values: Float32Array) => {
      let d = '';
      for (let x = 0; x <= graphW; x++) {
        d += `${x === 0 ? 'M' : 'L'}${x},${yOf(columnDb(live, values, columns, x)).toFixed(1)}`;
      }
      return d;
    };
    const frame = (now: number) => {
      const since = now - last;
      if (last !== 0 && since >= 0 && since < MIN_FRAME_GAP_MS) return;
      const dt = last === 0 ? 0 : Math.min(0.25, Math.max(0, since) / 1000);
      last = now;
      if (tap) tap.read(samples);
      else samples.fill(0);
      live.push(samples, dt);

      let heard = false;
      for (let i = samples.length - 512; i < samples.length; i++) {
        if (samples[i] > 1e-5 || samples[i] < -1e-5) { heard = true; break; }
      }
      if (heard !== signalRef.current) {
        signalRef.current = heard;
        setHasSignal(heard);
      }

      const d = pathOf(live.db);
      lineRef.current?.setAttribute('d', d);
      fillRef.current?.setAttribute('d', `${d}L${graphW},${graphH}L0,${graphH}Z`);
      if (holdRef.current) peakRef.current?.setAttribute('d', pathOf(live.peakDb));

      // THE DOT: Plot spectrum's — on the summit of the line nearest the pointer
      const at = hoverRef.current;
      const dot = dotRef.current;
      if (dot && at) {
        const { x: px, value: v } = climbToSummit((x) => columnDb(live, live.db, columns, x), at.x, graphW);
        dot.style.left = `${(px / graphW) * 100}%`;
        if (peakLineRef.current) peakLineRef.current.style.left = dot.style.left;
        // THE READOUT STEPS ASIDE (2026-12-08): to the bottom-left while the dot or the pointer is under it
        const readout = readoutRef.current;
        if (readout) {
          const w = readout.offsetWidth || 200;
          const h = readout.offsetHeight || 40;
          const dodged = underReadout(px, Math.max(0, Math.min(graphH, yOf(v))), w, h) || underReadout(at.x, at.y, w, h);
          readout.toggleAttribute('data-dodged', dodged);
        }
        dot.style.top = `${(yOf(v) / graphH) * 100}%`;
        // THE PEAK READING: the summit's bin, refined between bins, at the dot's level
        // the summit of a flat step is its middle, which may fall between columns
        const col = Math.max(0, Math.min(graphW, Math.round(px)));
        const k = columnBin(live.db, columns, col);
        const hz = k >= 0 ? refinePeak(live, k).hz : columns.at[col];
        const reading = peakReadingRef.current;
        if (reading) {
          reading.dataset.hz = String(hz);
          reading.dataset.db = String(v);
        }
        if (peakHzRef.current) peakHzRef.current.textContent = `${formatHz(hz)} (${noteName(hz)})`;
        if (peakDbRef.current) peakDbRef.current.textContent = `${v.toFixed(1)} dB`;
      }
    };
    const onMainFrame = (now: number) => {
      mainRaf = window.requestAnimationFrame(onMainFrame);
      frame(now);
    };
    mainRaf = window.requestAnimationFrame(onMainFrame);
    // another window's frame times are on its own clock: read the main one
    const onViewFrame = () => {
      viewRaf = view.requestAnimationFrame(onViewFrame);
      frame(performance.now());
    };
    if (view !== window) viewRaf = view.requestAnimationFrame(onViewFrame);
    const timer = window.setInterval(() => {
      const now = performance.now();
      if (now - last >= TIMER_FRAME_MS || now < last) frame(now);
    }, TIMER_FRAME_MS);
    return () => {
      window.cancelAnimationFrame(mainRaf);
      if (view !== window) view.cancelAnimationFrame(viewRaf);
      window.clearInterval(timer);
    };
  }, [isOpen, graphEl, tap, live, columns, graphW, graphH, range, dbTop]);

  const cursorReading = hover
    ? { hz: xToHz(hover.x), db: dbTop - (hover.y / graphH) * range }
    : null;

  const style = {
    '--ps-text': theme.foreground.text.primary,
    '--ps-text-2': theme.foreground.text.secondary,
    '--ps-border': theme.border.default,
    '--ps-well': theme.background.surface.inset,
  } as React.CSSProperties;

  const footer = (
    <DialogFooter rightContent={<Button variant="primary" size="default" onClick={onClose}>Done</Button>} />
  );

  // THE SOURCE BAR: Plot spectrum's selection bar — the input, the
  // window's first line, outside the scroll
  const sourceBar = (
    <div className="plot-spectrum__selection" data-analyzer-source style={style}>
      <span className="plot-spectrum__selection-label">Source</span>
      <Dropdown
        value={source?.id ?? MASTER_SOURCE_ID}
        options={sources.map((s) => ({ value: s.id, label: s.name }))}
        onChange={onSourceChange}
        width="220px"
      />
      <span className="plot-spectrum__spacer" />
      <span className="spectrum-analyzer__state" role="status" data-analyzer-state>
        {hasSignal ? 'Live' : isPlaying ? 'Silent' : 'Stopped'}
      </span>
    </div>
  );

  const body = (
    <div className="plot-spectrum spectrum-analyzer" data-spectrum-analyzer style={style}>
      <div className="plot-spectrum__bar">
        <LabeledCheckbox label="Linear frequency scale" checked={linear} onChange={setLinear} />
        <LabeledCheckbox label="Grid lines" checked={grid} onChange={setGrid} />
        <LabeledCheckbox label="Hold peaks" checked={hold} onChange={setHold} />
        <span className="plot-spectrum__spacer" />
        <ToolButton icon="zoom-in" ariaLabel="Zoom in" onClick={zoomIn} disabled={closerRange === undefined && closest} />
        <ToolButton icon="zoom-out" ariaLabel="Zoom out" onClick={zoomOut} disabled={widerRange === undefined && !zoomed} />
      </div>

      <div className="plot-spectrum__graph-wrap">
        <div className="plot-spectrum__db-axis" ref={setDbAxisEl} aria-hidden>
          {dbTicks.map((d) => (
            <span key={d} style={{ top: dbToY(d) }}>{d}<small>dB</small></span>
          ))}
        </div>
        <div
          className="plot-spectrum__graph"
          ref={setGraphEl}
          data-analyzer-graph
          data-pannable={pannable ? '' : undefined}
          onMouseMove={(e) => {
            const r = e.currentTarget.getBoundingClientRect();
            setHover({
              x: Math.max(0, Math.min(graphW, ((e.clientX - r.left) / r.width) * graphW)),
              y: Math.max(0, Math.min(graphH, ((e.clientY - r.top) / r.height) * graphH)),
            });
          }}
          onMouseLeave={() => setHover(null)}
        >
          <svg viewBox={`0 0 ${graphW} ${graphH}`} preserveAspectRatio="none" role="img" aria-label={`Live spectrum of ${source?.name ?? 'the master output'}`}>
            {grid && dbTicks.map((d) => <line key={`h${d}`} className="plot-spectrum__grid" x1={0} x2={graphW} y1={dbToY(d)} y2={dbToY(d)} />)}
            {grid && hzGrid.map((h) => <line key={`v${h}`} className="plot-spectrum__grid" x1={hzToX(h)} x2={hzToX(h)} y1={0} y2={graphH} />)}
            <path ref={fillRef} fill={colour} className="plot-spectrum__fill" data-analyzer-fill />
            {hold && <path ref={peakRef} stroke={colour} className="plot-spectrum__curve spectrum-analyzer__peak" data-analyzer-peak />}
            <path ref={lineRef} stroke={colour} className="plot-spectrum__curve" data-analyzer-curve />
            {/* no crosshair (2026-12-08): the pointer marks the cursor, as in Plot spectrum */}
          </svg>
          {/* zoomed in, a scrollbar for each axis that is lies over the graph's edge */}
          {zoomed && (
            <SpectrumScrollbar axis="frequency" label="Frequency" start={span.start} share={span.share} onScroll={scrollFrequency} lengthPx={graphW - 18} />
          )}
          {levelsZoomed && (
            <SpectrumScrollbar
              axis="level"
              label="Level"
              {...dbViewSpan(dbView, DB_TOP)}
              onScroll={(to) => setDbView((v) => scrollDbView(v, DB_TOP, to))}
              lengthPx={graphH - 18}
            />
          )}
          {!hasSignal && !isPlaying && (
            <p className="plot-spectrum__empty">Press Play to see the spectrum</p>
          )}
          <ul className="plot-spectrum__legend" aria-label="Curves">
            <li><i style={{ background: colour }} />{source?.name}</li>
            {hold && <li><i className="spectrum-analyzer__peak-key" style={{ color: colour }} />Peak</li>}
          </ul>
          {cursorReading && (
            <>
              {/* the peak line through the dot, Plot spectrum's (2026-12-08, AC12) */}
              <span ref={peakLineRef} className="plot-spectrum__peak-line" data-analyzer-peak-line />
              <span ref={dotRef} className="plot-spectrum__line-dot" data-analyzer-dot style={{ background: colour }} />
              {/* TWO READINGS, Plot spectrum's (2026-12-08): the Cursor, and the
                  Peak the dot is on — written by the frame loop */}
              <div ref={readoutRef} className="plot-spectrum__readout plot-spectrum__readout--pinned" data-analyzer-readout>
                <span className="plot-spectrum__reading" data-analyzer-cursor-reading data-hz={cursorReading.hz} data-db={cursorReading.db}>
                  <b>Cursor</b>
                  <span>{formatHz(cursorReading.hz)} ({noteName(cursorReading.hz)})</span>
                  <span>{cursorReading.db.toFixed(1)} dB</span>
                </span>
                <span ref={peakReadingRef} className="plot-spectrum__reading" data-analyzer-peak-reading>
                  <b>Peak</b>
                  <span ref={peakHzRef} />
                  <span ref={peakDbRef} />
                </span>
              </div>
            </>
          )}
        </div>
        <div className="plot-spectrum__hz-axis" aria-hidden>
          {hzTicks.map((h) => (
            <span key={h} style={{ left: `${(hzToX(h) / graphW) * 100}%` }}>{formatHzTick(h)}<small>Hz</small></span>
          ))}
        </div>
      </div>

      <div className="plot-spectrum__settings spectrum-analyzer__settings">
        <label>
          <span>Function</span>
          <Dropdown value={windowFn} options={WINDOW_FUNCTIONS.map((w) => ({ value: w.id, label: w.label }))} onChange={(v) => setWindowFn(v as WindowFunctionId)} />
        </label>
        <label>
          <span>Size</span>
          <Dropdown value={String(size)} options={LIVE_SIZES.map((s) => ({ value: String(s), label: String(s) }))} onChange={(v) => setSize(Number(v))} />
        </label>
      </div>
    </div>
  );

  if (!isOpen) return null;

  if (osWindow && !popupBlocked) {
    return (
      <PopoutPanel title="Spectrum analyzer" width={672} height={640} frame="dialog" os={os} onClose={onClose} onBlocked={() => setPopupBlocked(true)}>
        {sourceBar}
        <div className="dialog__body plot-spectrum-body">{body}</div>
        {footer}
      </PopoutPanel>
    );
  }

  return (
    <Dialog
      isOpen={isOpen}
      title="Spectrum analyzer"
      onClose={onClose}
      os={os}
      nonModal
      loopTab
      closeOnClickOutside={false}
      className="plot-spectrum-window"
      width={640}
      minHeight={0}
      headerContent={sourceBar}
      footer={footer}
    >
      {body}
    </Dialog>
  );
}
