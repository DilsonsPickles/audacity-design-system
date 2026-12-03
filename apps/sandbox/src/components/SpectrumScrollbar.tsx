import React from 'react';

export interface SpectrumScrollbarProps {
  /** which axis it moves: the frequencies along the graph's foot, the levels down its right edge */
  axis: 'frequency' | 'level';
  /** where what shows starts along the whole axis, 0–1 */
  start: number;
  /** how much of the whole axis shows, 0–1 */
  share: number;
  /** move what shows to start here (the host holds it inside the axis) */
  onScroll: (start: number) => void;
  label: string;
  /** the track's length, for when its box cannot be measured */
  lengthPx: number;
}

/** No thumb shorter than this: the app's scrollbars' least */
const MIN_THUMB_PX = 30;

/**
 * THE SCROLLBARS OF A ZOOMED SPECTRUM GRAPH (2026-12-03, "the moment we zoom
 * in, we need to show scrollbars overlayed on the graph"): one along the
 * graph's foot for the frequencies, one down its right edge for the levels,
 * each shown only while its axis is zoomed — they say how much of the axis
 * is on screen and where, which a zoomed graph otherwise does not.
 *
 * The graph is not a scroll container (its view is state, in Hz and dB), so
 * this is driven by values, not by a scrolling element as the design
 * system's CustomScrollbar is; it wears that one's shape — an 8px pill, 30px
 * at least — in a light tone, the graph being dark in both themes.
 *
 * A drag of the thumb is measured from the PRESS (past an end and back
 * returns to where it began); a press on the track brings the thumb's
 * middle there and goes on as a drag. The graph's own drag and double-click
 * leave presses on a bar alone (useSpectrumZoom, `data-spectrum-scrollbar`).
 */
export function SpectrumScrollbar({ axis, start, share, onScroll, label, lengthPx }: SpectrumScrollbarProps) {
  const horizontal = axis === 'frequency';
  const trackRef = React.useRef<HTMLDivElement>(null);
  const [dragging, setDragging] = React.useState(false);
  const endRef = React.useRef<(() => void) | null>(null);
  React.useEffect(() => () => endRef.current?.(), []);

  const room = Math.max(0, 1 - share);
  const fraction = room > 0 ? Math.min(1, Math.max(0, start / room)) : 0;

  const measure = () => {
    const rect = trackRef.current?.getBoundingClientRect();
    const length = (horizontal ? rect?.width : rect?.height) || lengthPx || 1;
    const thumb = Math.min(length, Math.max(MIN_THUMB_PX, share * length));
    return { origin: (horizontal ? rect?.left : rect?.top) ?? 0, travel: Math.max(1, length - thumb), thumb };
  };

  const drag = (e: React.MouseEvent, from: number) => {
    const doc = e.currentTarget.ownerDocument;
    const win = doc.defaultView;
    const { travel } = measure();
    const press = horizontal ? e.clientX : e.clientY;
    endRef.current?.();
    setDragging(true);
    const onMove = (ev: MouseEvent) => {
      const moved = (horizontal ? ev.clientX : ev.clientY) - press;
      onScroll(from + (moved / travel) * room);
    };
    const end = () => {
      doc.removeEventListener('mousemove', onMove);
      doc.removeEventListener('mouseup', end);
      win?.removeEventListener('blur', end);
      endRef.current = null;
      setDragging(false);
    };
    endRef.current = end;
    doc.addEventListener('mousemove', onMove);
    doc.addEventListener('mouseup', end);
    win?.addEventListener('blur', end);
  };

  const onThumbDown = (e: React.MouseEvent) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    drag(e, start);
  };

  const onTrackDown = (e: React.MouseEvent) => {
    if (e.button !== 0 || e.target !== e.currentTarget) return;
    e.preventDefault();
    const { origin, travel, thumb } = measure();
    const at = (horizontal ? e.clientX : e.clientY) - origin - thumb / 2;
    const to = Math.min(1, Math.max(0, at / travel)) * room;
    onScroll(to);
    drag(e, to);
  };

  const length = `max(${MIN_THUMB_PX}px, ${(share * 100).toFixed(4)}%)`;
  const offset = `calc((100% - ${length}) * ${fraction.toFixed(6)})`;
  return (
    <div
      ref={trackRef}
      className={`spectrum-scrollbar spectrum-scrollbar--${axis}`}
      data-spectrum-scrollbar={axis}
      role="scrollbar"
      aria-label={label}
      aria-orientation={horizontal ? 'horizontal' : 'vertical'}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(fraction * 100)}
      onMouseDown={onTrackDown}
    >
      <div
        className="spectrum-scrollbar__thumb"
        data-dragging={dragging ? '' : undefined}
        style={horizontal ? { width: length, left: offset } : { height: length, top: offset }}
        onMouseDown={onThumbDown}
      />
    </div>
  );
}
