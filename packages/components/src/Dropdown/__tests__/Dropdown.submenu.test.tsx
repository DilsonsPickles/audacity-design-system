import React from 'react';
import { render, cleanup, fireEvent, act } from '@testing-library/react';
import { describe, it, expect, afterEach, vi } from 'vitest';
import { ThemeProvider } from '../../ThemeProvider/ThemeProvider';
import { Dropdown, type DropdownOption } from '../Dropdown';

afterEach(cleanup);

// PARENT OPTIONS (2026-12-15, "perhaps each effect will be a parent menu
// item in the automation parameter picker?"): an option with `children` is
// a row that opens a list of its own beside it; only a child is a value.
const OPTIONS: DropdownOption[] = [
  { value: 'volume', label: 'Volume' },
  { value: 'pan', label: 'Pan' },
  { value: 'fx:1', label: 'Reverb', children: [{ value: 'fx:1:decay', label: 'Decay' }, { value: 'fx:1:wet', label: 'Wet/Dry' }] },
  { value: 'fx:2', label: 'Limiter', children: [{ value: 'fx:2:threshold', label: 'Threshold' }] },
];

function open(value?: string, onChange = vi.fn()) {
  const utils = render(<ThemeProvider><Dropdown options={OPTIONS} value={value} placeholder="Choose" onChange={onChange} /></ThemeProvider>);
  const trigger = utils.container.querySelector('.dropdown__trigger') as HTMLElement;
  fireEvent.click(trigger);
  return { ...utils, trigger, onChange };
}
const mainRows = () => Array.from(document.querySelectorAll<HTMLElement>('.dropdown__menu:not(.dropdown__menu--sub) > [role="option"]'));
const subRows = () => Array.from(document.querySelectorAll<HTMLElement>('.dropdown__menu--sub > [role="option"]'));
const row = (label: string) => mainRows().find((r) => r.querySelector('.dropdown__option-label')?.textContent === label || r.textContent === label)!;

describe('Dropdown — parent options', () => {
  it('the list shows the parents as rows that say they open a list; nothing beside them until one is pointed at', () => {
    open();
    expect(mainRows().map((r) => r.querySelector('.dropdown__option-label')?.textContent ?? r.textContent)).toEqual(['Volume', 'Pan', 'Reverb', 'Limiter']);
    expect(row('Reverb').getAttribute('aria-haspopup')).toBe('listbox');
    expect(row('Reverb').getAttribute('aria-expanded')).toBe('false');
    expect(row('Volume').getAttribute('aria-haspopup')).toBeNull();
    expect(subRows()).toHaveLength(0);
  });

  it('pointing at a parent opens its children beside it; picking one is the value, and everything closes', () => {
    const { onChange } = open();
    fireEvent.mouseEnter(row('Reverb'));
    expect(row('Reverb').getAttribute('aria-expanded')).toBe('true');
    expect(subRows().map((r) => r.textContent)).toEqual(['Decay', 'Wet/Dry']);
    fireEvent.click(subRows()[1]);
    expect(onChange).toHaveBeenCalledWith('fx:1:wet');
    expect(document.querySelector('.dropdown__menu')).toBeNull();
  });

  it('a click on a parent picks nothing: it opens its list and the dropdown stays open', () => {
    const { onChange } = open();
    fireEvent.click(row('Limiter'));
    expect(onChange).not.toHaveBeenCalled();
    expect(subRows().map((r) => r.textContent)).toEqual(['Threshold']);
  });

  it('pointing at another parent swaps the list; at a plain option, closes it after a moment', () => {
    vi.useFakeTimers();
    try {
      open();
      fireEvent.mouseEnter(row('Reverb'));
      fireEvent.mouseEnter(row('Limiter'));
      expect(subRows().map((r) => r.textContent)).toEqual(['Threshold']);
      fireEvent.mouseEnter(row('Pan'));
      // not at once: the pointer may be on its way across to the list
      expect(subRows()).toHaveLength(1);
      act(() => { vi.advanceTimersByTime(300); });
      expect(subRows()).toHaveLength(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it('the trigger names a chosen child with its parent, and the list marks both', () => {
    const { trigger } = open('fx:1:wet');
    expect(trigger.textContent).toContain('Reverb: Wet/Dry');
    expect(row('Reverb').classList.contains('dropdown__option--selected')).toBe(true);
    fireEvent.mouseEnter(row('Reverb'));
    expect(subRows()[1].getAttribute('aria-selected')).toBe('true');
    expect(subRows()[0].getAttribute('aria-selected')).toBe('false');
  });

  it('the keyboard: → opens a parent\'s list, ↑ ↓ move in it, Enter picks, ← comes back out', () => {
    const { container, onChange } = open();
    const root = container.querySelector('.dropdown') as HTMLElement;
    fireEvent.keyDown(root, { key: 'ArrowDown' });
    fireEvent.keyDown(root, { key: 'ArrowDown' });
    // on Reverb
    fireEvent.keyDown(root, { key: 'ArrowRight' });
    expect(subRows().map((r) => r.textContent)).toEqual(['Decay', 'Wet/Dry']);
    expect(subRows()[0].classList.contains('dropdown__option--hover')).toBe(true);
    fireEvent.keyDown(root, { key: 'ArrowLeft' });
    expect(subRows()).toHaveLength(0);
    expect(document.querySelector('.dropdown__menu')).not.toBeNull();
    // Enter on a parent opens it too
    fireEvent.keyDown(root, { key: 'Enter' });
    fireEvent.keyDown(root, { key: 'ArrowDown' });
    fireEvent.keyDown(root, { key: 'Enter' });
    expect(onChange).toHaveBeenCalledWith('fx:1:wet');
  });

  it('Escape closes the child list first, then the dropdown', () => {
    const { container } = open();
    const root = container.querySelector('.dropdown') as HTMLElement;
    fireEvent.mouseEnter(row('Reverb'));
    fireEvent.keyDown(root, { key: 'Escape' });
    expect(subRows()).toHaveLength(0);
    expect(document.querySelector('.dropdown__menu')).not.toBeNull();
    fireEvent.keyDown(root, { key: 'Escape' });
    expect(document.querySelector('.dropdown__menu')).toBeNull();
  });
});
