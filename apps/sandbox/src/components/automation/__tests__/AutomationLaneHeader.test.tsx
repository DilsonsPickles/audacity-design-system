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

  // EFFECT PARAMETERS (2026-12-15, "Now give me effect parameters")
  it('lists what its track offers — the effects\' parameters after Volume and Pan — and picks one', () => {
    const onParamChange = vi.fn();
    const { container } = wrap(
      <AutomationLaneHeader
        param="fx:1:wet"
        options={[
          { value: 'volume', label: 'Volume' }, { value: 'pan', label: 'Pan' },
          { value: 'fx:1:decay', label: 'Reverb: Decay' }, { value: 'fx:1:wet', label: 'Reverb: Wet/Dry' },
        ]}
        onHide={vi.fn()} onRemove={vi.fn()} onParamChange={onParamChange}
      />,
    );
    const trigger = container.querySelector('[data-automation-lane-param] .dropdown button') as HTMLElement;
    expect(trigger.textContent).toContain('Reverb: Wet/Dry');
    expect(container.querySelector('[data-automation-lane-header]')?.getAttribute('aria-label')).toBe('Reverb: Wet/Dry automation');
    fireEvent.click(trigger);
    const items = Array.from(document.querySelectorAll('.dropdown__menu [role="option"]')) as HTMLElement[];
    expect(items.map((i) => i.textContent)).toEqual(['Volume', 'Pan', 'Reverb: Decay', 'Reverb: Wet/Dry']);
    fireEvent.click(items[2]);
    expect(onParamChange).toHaveBeenCalledWith('fx:1:decay');
  });

  it('a parameter its track no longer offers (the effect is gone) reads as an empty lane', () => {
    const { container } = wrap(
      <AutomationLaneHeader param="fx:9:wet" options={[{ value: 'volume', label: 'Volume' }]} onHide={vi.fn()} onRemove={vi.fn()} onParamChange={vi.fn()} />,
    );
    expect(container.querySelector('[data-automation-lane-header]')?.getAttribute('data-automation-lane-header')).toBe('empty');
    expect((container.querySelector('[data-automation-lane-param] .dropdown button') as HTMLElement).textContent).toContain('Choose parameter');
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
