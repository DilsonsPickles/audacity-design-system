import React from 'react';
import { useTheme } from '../ThemeProvider';
import { dbToYNonLinear, PAN_ENVELOPE_SCALE } from '../utils/envelope';
import './VerticalRuler.css';

export interface EnvelopeDbRulerProps {
  /** Height of the lane the envelope is drawn in, in pixels */
  height: number;
  /** Width of the ruler in pixels. Default 32 */
  width?: number;
  position?: 'left' | 'right';
  className?: string;
  /** The lane's scale (automation lanes, 2026-12-15): 'db' (default) the
   *  envelope's dB curve; 'pan' L at the top, C in the middle, R at the bottom */
  kind?: 'db' | 'pan';
}

/** Labels in the order they claim room: 0 dB first, then the ends */
const LABEL_PRIORITY = [0, 12, -Infinity, -12, 6, -6, -24, -36];
/** Unlabelled ticks between the labels, where there is room */
const TICK_LEVELS = [12, 9, 6, 3, 0, -3, -6, -9, -12, -18, -24, -36, -48];
const MIN_LABEL_SPACING = 14;
/** A label is 12px tall: the end ones are held inside the row by half that */
const LABEL_HALF = 6;
const MIN_TICK_SPACING = 4;

/** Pan's: centre first, then the two ends; a tick at each half */
const PAN_LABEL_PRIORITY = [0, -100, 100];
const PAN_TICK_LEVELS = [-50, 50];
const panLabelOf = (v: number) => (v < 0 ? 'L' : v > 0 ? 'R' : 'C');

const labelOf = (db: number) => (db === -Infinity ? '-∞' : db > 0 ? `+${db}` : `${db}`);

/**
 * THE VOLUME ENVELOPE'S dB SCALE (2026-12-15, for the master row's lane —
 * "make it look like a normal track"): the vertical ruler's look, its ticks
 * placed by `dbToYNonLinear`, the curve the envelope itself is drawn on, so
 * a point sits level with its label. +12 at the top, −∞ at the bottom, 0 dB
 * always labelled; labels claim room in `LABEL_PRIORITY` and are kept
 * `MIN_LABEL_SPACING` apart.
 */
export const EnvelopeDbRuler: React.FC<EnvelopeDbRulerProps> = ({
  height,
  width = 32,
  position = 'right',
  className = '',
  kind = 'db',
}) => {
  const { theme } = useTheme();
  const pan = kind === 'pan';
  const yOf = (v: number) => (pan ? PAN_ENVELOPE_SCALE.toY(v, height) : dbToYNonLinear(v, 0, height));

  const bottom = pan ? yOf(100) : yOf(-Infinity);
  // Where a label is DRAWN: the top and bottom ones are kept inside the row
  const drawnAt = (db: number) => Math.min(Math.max(yOf(db), LABEL_HALF), bottom - LABEL_HALF);
  const labelled: number[] = [];
  for (const db of pan ? PAN_LABEL_PRIORITY : LABEL_PRIORITY) {
    const y = drawnAt(db);
    if (labelled.every((d) => Math.abs(drawnAt(d) - y) >= MIN_LABEL_SPACING)) labelled.push(db);
  }
  const minors = (pan ? PAN_TICK_LEVELS : TICK_LEVELS).filter((db) => !labelled.includes(db)).filter((db) => {
    const y = yOf(db);
    return [...labelled].every((d) => Math.abs(yOf(d) - y) >= MIN_TICK_SPACING);
  });

  const ticks = [
    ...labelled.map((db) => ({ db, major: true })),
    ...minors.map((db) => ({ db, major: false })),
  ].sort((a, b) => yOf(a.db) - yOf(b.db));

  const style = {
    '--ruler-width': `${width}px`,
    '--ruler-height': `${height}px`,
    '--ruler-tick-primary': theme.stroke.ruler.primary,
    '--ruler-tick-secondary': theme.stroke.ruler.secondary,
    '--ruler-text-primary': theme.foreground.text.contrastPrimary,
    '--ruler-text-secondary': theme.foreground.text.contrastSecondary,
    '--ruler-grid-measure': theme.stroke.grid.measure,
    '--ruler-bg': 'transparent',
  } as React.CSSProperties;

  return (
    <div className={`vertical-ruler vertical-ruler--${position} ${className}`} style={style} data-envelope-db-ruler="" data-ruler-kind={kind}>
      <div className="vertical-ruler__ticks">
        {ticks.map(({ db, major }) => {
          const y = yOf(db);
          return (
            <div
              key={db}
              className={`vertical-ruler__tick ${major ? 'vertical-ruler__tick--major' : 'vertical-ruler__tick--minor'}${
                y <= 0 ? ' vertical-ruler__tick--first' : ''}${y >= bottom ? ' vertical-ruler__tick--last' : ''}`}
              style={{ top: `${y}px` }}
            >
              <div className="vertical-ruler__tick-mark" />
              {major && <div className="vertical-ruler__label">{pan ? panLabelOf(db) : labelOf(db)}</div>}
            </div>
          );
        })}
      </div>
    </div>
  );
};
