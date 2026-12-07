import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { lightTheme, darkTheme } from '@audacity-ui/tokens';

const rgb = (c: string): [number, number, number, number] => {
  const hex = /^#([0-9a-f]{6})$/i.exec(c.trim());
  if (hex) {
    const n = parseInt(hex[1], 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255, 1];
  }
  const m = /^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*(?:,\s*([\d.]+)\s*)?\)$/i.exec(c.trim());
  if (!m) throw new Error(`unreadable colour ${c}`);
  return [+m[1], +m[2], +m[3], m[4] === undefined ? 1 : +m[4]];
};
/** `overlay` painted over an opaque `base`, as the canvas paints a lane over its floor */
const over = (overlay: string, base: string): [number, number, number] => {
  const o = rgb(overlay);
  const b = rgb(base);
  return [0, 1, 2].map((i) => o[i] * o[3] + b[i] * (1 - o[3])) as [number, number, number];
};
const luminance = ([r, g, b]: number[]) => {
  const lin = (v: number) => { const c = v / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
};
const contrast = (a: number[], b: number[]) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};
const solid = (c: string) => rgb(c).slice(0, 3);

const sheet = (file: string) => readFileSync(resolve(__dirname, '../../../../packages/components/src', file), 'utf8')
  .replace(/\/\*[\s\S]*?\*\//g, '');

describe('THE SELECTED TRACK IS CLEAR WITHOUT ITS COLOUR (2026-12-07, "I really don\'t want to rely on track colour as a means to show selection state. It just needs to be clear")', () => {
  for (const [name, theme] of [['light', lightTheme], ['dark', darkTheme]] as const) {
    const header = theme.background.trackHeader;
    const canvas = theme.background.canvas;
    const lane = (overlay: string) => over(overlay, canvas.default);

    it(`${name}: a selected header is the brighter one`, () => {
      expect(luminance(solid(header.selected))).toBeGreaterThan(luminance(solid(header.idle)));
      expect(contrast(solid(header.selected), solid(header.idle))).toBeGreaterThanOrEqual(1.15);
    });

    it(`${name}: hovering an unselected header does not make it look selected`, () => {
      expect(header.hover).toBe(header.idle);
    });

    it(`${name}: a selected lane stands well off an unselected one`, () => {
      expect(contrast(lane(canvas.track.selected), lane(canvas.track.idle))).toBeGreaterThanOrEqual(1.5);
    });

    it(`${name}: a time selection still reads on the brighter selected lane`, () => {
      expect(contrast(solid(theme.audio.selection.time), lane(canvas.track.selected))).toBeGreaterThanOrEqual(1.5);
    });

    it(`${name}: the header's own buttons do not sink into the selected header`, () => {
      expect(contrast(solid(theme.background.control.button.secondary.idle), solid(header.selected))).toBeGreaterThanOrEqual(1.15);
    });

    it(`${name}: no track colour in it — the selected surfaces are greys`, () => {
      const grey = ([r, g, b]: number[]) => Math.max(r, g, b) - Math.min(r, g, b) <= 24;
      expect(grey(solid(header.selected))).toBe(true);
      const [r, g, b] = rgb(canvas.track.selected);
      expect(r === g && g === b).toBe(true);
    });
  }

  it('UNSELECTED TRACKS ARE NOT DIMMED to make the selected one stand out ("the unselected tracks are now way too dim")', () => {
    expect(lightTheme.background.trackHeader.idle).toBe('#ECECEF');
    expect(darkTheme.background.trackHeader.idle).toBe('#32383E');
    expect(lightTheme.background.canvas.track.idle).toBe('rgba(255, 255, 255, 0.075)');
    expect(darkTheme.background.canvas.track.idle).toBe('rgba(255, 255, 255, 0.03)');
  });

  it('the selected track\'s name is semibold', () => {
    expect(sheet('TrackControlPanel/TrackControlPanel.css'))
      .toMatch(/\.track-control-panel--active\s+\.track-control-panel__track-name-text\s*\{[^}]*font-weight:\s*600/);
  });
});

describe('EVERY TRACK IS OUTLINED, THE SELECTED ONE STRONGLY (2026-12-07, "perhaps we need to try outlining all track headers and tracks" → "Build B")', () => {
  const header = sheet('TrackControlPanel/TrackControlPanel.css');
  const track = sheet('Track/Track.css');
  const ruler = sheet('VerticalRuler/VerticalRulerPanel.css');

  // ONE FRAME ROUND THE WHOLE ROW, NOT A BOX PER COLUMN ("it's a bit heavy
  // handed… on the track header we don't need a stroke on the right hand
  // side"): no line where the header meets the lane or the lane the ruler
  const block = (css: string, selector: string) => {
    const at = css.indexOf(`${selector} {`);
    return at < 0 ? '' : css.slice(at, css.indexOf('}', at));
  };

  it('the header: a stroke on its top, left and bottom, none on its right; strong when selected; never a group row', () => {
    const stroke = block(header, '.track-control-panel__stroke');
    expect(stroke).toMatch(/border:\s*1px solid var\(--tcp-stroke/);
    expect(stroke).toMatch(/border-right:\s*none/);
    expect(header).toMatch(/\.track-control-panel--active\s*\{[^}]*--tcp-stroke:\s*var\(--tcp-outline-selected\)/);
    expect(header).not.toMatch(/\.track-control-panel:not\(\.track-control-panel--folder\)\s*\{[^}]*outline:/);
  });

  // OUTSET (the same day, "can we make the outline outset? Because right
  // now it's overlapping clips"): the lines sit in the gap round the row,
  // never on the lane, so a clip is never drawn over or under one
  it('the lane: a line just above and just below it, outside the lane', () => {
    expect(block(track, '.track')).toMatch(/box-shadow:\s*0 -1px 0 var\(--track-outline[,)][^;]*,\s*0 1px 0 var\(--track-outline[,)]/);
    expect(block(track, '.track--selected')).toMatch(/box-shadow:\s*0 -1px 0 var\(--track-outline-selected[,)][^;]*,\s*0 1px 0 var\(--track-outline-selected[,)]/);
    expect(track).not.toMatch(/inset [^;]*var\(--track-outline/);
  });

  it('the header\'s and the ruler row\'s strokes sit outside too, level with the lane\'s', () => {
    expect(block(header, '.track-control-panel__stroke')).toMatch(/inset:\s*-1px 0 -1px -1px/);
    expect(block(ruler, '.vertical-ruler-panel__track-stroke')).toMatch(/inset:\s*-1px 0/);
  });

  it('the ruler row closes the frame: top, right and bottom, none on its left', () => {
    const stroke = block(ruler, '.vertical-ruler-panel__track-stroke');
    expect(stroke).toMatch(/border:\s*1px solid var\(--panel-track-outline[,)]/);
    expect(stroke).toMatch(/border-left:\s*none/);
    expect(ruler).toMatch(/\.vertical-ruler-panel__track--selected\s+\.vertical-ruler-panel__track-stroke\s*\{[^}]*border-color:\s*var\(--panel-track-outline-selected[,)]/);
    expect(block(ruler, '.vertical-ruler-panel__track')).not.toMatch(/outline:\s*1px/);
  });
});
