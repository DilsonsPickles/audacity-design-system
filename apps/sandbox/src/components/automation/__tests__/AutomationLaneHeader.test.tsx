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
    const onParamChange = vi.fn();
    const utils = wrap(<AutomationLaneHeader param="volume" height={64} onHide={onHide} onRemove={onRemove} onParamChange={onParamChange} />);
    return { ...utils, onHide, onRemove, onParamChange };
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

  it('its name is a picker: the lane can show another parameter', () => {
    const { container, onParamChange } = header();
    const picker = container.querySelector('button[data-automation-lane-param]') as HTMLElement;
    expect(picker.textContent).toContain('Volume');
    expect(picker.getAttribute('aria-haspopup')).toBe('menu');
    fireEvent.click(picker);
    fireEvent.click(item('Pan'));
    expect(onParamChange).toHaveBeenCalledWith('pan');
  });

  it('an empty lane asks for its parameter', () => {
    const onParamChange = vi.fn();
    const { container } = wrap(<AutomationLaneHeader height={64} onHide={vi.fn()} onRemove={vi.fn()} onParamChange={onParamChange} />);
    expect(container.querySelector('[data-automation-lane-header="empty"]')).not.toBeNull();
    const picker = container.querySelector('button[data-automation-lane-param]') as HTMLElement;
    expect(picker.textContent).toContain('Choose parameter');
    fireEvent.click(picker);
    fireEvent.click(item('Volume'));
    expect(onParamChange).toHaveBeenCalledWith('volume');
  });
});
