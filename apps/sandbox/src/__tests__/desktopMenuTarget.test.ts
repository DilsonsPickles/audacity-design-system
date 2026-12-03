import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';

// The desktop shell's menu bar (2026-12-03): a command goes to the MAIN
// window of whichever window is in front — a popout (Plot spectrum, the
// analyzer, a floating panel, a dropdown's list) has no menu bridge, so a
// command sent to it did nothing.
const { menuTargetWindow } = createRequire(import.meta.url)('../../../desktop/src/menuTarget.cjs');

interface FakeWindow { name: string; destroyed?: boolean; parent?: FakeWindow; getParentWindow(): FakeWindow | null; isDestroyed(): boolean }
const win = (name: string, parent?: FakeWindow, destroyed = false): FakeWindow => ({
  name, parent, destroyed,
  getParentWindow() { return this.parent ?? null; },
  isDestroyed() { return !!this.destroyed; },
});

describe('the desktop menu bar\'s target window', () => {
  const main = win('main');
  const second = win('second main');
  const popout = win('Plot spectrum', main);
  const list = win('a dropdown in the popout', popout);

  it('a focused main window takes its own commands', () => {
    expect(menuTargetWindow(main, [popout, main, second])).toBe(main);
    expect(menuTargetWindow(second, [popout, main, second])).toBe(second);
  });

  it('a focused popout hands the command to the main window it belongs to, however deep', () => {
    expect(menuTargetWindow(popout, [popout, main, second])).toBe(main);
    expect(menuTargetWindow(list, [list, popout, main])).toBe(main);
  });

  it('with no window in front, a main window is found — never a popout that happens to be listed first', () => {
    expect(menuTargetWindow(undefined, [popout, main])).toBe(main);
    expect(menuTargetWindow(null, [list, popout, main])).toBe(main);
  });

  it('a window that is gone is passed over; no windows, no target', () => {
    const gone = win('closed', undefined, true);
    expect(menuTargetWindow(gone, [gone, popout, main])).toBe(main);
    expect(menuTargetWindow(undefined, [])).toBeNull();
    // a popout whose main window is gone has nowhere to send it
    const orphan = win('orphan', gone);
    expect(menuTargetWindow(orphan, [orphan])).toBeNull();
  });
});
