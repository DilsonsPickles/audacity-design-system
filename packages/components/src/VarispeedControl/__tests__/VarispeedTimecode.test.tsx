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

  it('no stepper arrows (2026-12-08); ↑ ↓ on the focused control step a tenth, Shift a hundredth', () => {
    const { root, onChange } = mount(1);
    expect(root.querySelector('.bpm-stepper__arrow')).toBeNull();
    fireEvent.keyDown(root, { key: 'ArrowUp' });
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

  it('a click on "Speed" is not the 100% toggle (2026-12-07, "remove Speed click functionality"; it was the 0 key from 2026-11-11)', () => {
    const { root, onChange } = mount(0.5);
    const label = root.querySelector('[data-varispeed-label]') as HTMLElement;
    fireEvent.click(label, { detail: 1 });
    fireEvent.click(label, { detail: 2 });
    expect(onChange).not.toHaveBeenCalled();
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

describe('VarispeedTimecode — a CHEVRON ON THE RIGHT opens the menu (2026-12-08, "both bpm and speed lose their stepper icons and have the chevron on the right")', () => {
  const withPitch = (onPreservePitchChange = vi.fn(), onChange = vi.fn()) => {
    const { container } = render(
      <ThemeProvider>
        <VarispeedTimecode speed={0.5} enabled onChange={onChange} preservePitch={false} onPreservePitchChange={onPreservePitchChange} />
      </ThemeProvider>,
    );
    const root = container.querySelector('[data-varispeed-timecode]') as HTMLElement;
    return { root, button: root.querySelector('[data-varispeed-menu-button]') as HTMLButtonElement, onPreservePitchChange, onChange };
  };
  const items = () => [...document.body.querySelectorAll('.context-menu-item')].map((el) => el.querySelector('.context-menu-item-label')?.textContent ?? el.textContent);

  it('the last section is the chevron, a button that says it opens a menu', () => {
    const { root, button } = withPitch();
    expect(button).not.toBeNull();
    expect(button.tagName).toBe('BUTTON');
    expect(button.getAttribute('aria-haspopup')).toBe('menu');
    expect(button.getAttribute('aria-label')).toBe('Playback speed options');
    expect(root.lastElementChild).toBe(button);
    expect(root.querySelectorAll('[data-varispeed-menu-button]')).toHaveLength(1);
  });

  it('"Speed" is a name again, in the number\'s section — no seam between them, only before the chevron (2026-12-08, "divider still there")', () => {
    const { root } = withPitch();
    const label = root.querySelector('[data-varispeed-label]') as HTMLElement;
    const display = root.querySelector('[data-varispeed-display]') as HTMLElement;
    expect(label.tagName).not.toBe('BUTTON');
    expect(label.querySelector('[data-varispeed-caret]')).toBeNull();
    expect(label.parentElement).toBe(display);
    expect(display.firstElementChild).toBe(label);
    const sections = [...root.children].filter((el) => !el.classList.contains('value-context-menu'));
    expect(sections).toHaveLength(2);
  });

  it('a press opens the same menu the right-click does', () => {
    const { button } = withPitch();
    expect(items()).toEqual([]);
    fireEvent.click(button);
    expect(items()).toContain('Preserve pitch');
    expect(button.getAttribute('aria-expanded')).toBe('true');
  });

  it('a press changes nothing on its own; a double-click on it opens no text field', () => {
    const { root, button, onChange } = withPitch();
    fireEvent.click(button, { detail: 1 });
    fireEvent.doubleClick(button);
    expect(onChange).not.toHaveBeenCalled();
    expect(root.querySelector('.bpm-stepper__input')).toBeNull();
  });

  it('the right-click still opens the menu too', () => {
    const { root } = withPitch();
    fireEvent.contextMenu(root);
    expect(items()).toContain('Preserve pitch');
  });
});

describe('VarispeedTimecode — THE MENU LEADS WITH A "Preserve pitch" TOGGLE (2026-12-07, "why can\'t it just be a toggle?")', () => {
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

  it('the speeds first, then the pitch toggle, then Enter value… (100% is a speed, so no "Reset to 100%")', () => {
    const { menu } = open(false);
    const parts = [...menu.querySelectorAll('.context-menu-item, .context-menu-separator')].map((el) =>
      el.classList.contains('context-menu-separator') ? '—' : el.querySelector('.context-menu-item-label')?.textContent);
    // one divider, between the speeds and the pitch toggle (2026-12-08, "remove the divider")
    expect(parts).toEqual(['25%', '50%', '75%', '100%', '200%', '—', 'Preserve pitch', 'Enter value…']);
  });

  it('checked while the preference is on, and a press turns it over', () => {
    const off = open(false);
    expect(off.checked('Preserve pitch')).toBe(false);
    fireEvent.click(off.row('Preserve pitch'));
    expect(off.onPreservePitchChange).toHaveBeenCalledWith(true);
    cleanup();
    const on = open(true);
    expect(on.checked('Preserve pitch')).toBe(true);
    fireEvent.click(on.row('Preserve pitch'));
    expect(on.onPreservePitchChange).toHaveBeenCalledWith(false);
  });

  it('with no host for the setting there is no toggle: the speeds, then Enter value…, no divider', () => {
    const { container } = render(<ThemeProvider><VarispeedTimecode speed={1} enabled={false} onChange={() => {}} /></ThemeProvider>);
    fireEvent.contextMenu(container.querySelector('[data-varispeed-timecode]')!);
    const menu = document.body.querySelector('.value-context-menu') as HTMLElement;
    expect(menu.textContent).not.toContain('Preserve pitch');
    expect(menu.querySelectorAll('.context-menu-separator')).toHaveLength(0);
  });
});

describe('VarispeedTimecode — THE MENU OFFERS SPEEDS: 25, 50, 75, 100, 200% (2026-12-08)', () => {
  const openAt = (speed: number, onChange = vi.fn()) => {
    const { container } = render(<ThemeProvider><VarispeedTimecode speed={speed} enabled={speed !== 1} onChange={onChange} /></ThemeProvider>);
    fireEvent.click(container.querySelector('[data-varispeed-menu-button]')!);
    const menu = document.body.querySelector('.value-context-menu') as HTMLElement;
    const row = (label: string) => [...menu.querySelectorAll('.context-menu-item')].find((el) => el.querySelector('.context-menu-item-label')?.textContent === label) as HTMLElement;
    const checked = () => [...menu.querySelectorAll('.context-menu-item')].filter((el) => (el.querySelector('.context-menu-item-checkmark')?.children.length ?? 0) > 0).map((el) => el.querySelector('.context-menu-item-label')?.textContent);
    return { row, checked, onChange };
  };

  it('the speed in use is checked; one between them checks none', () => {
    expect(openAt(1).checked()).toEqual(['100%']);
    cleanup();
    expect(openAt(0.5).checked()).toEqual(['50%']);
    cleanup();
    expect(openAt(0.87).checked()).toEqual([]);
  });

  it('a pick sets that speed', () => {
    const { row, onChange } = openAt(1);
    fireEvent.click(row('25%'));
    expect(onChange).toHaveBeenCalledWith(0.25);
    cleanup();
    const again = openAt(0.5);
    fireEvent.click(again.row('200%'));
    expect(again.onChange).toHaveBeenCalledWith(2);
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
