import React from 'react';
import { zoomFrequencyView, panFrequencyView, type FrequencyView } from '../utils/spectrum';

export interface SpectrumZoomOptions {
  /** the graph: where the wheel is taken */
  graphEl: HTMLElement | null;
  /** the dB scale beside it: a scroll there zooms the levels */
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
}

/**
 * SCROLL OR PINCH OVER A SPECTRUM GRAPH ZOOMS IT (2026-12-03, "add
 * pinch/scroll to zoom on the plot spectrum graph", then "what about
 * vertical zoom?") — shared by the Spectrum analyzer and Plot spectrum.
 *
 * - a scroll up / a pinch out zooms the FREQUENCY axis in on the frequency
 *   under the pointer, the other way back out, as far as the whole axis
 *   (the canvas's direction and pace: 0.998 per pixel of wheel);
 * - with OPTION held the same gesture zooms the dB axis instead, on the
 *   level under the pointer — the canvas's rule, where Option turns the
 *   zoom chord into the track's height; and a scroll over the dB SCALE
 *   beside the graph does the same with no key (the ruler is the axis);
 * - a SIDEWAYS scroll moves along a zoomed frequency axis (the content
 *   follows the fingers; Shift turns a mouse wheel sideways);
 * - a double-click puts both axes back.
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
  graphEl, dbAxisEl, full, linear, widthPx, heightPx, onDbZoom, onDbReset,
}: SpectrumZoomOptions): { fMin: number; fMax: number; zoomed: boolean } {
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

  const live = React.useRef({ view, fullMin, fullMax, linear, widthPx, heightPx, onDbZoom, onDbReset });
  live.current = { view, fullMin, fullMax, linear, widthPx, heightPx, onDbZoom, onDbReset };

  React.useEffect(() => {
    if (!graphEl) return;
    const change = (edit: (view: FrequencyView, full: FrequencyView, linear: boolean) => FrequencyView) => {
      const now = live.current;
      const whole: FrequencyView = { min: now.fullMin, max: now.fullMax };
      const next = edit(now.view ?? whole, whole, now.linear);
      const kept = next === whole ? null : next;
      // a burst of wheel events before the next render chains from here
      live.current = { ...now, view: kept };
      setStored(kept);
    };
    // a pinch's deltas are a tenth of a scroll's: its own, quicker pace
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
      live.current.onDbZoom(anchor, factorOf(delta, e.ctrlKey || e.metaKey));
    };
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const rect = graphEl.getBoundingClientRect();
      const width = rect.width || live.current.widthPx || 1;
      const { dx, dy } = deltasOf(e, width);
      const pinch = e.ctrlKey || e.metaKey;
      if (e.altKey) {
        zoomDb(e, dy || dx);
        return;
      }
      if (!pinch && Math.abs(dx) > Math.abs(dy)) {
        change((v, whole, lin) => panFrequencyView(v, whole, lin, dx / width));
        return;
      }
      const delta = dy || dx;
      if (delta === 0) return;
      const anchor = Math.min(1, Math.max(0, (e.clientX - rect.left) / width));
      const factor = factorOf(delta, pinch);
      change((v, whole, lin) => zoomFrequencyView(v, whole, lin, anchor, factor));
    };
    const onScaleWheel = (e: WheelEvent) => {
      e.preventDefault();
      const { dx, dy } = deltasOf(e, live.current.widthPx || 1);
      zoomDb(e, dy || dx);
    };
    const onDoubleClick = () => {
      live.current = { ...live.current, view: null };
      setStored(null);
      live.current.onDbReset();
    };
    graphEl.addEventListener('wheel', onWheel, { passive: false });
    graphEl.addEventListener('dblclick', onDoubleClick);
    dbAxisEl?.addEventListener('wheel', onScaleWheel, { passive: false });
    return () => {
      graphEl.removeEventListener('wheel', onWheel);
      graphEl.removeEventListener('dblclick', onDoubleClick);
      dbAxisEl?.removeEventListener('wheel', onScaleWheel);
    };
  }, [graphEl, dbAxisEl]);

  return { fMin: view?.min ?? fullMin, fMax: view?.max ?? fullMax, zoomed: view !== null };
}
