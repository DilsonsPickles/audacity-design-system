// @vitest-environment jsdom
import { describe, it, expect, afterEach, vi } from 'vitest';
import { render, cleanup, fireEvent } from '@testing-library/react';
import { PreferencesProvider, ThemeProvider } from '@audacity-ui/components';
import { AutomationLaneHeader } from '../AutomationLaneHeader';

afterEach(cleanup);

const wrap = (ui: React.ReactElement) => render(<PreferencesProvider><ThemeProvider>{ui}</ThemeProvider></PreferencesProvider>);
/** The parameter Dropdown's trigger, and an option of its open list (portalled to the body) */
const trigger = (c: HTMLElement) => c.querySelector('[data-automation-lane-param] .dropdown button') as HTMLElement;
const option = (label: string) =>
  Array.from(document.querySelectorAll<HTMLElement>('.dropdown__menu [role="option"]')).find((o) => o.textContent?.trim() === label)!;
const item = (label: string) =>
  Array.from(document.querySelectorAll<HTMLElement>('.context-menu-item')).find((i) => i.textContent?.includes(label))!;

describe('an automation lane\'s header (2026-12-15)', () => {
  const header = () => {
    const onHide = vi.fn();
    const onRemove = vi.fn();
    const onParamChange = vi.fn();
    const utils = wrap(<AutomationLaneHeader param="volume" onHide={onHide} onRemove={onRemove} onParamChange={onParamChange} />);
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

  it('its parameter is a Dropdown: the lane can show another parameter', () => {
    const { container, onParamChange } = header();
    expect(trigger(container).textContent).toContain('Volume');
    expect(trigger(container).getAttribute('aria-haspopup')).toBe('listbox');
    fireEvent.click(trigger(container));
    expect(option('Volume').getAttribute('aria-selected')).toBe('true');
    fireEvent.click(option('Pan'));
    expect(onParamChange).toHaveBeenCalledWith('pan');
  });

  it('an empty lane\'s Dropdown asks for its parameter', () => {
    const onParamChange = vi.fn();
    const { container } = wrap(<AutomationLaneHeader onHide={vi.fn()} onRemove={vi.fn()} onParamChange={onParamChange} />);
    expect(container.querySelector('[data-automation-lane-header="empty"]')).not.toBeNull();
    expect(trigger(container).textContent).toContain('Choose parameter');
    fireEvent.click(trigger(container));
    fireEvent.click(option('Volume'));
    expect(onParamChange).toHaveBeenCalledWith('volume');
  });

  // THE EXTENDED TRACK HEADER (2026-12-15): the lane's row is drawn by the
  // track header's own card (TrackControlSidePanel); this is only what is
  // IN the row
  it('draws no card of its own: no background, no margin, and it fills its cell', () => {
    const { container } = header();
    const el = container.querySelector('[data-automation-lane-header]') as HTMLElement;
    expect(el.style.background).toBe('');
    expect(el.style.marginTop).toBe('');
    expect(el.style.height).toBe('100%');
  });

  it('centres its one 24px row in the cell, on the track header\'s own column', () => {
    const { container } = header();
    const el = container.querySelector('[data-automation-lane-header]') as HTMLElement;
    expect(el.style.alignItems).toBe('center');
    expect(el.style.paddingLeft).toBe('12px');
    // The cell already stops at the meter strip: 12px, as the header's own padding
    expect(el.style.paddingRight).toBe('12px');
  });
});
