/**
 * THE MASTER PANEL (2026-12-16, "can you please sort out the master track
 * rendering? It just looks bad. Is it a wild thought that it could be in a
 * panel?"): a title bar across both columns, then its lanes — Volume
 * first. The bar folds the panel to itself; its right half drags the
 * panel taller or shorter, and the lanes scroll inside.
 */
import React from 'react';
import { describe, it, expect, afterEach, vi } from 'vitest';
import { render, cleanup, fireEvent } from '@testing-library/react';
import { PreferencesProvider, ThemeProvider } from '@audacity-ui/components';
import { TracksStateContext, TracksDispatchContext } from '../../../contexts/tracksContextObjects';
import { initialState, type TracksState, type TracksAction } from '../../../contexts/TracksContext';
import { MasterBarLeft, MasterLaneSlot, MasterVolumeRow, MASTER_BAR_HEIGHT } from '../MasterRowSlots';
import { masterPanelContentHeight } from '../../../utils/masterTrack';

afterEach(cleanup);

const shown = (over: Partial<TracksState> = {}): TracksState => ({ ...initialState, showMasterTrack: true, ...over });
const withReverb: Partial<TracksState> = {
  masterEffects: [{ id: 'reverb', name: 'Reverb', enabled: true, instanceId: 1 }],
  masterLanes: [{ id: 1, param: 'fx:1:wet' }, { id: 2, height: 90 }],
};
const master = () => ({ volume: 1, onVolumeChange: vi.fn(), level: 0, muted: false, onMuteToggle: vi.fn() });

function mount(state: TracksState, node: React.ReactNode) {
  const dispatch = vi.fn<(a: TracksAction) => void>();
  const utils = render(
    <PreferencesProvider><ThemeProvider>
      <TracksDispatchContext.Provider value={dispatch}>
        <TracksStateContext.Provider value={state}>{node}</TracksStateContext.Provider>
      </TracksDispatchContext.Provider>
    </ThemeProvider></PreferencesProvider>,
  );
  return { ...utils, dispatch };
}
const item = (label: string) => Array.from(document.querySelectorAll<HTMLElement>('.context-menu-item'))
  .find((el) => el.querySelector('.context-menu-item-label')?.textContent?.trim() === label) as HTMLElement;

describe('the master panel\'s title bar, in the header column', () => {
  it('names the master and counts its lanes — Volume and each effect lane', () => {
    const { container } = mount(shown(withReverb), <MasterBarLeft master={master()} onOpenEffects={vi.fn()} />);
    const bar = container.querySelector('[data-master-header]') as HTMLElement;
    expect(bar.style.height).toBe(`${MASTER_BAR_HEIGHT}px`);
    expect(bar.textContent).toContain('Master');
    expect(bar.textContent).toContain('3 lanes');
    cleanup();
    expect(mount(shown(), <MasterBarLeft master={master()} onOpenEffects={vi.fn()} />).container.textContent).toContain('1 lane');
  });

  it('a click on its bare space or its name folds the panel; again opens it', () => {
    const open = mount(shown(), <MasterBarLeft master={master()} onOpenEffects={vi.fn()} />);
    const fold = open.container.querySelector('[data-master-fold]') as HTMLElement;
    expect(fold.getAttribute('aria-expanded')).toBe('true');
    fireEvent.click(fold);
    expect(open.dispatch).toHaveBeenCalledWith({ type: 'SET_MASTER_PANEL_FOLDED', payload: true });
    cleanup();
    const folded = mount(shown({ masterLanesCollapsed: true }), <MasterBarLeft master={master()} onOpenEffects={vi.fn()} />);
    expect((folded.container.querySelector('[data-master-fold]') as HTMLElement).getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(folded.container.querySelector('[data-master-header]') as HTMLElement);
    expect(folded.dispatch).toHaveBeenCalledWith({ type: 'SET_MASTER_PANEL_FOLDED', payload: false });
  });

  it('M mutes, fx opens the effects, and neither folds the panel', () => {
    const m = master();
    const onOpenEffects = vi.fn();
    const { container, dispatch } = mount(shown(), <MasterBarLeft master={m} onOpenEffects={onOpenEffects} />);
    fireEvent.click(container.querySelector('button[aria-label="Mute"]') as HTMLElement);
    fireEvent.click(container.querySelector('button[aria-label="Effects"]') as HTMLElement);
    expect(m.onMuteToggle).toHaveBeenCalled();
    expect(onOpenEffects).toHaveBeenCalled();
    expect(dispatch).not.toHaveBeenCalled();
  });

  it('its + adds an empty lane — dimmed while no master effect has a parameter to show', () => {
    const none = mount(shown(), <MasterBarLeft master={master()} onOpenEffects={vi.fn()} />);
    expect((none.container.querySelector('[data-master-add] button') as HTMLButtonElement).disabled).toBe(true);
    cleanup();
    const some = mount(shown(withReverb), <MasterBarLeft master={master()} onOpenEffects={vi.fn()} />);
    fireEvent.click(some.container.querySelector('[data-master-add] button') as HTMLElement);
    expect(some.dispatch).toHaveBeenCalledWith({ type: 'ADD_AUTOMATION_LANE', payload: { trackIndex: 'master' } });
  });

  it('its menu hides the master track', () => {
    const { container, dispatch } = mount(shown(), <MasterBarLeft master={master()} onOpenEffects={vi.fn()} />);
    fireEvent.click(container.querySelector('button[aria-label="Master menu"]') as HTMLElement);
    fireEvent.click(item('Hide master track'));
    expect(dispatch).toHaveBeenCalledWith({ type: 'SET_SHOW_MASTER_TRACK', payload: false });
  });

  it('hidden with automation, it is the strip that says so; hidden with none, nothing', () => {
    expect(mount({ ...initialState, masterEnvelope: [{ time: 1, db: 0 }] }, <MasterBarLeft master={master()} onOpenEffects={vi.fn()} />)
      .container.querySelector('[data-master-automation-strip]')).not.toBeNull();
    cleanup();
    expect(mount(initialState, <MasterBarLeft master={master()} onOpenEffects={vi.fn()} />).container.querySelector('[data-master-header], [data-master-automation-strip]')).toBeNull();
  });
});

describe('the master panel\'s Volume row', () => {
  it('is named, carries the master volume, and its menu clears the volume line\'s points', () => {
    const m = master();
    const { container, dispatch } = mount(shown({ masterEnvelope: [{ time: 1, db: -6 }] }), <MasterVolumeRow master={m} />);
    const row = container.querySelector('[data-master-volume-row]') as HTMLElement;
    expect(row.textContent).toContain('Volume');
    expect((row.querySelector('input[type="range"]') as HTMLInputElement).value).toBe('100');
    fireEvent.click(row.querySelector('button[aria-label="Volume lane menu"]') as HTMLElement);
    fireEvent.click(item('Clear envelope points'));
    expect(dispatch).toHaveBeenCalledWith({ type: 'SET_MASTER_ENVELOPE', payload: [] });
  });
});

describe('the master panel under the canvas', () => {
  const slot = (state: TracksState, over: Partial<React.ComponentProps<typeof MasterLaneSlot>> = {}) => {
    const onResize = vi.fn();
    const onResizeReset = vi.fn();
    const utils = mount(state, (
      <MasterLaneSlot
        pixelsPerSecond={100} contentWidth={2000} scrollLeft={0} rulerWidth={64}
        bodyHeight={100} bodyRef={{ current: null }} onBodyScroll={() => {}} onResize={onResize} onResizeReset={onResizeReset}
        {...over}
      />
    ));
    return { ...utils, onResize, onResizeReset };
  };

  it('is the bar\'s other half, then the lanes in a viewport of the given height that scrolls: Volume, then each effect lane', () => {
    const { container } = slot(shown(withReverb));
    const bar = container.querySelector('[data-master-bar-resize]') as HTMLElement;
    expect(bar.style.height).toBe(`${MASTER_BAR_HEIGHT}px`);
    const body = container.querySelector('[data-master-panel-body]') as HTMLElement;
    expect(body.style.height).toBe('100px');
    expect(body.style.overflowY).toBe('auto');
    expect(body.querySelector('[data-master-lane]')).not.toBeNull();
    expect(Array.from(body.querySelectorAll('[data-automation-lane][data-track-index="master"]')).map((l) => l.getAttribute('data-automation-lane'))).toEqual(['fx:1:wet', 'empty']);
    // No heading row: the bar is the lanes' heading
    expect(body.querySelector('[data-automation-lanes-heading]')).toBeNull();
    // A ruler cell for the Volume lane and one per effect lane
    expect(body.querySelectorAll('[data-master-ruler-cell]')).toHaveLength(1);
    expect(body.querySelectorAll('[data-master-ruler-lane]')).toHaveLength(2);
  });

  it('the bar drags the panel taller (up) or shorter (down), measured from the press; a double-click resets', () => {
    const { container, onResize, onResizeReset } = slot(shown());
    const bar = container.querySelector('[data-master-bar-resize]') as HTMLElement;
    fireEvent.mouseDown(bar, { button: 0, clientY: 500 });
    fireEvent.mouseMove(document, { clientY: 460 });
    expect(onResize).toHaveBeenLastCalledWith(140);
    fireEvent.mouseMove(document, { clientY: 530 });
    expect(onResize).toHaveBeenLastCalledWith(70);
    fireEvent.mouseUp(document);
    onResize.mockClear();
    fireEvent.mouseMove(document, { clientY: 300 });
    expect(onResize).not.toHaveBeenCalled();
    fireEvent.doubleClick(bar);
    expect(onResizeReset).toHaveBeenCalled();
  });

  it('the panel\'s content is its Volume lane and its shown effect lanes; folded, nothing', () => {
    expect(masterPanelContentHeight({ masterTrackHeight: 64, masterLanes: [{ id: 1 }, { id: 2, height: 90 }, { id: 3, hidden: true }], masterLanesCollapsed: false })).toBe(64 + 64 + 90);
    expect(masterPanelContentHeight({ masterTrackHeight: 64, masterLanes: [{ id: 1 }], masterLanesCollapsed: true })).toBe(0);
  });
});
