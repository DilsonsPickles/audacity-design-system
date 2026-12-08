import React from 'react';
import { render, cleanup, fireEvent } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ThemeProvider } from '../../ThemeProvider/ThemeProvider';
import { ToolButton } from '../ToolButton';

afterEach(cleanup);

describe('ToolButton', () => {
  it('passes its own attributes through and hands the click its event', () => {
    const onClick = vi.fn();
    const { container } = render(
      <ThemeProvider>
        <ToolButton icon="trash" ariaLabel="Remove" data-thing="1" aria-haspopup="menu" onClick={onClick} />
      </ThemeProvider>,
    );
    const button = container.querySelector('[data-thing="1"]') as HTMLButtonElement;
    expect(button.classList.contains('tool-button')).toBe(true);
    expect(button.getAttribute('aria-haspopup')).toBe('menu');
    fireEvent.click(button);
    expect(onClick).toHaveBeenCalledTimes(1);
    expect(onClick.mock.calls[0][0].type).toBe('click');
  });

  it('a disabled button does not call its click', () => {
    const onClick = vi.fn();
    const { container } = render(
      <ThemeProvider><ToolButton icon="trash" disabled data-thing="2" onClick={onClick} /></ThemeProvider>,
    );
    fireEvent.click(container.querySelector('[data-thing="2"]')!);
    expect(onClick).not.toHaveBeenCalled();
  });
});
