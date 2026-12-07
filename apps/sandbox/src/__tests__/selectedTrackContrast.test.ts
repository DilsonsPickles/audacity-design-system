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

  it('the header: a thin outline on every track\'s card, a strong one on the selected track\'s; never a group row', () => {
    expect(header).toMatch(/\.track-control-panel:not\(\.track-control-panel--folder\)\s*\{[^}]*outline:\s*1px solid var\(--tcp-outline\)/);
    expect(header).toMatch(/\.track-control-panel--active:not\(\.track-control-panel--folder\)\s*\{[^}]*outline-color:\s*var\(--tcp-outline-selected\)/);
  });

  it('the lane: the same pair, drawn under its clips', () => {
    expect(track).toMatch(/(?<![\w-])\.track\s*\{[^}]*box-shadow:\s*inset 0 0 0 1px var\(--track-outline[,)]/);
    expect(track).toMatch(/\.track--selected\s*\{[^}]*box-shadow:\s*inset 0 0 0 1px var\(--track-outline-selected[,)]/);
  });

  it('the ruler column carries both on to the window\'s edge', () => {
    expect(ruler).toMatch(/\.vertical-ruler-panel__track\s*\{[^}]*outline:\s*1px solid var\(--panel-track-outline[,)]/);
    expect(ruler).toMatch(/\.vertical-ruler-panel__track--selected\s*\{[^}]*outline-color:\s*var\(--panel-track-outline-selected[,)]/);
  });
});
