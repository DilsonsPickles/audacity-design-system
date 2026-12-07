import { render, fireEvent, cleanup } from '@testing-library/react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import React from 'react';
import { BpmStepper } from '../BpmStepper';
import { ThemeProvider } from '../../ThemeProvider/ThemeProvider';

afterEach(cleanup);

function mount(value = 120) {
  const onChange = vi.fn();
  const utils = render(<ThemeProvider><BpmStepper value={value} onChange={onChange} /></ThemeProvider>);
  const root = utils.container.querySelector('.bpm-stepper') as HTMLElement;
  return { ...utils, root, onChange, chevron: root.querySelector('[data-bpm-menu-button]') as HTMLButtonElement };
}
const items = () => [...document.body.querySelectorAll('.value-context-menu .context-menu-item')].map((el) => el.querySelector('.context-menu-item-label')?.textContent);

describe('BpmStepper — a CHEVRON ON THE RIGHT, no stepper arrows (2026-12-08, "both bpm and speed lose their stepper icons and have the chevron on the right")', () => {
  it('has no up/down arrows', () => {
    const { root } = mount();
    expect(root.querySelector('.bpm-stepper__arrow')).toBeNull();
    expect(root.querySelector('.bpm-stepper__arrows')).toBeNull();
  });

  it('its last section is a chevron button that says it opens a menu', () => {
    const { root, chevron } = mount();
    expect(chevron).not.toBeNull();
    expect(chevron.tagName).toBe('BUTTON');
    expect(chevron.getAttribute('aria-label')).toBe('Tempo options');
    expect(chevron.getAttribute('aria-haspopup')).toBe('menu');
    expect(root.lastElementChild).toBe(chevron);
  });

  it('a press opens the right-click menu under it and changes nothing', () => {
    const { chevron, onChange } = mount();
    fireEvent.click(chevron);
    expect(items()).toEqual(['Enter value…', 'Reset to 120 bpm']);
    expect(chevron.getAttribute('aria-expanded')).toBe('true');
    expect(onChange).not.toHaveBeenCalled();
  });

  it('the keys still step: ↑ ↓ by one', () => {
    const { root, onChange } = mount(120);
    fireEvent.keyDown(root, { key: 'ArrowUp' });
    expect(onChange).toHaveBeenLastCalledWith(121);
    fireEvent.keyDown(root, { key: 'ArrowDown' });
    expect(onChange).toHaveBeenLastCalledWith(119);
  });
});
