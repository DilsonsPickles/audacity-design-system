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
    expect(items()).toEqual(['Automate Wet/Dry']);
    fireEvent.click(item('Automate Wet/Dry'));
    expect(onAutomate).toHaveBeenCalledWith('wet');
    expect(document.querySelector('.context-menu-item')).toBeNull();
    fireEvent.contextMenu(knobBox(container, 'preDelay'));
    expect(items()).toEqual(['Automate Pre-Delay']);
    fireEvent.click(item('Automate Pre-Delay'));
    expect(onAutomate).toHaveBeenLastCalledWith('preDelay');
  });

  it('a parameter already automated says so instead: its lane is shown, not a second one made', () => {
    const onAutomate = vi.fn();
    const { container } = render(<ThemeProvider><ReverbEffect onAutomate={onAutomate} automated={{ wet: 0.4 }} /></ThemeProvider>);
    fireEvent.contextMenu(knobBox(container, 'wet'));
    expect(items()).toEqual(['Show Wet/Dry automation']);
    fireEvent.click(item('Show Wet/Dry automation'));
    expect(onAutomate).toHaveBeenCalledWith('wet');
  });

  it('with no host for it (the master\'s effects) a right-click opens nothing', () => {
    const { container } = render(<ThemeProvider><ReverbEffect /></ThemeProvider>);
    fireEvent.contextMenu(knobBox(container, 'wet'));
    expect(document.querySelector('.context-menu-item')).toBeNull();
  });
});
