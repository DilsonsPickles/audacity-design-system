// Canvas seam suite — renders Canvas inside a real TracksProvider (real
// reducer, real DOM) via renderCanvas(). See
// docs/superpowers/specs/2026-07-11-integration-net-design.md (§3) for the
// seam table this file implements. Each `describe` block below maps to one
// row of that table; the seam + DOM evidence chosen are documented in the
// comment above each block.
//
// audioMockFactory MUST come from './audioMock' (not './integrationHarness')
// — see audioMock.ts's header comment for the circular-import deadlock this
// avoids. Canvas itself never touches '@audacity-ui/audio', but
// integrationHarness.tsx unconditionally imports '../App' at module scope
// (it also exports renderApp()), and App.tsx pulls in '@audacity-ui/audio'
// transitively via AudioEngineContext — so importing renderCanvas from the
// shared harness module still needs the mock in place before the import
// runs, or the real Tone.js-backed manager tries to load in jsdom.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, waitFor } from '@testing-library/react';

import { audioMockFactory } from './audioMock';
import { renderCanvas } from './integrationHarness';
import type { Track } from '../contexts/TracksContext';

vi.mock('@audacity-ui/audio', () => audioMockFactory());

afterEach(cleanup);

// ---------------------------------------------------------------------------
// Shared helpers
// ---------------------------------------------------------------------------

/**
 * The div Canvas attaches its pointer handlers to (`containerRef` in
 * Canvas.tsx) carries no className/testid — it's identified in the JSX only
 * by inline `cursor: 'text'` + `userSelect: 'none'` styles. An ancestor
 * scroll wrapper (`.canvas-container`) ALSO happens to carry `cursor: text`
 * (inherited/duplicated styling), so matching on `cursor` alone picks the
 * wrong (outer) element — `userSelect: 'none'` is the combination unique to
 * the actual pointer-handler div in the current JSX (Canvas.tsx).
 */
function getPointerContainer(container: HTMLElement): HTMLElement {
  const candidates = Array.from(container.querySelectorAll('div')) as HTMLElement[];
  const found = candidates.find((d) => d.style.cursor === 'text' && d.style.userSelect === 'none');
  if (!found) throw new Error('Canvas pointer-handler container (style cursor:text + userSelect:none) not found');
  return found;
}

/**
 * jsdom's getBoundingClientRect() already returns an all-zero rect by
 * default, which happens to make `clientX/clientY - rect.left/top` reduce
 * to `clientX/clientY` directly — so coordinate math "just works" without
 * stubbing. We still stub explicitly (per the task brief) so the rect used
 * by every coordinate-dependent handler in a test is asserted, not assumed.
 */
function stubZeroRect(el: HTMLElement): void {
  el.getBoundingClientRect = () => ({
    top: 0, left: 0, right: 2000, bottom: 2000, width: 2000, height: 2000, x: 0, y: 0,
    toJSON() { return {}; },
  });
}

function trackEl(container: HTMLElement, trackIndex: number): HTMLElement {
  const el = container.querySelector(`[data-track-index="${trackIndex}"] .track`);
  if (!el) throw new Error(`.track element for trackIndex ${trackIndex} not found`);
  return el as HTMLElement;
}

function clipEl(container: HTMLElement, clipId: number): HTMLElement {
  const el = container.querySelector(`[data-clip-id="${clipId}"]`);
  if (!el) throw new Error(`clip element ${clipId} not found`);
  return el as HTMLElement;
}

function clipHeaderEl(container: HTMLElement, clipId: number): HTMLElement {
  const el = container.querySelector(`[data-clip-id="${clipId}"] .clip-header`);
  if (!el) throw new Error(`.clip-header for clip ${clipId} not found`);
  return el as HTMLElement;
}

/** Reads the `data-selected` attribute React stamps on Clip's own root div
 *  (a descendant of the `[data-clip-id]` wrapper TrackNew renders). */
function isClipSelected(container: HTMLElement, clipId: number): boolean {
  const el = container.querySelector(`[data-clip-id="${clipId}"] [data-selected]`);
  return el?.getAttribute('data-selected') === 'true';
}

// ---------------------------------------------------------------------------
// Row 1: Click a clip -> selected state in DOM; body click -> deselects
// Seam: useCanvasPointerHandlers onClick + useClipMouseDown + reducer.
// DOM evidence: Clip's own `data-selected` attribute (set from the
// `selected` prop TrackNew derives from the reducer's `clip.selected`).
// Header clicks and body clicks are deliberately different DOM targets —
// ClipHeader's onClick stopPropagation()s and calls onClipClick directly
// (the SELECT_CLIP path); a body click on an unselected clip is instead
// caught by the container's bubbled onClick (DESELECT_ALL_CLIPS path) —
// exercising both halves of the row through their real, distinct wiring.
// ---------------------------------------------------------------------------

describe('Clip selection', () => {
  it('header click selects the clip; body click on a different unselected clip deselects it', () => {
    const tracks: Track[] = [
      {
        id: 1,
        name: 'Track 1',
        clips: [
          { id: 1, name: 'Clip 1', start: 0, duration: 2, envelopePoints: [], trimStart: 0, fullDuration: 2 },
          { id: 2, name: 'Clip 2', start: 5, duration: 2, envelopePoints: [], trimStart: 0, fullDuration: 2 },
        ],
      },
    ];
    const { container } = renderCanvas(tracks);

    expect(isClipSelected(container, 1)).toBe(false);

    fireEvent.click(clipHeaderEl(container, 1));
    expect(isClipSelected(container, 1)).toBe(true);

    // Click the BODY of clip 2 (the `[data-clip-id]` wrapper itself, not
    // its header) — clip 2 is unselected, which is what triggers the
    // container's "body click on an unselected clip" deselect-all branch.
    fireEvent.click(clipEl(container, 2));
    expect(isClipSelected(container, 1)).toBe(false);
    expect(isClipSelected(container, 2)).toBe(false);
  });
});

describe('a press does not select; a click does, and so does a drag once it moves (2026-12-01)', () => {
  const tracks = (): Track[] => [
    {
      id: 1,
      name: 'Track 1',
      clips: [
        { id: 1, name: 'Clip 1', start: 0, duration: 2, envelopePoints: [], trimStart: 0, fullDuration: 2, selected: true },
        { id: 2, name: 'Clip 2', start: 5, duration: 2, envelopePoints: [], trimStart: 0, fullDuration: 2 },
      ],
    },
  ];
  it('a press on an unselected clip leaves the selection alone; the click on release selects it', () => {
    const { container } = renderCanvas(tracks());
    const header = clipHeaderEl(container, 2);
    fireEvent.mouseDown(header, { clientX: 560, clientY: 10, button: 0 });
    expect(isClipSelected(container, 1)).toBe(true);
    expect(isClipSelected(container, 2)).toBe(false);
    fireEvent.mouseUp(document, { clientX: 560, clientY: 10 });
    fireEvent.click(header, { clientX: 560, clientY: 10 });
    expect(isClipSelected(container, 2)).toBe(true);
    expect(isClipSelected(container, 1)).toBe(false);
  });
  it('a drag of an unselected clip moves it alone and selects it, in place of what was selected', () => {
    const { container } = renderCanvas(tracks());
    const header = clipHeaderEl(container, 2);
    fireEvent.mouseDown(header, { clientX: 560, clientY: 10, button: 0 });
    fireEvent.mouseMove(document, { clientX: 600, clientY: 10 });
    fireEvent.mouseMove(document, { clientX: 620, clientY: 10 });
    fireEvent.mouseUp(document, { clientX: 620, clientY: 10 });
    fireEvent.click(header, { clientX: 620, clientY: 10 });
    expect(isClipSelected(container, 1)).toBe(false);
    expect(isClipSelected(container, 2)).toBe(true);
    expect(parseFloat(clipEl(container, 2).style.left)).toBeGreaterThan(parseFloat(clipEl(container, 1).style.left) + 500);
    expect(clipEl(container, 1).style.left).toBe(`${12}px`);
  });
});

describe('inside an entered group a clip moves alone, as in Illustrator (2026-12-09)', () => {
  const tracks = (): Track[] => [
    {
      id: 1,
      name: 'Track 1',
      clips: [
        { id: 1, name: 'Clip 1', start: 0, duration: 2, envelopePoints: [], trimStart: 0, fullDuration: 2, groupId: 'g' },
        { id: 2, name: 'Clip 2', start: 5, duration: 2, envelopePoints: [], trimStart: 0, fullDuration: 2, groupId: 'g' },
      ],
    },
  ];
  const left = (container: HTMLElement, id: number) => parseFloat(clipEl(container, id).style.left);
  const click = (container: HTMLElement, id: number, x: number) => {
    const header = clipHeaderEl(container, id);
    fireEvent.mouseDown(header, { clientX: x, clientY: 10, button: 0 });
    fireEvent.mouseUp(document, { clientX: x, clientY: 10 });
    fireEvent.click(header, { clientX: x, clientY: 10 });
  };
  const drag = (container: HTMLElement, id: number, from: number, to: number) => {
    const header = clipHeaderEl(container, id);
    fireEvent.mouseDown(header, { clientX: from, clientY: 10, button: 0 });
    fireEvent.mouseMove(document, { clientX: from + 20, clientY: 10 });
    fireEvent.mouseMove(document, { clientX: to, clientY: 10 });
    fireEvent.mouseUp(document, { clientX: to, clientY: 10 });
    fireEvent.click(header, { clientX: to, clientY: 10 });
  };

  it('with the group selected, not entered, a drag takes the whole group', () => {
    const { container } = renderCanvas(tracks());
    const [a, b] = [left(container, 1), left(container, 2)];
    click(container, 1, 50);
    drag(container, 1, 50, 250);
    expect(left(container, 1) - a).toBeGreaterThan(100);
    expect(left(container, 2) - b).toBeCloseTo(left(container, 1) - a, 0);
  });

  it('after the second click the clip drags alone and stays selected alone; the rest of the group stays put', () => {
    const { container } = renderCanvas(tracks());
    const [a, b] = [left(container, 1), left(container, 2)];
    click(container, 1, 50);
    click(container, 1, 50); // enters the group
    expect(isClipSelected(container, 1)).toBe(true);
    expect(isClipSelected(container, 2)).toBe(false);
    drag(container, 1, 50, 250);
    expect(left(container, 1) - a).toBeGreaterThan(100);
    expect(left(container, 2)).toBe(b);
    expect(isClipSelected(container, 1)).toBe(true);
    expect(isClipSelected(container, 2)).toBe(false);
  });

  it('inside the group, a drag of ANOTHER of its clips moves that one alone and selects it alone', () => {
    const { container } = renderCanvas(tracks());
    const [a, b] = [left(container, 1), left(container, 2)];
    click(container, 1, 50);
    click(container, 1, 50);
    drag(container, 2, 560, 700);
    expect(left(container, 2) - b).toBeGreaterThan(80);
    expect(left(container, 1)).toBe(a);
    expect(isClipSelected(container, 2)).toBe(true);
    expect(isClipSelected(container, 1)).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Row 2: Shift+Click after a selection -> time-selection extends, scoped to
// the gesture's rows.
// Seam: Shift+Click-on-click ordering hazard + timeSelection scope stamping
// (useCanvasPointerHandlers onClick).
// DOM evidence: TrackNew's time-selection overlay is a real DOM node (not
// canvas-painted) — `renderTimeSelectionOverlay()` returns a plain
// absolutely-positioned <div> whose backgroundColor differs by
// `inTimeSelectionScope` (rgba(98,119,136,...) in-scope vs
// rgba(49,56,70,...) out-of-scope). That's the strongest DOM-observable
// signal for scope without reaching into reducer state — no manual-check
// fallback needed here despite the spec's Canvas-pixel non-goal, because
// this overlay specifically isn't canvas-painted.
// ---------------------------------------------------------------------------

describe('Shift+Click time-selection scope', () => {
  it('extends a time selection scoped to the tracks the gesture spans', () => {
    const tracks: Track[] = [0, 1, 2].map((i) => ({ id: i + 1, name: `Track ${i + 1}`, clips: [] }));
    const { container } = renderCanvas(tracks);
    const pointerContainer = getPointerContainer(container);
    stubZeroRect(pointerContainer);

    // Establish "a selection": plain click on track 0's empty background
    // sets focusedTrackIndex=0 (handleContainerClick), which the
    // subsequent Shift+Click uses as its anchor.
    fireEvent.click(pointerContainer, { clientX: 50, clientY: 50 });

    // Shift+Click on track 1's background (y within [118,232) per
    // TOP_GAP=2 / TRACK_GAP=2 / DEFAULT_TRACK_HEIGHT=114) extends the
    // range from the anchor (track 0) to track 1 — track 2 stays
    // out of scope.
    fireEvent.click(pointerContainer, { clientX: 50, clientY: 175, shiftKey: true });

    const overlayColor = (idx: number) => (trackEl(container, idx).children[0] as HTMLElement).style.backgroundColor;

    expect(overlayColor(0)).toContain('98, 119, 136'); // in scope
    expect(overlayColor(1)).toContain('98, 119, 136'); // in scope
    expect(overlayColor(2)).toContain('49, 56, 70'); // out of scope
  });

  it('a Shift+Click on a clip BODY extends the range too — the body is the same surface as bare canvas (2026-09-30)', () => {
    const tracks: Track[] = [0, 1, 2].map((i) => ({
      id: i + 1,
      name: `Track ${i + 1}`,
      clips: i === 1 ? [{ id: 11, name: 'On track 2', start: 0, duration: 3, envelopePoints: [] } as unknown as Track['clips'][number]] : [],
    }));
    const { container } = renderCanvas(tracks);
    const pointerContainer = getPointerContainer(container);
    stubZeroRect(pointerContainer);
    fireEvent.click(pointerContainer, { clientX: 50, clientY: 50 }); // anchor: track 0

    // The clip on track 1 sits at x 0..300 (100px/s); its body is below
    // the 20px header. Press and click there with Shift held.
    const clipBody = container.querySelector('[data-clip-id="11"] .clip-display__inner') as HTMLElement;
    expect(clipBody).toBeTruthy();
    fireEvent.mouseDown(clipBody, { clientX: 150, clientY: 175, shiftKey: true, button: 0 });
    fireEvent.click(clipBody, { clientX: 150, clientY: 175, shiftKey: true });

    const overlayColor = (idx: number) => (trackEl(container, idx).children[0] as HTMLElement).style.backgroundColor;
    expect(overlayColor(0)).toContain('98, 119, 136'); // in scope
    expect(overlayColor(1)).toContain('98, 119, 136'); // in scope — the clip's track
    expect(overlayColor(2)).toContain('49, 56, 70'); // out of scope
    // …and it was a time range, not a clip selection
    expect(container.querySelector('[data-clip-id="11"] .clip-display--selected')).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// Multi-track time selection survives clicking another track's background.
// Seam: the CanvasTrack wrapper's track-background click dispatches
// SET_SELECTED_LABELS: [] ("clear label selection") on EVERY track click,
// and the reducer used to null the time selection unless exactly one label
// was selected — destroying selections on any cross-track click. The click
// target must be the real `.track` element for the wrapper's
// isTrackBackground branch to fire (a click on the pointer container does
// NOT reproduce it — which is how this slipped past the original
// persistent-selection test).
// ---------------------------------------------------------------------------

describe('Persistent selection vs track-background clicks', () => {
  it('a multi-track time selection survives clicking another track background', async () => {
    const tracks: Track[] = [0, 1, 2].map((i) => ({ id: i + 1, name: `Track ${i + 1}`, clips: [] }));
    const { container } = renderCanvas(tracks);
    const pointerContainer = getPointerContainer(container);
    stubZeroRect(pointerContainer);

    // Drag a selection spanning tracks 0 and 1
    fireEvent.mouseDown(pointerContainer, { clientX: 100, clientY: 50, button: 0 });
    fireEvent.mouseMove(document, { clientX: 300, clientY: 175 });
    fireEvent.mouseUp(document, { clientX: 300, clientY: 175 });

    const overlayColor = (idx: number) => (trackEl(container, idx).children[0] as HTMLElement).style.backgroundColor;
    expect(overlayColor(0)).toContain('98, 119, 136'); // in scope
    expect(overlayColor(1)).toContain('98, 119, 136'); // in scope

    // Wait out the 50 ms wasJustDragging click-suppression window — a
    // click inside it skips the wrapper's dispatches entirely and would
    // NOT reproduce the bug.
    await new Promise((r) => setTimeout(r, 60));

    // Plain click on track 2's BACKGROUND element (the real target of a
    // canvas click on another track) — the selection must persist.
    fireEvent.click(trackEl(container, 2));
    expect(overlayColor(0)).toContain('98, 119, 136');
    expect(overlayColor(1)).toContain('98, 119, 136');
    expect(overlayColor(2)).toContain('49, 56, 70'); // still out of scope
  });
});

// ---------------------------------------------------------------------------
// Double-click on a clip BODY selects the audio inside it (a time
// selection over its span, 2026-10-14); triple-click INSIDE A CLIP selects
// all the clips on the track (the same day); on bare canvas it selects the
// whole track's extent (gaps included) as a track-scoped time selection.
// Seam: useCanvasPointerHandlers onDoubleClick (audio branch) + onClick's
// click-chain triple branch (three clicks within 400 ms / 6 px each —
// deliberately NOT e.detail, whose browser windows chain a stale click
// into a later double-click and misfired whole-track selection).
// ---------------------------------------------------------------------------

describe('Double / triple click', () => {
  const twoClipTrack = (): Track[] => ([
    {
      id: 1,
      name: 'Track 1',
      clips: [
        { id: 1, name: 'Clip 1', start: 0, duration: 2, envelopePoints: [], trimStart: 0, fullDuration: 2 },
        { id: 2, name: 'Clip 2', start: 5, duration: 2, envelopePoints: [], trimStart: 0, fullDuration: 2 },
      ],
    },
    { id: 2, name: 'Track 2', clips: [] },
  ]);

  it('double-click on an audio clip body selects the AUDIO INSIDE the clip — a track-scoped time selection over its span — not the clip, and parks the playhead on its start (2026-10-14)', () => {
    const { container } = renderCanvas(twoClipTrack());
    expect(isClipSelected(container, 1)).toBe(false);

    // Clip 2 spans 5–7 s on track 0
    fireEvent.doubleClick(clipEl(container, 2));
    expect(isClipSelected(container, 2)).toBe(false);
    expect(isClipSelected(container, 1)).toBe(false);
    const overlayColor = (idx: number) => (trackEl(container, idx).children[0] as HTMLElement).style.backgroundColor;
    expect(overlayColor(0)).toContain('98, 119, 136'); // in scope
    expect(overlayColor(1)).toContain('49, 56, 70'); // out of scope
    const probe = container.querySelector('[data-testid="tracks-state-probe"]') as HTMLElement;
    expect(probe.getAttribute('data-playhead')).toBe('5');
  });

  it('triple-click INSIDE A CLIP selects all the clips on the track — a clip selection, no time range (2026-10-14)', () => {
    const { container } = renderCanvas(twoClipTrack());
    const el = clipEl(container, 1);
    // A genuine triple on the clip: three rapid clicks at one spot
    fireEvent.click(el, { clientX: 20, clientY: 50 });
    fireEvent.click(el, { clientX: 20, clientY: 50 });
    fireEvent.click(el, { clientX: 20, clientY: 50 });
    expect(isClipSelected(container, 1)).toBe(true);
    expect(isClipSelected(container, 2)).toBe(true);
    // No time selection: track 0's row shows no in-scope band
    const overlayColor = (idx: number) => (trackEl(container, idx).children[0] as HTMLElement).style.backgroundColor;
    expect(overlayColor(0)).not.toContain('98, 119, 136');
  });

  it('triple-click selects the full track extent as a track-scoped time selection', () => {
    const { container } = renderCanvas(twoClipTrack());
    const pointerContainer = getPointerContainer(container);
    stubZeroRect(pointerContainer);

    // A genuine triple: three rapid clicks at one spot — on track 0
    // (clientY 50 is within its row). Track extent = last clip end (7 s),
    // gaps between the clips included.
    fireEvent.click(pointerContainer, { clientX: 100, clientY: 50, detail: 1 });
    fireEvent.click(pointerContainer, { clientX: 100, clientY: 50, detail: 2 });
    fireEvent.click(pointerContainer, { clientX: 100, clientY: 50, detail: 3 });

    // Track 0 shows the in-scope overlay; track 1 is out of scope.
    const overlayColor = (idx: number) => (trackEl(container, idx).children[0] as HTMLElement).style.backgroundColor;
    expect(overlayColor(0)).toContain('98, 119, 136'); // in scope
    expect(overlayColor(1)).toContain('49, 56, 70'); // out of scope

    // The whole-clip range is selected, so both clips are body-deselected
    // (time selection replaced any clip selection).
    expect(isClipSelected(container, 1)).toBe(false);
    expect(isClipSelected(container, 2)).toBe(false);
  });

  it('double-click on empty space selects the gap between clips', () => {
    const { container } = renderCanvas(twoClipTrack());
    const pointerContainer = getPointerContainer(container);
    stubZeroRect(pointerContainer);

    // Clips span [0,2] and [5,7]; double-click at t = 3.5 s
    // (x = 12 offset + 350) inside the gap → selection [2, 5].
    fireEvent.doubleClick(pointerContainer, { clientX: 362, clientY: 50 });

    const overlay = trackEl(container, 0).children[0] as HTMLElement;
    expect(overlay.style.backgroundColor).toContain('98, 119, 136'); // in scope
    // Overlay rect: left = 12 + 2 s × 100, width = 3 s × 100
    expect(overlay.style.left).toBe('212px');
    expect(overlay.style.width).toBe('300px');
    // Playhead parks on the gap's start, so Space auditions the space.
    const probe = container.querySelector('[data-testid="tracks-state-probe"]') as HTMLElement;
    expect(probe.getAttribute('data-playhead')).toBe('2');
  });

  it('double-click on empty space before the first clip selects track-start to clip-start', () => {
    const tracks: Track[] = [
      {
        id: 1,
        name: 'Track 1',
        clips: [
          { id: 1, name: 'Clip 1', start: 1.5, duration: 2, envelopePoints: [], trimStart: 0, fullDuration: 2 },
        ],
      },
    ];
    const { container } = renderCanvas(tracks);
    const pointerContainer = getPointerContainer(container);
    stubZeroRect(pointerContainer);

    // t = 0.5 s (x = 12 + 50) → selection [0, 1.5]
    fireEvent.doubleClick(pointerContainer, { clientX: 62, clientY: 50 });
    const overlay = trackEl(container, 0).children[0] as HTMLElement;
    expect(overlay.style.left).toBe('12px');
    expect(overlay.style.width).toBe('150px');
    // Playhead parks on the gap's start (the track start here).
    const probe = container.querySelector('[data-testid="tracks-state-probe"]') as HTMLElement;
    expect(probe.getAttribute('data-playhead')).toBe('0');
  });

  it('double-click after all content clears the time selection', () => {
    const { container } = renderCanvas(twoClipTrack());
    const pointerContainer = getPointerContainer(container);
    stubZeroRect(pointerContainer);

    // Make a selection first: double-click the gap between the clips → [2, 5].
    fireEvent.doubleClick(pointerContainer, { clientX: 362, clientY: 50 });
    const overlayColor = () => ((trackEl(container, 0).children[0] as HTMLElement | undefined)?.style.backgroundColor ?? '');
    expect(overlayColor()).toContain('98, 119, 136');

    // t = 9 s — past the last clip end (7 s); no right bound, so the
    // double-click clears the selection instead of creating one.
    fireEvent.doubleClick(pointerContainer, { clientX: 912, clientY: 50 });
    expect(overlayColor()).not.toContain('98, 119, 136');
  });

  it('triple-click on an empty track does nothing', () => {
    const { container } = renderCanvas(twoClipTrack());
    const pointerContainer = getPointerContainer(container);
    stubZeroRect(pointerContainer);

    // Track 1 (empty) occupies y within [118, 232)
    fireEvent.click(pointerContainer, { clientX: 100, clientY: 175, detail: 1 });
    fireEvent.click(pointerContainer, { clientX: 100, clientY: 175, detail: 2 });
    fireEvent.click(pointerContainer, { clientX: 100, clientY: 175, detail: 3 });
    const overlayColor = (idx: number) => (trackEl(container, idx).children[0] as HTMLElement).style.backgroundColor;
    // No time selection: neither track shows a scoped overlay
    expect(overlayColor(0)).not.toContain('98, 119, 136');
    expect(overlayColor(1)).not.toContain('98, 119, 136');
  });

  // Regression: a click followed (after a pause) by a double-click keeps
  // chaining the BROWSER's e.detail to 3 within its ~500 ms windows, which
  // used to fire the triple-click branch — a gap double-click suddenly
  // selected the whole track extent ("I double clicked in the second empty
  // space and it selected the space before the clip!"). The handler now
  // keeps its own click chain with a 400 ms window, so the pause resets it.
  describe('stale click before a double-click (browser detail escalation)', () => {
    // [gap 0–2][clip 2–4][gap 4–∞] on track 1; track 0 empty.
    const gapClipGap = (): Track[] => ([
      { id: 1, name: 'Track 1', clips: [] },
      {
        id: 2,
        name: 'Track 2',
        clips: [
          { id: 7, name: 'c', start: 2, duration: 2, envelopePoints: [], trimStart: 0, fullDuration: 2 },
        ],
      },
    ]);

    // Real browser event order for "click … pause … double-click" at one
    // spot: click(detail 1), then click(detail 2), dblclick, click(detail 3).
    const clickPauseDoubleClick = (el: HTMLElement, clientX: number, clientY: number) => {
      const nowSpy = vi.spyOn(performance, 'now');
      try {
        nowSpy.mockReturnValue(1000);
        fireEvent.click(el, { clientX, clientY, detail: 1 });
        // 600 ms pause — beyond the handler's 400 ms chain window, but the
        // browser's own multi-click windows apply per adjacent pair, so its
        // detail counter still reaches 3.
        nowSpy.mockReturnValue(1600);
        fireEvent.click(el, { clientX, clientY, detail: 2 });
        fireEvent.doubleClick(el, { clientX, clientY, detail: 2 });
        nowSpy.mockReturnValue(1750);
        fireEvent.click(el, { clientX, clientY, detail: 3 });
      } finally {
        nowSpy.mockRestore();
      }
    };

    it('in the unbounded gap after the clip: no selection at all (the reported bug)', () => {
      const { container } = renderCanvas(gapClipGap());
      const pointerContainer = getPointerContainer(container);
      stubZeroRect(pointerContainer);

      // t = 6 s (x = 12 + 600), track 1 row (y = 175) — after the clip.
      clickPauseDoubleClick(pointerContainer, 612, 175);

      const overlay = trackEl(container, 1).children[0] as HTMLElement | undefined;
      expect(overlay?.style.backgroundColor ?? '').not.toContain('98, 119, 136');
    });

    it('in the bounded gap before the clip: selects that gap, not the whole track', () => {
      const { container } = renderCanvas(gapClipGap());
      const pointerContainer = getPointerContainer(container);
      stubZeroRect(pointerContainer);

      // t = 1 s (x = 12 + 100) in the first gap → selection [0, 2].
      clickPauseDoubleClick(pointerContainer, 112, 175);

      const overlay = trackEl(container, 1).children[0] as HTMLElement;
      expect(overlay.style.backgroundColor).toContain('98, 119, 136');
      expect(overlay.style.left).toBe('12px');
      // 2 s × 100 px/s — the whole-track misfire was 400px ([0, 4]).
      expect(overlay.style.width).toBe('200px');
    });
  });
});

// ---------------------------------------------------------------------------
// Row 3: ArrowDown on focused track -> focus moves to next track.
// Seam: useTrackKeyboardHandlers navigate (onTrackNavigateVertical).
// DOM evidence: document.activeElement after the arrow-nav's deferred
// focus() call lands on the next track's `.track` element.
// ---------------------------------------------------------------------------

describe('Track ArrowDown navigation', () => {
  it('moves focus to the next track', async () => {
    const tracks: Track[] = [0, 1].map((i) => ({ id: i + 1, name: `Track ${i + 1}`, clips: [] }));
    const { container } = renderCanvas(tracks);

    const track0 = trackEl(container, 0);
    act(() => { track0.focus(); });
    fireEvent.keyDown(track0, { key: 'ArrowDown' });

    // onTrackNavigateVertical focuses the target track inside a
    // setTimeout(0) — wait for it rather than asserting synchronously.
    await waitFor(() => {
      expect(document.activeElement).toBe(trackEl(container, 1));
    });
  });
});

// ---------------------------------------------------------------------------
// Row 4: Cmd+ArrowDown -> track order changes; releasing Meta dispatches
// overlap resolution.
// Seam: useTrackKeyboardHandlers reorder + useCmdArrowMove keyup seam +
// pendingClipMoveResolution singleton.
// DOM evidence: the moved clip's `data-track-index` attribute (its
// wrapper is re-rendered under the destination track's TrackNew instance)
// for the reorder half; the trimmed neighbor's wrapper `style.width`
// (duration * pixelsPerSecond, pixelsPerSecond=100 default) for the
// overlap-resolution half — mirrors useCmdArrowMove.test.tsx's own
// duration assertion.
//
// The gesture is driven from the TRACK CONTAINER (not the clip) with
// `wasContainerFocused=false` — set via the same `data-focus-from-nav`
// attribute onTrackNavigateVertical stamps before an arrow-nav focus — so
// `onTrackReorder`'s "focused track has a selected clip" branch fires
// (useTrackKeyboardHandlers.ts), which is the literal "reorder" seam named
// in the design table and the one that arms pendingClipMoveResolution.
// ---------------------------------------------------------------------------

describe('Cmd+ArrowDown reorder — overlap is legal (2026-09-21)', () => {
  it('moves the selected clip to the next track; releasing Meta leaves the overlapped neighbor intact', async () => {
    const tracks: Track[] = [
      {
        id: 1,
        name: 'Track 1',
        // Selected clip — will be Cmd+ArrowDown'd onto track 2, landing at
        // 3..7s, which overlaps track 2's existing clip (0..5s).
        clips: [
          { id: 2, name: 'Clip 2', start: 3, duration: 4, envelopePoints: [], trimStart: 0, fullDuration: 4, selected: true },
        ],
      },
      {
        id: 2,
        name: 'Track 2',
        clips: [
          { id: 1, name: 'Clip 1', start: 0, duration: 5, envelopePoints: [], trimStart: 0, fullDuration: 5 },
        ],
      },
    ];
    const { container } = renderCanvas(tracks);

    const track0 = trackEl(container, 0);
    track0.setAttribute('data-focus-from-nav', '1');
    act(() => { track0.focus(); });

    fireEvent.keyDown(track0, { key: 'ArrowDown', metaKey: true });

    // Reorder half: clip 2 now lives under track index 1.
    await waitFor(() => {
      expect(clipEl(container, 2).getAttribute('data-track-index')).toBe('1');
    });

    // Both clips coexist — clip 1 keeps its original width.
    expect(clipEl(container, 1).style.width).toBe('500px');

    fireEvent.keyUp(document, { key: 'Meta' });

    // Releasing Meta only ends the keyboard-move hold. Overlap is legal:
    // clip 1 (0..5s) stays 500px wide alongside clip 2 (3..7s) — the
    // overlapping region is a crossfade, not an eviction.
    await waitFor(() => {
      expect(clipEl(container, 2).getAttribute('data-track-index')).toBe('1');
    });
    expect(clipEl(container, 1).style.width).toBe('500px');
  });
});

// ---------------------------------------------------------------------------
// Row 5: Keyboard trim -> clip duration attribute shrinks by the step.
// Seam: clipKeyboardEdit utils wired through CanvasTrackList (onClipTrim).
// DOM evidence: the clip wrapper's `style.width` (duration *
// pixelsPerSecond) shrinking by the 0.1s step * 100px/s = 10px.
// Keybinding (TrackNew.tsx clip onKeyDown): plain `[` -> right edge trims
// inward (shrinks) by 0.1s; confirmed against clipKeyboardEdit.test.ts's
// characterization of computeKeyboardTrim's right-edge shrink math.
// ---------------------------------------------------------------------------

describe('Keyboard trim — the T handle with the arrows (the bare brackets were freed, 2026-10-12)', () => {
  /** T twice = the RIGHT trim handle; ← shrinks that edge by the 0.1 s step */
  const shrinkRightEdge = (clip: HTMLElement) => {
    fireEvent.keyDown(clip, { key: 't', code: 'KeyT' });
    fireEvent.keyDown(document.activeElement!, { key: 't', code: 'KeyT' });
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowLeft' });
  };

  it('← on the right trim handle shrinks the focused clip by the 0.1s step', () => {
    const tracks: Track[] = [
      {
        id: 1,
        name: 'Track 1',
        clips: [
          { id: 1, name: 'Clip 1', start: 0, duration: 2, envelopePoints: [], trimStart: 0, fullDuration: 2 },
        ],
      },
    ];
    const { container } = renderCanvas(tracks);
    const clip = clipEl(container, 1);
    expect(clip.style.width).toBe('200px');
    act(() => { clip.focus(); });
    shrinkRightEdge(clip);
    expect(clip.style.width).toBe('190px');
  });

  it('on an UNSELECTED focused clip the handle trims that clip alone and DROPS the selection — nothing is selected after (2026-10-13; it selected the clip for an hour, and before that left the selection as it was)', () => {
    const tracks: Track[] = [
      {
        id: 1,
        name: 'Track 1',
        clips: [
          { id: 1, name: 'Clip 1', start: 0, duration: 2, envelopePoints: [], trimStart: 0, fullDuration: 2, selected: true },
          { id: 2, name: 'Clip 2', start: 3, duration: 2, envelopePoints: [], trimStart: 0, fullDuration: 2 },
        ],
      },
    ];
    const { container } = renderCanvas(tracks);
    const clip1 = clipEl(container, 1);
    const clip2 = clipEl(container, 2);
    act(() => { clip2.focus(); });
    shrinkRightEdge(clip2);
    expect(clip2.style.width).toBe('190px'); // the focused clip
    expect(clip1.style.width).toBe('200px'); // the previously selected one is untouched…
    // …and the edit dropped the selection: clip 1 no longer, clip 2 not either
    expect(clip2.querySelector('[data-selected="true"]')).toBeNull();
    expect(clip1.querySelector('[data-selected="true"]')).toBeNull();
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowLeft' });
    expect(clip2.style.width).toBe('180px');
    expect(clip1.style.width).toBe('200px');
  });

  it('on a SELECTED focused clip the handle trims every selected clip with it', () => {
    const tracks: Track[] = [
      {
        id: 1,
        name: 'Track 1',
        clips: [
          { id: 1, name: 'Clip 1', start: 0, duration: 2, envelopePoints: [], trimStart: 0, fullDuration: 2, selected: true },
          { id: 2, name: 'Clip 2', start: 3, duration: 2, envelopePoints: [], trimStart: 0, fullDuration: 2, selected: true },
          { id: 3, name: 'Clip 3', start: 6, duration: 2, envelopePoints: [], trimStart: 0, fullDuration: 2 },
        ],
      },
    ];
    const { container } = renderCanvas(tracks);
    act(() => { clipEl(container, 1).focus(); });
    shrinkRightEdge(clipEl(container, 1));
    expect(clipEl(container, 1).style.width).toBe('190px');
    expect(clipEl(container, 2).style.width).toBe('190px');
    expect(clipEl(container, 3).style.width).toBe('200px');
  });

  it('the bare bracket does nothing on a focused clip any more', () => {
    const tracks: Track[] = [
      { id: 1, name: 'Track 1', clips: [{ id: 1, name: 'Clip 1', start: 0, duration: 2, envelopePoints: [], trimStart: 0, fullDuration: 2 }] },
    ];
    const { container } = renderCanvas(tracks);
    const clip = clipEl(container, 1);
    act(() => { clip.focus(); });
    fireEvent.keyDown(clip, { key: '[' });
    fireEvent.keyDown(clip, { key: ']', metaKey: true });
    expect(clip.style.width).toBe('200px');
  });
});

// ---------------------------------------------------------------------------
// Row 6: Tab on a clip -> focus moves to the next clip (roving).
// Seam: TrackNew Tab-stepping (clip's own onKeyDown) under the real
// 'au4-tab-groups' accessibility profile.
// DOM evidence: document.activeElement after Tab.
// ---------------------------------------------------------------------------

describe('Tab roving between clips', () => {
  it('moves focus from clip 1 to clip 2', () => {
    const tracks: Track[] = [
      {
        id: 1,
        name: 'Track 1',
        clips: [
          { id: 1, name: 'Clip 1', start: 0, duration: 2, envelopePoints: [] },
          { id: 2, name: 'Clip 2', start: 3, duration: 2, envelopePoints: [] },
        ],
      },
    ];
    const { container } = renderCanvas(tracks);

    const clip1 = clipEl(container, 1);
    const clip2 = clipEl(container, 2);

    act(() => { clip1.focus(); });
    fireEvent.keyDown(clip1, { key: 'Tab' });

    expect(document.activeElement).toBe(clip2);
  });
});

// ---------------------------------------------------------------------------
// Label gestures own their clicks: selecting or dragging a label must not
// move the playhead. Seam: useContainerClick's label guard +
// labelDragTracker's post-release click window.
// ---------------------------------------------------------------------------

describe('Label clicks and the playhead', () => {
  it('clicking or dragging a label strap never moves the playhead', () => {
    const tracks: Track[] = [
      {
        id: 1,
        name: 'Labels',
        type: 'label',
        clips: [],
        labels: [{ id: 1, trackIndex: 0, text: 'chorus', startTime: 1, endTime: 2 }],
      },
    ];
    const { container } = renderCanvas(tracks);
    const probe = () =>
      (container.querySelector('[data-testid="tracks-state-probe"]') as HTMLElement).getAttribute('data-playhead');
    const bannerEl = container.querySelector('[data-label-banner="0-1"]') as HTMLElement;
    expect(bannerEl).toBeTruthy();
    expect(probe()).toBe('0');

    // Plain click on the strap: selects the label; playhead stays put.
    fireEvent.mouseDown(bannerEl, { clientX: 150, clientY: 30, detail: 1 });
    fireEvent.mouseUp(document);
    fireEvent.click(bannerEl, { clientX: 150, clientY: 30 });
    expect(probe()).toBe('0');

    // Drag the strap and release — the synthesized click after the drag
    // (landing on bare canvas here) must not move the playhead either.
    fireEvent.mouseDown(bannerEl, { clientX: 150, clientY: 30, detail: 1 });
    fireEvent.mouseMove(document, { clientX: 260, clientY: 30 });
    fireEvent.mouseUp(document);
    const pointerContainer = getPointerContainer(container);
    fireEvent.click(pointerContainer, { clientX: 260, clientY: 30 });
    expect(probe()).toBe('0');
  });
});

// ---------------------------------------------------------------------------
// Row N: a clip-header press BELOW A TRACK GROUP starts a clip drag, not a
// time selection. Seam: useClipMouseDown's y-walk vs core's row geometry.
// The walk used `height + gap` per row; every other walk adds the floors
// of the groups a row closes (rowGapAfter), so below a group the hit test
// drifted by one floor per closed group and a press low on a header read
// as the row above's body — a time selection (2026-10-01).
// ---------------------------------------------------------------------------

describe('Clip drag below a track group', () => {
  it('pressing low on a header under a closed group drags the clip (the walk includes the group floor)', async () => {
    const { trackIndexToY, GROUP_END_PAD } = await import('@audacity-ui/core');
    const { TOP_GAP, TRACK_GAP, DEFAULT_TRACK_HEIGHT } = await import('../constants/canvas');
    const tracks: Track[] = [
      { id: 10, name: 'Group', type: 'folder', clips: [] },
      { id: 1, name: 'In group', folderId: 10, clips: [{ id: 1, name: 'A', start: 0, duration: 2, envelopePoints: [], trimStart: 0, fullDuration: 2 }] },
      { id: 2, name: 'Plain', clips: [{ id: 2, name: 'B', start: 0, duration: 2, envelopePoints: [], trimStart: 0, fullDuration: 2 }] },
    ];
    const { container } = renderCanvas(tracks);
    const pointerContainer = getPointerContainer(container);
    stubZeroRect(pointerContainer);
    // The plain track's row, by the shared geometry — one group floor
    // below where a height+gap walk would put it
    const rowTop = trackIndexToY(2, tracks as never, TOP_GAP, TRACK_GAP, DEFAULT_TRACK_HEIGHT);
    expect(rowTop).toBe(TOP_GAP + 28 + TRACK_GAP + DEFAULT_TRACK_HEIGHT + TRACK_GAP + GROUP_END_PAD);
    // Press 18px into the 20px header: inside it, but past the drift
    const header = clipHeaderEl(container, 2);
    const leftBefore = parseInt(clipEl(container, 2).style.left, 10);
    fireEvent.mouseDown(header, { clientX: 60, clientY: rowTop + 18, button: 0 });
    fireEvent.mouseMove(document, { clientX: 120, clientY: rowTop + 18 });
    await waitFor(() => expect(parseInt(clipEl(container, 2).style.left, 10)).toBe(leftBefore + 60));
    fireEvent.mouseUp(document, { clientX: 120, clientY: rowTop + 18 });
    // A drag selects the clip it moves (2026-12-01)
    expect(isClipSelected(container, 2)).toBe(true);
  });
});
