import React from 'react';
import { render, cleanup, fireEvent } from '@testing-library/react';
import { describe, it, expect, afterEach, vi } from 'vitest';
import { ThemeProvider } from '../../ThemeProvider/ThemeProvider';
import { ReverbEffect } from '../effects/ReverbEffect';

afterEach(cleanup);

// CONTROLS FOLLOW THEIR AUTOMATION (2026-12-15, "I was expecting the pan
// knob … to move"): a knob whose parameter is automated shows the curve's
// value where the playhead is, and moves with it
describe('ReverbEffect — automated parameters', () => {
  const knob = (c: HTMLElement, id: string) => c.querySelector(`[data-reverb-knob="${id}"] [role="slider"]`) as HTMLElement;
  const values = (c: HTMLElement) => Array.from(c.querySelectorAll('.reverb-effect__knob-value')).map((v) => v.textContent);

  it('an automated knob shows the automated value; the others keep their own', () => {
    const { container, rerender } = render(<ThemeProvider><ReverbEffect automated={{ wet: 0.37 }} /></ThemeProvider>);
    expect(values(container)).toEqual(['1.5s', '10ms', '37%']);
    expect(knob(container, 'wet').getAttribute('aria-valuenow')).toBe('0.37');
    expect(container.querySelector('[data-reverb-knob="wet"]')?.getAttribute('data-automated')).toBe('true');
    expect(container.querySelector('[data-reverb-knob="decay"]')?.getAttribute('data-automated')).toBeNull();
    // …and moves as the playhead does
    rerender(<ThemeProvider><ReverbEffect automated={{ wet: 0.8, decay: 4 }} /></ThemeProvider>);
    expect(values(container)).toEqual(['4.0s', '10ms', '80%']);
  });

  it('with the automation gone the knob is back at its own value', () => {
    const { container, rerender } = render(<ThemeProvider><ReverbEffect initialWet={0.6} automated={{ wet: 0.1 }} /></ThemeProvider>);
    expect(values(container)[2]).toBe('10%');
    rerender(<ThemeProvider><ReverbEffect initialWet={0.6} /></ThemeProvider>);
    expect(values(container)[2]).toBe('60%');
  });

  it('turning an automated knob changes nothing: the curve has it', () => {
    const onChange = vi.fn();
    const { container } = render(<ThemeProvider><ReverbEffect automated={{ wet: 0.37 }} onChange={onChange} /></ThemeProvider>);
    fireEvent.keyDown(knob(container, 'wet'), { key: 'ArrowUp' });
    expect(onChange).not.toHaveBeenCalled();
    expect(values(container)[2]).toBe('37%');
    // a knob that is not automated still turns
    fireEvent.keyDown(knob(container, 'decay'), { key: 'ArrowUp' });
    expect(onChange).toHaveBeenCalledTimes(1);
  });
});
