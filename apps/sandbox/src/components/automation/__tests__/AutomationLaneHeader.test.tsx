// @vitest-environment jsdom
import { describe, it, expect, afterEach, vi } from 'vitest';
import { render, cleanup, fireEvent } from '@testing-library/react';
import { PreferencesProvider, ThemeProvider } from '@audacity-ui/components';
import { AutomationLaneHeader } from '../AutomationLaneHeader';

afterEach(cleanup);

const wrap = (ui: React.ReactElement) => render(<PreferencesProvider><ThemeProvider>{ui}</ThemeProvider></PreferencesProvider>);
const item = (label: string) =>
  Array.from(document.querySelectorAll<HTMLElement>('.context-menu-item')).find((i) => i.textContent?.includes(label))!;

describe('an automation lane\'s header (2026-12-15)', () => {
  const header = () => {
    const onHide = vi.fn();
    const onRemove = vi.fn();
    const utils = wrap(<AutomationLaneHeader param="volume" height={64} onHide={onHide} onRemove={onRemove} />);
    return { ...utils, onHide, onRemove };
  };

  it('names its parameter and carries no track index', () => {
    const { container } = header();
    const el = container.querySelector('[data-automation-lane-header="volume"]') as HTMLElement;
    expect(el.textContent).toContain('Volume');
    expect(container.querySelector('[data-track-panel-index]')).toBeNull();
  });

  it('its menu hides the lane or removes it', () => {
    const { container, onHide, onRemove } = header();
    fireEvent.click(container.querySelector('button[aria-label="Volume lane menu"]') as HTMLElement);
    fireEvent.click(item('Hide lane'));
    expect(onHide).toHaveBeenCalled();
    fireEvent.click(container.querySelector('button[aria-label="Volume lane menu"]') as HTMLElement);
    fireEvent.click(item('Remove lane'));
    expect(onRemove).toHaveBeenCalled();
  });
});
