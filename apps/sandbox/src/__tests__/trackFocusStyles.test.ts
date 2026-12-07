import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

// The components package's own stylesheets, read as text (its tests have no
// file access; the desktop menu test reads the shell's module the same way)
const sheet = (file: string) => readFileSync(resolve(__dirname, '../../../../packages/components/src', file), 'utf8')
  // comments say what the rules were; only the rules count
  .replace(/\/\*[\s\S]*?\*\//g, '');

const track = sheet('Track/Track.css');
const header = sheet('TrackControlPanel/TrackControlPanel.css');
const sidePanel = sheet('TrackControlSidePanel/TrackControlSidePanel.css');
const ruler = sheet('VerticalRuler/VerticalRulerPanel.css');

/** A rule for the focused-track state alone, without the keyboard's container-focused beside it */
const paintsState = (css: string, selector: string) => css
  .split('}')
  .some((rule) => rule.split('{')[0].split(',').some((s) => s.includes(selector) && !s.includes('container-focused')));

describe('THE TRACK HAS NO PERSISTENT FOCUS OUTLINE (2026-12-07, "remove the infuriating blue focus outline on tracks")', () => {
  it('the sheets are read (a moved file must not pass this by being empty)', () => {
    for (const css of [track, header, sidePanel, ruler]) expect(css.length).toBeGreaterThan(200);
  });

  it('no stylesheet paints the focused-track STATE: the row, the header, the side panel row, the ruler column', () => {
    expect(paintsState(track, '.track-wrapper--focused')).toBe(false);
    expect(paintsState(header, '.track-control-panel--focused')).toBe(false);
    expect(paintsState(sidePanel, '__track--focused')).toBe(false);
    expect(paintsState(ruler, '.vertical-ruler-panel__track--focused')).toBe(false);
  });

  it('the keyboard outline needs no focused-track class: container-focused draws it by itself, in all three columns', () => {
    expect(track).toMatch(/(?<![\w-])\.track-wrapper--container-focused::before/);
    expect(header).toMatch(/(?<![\w-])\.track-control-panel--container-focused::before/);
    expect(ruler).toMatch(/(?<![\w-])\.vertical-ruler-panel__track--container-focused::before/);
  });

  // "Some weirdness going on here" (a screenshot of a keyboard-focused
  // header): in the side panel the header drew its frame TWICE — the
  // rounded outline round the card, and the header's own straight bars
  // across its top and bottom — so the bars' square ends stuck out past
  // the rounded corners as ticks
  it('in the side panel the header\'s keyboard frame is drawn ONCE: the rounded outline, not the straight bars over it', () => {
    expect(sidePanel).toMatch(/outline:\s*1px solid #fff/);
    const off = /\.track-control-side-panel__track \.track-control-panel\.track-control-panel--container-focused::before,\s*\.track-control-side-panel__track \.track-control-panel\.track-control-panel--container-focused::after\s*\{([^}]*)\}/.exec(sidePanel);
    expect(off).not.toBeNull();
    expect(off![1]).toMatch(/content:\s*none/);
  });
});
