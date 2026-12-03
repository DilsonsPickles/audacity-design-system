import React from 'react';
import { zoomFrequencyView, panFrequencyView, type FrequencyView } from '../utils/spectrum';

/**
 * SCROLL OR PINCH OVER A SPECTRUM GRAPH ZOOMS ITS FREQUENCY AXIS
 * (2026-12-03, "add pinch/scroll to zoom on the plot spectrum graph") —
 * shared by the Spectrum analyzer and Plot spectrum.
 *
 * - a scroll up / a pinch out zooms IN on the frequency under the pointer,
 *   the other way back out, as far as the whole axis (the canvas's
 *   direction and pace: 0.998 per pixel of wheel);
 * - a SIDEWAYS scroll moves along a zoomed axis (the content follows the
 *   fingers; Shift turns a mouse wheel sideways);
 * - a double-click shows the whole axis again.
 *
 * The wheel never reaches the page: a pinch would zoom the whole window
 * and a scroll would move the dialog under the pointer. The listener is
 * native and non-passive (React's onWheel cannot preventDefault), on the
 * element itself, so it works in whichever window the graph is drawn in.
 *
 * The view is kept in Hz, so it survives a change of scale; it is held
 * inside `full` whenever that changes (another sample rate, a log axis
 * that cannot start at 0).
 */
export function useFrequencyZoom(
  graphEl: HTMLElement | null,
  full: FrequencyView,
  linear: boolean,
  widthPx: number,
): { fMin: number; fMax: number; zoomed: boolean } {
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

  const live = React.useRef({ view, fullMin, fullMax, linear, widthPx });
  live.current = { view, fullMin, fullMax, linear, widthPx };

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
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const rect = graphEl.getBoundingClientRect();
      const width = rect.width || live.current.widthPx || 1;
      const anchor = Math.min(1, Math.max(0, (e.clientX - rect.left) / width));
      const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? width : 1;
      const dx = e.deltaX * unit;
      const dy = e.deltaY * unit;
      const pinch = e.ctrlKey || e.metaKey;
      if (!pinch && Math.abs(dx) > Math.abs(dy)) {
        change((v, whole, lin) => panFrequencyView(v, whole, lin, dx / width));
        return;
      }
      const delta = dy || dx;
      if (delta === 0) return;
      // a pinch's deltas are a tenth of a scroll's: its own, quicker pace
      const factor = pinch
        ? 0.99 ** -Math.max(-50, Math.min(50, delta))
        : 0.998 ** -delta;
      change((v, whole, lin) => zoomFrequencyView(v, whole, lin, anchor, factor));
    };
    const onDoubleClick = () => {
      live.current = { ...live.current, view: null };
      setStored(null);
    };
    graphEl.addEventListener('wheel', onWheel, { passive: false });
    graphEl.addEventListener('dblclick', onDoubleClick);
    return () => {
      graphEl.removeEventListener('wheel', onWheel);
      graphEl.removeEventListener('dblclick', onDoubleClick);
    };
  }, [graphEl]);

  return { fMin: view?.min ?? fullMin, fMax: view?.max ?? fullMax, zoomed: view !== null };
}
