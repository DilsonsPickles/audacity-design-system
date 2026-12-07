import { keepsItsArrowsWhilePlaying } from './playbackSeek';

/** Every toolbar a button can be clicked in: the docks, the title bar, the project bar */
const TOOLBARS = '.project-toolbar, .transport-toolbar, [data-toolbar-dock], .app-title-bar, [role="toolbar"]';

interface ArrowPress {
  key: string;
  target: EventTarget | null;
  metaKey: boolean;
  ctrlKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
}

/**
 * UP / DOWN AFTER A MOUSE CLICK ON A TOOLBAR BUTTON MOVE BETWEEN TRACKS
 * (2026-12-07, "previously we relied on down and up keys to move focus up
 * and down… what if the User hasn't tabbed onto the tracks?").
 *
 * A click on Play, Zoom in or any other toolbar button leaves the focus
 * on that button, and the toolbar's roving navigation then took the
 * arrows — Down walked Zoom in → Zoom out and the tracks never moved,
 * until something else was clicked. The seek keys' rule, for the other
 * pair of arrows: a toolbar keeps its arrows only when it was REACHED BY
 * KEYBOARD (Tab / F6).
 *
 * Never from a control that is driven with the arrows — the speed and
 * BPM readouts, a slider, a timecode, a text field, a dropdown — and
 * never a Cmd / Ctrl / Option chord (track height, clip moves). Shift
 * goes with it: the track range.
 */
export function arrowLeavesToolbarForTracks(e: ArrowPress, inputMode: 'mouse' | 'keyboard'): boolean {
  if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return false;
  if (e.metaKey || e.ctrlKey || e.altKey) return false;
  if (inputMode !== 'mouse') return false;
  const el = e.target instanceof Element ? e.target : null;
  if (!el?.closest(TOOLBARS)) return false;
  // A dropdown's trigger opens its list with the arrows
  if (el.closest('[aria-haspopup="listbox"], [aria-haspopup="menu"]')) return false;
  return !keepsItsArrowsWhilePlaying(el, 'mouse');
}
