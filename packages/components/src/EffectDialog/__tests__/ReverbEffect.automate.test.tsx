import React from 'react';
import { render, cleanup, fireEvent } from '@testing-library/react';
import { describe, it, expect, afterEach, vi } from 'vitest';
import { ThemeProvider } from '../../ThemeProvider/ThemeProvider';
import { ReverbEffect } from '../effects/ReverbEffect';

afterEach(cleanup);

// 2026-12-15, "we need to be able to open an effect, right click a
// parameter and automate that"
describe('ReverbEffect — right-click a knob to automate it', () => {
  const knobBox = (c: HTMLElement, id: string) => c.querySelector(`[data-reverb-knob="${id}"]`) as HTMLElement;
  const items = () => Array.from(document.querySelectorAll('.context-menu-item')).map((i) => i.querySelector('.context-menu-item-label')?.textContent);
  const item = (label: string) => Array.from(document.querySelectorAll('.context-menu-item')).find((i) => i.querySelector('.context-menu-item-label')?.textContent === label) as HTMLElement;

  it('a right-click on a knob offers to automate THAT parameter, and says which', () => {
    const onAutomate = vi.fn();
    const { container } = render(<ThemeProvider><ReverbEffect onAutomate={onAutomate} /></ThemeProvider>);
    fireEvent.contextMenu(knobBox(container, 'wet'));
    expect(items()).toEqual(['Automate Wet/Dry', 'Enter value…', 'Reset to 100%']);
    fireEvent.click(item('Automate Wet/Dry'));
    expect(onAutomate).toHaveBeenCalledWith('wet');
    expect(document.querySelector('.context-menu-item')).toBeNull();
    fireEvent.contextMenu(knobBox(container, 'preDelay'));
    expect(items()).toEqual(['Automate Pre-Delay', 'Enter value…', 'Reset to 10 ms']);
    fireEvent.click(item('Automate Pre-Delay'));
    expect(onAutomate).toHaveBeenLastCalledWith('preDelay');
  });

  it('a parameter already automated says so instead: its lane is shown, not a second one made', () => {
    const onAutomate = vi.fn();
    const { container } = render(<ThemeProvider><ReverbEffect onAutomate={onAutomate} automated={{ wet: 0.4 }} /></ThemeProvider>);
    fireEvent.contextMenu(knobBox(container, 'wet'));
    expect(items()).toEqual(['Show Wet/Dry automation', 'Enter value…', 'Reset to 100%']);
    fireEvent.click(item('Show Wet/Dry automation'));
    expect(onAutomate).toHaveBeenCalledWith('wet');
  });

  it('with no host for it (the master\'s effects) the menu has no Automate item', () => {
    const { container } = render(<ThemeProvider><ReverbEffect /></ThemeProvider>);
    fireEvent.contextMenu(knobBox(container, 'wet'));
    expect(items()).toEqual(['Enter value…', 'Reset to 100%']);
  });
});

// 2026-12-15, "I need 'Enter value' and 'Reset' on these controls like we
// have on other interactive controls"
describe('ReverbEffect — Enter value… and Reset on each knob', () => {
  const knobBox = (c: HTMLElement, id: string) => c.querySelector(`[data-reverb-knob="${id}"]`) as HTMLElement;
  const values = (c: HTMLElement) => Array.from(c.querySelectorAll('.reverb-effect__knob-value')).map((v) => v.textContent);
  const item = (label: string) => Array.from(document.querySelectorAll('.context-menu-item')).find((i) => i.querySelector('.context-menu-item-label')?.textContent === label) as HTMLElement;
  const field = () => document.querySelector('.dialog input') as HTMLInputElement;
  const apply = () => fireEvent.keyDown(field(), { key: 'Enter' });

  it('Reset puts the knob back to the effect\'s default and tells the host', () => {
    const onChange = vi.fn();
    const { container } = render(<ThemeProvider><ReverbEffect initialDecay={4} onChange={onChange} /></ThemeProvider>);
    expect(values(container)[0]).toBe('4.0s');
    fireEvent.contextMenu(knobBox(container, 'decay'));
    fireEvent.click(item('Reset to 1.5 s'));
    expect(values(container)[0]).toBe('1.5s');
    expect(onChange).toHaveBeenLastCalledWith({ decay: 1.5, preDelay: 0.01, wet: 1 });
  });

  it('Enter value… opens the value dialog in the knob\'s own unit; the number applies, clamped to its range', () => {
    const onChange = vi.fn();
    const { container } = render(<ThemeProvider><ReverbEffect onChange={onChange} /></ThemeProvider>);
    fireEvent.contextMenu(knobBox(container, 'preDelay'));
    fireEvent.click(item('Enter value…'));
    expect(document.querySelector('.dialog')?.textContent).toContain('Pre-Delay');
    expect(field().value).toBe('10 ms');
    fireEvent.change(field(), { target: { value: '250' } });
    apply();
    expect(values(container)[1]).toBe('250ms');
    expect(onChange).toHaveBeenLastCalledWith({ decay: 1.5, preDelay: 0.25, wet: 1 });
    // Wet/Dry is typed as a percentage, and cannot go past 100
    fireEvent.contextMenu(knobBox(container, 'wet'));
    fireEvent.click(item('Enter value…'));
    expect(field().value).toBe('100 %');
    fireEvent.change(field(), { target: { value: '140' } });
    apply();
    expect(values(container)[2]).toBe('100%');
    fireEvent.contextMenu(knobBox(container, 'wet'));
    fireEvent.click(item('Enter value…'));
    fireEvent.change(field(), { target: { value: '35' } });
    apply();
    expect(values(container)[2]).toBe('35%');
  });

  it('an automated knob\'s Enter value… and Reset are dimmed: the curve has the parameter', () => {
    const onChange = vi.fn();
    const { container } = render(<ThemeProvider><ReverbEffect automated={{ wet: 0.4 }} onChange={onChange} /></ThemeProvider>);
    fireEvent.contextMenu(knobBox(container, 'wet'));
    expect(item('Enter value…').getAttribute('aria-disabled')).toBe('true');
    expect(item('Reset to 100%').getAttribute('aria-disabled')).toBe('true');
    fireEvent.click(item('Reset to 100%'));
    expect(onChange).not.toHaveBeenCalled();
  });
});
