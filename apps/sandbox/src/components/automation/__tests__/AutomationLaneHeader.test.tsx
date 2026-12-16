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

  // EFFECT PARAMETERS (2026-12-15, "Now give me effect parameters"; each
  // effect a PARENT item, "perhaps each effect will be a parent menu item")
  it('lists what its track offers — each effect a parent after Volume and Pan — and picks a parameter under one', () => {
    const onParamChange = vi.fn();
    const { container } = wrap(
      <AutomationLaneHeader
        param="fx:1:wet"
        options={[
          { value: 'volume', label: 'Volume' }, { value: 'pan', label: 'Pan' },
          { value: 'fx:1', label: 'Reverb', children: [{ value: 'fx:1:decay', label: 'Decay' }, { value: 'fx:1:wet', label: 'Wet/Dry' }] },
        ]}
        onHide={vi.fn()} onRemove={vi.fn()} onParamChange={onParamChange}
      />,
    );
    const trigger = container.querySelector('[data-automation-lane-param] .dropdown button') as HTMLElement;
    expect(trigger.textContent).toContain('Reverb: Wet/Dry');
    expect(container.querySelector('[data-automation-lane-header]')?.getAttribute('aria-label')).toBe('Reverb: Wet/Dry automation');
    fireEvent.click(trigger);
    const rows = Array.from(document.querySelectorAll('.dropdown__menu:not(.dropdown__menu--sub) > [role="option"]')) as HTMLElement[];
    expect(rows.map((i) => i.querySelector('.dropdown__option-label')?.textContent ?? i.textContent)).toEqual(['Volume', 'Pan', 'Reverb']);
    fireEvent.mouseEnter(rows[2]);
    const children = Array.from(document.querySelectorAll('.dropdown__menu--sub > [role="option"]')) as HTMLElement[];
    expect(children.map((c) => c.textContent)).toEqual(['Decay', 'Wet/Dry']);
    fireEvent.click(children[0]);
    expect(onParamChange).toHaveBeenCalledWith('fx:1:decay');
  });

  it('a parameter its track no longer offers (the effect is gone) reads as an empty lane', () => {
    const { container } = wrap(
      <AutomationLaneHeader param="fx:9:wet" options={[{ value: 'volume', label: 'Volume' }]} onHide={vi.fn()} onRemove={vi.fn()} onParamChange={vi.fn()} />,
    );
    expect(container.querySelector('[data-automation-lane-header]')?.getAttribute('data-automation-lane-header')).toBe('empty');
    expect((container.querySelector('[data-automation-lane-param] .dropdown button') as HTMLElement).textContent).toContain('Choose parameter');
  });

  // 2026-12-15, "We also want to be able to change the lane's line color"
  // 2026-12-16, "let's look into clearing envelope points. That should be an
  // action in the 3 dot menu as well as right clicking in the automation lane"
  describe('Clear envelope points in the lane\'s menu', () => {
    const open = (props: { hasPoints?: boolean; onClearPoints?: () => void }) => {
      const utils = wrap(<AutomationLaneHeader param="volume" onHide={vi.fn()} onRemove={vi.fn()} onParamChange={vi.fn()} {...props} />);
      fireEvent.click(utils.container.querySelector('button[aria-label="Volume lane menu"]') as HTMLElement);
      return utils;
    };
    const labels = () => Array.from(document.querySelectorAll('.context-menu-item-label')).map((l) => l.textContent);

    it('a lane with points offers it, after Hide and Remove, and it clears', () => {
      const onClearPoints = vi.fn();
      open({ hasPoints: true, onClearPoints });
      expect(labels().slice(0, 3)).toEqual(['Hide lane', 'Remove lane', 'Clear envelope points']);
      fireEvent.click(item('Clear envelope points'));
      expect(onClearPoints).toHaveBeenCalledTimes(1);
      expect(document.querySelector('.context-menu-item')).toBeNull();
    });

    it('with no points on the line it is dimmed and does nothing', () => {
      const onClearPoints = vi.fn();
      open({ hasPoints: false, onClearPoints });
      expect(item('Clear envelope points').getAttribute('aria-disabled')).toBe('true');
      fireEvent.click(item('Clear envelope points'));
      expect(onClearPoints).not.toHaveBeenCalled();
    });

    it('a host that takes no clears has no such item', () => {
      open({});
      expect(labels()).not.toContain('Clear envelope points');
    });
  });

  // 2026-12-15, "I should be able to reorder the automation lanes"
  describe('Move lane up / down in the lane\'s menu', () => {
    const open = (move?: { up?: () => void; down?: () => void }) => {
      const utils = wrap(<AutomationLaneHeader param="volume" onHide={vi.fn()} onRemove={vi.fn()} onParamChange={vi.fn()} move={move} />);
      fireEvent.click(utils.container.querySelector('button[aria-label="Volume lane menu"]') as HTMLElement);
      return utils;
    };
    const labels = () => Array.from(document.querySelectorAll('.context-menu-item-label')).map((l) => l.textContent);

    it('a lane that can move both ways offers both, after Hide and Remove, and each moves it', () => {
      const up = vi.fn();
      const down = vi.fn();
      open({ up, down });
      expect(labels().slice(0, 4)).toEqual(['Hide lane', 'Remove lane', 'Move lane up', 'Move lane down']);
      fireEvent.click(item('Move lane up'));
      expect(up).toHaveBeenCalledTimes(1);
      expect(document.querySelector('.context-menu-item')).toBeNull();
    });

    it('the top lane\'s Move lane up is dimmed, the bottom lane\'s Move lane down', () => {
      open({ down: vi.fn() });
      expect(item('Move lane up').getAttribute('aria-disabled')).toBe('true');
      expect(item('Move lane down').getAttribute('aria-disabled')).toBe('false');
    });

    it('a track\'s only lane has neither', () => {
      open(undefined);
      expect(labels()).not.toContain('Move lane up');
      expect(labels()).not.toContain('Move lane down');
    });
  });

  // 2026-12-16, "a little pip next to the parameters that have been automated"
  it('the picker\'s rows for automated parameters wear a pip, and say so to a screen reader', () => {
    const { container } = wrap(
      <AutomationLaneHeader
        param="volume"
        options={[
          { value: 'volume', label: 'Volume' },
          { value: 'pan', label: 'Pan', marked: true },
          { value: 'fx:1', label: 'Reverb', children: [{ value: 'fx:1:decay', label: 'Decay' }, { value: 'fx:1:wet', label: 'Wet/Dry', marked: true }] },
        ]}
        onHide={vi.fn()} onRemove={vi.fn()} onParamChange={vi.fn()}
      />,
    );
    fireEvent.click(trigger(container));
    const rows = Array.from(document.querySelectorAll<HTMLElement>('.dropdown__menu:not(.dropdown__menu--sub) > [role="option"]'));
    expect(rows.map((r) => !!r.querySelector('.dropdown__option-pip'))).toEqual([false, true, true]);
    expect(rows[1].getAttribute('aria-label')).toBe('Pan, automated');
  });

  // 2026-12-16, "Drag should happen in empty space. OR in grip icon that I'd
  // like you to place to the left of dropdown"
  describe('the grip', () => {
    it('leads the row, left of the dropdown; a picture, not a control', () => {
      const { container } = header();
      const row = container.querySelector('[data-automation-lane-header] > div') as HTMLElement;
      const grip = row.firstElementChild as HTMLElement;
      expect(grip.hasAttribute('data-track-lane-grip')).toBe(true);
      expect(grip.getAttribute('aria-hidden')).toBe('true');
      expect(grip.nextElementSibling?.hasAttribute('data-automation-lane-param')).toBe(true);
      expect(grip.closest('button, [role="button"]')).toBeNull();
    });

    it('a press on the grip, or on the header\'s bare space, reaches the row — which is what drags', () => {
      const onMouseDown = vi.fn();
      const { container } = wrap(
        <div onMouseDown={onMouseDown}>
          <AutomationLaneHeader param="volume" onHide={vi.fn()} onRemove={vi.fn()} onParamChange={vi.fn()} />
        </div>,
      );
      fireEvent.mouseDown(container.querySelector('[data-track-lane-grip]') as HTMLElement);
      fireEvent.mouseDown(container.querySelector('[data-automation-lane-header]') as HTMLElement);
      expect(onMouseDown).toHaveBeenCalledTimes(2);
    });
  });

  describe('Line color in the lane\'s menu', () => {
    const openColours = (props: Partial<React.ComponentProps<typeof AutomationLaneHeader>> = {}) => {
      const onColorChange = vi.fn();
      const utils = wrap(<AutomationLaneHeader param="volume" onHide={vi.fn()} onRemove={vi.fn()} onParamChange={vi.fn()} onColorChange={onColorChange} {...props} />);
      fireEvent.click(utils.container.querySelector('button[aria-label="Volume lane menu"]') as HTMLElement);
      const parent = Array.from(document.querySelectorAll('.context-menu-item')).find((i) => i.querySelector('.context-menu-item-label')?.textContent === 'Line color') as HTMLElement;
      fireEvent.mouseEnter(parent);
      fireEvent.click(parent);
      const item = (label: string) => Array.from(document.querySelectorAll('.context-menu-item')).find((i) => i.querySelector('.context-menu-item-label')?.textContent === label) as HTMLElement;
      return { ...utils, onColorChange, item };
    };

    it('lists Default and the track palette\'s nine colours, each with its swatch, and picks one', () => {
      const { onColorChange, item } = openColours();
      for (const name of ['Default', 'Cyan', 'Blue', 'Violet', 'Magenta', 'Red', 'Orange', 'Yellow', 'Green', 'Teal']) {
        expect(item(name), name).toBeTruthy();
        expect(item(name).querySelector('[data-lane-colour-swatch]'), name).toBeTruthy();
      }
      fireEvent.click(item('Red'));
      expect(onColorChange).toHaveBeenCalledWith('red');
    });

    it('checks the lane\'s colour — Default when it has none — and Default clears it', () => {
      const first = openColours();
      expect(first.item('Default').querySelector('.context-menu-item-checkmark')?.childElementCount).toBeGreaterThan(0);
      expect(first.item('Teal').querySelector('.context-menu-item-checkmark')?.childElementCount ?? 0).toBe(0);
      cleanup();
      const { onColorChange, item } = openColours({ color: 'teal' });
      expect(item('Teal').querySelector('.context-menu-item-checkmark')?.childElementCount).toBeGreaterThan(0);
      expect(item('Default').querySelector('.context-menu-item-checkmark')?.childElementCount ?? 0).toBe(0);
      fireEvent.click(item('Default'));
      expect(onColorChange).toHaveBeenCalledWith(undefined);
    });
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
