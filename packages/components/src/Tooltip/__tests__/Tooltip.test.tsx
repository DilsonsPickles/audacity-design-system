import { render, cleanup } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Tooltip } from '../Tooltip';

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

const shift = () => (document.querySelector('.tooltip') as HTMLElement).style.getPropertyValue('--tooltip-shift');

describe('Tooltip', () => {
  it('stays inside its window at either side, and is centred otherwise', () => {
    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(280);
    const { rerender } = render(<Tooltip content="Long" x={40} y={100} />);
    expect(shift()).toBe('108px'); // left −100 → 8
    rerender(<Tooltip content="Long" x={500} y={100} />);
    expect(shift()).toBe('0px');
    rerender(<Tooltip content="Long" x={window.innerWidth - 40} y={100} />);
    expect(shift()).toBe('-108px');
  });

  it('is one line unless given a maxWidth to wrap at', () => {
    const { rerender } = render(<Tooltip content="Text" x={0} y={0} />);
    const box = () => document.querySelector('.tooltip__content') as HTMLElement;
    expect(box().style.whiteSpace).toBe('');
    rerender(<Tooltip content="Text" x={0} y={0} maxWidth={280} />);
    expect(box().style.maxWidth).toBe('280px');
    expect(box().style.whiteSpace).toBe('normal');
  });
});
