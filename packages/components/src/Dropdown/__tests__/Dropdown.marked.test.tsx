import React from 'react';
import { render, cleanup, fireEvent } from '@testing-library/react';
import { describe, it, expect, afterEach } from 'vitest';
import { ThemeProvider } from '../../ThemeProvider/ThemeProvider';
import { Dropdown, type DropdownOption } from '../Dropdown';

afterEach(cleanup);

// A PIP ON AN OPTION (2026-12-16, "Can we add a little pip next to the
// parameters that have been automated?"): an option marked by its host
// wears a small dot after its label; a parent row wears one when any of its
// children does.
const OPTIONS: DropdownOption[] = [
  { value: 'volume', label: 'Volume', marked: true },
  { value: 'pan', label: 'Pan' },
  { value: 'fx:1', label: 'Reverb', children: [{ value: 'fx:1:decay', label: 'Decay' }, { value: 'fx:1:wet', label: 'Wet/Dry', marked: true }] },
  { value: 'fx:2', label: 'Limiter', children: [{ value: 'fx:2:threshold', label: 'Threshold' }] },
];

function open(markLabel?: string) {
  const utils = render(<ThemeProvider><Dropdown options={OPTIONS} value="pan" markLabel={markLabel} onChange={() => {}} /></ThemeProvider>);
  fireEvent.click(utils.container.querySelector('.dropdown__trigger') as HTMLElement);
  return utils;
}
const mainRows = () => Array.from(document.querySelectorAll<HTMLElement>('.dropdown__menu:not(.dropdown__menu--sub) > [role="option"]'));
const subRows = () => Array.from(document.querySelectorAll<HTMLElement>('.dropdown__menu--sub > [role="option"]'));
const pip = (row: HTMLElement) => row.querySelector('.dropdown__option-pip');

describe('Dropdown — marked options', () => {
  it('a marked option wears a pip after its label; an unmarked one does not; the labels read as before', () => {
    open();
    const [volume, pan] = mainRows();
    expect(pip(volume)).toBeTruthy();
    expect(pip(pan)).toBeNull();
    expect(volume.textContent).toBe('Volume');
    expect(pip(volume)!.getAttribute('aria-hidden')).toBe('true');
  });

  it('a parent wears one when any of its children is marked, and the child wears its own', () => {
    open();
    const [, , reverb, limiter] = mainRows();
    expect(pip(reverb)).toBeTruthy();
    expect(pip(limiter)).toBeNull();
    // The pip sits with the label, not out by the arrow
    expect(reverb.querySelector('.dropdown__option-label')!.contains(pip(reverb))).toBe(true);
    fireEvent.click(reverb);
    const [decay, wet] = subRows();
    expect(pip(decay)).toBeNull();
    expect(pip(wet)).toBeTruthy();
    expect(wet.textContent).toBe('Wet/Dry');
  });

  it('with a word for the mark, a screen reader hears it on the marked rows alone', () => {
    open('automated');
    const [volume, pan, reverb] = mainRows();
    expect(volume.getAttribute('aria-label')).toBe('Volume, automated');
    expect(pan.getAttribute('aria-label')).toBeNull();
    expect(reverb.getAttribute('aria-label')).toBe('Reverb, automated');
  });
});
