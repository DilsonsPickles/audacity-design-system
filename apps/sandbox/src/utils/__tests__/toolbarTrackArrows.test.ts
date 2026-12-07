import { describe, it, expect, afterEach } from 'vitest';
import { arrowLeavesToolbarForTracks } from '../toolbarTrackArrows';

afterEach(() => { document.body.innerHTML = ''; });

/** An element of `html` inside a toolbar, found by `selector` */
const inToolbar = (html: string, selector: string, toolbarClass = 'transport-toolbar'): Element => {
  document.body.innerHTML = `<div class="${toolbarClass}">${html}</div>`;
  return document.body.querySelector(selector)!;
};
const press = (target: Element | null, key = 'ArrowDown', mods: Partial<Record<'metaKey' | 'ctrlKey' | 'altKey' | 'shiftKey', boolean>> = {}) =>
  ({ key, target, metaKey: false, ctrlKey: false, altKey: false, shiftKey: false, ...mods });

describe('arrowLeavesToolbarForTracks: Up / Down after a MOUSE CLICK on a toolbar button move between tracks (2026-12-07, "what if the User hasn\'t tabbed onto the tracks?")', () => {
  it('a clicked toolbar button gives Up and Down to the tracks', () => {
    const button = inToolbar('<button>Zoom in</button>', 'button');
    expect(arrowLeavesToolbarForTracks(press(button, 'ArrowDown'), 'mouse')).toBe(true);
    expect(arrowLeavesToolbarForTracks(press(button, 'ArrowUp'), 'mouse')).toBe(true);
  });

  it('a toolbar reached BY KEYBOARD keeps them: they are its own navigation', () => {
    const button = inToolbar('<button>Zoom in</button>', 'button');
    expect(arrowLeavesToolbarForTracks(press(button), 'keyboard')).toBe(false);
  });

  it('every toolbar counts: a dock, the title bar, the project toolbar', () => {
    for (const cls of ['project-toolbar', 'app-title-bar']) {
      expect(arrowLeavesToolbarForTracks(press(inToolbar('<button>x</button>', 'button', cls)), 'mouse')).toBe(true);
    }
    document.body.innerHTML = '<div data-toolbar-dock="left"><button>x</button></div>';
    expect(arrowLeavesToolbarForTracks(press(document.querySelector('button')), 'mouse')).toBe(true);
  });

  it('Shift goes with it (the track range); Cmd, Ctrl and Option chords are other commands', () => {
    const button = inToolbar('<button>Zoom in</button>', 'button');
    expect(arrowLeavesToolbarForTracks(press(button, 'ArrowDown', { shiftKey: true }), 'mouse')).toBe(true);
    expect(arrowLeavesToolbarForTracks(press(button, 'ArrowDown', { metaKey: true }), 'mouse')).toBe(false);
    expect(arrowLeavesToolbarForTracks(press(button, 'ArrowDown', { ctrlKey: true }), 'mouse')).toBe(false);
    expect(arrowLeavesToolbarForTracks(press(button, 'ArrowDown', { altKey: true }), 'mouse')).toBe(false);
  });

  it('only Up and Down: Left and Right stay where they are', () => {
    const button = inToolbar('<button>Zoom in</button>', 'button');
    expect(arrowLeavesToolbarForTracks(press(button, 'ArrowLeft'), 'mouse')).toBe(false);
    expect(arrowLeavesToolbarForTracks(press(button, 'ArrowRight'), 'mouse')).toBe(false);
  });

  it('a control that is DRIVEN with the arrows keeps them: the speed and BPM readouts, a slider, a timecode, a text field, a dropdown', () => {
    expect(arrowLeavesToolbarForTracks(press(inToolbar('<div role="spinbutton" tabindex="0"></div>', '[role="spinbutton"]')), 'mouse')).toBe(false);
    expect(arrowLeavesToolbarForTracks(press(inToolbar('<div role="slider" tabindex="0"></div>', '[role="slider"]')), 'mouse')).toBe(false);
    expect(arrowLeavesToolbarForTracks(press(inToolbar('<div class="timecode"><span tabindex="0"></span></div>', 'span')), 'mouse')).toBe(false);
    expect(arrowLeavesToolbarForTracks(press(inToolbar('<input type="text" />', 'input')), 'mouse')).toBe(false);
    expect(arrowLeavesToolbarForTracks(press(inToolbar('<div role="combobox" tabindex="0"></div>', '[role="combobox"]')), 'mouse')).toBe(false);
    expect(arrowLeavesToolbarForTracks(press(inToolbar('<button aria-haspopup="listbox">Bar</button>', 'button')), 'mouse')).toBe(false);
  });

  it('anything outside a toolbar is not this rule\'s', () => {
    document.body.innerHTML = '<button>Elsewhere</button>';
    expect(arrowLeavesToolbarForTracks(press(document.querySelector('button')), 'mouse')).toBe(false);
    expect(arrowLeavesToolbarForTracks(press(null), 'mouse')).toBe(false);
  });
});
