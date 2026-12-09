import React from 'react';
import { zoomFrequencyView, panFrequencyView, frequencyViewSpan, frequencyViewAt, MAX_FREQUENCY_ZOOM, type FrequencyView } from '../utils/spectrum';

export interface SpectrumZoomOptions {
  /** the graph: where the wheel is taken */
  graphEl: HTMLElement | null;
  /** the dB scale beside it: a scroll there moves the levels, ⌘ + scroll zooms them */
  dbAxisEl: HTMLElement | null;
  /** the whole frequency axis, in Hz */
  full: FrequencyView;
  linear: boolean;
  /** the graph's size, for when its box cannot be measured */
  widthPx: number;
  heightPx: number;
  /** zoom the dB axis about `anchor` (0 the top edge, 1 the bottom) by `factor` (under 1 = in) */
  onDbZoom: (anchor: number, factor: number) => void;
  /** a double-click: both axes back to how the graph opened (the frequency axis is this hook's own) */
  onDbReset: () => void;
  /** a drag begins (or a scroll step): the host notes its dB view, which `onDbPan` moves from */
  onDbPanStart: () => void;
  /** the drag's whole travel so far (or the scroll step's), as a share of the graph's height (positive = the content moved down) */
  onDbPan: (by: number) => void;
}

export interface SpectrumZoom {
  fMin: number;
  fMax: number;
  /** the frequency axis shows less than all of itself */
  zoomed: boolean;
  /** the frequency axis is as close as it goes */
  closest: boolean;
  /** zoom the frequency axis about the graph's middle (the magnifier buttons): under 1 = in */
  zoomFrequency: (factor: number) => void;
  /** what shows of the frequency axis: where it starts and how much of it, both 0–1 (the scrollbar) */
  span: { start: number; share: number };
  /** move what shows to start at `start` (0–1) of the axis, the same amount showing (the scrollbar) */
  scrollFrequency: (start: number) => void;
  /** both axes back to how the graph opens (the double-click's reset, for a menu) */
  resetZoom: () => void;
}

/** A press on one of the graph's scrollbars is the bar's, not the graph's */
const onScrollbar = (target: EventTarget | null) => target instanceof Element && target.closest('[data-spectrum-scrollbar]') !== null;

/** A press that travels less than this is a click, not a drag */
const DRAG_THRESHOLD_PX = 3;

/**
 * A PINCH OR ⌘ + SCROLL OVER A SPECTRUM GRAPH ZOOMS IT; A PLAIN SCROLL MOVES
 * IT (2026-12-03, "add pinch/scroll to zoom on the plot spectrum graph",
 * "what about vertical zoom?"; 2026-12-08, "zoom should happen on pinch and
 * modifier, not on two finger pan" — until then a plain scroll zoomed) —
 * shared by the Spectrum analyzer and Plot spectrum.
 *
 * - a pinch out, or ⌘ / Ctrl + scroll up, zooms the FREQUENCY axis in on
 *   the frequency under the pointer, the other way back out, as far as the
 *   whole axis — the canvas's zoom chord (⌘ + scroll at the canvas's pace,
 *   0.998 per pixel; a pinch, which Chromium sends as a Ctrl + wheel, at
 *   its own quicker one);
 * - with OPTION held the same gesture zooms the dB axis instead, on the
 *   level under the pointer — the canvas's rule, where Option turns the
 *   zoom chord into the track's height; over the dB SCALE beside the graph
 *   the zoom gesture zooms the levels with no Option (the ruler is the axis);
 * - a PLAIN two-finger scroll MOVES what shows, the content following the
 *   fingers: up and down the levels, sideways along a zoomed frequency
 *   axis, both at once on a diagonal; SHIFT locks it sideways, the larger
 *   axis moving the frequencies, as Shift + scroll does on the canvas;
 *   Option makes no difference to it; over the dB scale it moves the levels;
 * - a DRAG moves the graph with the pointer, both axes at once (2026-12-03,
 *   "it makes sense for me to be able to pan" → a plain drag, no modifier;
 *   the middle button too, the canvas's grab-to-pan). It is measured from
 *   the PRESS, so going past an end and back returns to where it began;
 * - a double-click puts both axes back;
 * - `span` / `scrollFrequency` serve the frequency SCROLLBAR the hosts lay
 *   over a zoomed graph (SpectrumScrollbar); a press or double-click on a
 *   bar is the bar's, never the graph's drag or reset.
 *
 * The wheel never reaches the page: a pinch would zoom the whole window
 * and a scroll would move the dialog under the pointer. The listeners are
 * native and non-passive (React's onWheel cannot preventDefault), on the
 * elements themselves, so they work in whichever window the graph is in.
 *
 * The frequency view is kept in Hz, so it survives a change of scale; it
 * is held inside `full` whenever that changes (another sample rate, a log
 * axis that cannot start at 0). The dB view is the host's (its top differs
 * between the two graphs): this hook only reports the gesture.
 */
export function useSpectrumZoom({
  graphEl, dbAxisEl, full, linear, widthPx, heightPx, onDbZoom, onDbReset, onDbPanStart, onDbPan,
}: SpectrumZoomOptions): SpectrumZoom {
  const [stored, setStored] = React.useState<FrequencyView | null>(null);
  const fullMin = full.min;
  const fullMax = full.max;
  const view = React.useMemo<FrequencyView | null>(() => {
    if (!stored) return null;
    const min = Math.max(fullMin, stored.min);
    const max = Math.min(fullMax, stored.max);
    if (!(max > min) || (min <= fullMin && max >= fullMax)) return null;
    return { min, max };
  }, [stored, fullMin, fullMax]);

  const live = React.useRef({ view, fullMin, fullMax, linear, widthPx, heightPx, onDbZoom, onDbReset, onDbPanStart, onDbPan });
  live.current = { view, fullMin, fullMax, linear, widthPx, heightPx, onDbZoom, onDbReset, onDbPanStart, onDbPan };

  const change = React.useCallback((edit: (view: FrequencyView, full: FrequencyView, linear: boolean) => FrequencyView) => {
    const now = live.current;
    const whole: FrequencyView = { min: now.fullMin, max: now.fullMax };
    const next = edit(now.view ?? whole, whole, now.linear);
    const kept = next === whole ? null : next;
    // a burst of events before the next render chains from here
    live.current = { ...now, view: kept };
    setStored(kept);
  }, []);

  React.useEffect(() => {
    if (!graphEl) return;
    // a pinch's deltas (Ctrl + wheel) are a tenth of a scroll's: its own, quicker pace
    const factorOf = (delta: number, pinch: boolean) => (pinch
      ? 0.99 ** -Math.max(-50, Math.min(50, delta))
      : 0.998 ** -delta);
    const deltasOf = (e: WheelEvent, width: number) => {
      const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? width : 1;
      return { dx: e.deltaX * unit, dy: e.deltaY * unit };
    };
    const zoomDb = (e: WheelEvent, delta: number) => {
      if (delta === 0) return;
      const rect = graphEl.getBoundingClientRect();
      const height = rect.height || live.current.heightPx || 1;
      const anchor = Math.min(1, Math.max(0, (e.clientY - rect.top) / height));
      live.current.onDbZoom(anchor, factorOf(delta, e.ctrlKey));
    };
    // the content follows the fingers: a positive deltaY (fingers up, natural scrolling) carries the levels up
    const panDb = (dy: number) => {
      if (dy === 0) return;
      const height = graphEl.getBoundingClientRect().height || live.current.heightPx || 1;
      live.current.onDbPanStart();
      live.current.onDbPan(-dy / height);
    };
    const isZoom = (e: WheelEvent) => e.ctrlKey || e.metaKey;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const rect = graphEl.getBoundingClientRect();
      const width = rect.width || live.current.widthPx || 1;
      const { dx, dy } = deltasOf(e, width);
      if (!isZoom(e)) {
        // SHIFT LOCKS IT SIDEWAYS, the canvas's rule (useCanvasScrollSync): the larger axis moves the frequencies
        if (e.shiftKey) {
          const along = Math.abs(dy) >= Math.abs(dx) ? dy : dx;
          if (along !== 0) change((v, whole, lin) => panFrequencyView(v, whole, lin, along / width));
          return;
        }
        if (dx !== 0) change((v, whole, lin) => panFrequencyView(v, whole, lin, dx / width));
        panDb(dy);
        return;
      }
      if (e.altKey) {
        zoomDb(e, dy || dx);
        return;
      }
      const delta = dy || dx;
      if (delta === 0) return;
      const anchor = Math.min(1, Math.max(0, (e.clientX - rect.left) / width));
      const factor = factorOf(delta, e.ctrlKey);
      change((v, whole, lin) => zoomFrequencyView(v, whole, lin, anchor, factor));
    };
    const onScaleWheel = (e: WheelEvent) => {
      e.preventDefault();
      const { dx, dy } = deltasOf(e, live.current.widthPx || 1);
      if (isZoom(e)) zoomDb(e, dy || dx);
      else panDb(dy);
    };
    const onDoubleClick = (e: MouseEvent) => {
      if (onScrollbar(e.target)) return;
      live.current = { ...live.current, view: null };
      setStored(null);
      live.current.onDbReset();
    };
    // a drag: self-cleaning listeners on the graph's own document (it may be a popout's)
    let endDrag: (() => void) | null = null;
    const onMouseDown = (e: MouseEvent) => {
      if (e.button !== 0 && e.button !== 1) return;
      if (onScrollbar(e.target)) return;
      // no text selection under the drag, no autoscroll from the middle button
      e.preventDefault();
      endDrag?.();
      const doc = graphEl.ownerDocument;
      const win = doc.defaultView;
      const rect = graphEl.getBoundingClientRect();
      const width = rect.width || live.current.widthPx || 1;
      const height = rect.height || live.current.heightPx || 1;
      const from = live.current.view;
      const x0 = e.clientX;
      const y0 = e.clientY;
      let moving = false;
      live.current.onDbPanStart();
      doc.body.setAttribute('data-spectrum-panning', '');
      const onMove = (ev: MouseEvent) => {
        const dx = ev.clientX - x0;
        const dy = ev.clientY - y0;
        if (!moving && Math.hypot(dx, dy) < DRAG_THRESHOLD_PX) return;
        moving = true;
        // the content follows the pointer: to the right shows lower frequencies, down shows higher levels
        change((_now, whole, lin) => panFrequencyView(from ?? whole, whole, lin, -dx / width));
        live.current.onDbPan(dy / height);
      };
      const end = () => {
        doc.removeEventListener('mousemove', onMove);
        doc.removeEventListener('mouseup', end);
        win?.removeEventListener('blur', end);
        doc.body.removeAttribute('data-spectrum-panning');
        endDrag = null;
      };
      endDrag = end;
      doc.addEventListener('mousemove', onMove);
      doc.addEventListener('mouseup', end);
      win?.addEventListener('blur', end);
    };
    graphEl.addEventListener('wheel', onWheel, { passive: false });
    graphEl.addEventListener('dblclick', onDoubleClick);
    graphEl.addEventListener('mousedown', onMouseDown);
    dbAxisEl?.addEventListener('wheel', onScaleWheel, { passive: false });
    return () => {
      endDrag?.();
      graphEl.removeEventListener('wheel', onWheel);
      graphEl.removeEventListener('dblclick', onDoubleClick);
      graphEl.removeEventListener('mousedown', onMouseDown);
      dbAxisEl?.removeEventListener('wheel', onScaleWheel);
    };
  }, [graphEl, dbAxisEl, change]);

  const zoomFrequency = React.useCallback((factor: number) => {
    change((v, whole, lin) => zoomFrequencyView(v, whole, lin, 0.5, factor));
  }, [change]);

  const scrollFrequency = React.useCallback((start: number) => {
    change((v, whole, lin) => frequencyViewAt(start, frequencyViewSpan(v, whole, lin).share, whole, lin));
  }, [change]);

  const span = React.useMemo(
    () => (view ? frequencyViewSpan(view, { min: fullMin, max: fullMax }, linear) : { start: 0, share: 1 }),
    [view, fullMin, fullMax, linear],
  );
  const closest = view !== null && span.share <= (1 / MAX_FREQUENCY_ZOOM) * (1 + 1e-6);

  /** both axes back to how the graph opens — the double-click's, for a menu */
  const resetZoom = React.useCallback(() => {
    live.current = { ...live.current, view: null };
    setStored(null);
    live.current.onDbReset();
  }, []);

  return {
    fMin: view?.min ?? fullMin, fMax: view?.max ?? fullMax, zoomed: view !== null, closest, zoomFrequency, span, scrollFrequency, resetZoom,
  };
}
