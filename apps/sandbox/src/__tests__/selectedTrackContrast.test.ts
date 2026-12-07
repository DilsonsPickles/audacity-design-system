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

describe('ONLY THE SELECTED TRACK IS OUTLINED (2026-12-07, "perhaps we only show the outline on the selected track(s)?" — after an outline on every track, the selected one\'s stronger, read as heavy handed)', () => {
  const header = sheet('TrackControlPanel/TrackControlPanel.css');
  const track = sheet('Track/Track.css');
  const ruler = sheet('VerticalRuler/VerticalRulerPanel.css');
  const block = (css: string, selector: string) => {
    const at = css.indexOf(`${selector} {`);
    return at < 0 ? '' : css.slice(at, css.indexOf('}', at));
  };

  // ONE FRAME ROUND THE WHOLE ROW, NOT A BOX PER COLUMN ("on the track
  // header we don't need a stroke on the right hand side"), and OUTSET
  // ("right now it's overlapping clips"): 1px outside the row, in the gap
  it('the header: no stroke at rest; selected, one on its top, left and bottom, none on its right, outside the card', () => {
    const stroke = block(header, '.track-control-panel__stroke');
    expect(stroke).toMatch(/display:\s*none/);
    expect(stroke).toMatch(/border:\s*1px solid color-mix\(in srgb, var\(--tcp-outline-selected\) \d+%, transparent\)/);
    expect(stroke).toMatch(/border-right:\s*none/);
    expect(stroke).toMatch(/inset:\s*-1px 0 -1px -1px/);
    expect(header).toMatch(/\.track-control-panel--active\s+\.track-control-panel__stroke\s*\{[^}]*display:\s*block/);
    expect(header).not.toMatch(/--tcp-outline(?!-selected)/);
  });

  it('the lane: no line at rest; selected, one just above and one just below it, outside the lane', () => {
    expect(block(track, '.track')).not.toMatch(/box-shadow/);
    expect(block(track, '.track--selected')).toMatch(/box-shadow:\s*0 -1px 0 var\(--track-outline-selected[,)][^;]*,\s*0 1px 0 var\(--track-outline-selected[,)]/);
    expect(track).not.toMatch(/inset [^;]*var\(--track-outline/);
  });

  it('the ruler row: no stroke at rest; selected, it closes the frame — top, right and bottom, none on its left', () => {
    const stroke = block(ruler, '.vertical-ruler-panel__track-stroke');
    expect(stroke).toMatch(/display:\s*none/);
    expect(stroke).toMatch(/border:\s*1px solid var\(--panel-track-outline-selected[,)]/);
    expect(stroke).toMatch(/border-left:\s*none/);
    expect(stroke).toMatch(/inset:\s*-1px 0/);
    expect(ruler).toMatch(/\.vertical-ruler-panel__track--selected\s+\.vertical-ruler-panel__track-stroke\s*\{[^}]*display:\s*block/);
  });

  // "It's not looking great with multiple tracks selected": each selected
  // track drew its own frame, so two lines ran side by side wherever two
  // selected tracks met. A RUN of them wears ONE frame
  describe('a run of selected tracks wears ONE frame: no line where two of them meet', () => {
    const rule = (css: string, selector: string) => {
      const at = css.indexOf(`${selector} {`);
      return at < 0 ? '' : css.slice(at, css.indexOf('}', at));
    };

    it('the header: the joined side has no stroke and no rounded corner, so the left line runs on unbroken', () => {
      const above = rule(header, '.track-control-panel--joins-above .track-control-panel__stroke');
      expect(above).toMatch(/border-top:\s*none/);
      expect(above).toMatch(/border-top-left-radius:\s*0/);
      const below = rule(header, '.track-control-panel--joins-below .track-control-panel__stroke');
      expect(below).toMatch(/border-bottom:\s*none/);
      expect(below).toMatch(/border-bottom-left-radius:\s*0/);
    });

    it('the header: the card\'s own corner is square where it joins, so no notch shows beside the line', () => {
      expect(header).toMatch(/\.track-control-panel--joins-above,\s*\.track-control-panel--joins-above \.track-control-panel__main\s*\{[^}]*border-top-left-radius:\s*0/);
      expect(header).toMatch(/\.track-control-panel--joins-below,\s*\.track-control-panel--joins-below \.track-control-panel__main\s*\{[^}]*border-bottom-left-radius:\s*0/);
    });

    it('the lane: the joined side has no line', () => {
      const above = rule(track, '.track--selected.track--joins-above');
      expect(above).toMatch(/box-shadow:\s*0 1px 0 var\(--track-outline-selected[,)]/);
      expect(above).not.toMatch(/0 -1px 0/);
      const below = rule(track, '.track--selected.track--joins-below');
      expect(below).toMatch(/box-shadow:\s*0 -1px 0 var\(--track-outline-selected[,)]/);
      expect(below).not.toMatch(/0 1px 0/);
      expect(rule(track, '.track--selected.track--joins-above.track--joins-below')).toMatch(/box-shadow:\s*none/);
    });

    it('the ruler row: the joined side has no stroke, so the right line runs on unbroken', () => {
      expect(rule(ruler, '.vertical-ruler-panel__track--joins-above .vertical-ruler-panel__track-stroke')).toMatch(/border-top:\s*none/);
      expect(rule(ruler, '.vertical-ruler-panel__track--joins-below .vertical-ruler-panel__track-stroke')).toMatch(/border-bottom:\s*none/);
    });
  });

  // "We definitely need to soften the outline because it's going to fight
  // with the ACTUAL tabbing focus outline so we'll be back at square one":
  // the keyboard's frame is 2px of full black and white; the selection's is
  // one soft line. "The stroke line might need to be even softer", then "a
  // bit softer too": 40%, then 25%; never more than 20% now
  describe('the selection outline is SOFT, so it never reads as the keyboard\'s focus frame', () => {
    const alphas = (css: string, name: string) =>
      Array.from(css.matchAll(new RegExp(`var\\(${name}, rgba\\(255, 255, 255, ([\\d.]+)\\)\\)`, 'g'))).map((m) => +m[1]);

    it('the header: the text colour at 20% or less', () => {
      const mix = /color-mix\(in srgb, var\(--tcp-outline-selected\) (\d+)%, transparent\)/.exec(header);
      expect(mix).not.toBeNull();
      expect(+mix![1]).toBeLessThanOrEqual(20);
      expect(+mix![1]).toBeGreaterThanOrEqual(8);
    });

    it('the lane: a white wash at 20% or less, the same on every line it draws', () => {
      const found = alphas(track, '--track-outline-selected');
      expect(found).toHaveLength(4);
      expect(new Set(found).size).toBe(1);
      expect(found[0]).toBeLessThanOrEqual(0.2);
      expect(found[0]).toBeGreaterThanOrEqual(0.08);
    });

    it('the ruler row: the lane\'s wash', () => {
      expect(alphas(ruler, '--panel-track-outline-selected')).toEqual([alphas(track, '--track-outline-selected')[0]]);
    });
  });
});
