import { render, fireEvent, cleanup, act } from '@testing-library/react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import React from 'react';
import { VarispeedTimecode, formatVarispeedDigits3 } from '../VarispeedTimecode';
import { ThemeProvider } from '../../ThemeProvider/ThemeProvider';

afterEach(cleanup);

function mount(speed = 1) {
  const onChange = vi.fn();
  const utils = render(
    <ThemeProvider>
      <VarispeedTimecode speed={speed} enabled={speed !== 1} onChange={onChange} />
    </ThemeProvider>,
  );
  const root = utils.container.querySelector('[data-varispeed-timecode]') as HTMLElement;
  return { ...utils, root, onChange };
}

describe('VarispeedTimecode — play-at-speed as a timecode (2026-11-11)', () => {
  it('pads the percent to three digits so the face never changes width', () => {
    expect(formatVarispeedDigits3(0.01)).toBe('001');
    expect(formatVarispeedDigits3(0.75)).toBe('075');
    expect(formatVarispeedDigits3(1)).toBe('100');
    expect(formatVarispeedDigits3(3)).toBe('300');
  });

  it('reads "Speed", the digits, then "%", in the timecode unit type', () => {
    const { root } = mount(0.5);
    expect(root.querySelector('.timecode-unit[data-unit="speed"]')?.textContent).toBe('Speed');
    expect(root.querySelector('.varispeed-timecode__digits')?.textContent).toBe('050');
    expect(root.querySelector('.timecode-unit[data-unit="percent"]')?.textContent).toBe('%');
    expect(root.getAttribute('aria-valuetext')).toBe('50%');
  });

  it('the arrows step a tenth; ↑ ↓ a tenth, Shift a hundredth', () => {
    const { root, onChange } = mount(1);
    fireEvent.pointerDown(root.querySelector('.bpm-stepper__arrow--up')!);
    fireEvent.pointerUp(root.querySelector('.bpm-stepper__arrow--up')!);
    expect(onChange).toHaveBeenLastCalledWith(1.1);
    fireEvent.keyDown(root, { key: 'ArrowDown' });
    expect(onChange).toHaveBeenLastCalledWith(0.9);
    fireEvent.keyDown(root, { key: 'ArrowUp', shiftKey: true });
    expect(onChange).toHaveBeenLastCalledWith(1.01);
  });

  it('a click on a digit edits that digit: 0–9 set it and move on, ↑ wraps it', () => {
    const { root, onChange } = mount(1);
    const cells = root.querySelectorAll('.timecode-digit');
    expect(cells).toHaveLength(3);
    fireEvent.click(cells[1]);
    expect(cells[1].getAttribute('data-state')).toBe('active');
    fireEvent.keyDown(window, { key: '7' });
    expect(onChange).toHaveBeenLastCalledWith(1.7);
    expect(cells[2].getAttribute('data-state')).toBe('active');
    fireEvent.keyDown(window, { key: 'ArrowUp' });
    expect(onChange).toHaveBeenLastCalledWith(1.71); // 170 → its last digit up
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(cells[2].getAttribute('data-state')).toBe('default');
  });

  it('a double-click on the face types a percent; Enter commits it, clamped', async () => {
    const { root, onChange } = mount(1);
    fireEvent.doubleClick(root.querySelector('[data-varispeed-display]')!);
    const input = root.querySelector('.bpm-stepper__input') as HTMLInputElement;
    fireEvent.change(input, { target: { value: '75' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(onChange).toHaveBeenLastCalledWith(0.75);
    fireEvent.doubleClick(root.querySelector('[data-varispeed-display]')!);
    const again = root.querySelector('.bpm-stepper__input') as HTMLInputElement;
    fireEvent.change(again, { target: { value: '999' } });
    await act(async () => { fireEvent.keyDown(again, { key: 'Enter' }); });
    expect(onChange).toHaveBeenLastCalledWith(3);
  });

  it('"Speed" is only a name: a click on it changes nothing (2026-12-07, "remove Speed click functionality"; it was the 0 key from 2026-11-11)', () => {
    const { root, onChange } = mount(0.5);
    const label = root.querySelector('[data-varispeed-label]') as HTMLElement;
    fireEvent.click(label, { detail: 1 });
    fireEvent.click(label, { detail: 2 });
    expect(onChange).not.toHaveBeenCalled();
    expect(getComputedStyle(label).cursor).not.toBe('pointer');
    expect(label.className).not.toMatch(/__toggle/);
  });
});

describe('VarispeedTimecode — NO LAMP (2026-12-07, "I don\'t want Speed to change colour when it\'s live")', () => {
  it('marks itself active off 100% for hosts and tests, and carries no lamp colour', () => {
    const on = render(<ThemeProvider><VarispeedTimecode speed={0.5} enabled onChange={() => {}} /></ThemeProvider>);
    const root = on.container.querySelector('[data-varispeed-timecode]') as HTMLElement;
    expect(root.getAttribute('data-varispeed-active')).toBe('true');
    expect(root.style.getPropertyValue('--varispeed-lamp')).toBe('');
    cleanup();
    const off = render(<ThemeProvider><VarispeedTimecode speed={1} enabled={false} onChange={() => {}} /></ThemeProvider>);
    expect(off.container.querySelector('[data-varispeed-timecode]')?.hasAttribute('data-varispeed-active')).toBe(false);
  });
});

describe('VarispeedTimecode — a CARET ON THE LEFT opens the control\'s menu (2026-12-07: "Preserve pitch" lived only behind a right-click nobody remembered)', () => {
  const withPitch = (onPreservePitchChange = vi.fn(), onChange = vi.fn()) => {
    const { container } = render(
      <ThemeProvider>
        <VarispeedTimecode speed={0.5} enabled onChange={onChange} preservePitch={false} onPreservePitchChange={onPreservePitchChange} />
      </ThemeProvider>,
    );
    const root = container.querySelector('[data-varispeed-timecode]') as HTMLElement;
    return { root, caret: root.querySelector('[data-varispeed-menu-button]') as HTMLButtonElement, onPreservePitchChange, onChange };
  };
  const items = () => [...document.body.querySelectorAll('.context-menu-item')].map((el) => el.querySelector('.context-menu-item-label')?.textContent ?? el.textContent);

  it('is the control\'s first part, before "Speed", a button that says it opens a menu', () => {
    const { root, caret } = withPitch();
    expect(caret).not.toBeNull();
    expect(caret.tagName).toBe('BUTTON');
    expect(caret.getAttribute('aria-haspopup')).toBe('menu');
    expect(caret.getAttribute('aria-label')).toBe('Playback speed options');
    const order = [...root.querySelectorAll('[data-varispeed-menu-button], [data-varispeed-label]')];
    expect(order[0]).toBe(caret);
  });

  it('a press opens the same menu the right-click does, under the caret', () => {
    const { caret } = withPitch();
    expect(items()).toEqual([]);
    fireEvent.click(caret);
    expect(items()).toContain('Keep pitch');
    expect(caret.getAttribute('aria-expanded')).toBe('true');
  });

  it('a press on the caret changes nothing on its own: not the speed, not the 100% toggle', () => {
    const { caret, onChange } = withPitch();
    fireEvent.click(caret);
    expect(onChange).not.toHaveBeenCalled();
  });

  it('the right-click still opens the menu too', () => {
    const { root } = withPitch();
    fireEvent.contextMenu(root);
    expect(items()).toContain('Keep pitch');
  });
});

describe('VarispeedTimecode — THE MENU LEADS WITH THE PITCH CHOICE (2026-12-07, "reorder the menu around the pitch choice")', () => {
  const open = (preservePitch: boolean, onPreservePitchChange = vi.fn()) => {
    const { container } = render(
      <ThemeProvider>
        <VarispeedTimecode speed={0.5} enabled onChange={() => {}} preservePitch={preservePitch} onPreservePitchChange={onPreservePitchChange} />
      </ThemeProvider>,
    );
    fireEvent.click(container.querySelector('[data-varispeed-menu-button]')!);
    const menu = document.body.querySelector('.value-context-menu') as HTMLElement;
    const row = (label: string) => [...menu.querySelectorAll('.context-menu-item')].find((el) => el.querySelector('.context-menu-item-label')?.textContent === label) as HTMLElement;
    const checked = (label: string) => (row(label).querySelector('.context-menu-item-checkmark')?.children.length ?? 0) > 0;
    return { menu, row, checked, onPreservePitchChange };
  };

  it('two named choices first, then a divider, then the value items', () => {
    const { menu } = open(false);
    const parts = [...menu.querySelectorAll('.context-menu-item, .context-menu-separator')].map((el) =>
      el.classList.contains('context-menu-separator') ? '—' : el.querySelector('.context-menu-item-label')?.textContent);
    expect(parts).toEqual(['Keep pitch', 'Pitch follows speed (tape)', '—', 'Enter value…', 'Reset to 100%']);
  });

  it('exactly one choice is checked: the one in force', () => {
    const off = open(false);
    expect(off.checked('Pitch follows speed (tape)')).toBe(true);
    expect(off.checked('Keep pitch')).toBe(false);
    cleanup();
    const on = open(true);
    expect(on.checked('Keep pitch')).toBe(true);
    expect(on.checked('Pitch follows speed (tape)')).toBe(false);
  });

  it('picking a choice sets it; picking the one already in force changes nothing', () => {
    const off = open(false);
    fireEvent.click(off.row('Pitch follows speed (tape)'));
    expect(off.onPreservePitchChange).not.toHaveBeenCalled();
    cleanup();
    const again = open(false);
    fireEvent.click(again.row('Keep pitch'));
    expect(again.onPreservePitchChange).toHaveBeenCalledWith(true);
    cleanup();
    const on = open(true);
    fireEvent.click(on.row('Pitch follows speed (tape)'));
    expect(on.onPreservePitchChange).toHaveBeenCalledWith(false);
  });

  it('with no host for the setting there are no choices, and no divider', () => {
    const { container } = render(<ThemeProvider><VarispeedTimecode speed={1} enabled={false} onChange={() => {}} /></ThemeProvider>);
    fireEvent.contextMenu(container.querySelector('[data-varispeed-timecode]')!);
    const menu = document.body.querySelector('.value-context-menu') as HTMLElement;
    expect(menu.textContent).not.toContain('Keep pitch');
    expect(menu.querySelector('.context-menu-separator')).toBeNull();
  });
});

describe('VarispeedTimecode — Space is Play, not typing (2026-11-11)', () => {
  it('Space on the focused control opens nothing and is left to the app; Enter types', () => {
    const { container } = render(<ThemeProvider><VarispeedTimecode speed={0.5} enabled onChange={() => {}} /></ThemeProvider>);
    const root = container.querySelector('[data-varispeed-timecode]') as HTMLElement;
    const space = new KeyboardEvent('keydown', { key: ' ', bubbles: true, cancelable: true });
    root.dispatchEvent(space);
    expect(space.defaultPrevented).toBe(false);
    expect(root.querySelector('.bpm-stepper__input')).toBeNull();
    fireEvent.keyDown(root, { key: 'Enter' });
    expect(root.querySelector('.bpm-stepper__input')).not.toBeNull();
  });
});
