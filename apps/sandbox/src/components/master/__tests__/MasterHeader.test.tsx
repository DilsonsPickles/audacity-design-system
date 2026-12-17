/**
 * THE MASTER HEADER (2026-12-17, "I like A, but the meter can be vertical
 * like on other track headers right?" — after REAPER's master, "notice the
 * different rendering"): the master sits in the track column, pinned under
 * the tracks, and is DRAWN AS ITS OWN THING — a dark, neutral header with
 * "Master" as a fixed label, the volume and its dB readout, M, fx, and the
 * track headers' own vertical meter; its volume line beside it, its
 * effects' lanes under it, a divider above that drags.
 */
import React from 'react';
import { describe, it, expect, afterEach, vi } from 'vitest';
import { render, cleanup, fireEvent } from '@testing-library/react';
import { PreferencesProvider, ThemeProvider } from '@audacity-ui/components';
import { TracksStateContext, TracksDispatchContext } from '../../../contexts/tracksContextObjects';
import { initialState, type TracksState, type TracksAction } from '../../../contexts/TracksContext';
import { MasterHeader, MasterDivider, MASTER_DIVIDER_HEIGHT, formatMasterDb } from '../MasterHeader';
import { MasterLaneSlot } from '../MasterRowSlots';
import { masterLanesViewHeight } from '../../../utils/masterTrack';

afterEach(cleanup);

const shown = (over: Partial<TracksState> = {}): TracksState => ({ ...initialState, showMasterTrack: true, ...over });
const withReverb: Partial<TracksState> = {
  masterEffects: [{ id: 'reverb', name: 'Reverb', enabled: true, instanceId: 1 }],
  masterLanes: [{ id: 1, param: 'fx:1:wet' }, { id: 2, height: 90 }],
};
const master = (over: Partial<{ volume: number; level: number; muted: boolean }> = {}) => ({
  volume: 1, onVolumeChange: vi.fn(), level: 0, muted: false, onMuteToggle: vi.fn(), ...over,
});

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
const header = (container: HTMLElement) => container.querySelector('[data-master-header]') as HTMLElement;

describe('the master header', () => {
  it('is its own thing: "Master" as a fixed label at the row\'s height — no track card, no index, no name to edit, no fold', () => {
    const { container } = mount(shown({ masterTrackHeight: 80 }), <MasterHeader master={master()} onOpenEffects={vi.fn()} />);
    const h = header(container);
    expect(h.style.height).toBe('80px');
    expect(h.querySelector('[data-master-name]')?.textContent).toBe('Master');
    expect(h.querySelector('.track-control-panel')).toBeNull();
    expect(h.querySelector('[data-track-panel-index]')).toBeNull();
    expect(h.querySelector('input[type="text"]')).toBeNull();
    expect(h.querySelector('[data-master-fold]')).toBeNull();
  });

  it('carries the master volume: the slider, and its level in dB beside it', () => {
    const m = master({ volume: 0.5 });
    const { container } = mount(shown(), <MasterHeader master={m} onOpenEffects={vi.fn()} />);
    const slider = header(container).querySelector('input[type="range"]') as HTMLInputElement;
    expect(slider.value).toBe('50');
    fireEvent.change(slider, { target: { value: '80' } });
    expect(m.onVolumeChange).toHaveBeenCalledWith(0.8);
    expect(header(container).querySelector('[data-master-db]')?.textContent).toBe('-6.0 dB');
  });

  it('reads the volume in dB: full is 0.0, half is -6.0, none is -∞', () => {
    expect(formatMasterDb(1)).toBe('0.0 dB');
    expect(formatMasterDb(0.5)).toBe('-6.0 dB');
    expect(formatMasterDb(0)).toBe('-∞ dB');
  });

  it('M mutes and shows the muted state; fx opens the effects', () => {
    const m = master({ muted: true });
    const onOpenEffects = vi.fn();
    const { container } = mount(shown(), <MasterHeader master={m} onOpenEffects={onOpenEffects} />);
    const mute = container.querySelector('button[aria-label="Mute"]') as HTMLElement;
    expect(mute.getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(mute);
    fireEvent.click(container.querySelector('button[aria-label="Effects"]') as HTMLElement);
    expect(m.onMuteToggle).toHaveBeenCalled();
    expect(onOpenEffects).toHaveBeenCalled();
  });

  it('its meter is the track headers\' own vertical meter, a pair for left and right', () => {
    const { container } = mount(shown(), <MasterHeader master={master({ level: 40 })} onOpenEffects={vi.fn()} />);
    const strip = header(container).querySelector('[data-master-meter]') as HTMLElement;
    expect(strip.querySelectorAll('.track-meter')).toHaveLength(2);
  });

  it('its menu — the ⋯ or a right-click — adds volume automation (a Volume lane), adds an empty lane, and hides the master', () => {
    const bare = mount(shown(), <MasterHeader master={master()} onOpenEffects={vi.fn()} />);
    fireEvent.click(bare.container.querySelector('button[aria-label="Master menu"]') as HTMLElement);
    expect(item('Hide master lanes')).toBeUndefined();
    // The volume line is the lane's now: the header's menu does not clear it
    expect(item('Clear envelope points')).toBeUndefined();
    fireEvent.click(item('Add volume automation'));
    expect(bare.dispatch).toHaveBeenCalledWith({ type: 'ADD_AUTOMATION_LANE', payload: { trackIndex: 'master', param: 'volume' } });
    cleanup();
    const again = mount(shown(), <MasterHeader master={master()} onOpenEffects={vi.fn()} />);
    fireEvent.contextMenu(header(again.container));
    // An empty lane can always be added: Volume is there to pick
    expect(item('Add automation lane').className).not.toContain('disabled');
    fireEvent.click(item('Add automation lane'));
    expect(again.dispatch).toHaveBeenCalledWith({ type: 'ADD_AUTOMATION_LANE', payload: { trackIndex: 'master' } });
    cleanup();
    const hide = mount(shown(), <MasterHeader master={master()} onOpenEffects={vi.fn()} />);
    fireEvent.click(hide.container.querySelector('button[aria-label="Master menu"]') as HTMLElement);
    fireEvent.click(item('Hide master track'));
    expect(hide.dispatch).toHaveBeenCalledWith({ type: 'SET_SHOW_MASTER_TRACK', payload: false });
  });

  it('with a Volume lane already there, the menu shows it rather than add a second: unfolded, unhidden', () => {
    const { container, dispatch } = mount(
      shown({ masterLanes: [{ id: 4, param: 'volume', hidden: true }], masterLanesCollapsed: true }),
      <MasterHeader master={master()} onOpenEffects={vi.fn()} />,
    );
    fireEvent.click(container.querySelector('button[aria-label="Master menu"]') as HTMLElement);
    expect(item('Add volume automation')).toBeUndefined();
    fireEvent.click(item('Show volume automation'));
    expect(dispatch).toHaveBeenCalledWith({ type: 'SET_AUTOMATION_LANE_HIDDEN', payload: { trackIndex: 'master', laneId: 4, hidden: false } });
    expect(dispatch).toHaveBeenCalledWith({ type: 'SET_MASTER_PANEL_FOLDED', payload: false });
  });

  it('with lanes, its menu folds them away and brings them back', () => {
    const open = mount(shown(withReverb), <MasterHeader master={master()} onOpenEffects={vi.fn()} />);
    fireEvent.click(open.container.querySelector('button[aria-label="Master menu"]') as HTMLElement);
    fireEvent.click(item('Hide master lanes'));
    expect(open.dispatch).toHaveBeenCalledWith({ type: 'SET_MASTER_PANEL_FOLDED', payload: true });
    cleanup();
    const folded = mount(shown({ ...withReverb, masterLanesCollapsed: true }), <MasterHeader master={master()} onOpenEffects={vi.fn()} />);
    fireEvent.click(folded.container.querySelector('button[aria-label="Master menu"]') as HTMLElement);
    fireEvent.click(item('Show master lanes'));
    expect(folded.dispatch).toHaveBeenCalledWith({ type: 'SET_MASTER_PANEL_FOLDED', payload: false });
  });

  it('hidden with automation, it is the strip that says so; hidden with none, nothing', () => {
    const strip = mount({ ...initialState, masterEnvelope: [{ time: 1, db: -6 }] }, <MasterHeader master={master()} onOpenEffects={vi.fn()} />);
    expect(strip.container.textContent).toContain('Master volume automation is on');
    cleanup();
    const none = mount(initialState, <MasterHeader master={master()} onOpenEffects={vi.fn()} />);
    expect(none.container.querySelector('[data-master-header], [data-master-strip]')).toBeNull();
  });
});

describe('the divider above the master', () => {
  it('drags the master taller (up) or shorter (down), measured from the press; a double-click resets', () => {
    const onResize = vi.fn();
    const onResizeReset = vi.fn();
    const { container } = mount(shown(), <MasterDivider size={100} onResize={onResize} onResizeReset={onResizeReset} />);
    const divider = container.querySelector('[data-master-divider]') as HTMLElement;
    expect(divider.style.height).toBe(`${MASTER_DIVIDER_HEIGHT}px`);
    fireEvent.mouseDown(divider, { button: 0, clientY: 500 });
    fireEvent.mouseMove(document, { clientY: 460 });
    expect(onResize).toHaveBeenLastCalledWith(140);
    fireEvent.mouseMove(document, { clientY: 530 });
    expect(onResize).toHaveBeenLastCalledWith(70);
    fireEvent.mouseUp(document);
    onResize.mockClear();
    fireEvent.mouseMove(document, { clientY: 300 });
    expect(onResize).not.toHaveBeenCalled();
    fireEvent.doubleClick(divider);
    expect(onResizeReset).toHaveBeenCalled();
  });
});

describe('the master under the canvas', () => {
  const slot = (state: TracksState, over: Partial<React.ComponentProps<typeof MasterLaneSlot>> = {}) => mount(state, (
    <MasterLaneSlot
      pixelsPerSecond={100} contentWidth={2000} scrollLeft={0} rulerWidth={64}
      size={64} bodyHeight={100} bodyRef={{ current: null }} onBodyScroll={() => {}} onResize={vi.fn()} onResizeReset={vi.fn()}
      {...over}
    />
  ));

  it('is the divider, then an EMPTY strip beside the header at its height — no volume line — then the lanes in a viewport that scrolls', () => {
    const { container } = slot(shown({ ...withReverb, masterTrackHeight: 80 }));
    const block = container.querySelector('[data-master-block]') as HTMLElement;
    expect((block.firstElementChild as HTMLElement).hasAttribute('data-master-divider')).toBe(true);
    const beside = block.querySelector('[data-master-body]') as HTMLElement;
    expect(beside.style.height).toBe('80px');
    // Nothing to edit there: the volume automation is a lane, added on request
    expect(beside.querySelector('[data-automation-lane-editor]')).toBeNull();
    expect(block.querySelector('[data-master-lane]')).toBeNull();
    // The playhead still runs through it
    expect(beside.querySelector('.playhead-cursor')).not.toBeNull();
    const body = block.querySelector('[data-master-panel-body]') as HTMLElement;
    expect(body.style.height).toBe('100px');
    expect(body.style.overflowY).toBe('auto');
    expect(body.contains(beside)).toBe(false);
    expect(Array.from(body.querySelectorAll('[data-automation-lane][data-track-index="master"]')).map((l) => l.getAttribute('data-automation-lane'))).toEqual(['fx:1:wet', 'empty']);
    expect(body.querySelector('[data-automation-lanes-heading]')).toBeNull();
    expect(body.querySelectorAll('[data-master-ruler-lane]')).toHaveLength(2);
  });

  it('a Volume lane is drawn with the others, its line the master\'s volume points', () => {
    const { container } = slot(shown({ masterLanes: [{ id: 1, param: 'volume' }], masterEnvelope: [{ time: 1, db: -6 }, { time: 2, db: 0 }] }));
    const lane = container.querySelector('[data-master-panel-body] [data-automation-lane="volume"][data-track-index="master"]') as HTMLElement;
    expect(lane).not.toBeNull();
    expect(lane.querySelectorAll('svg circle').length).toBeGreaterThan(0);
  });

  it('with its lanes folded away it is the divider and the empty strip alone', () => {
    const { container } = slot(shown({ ...withReverb, masterLanesCollapsed: true }), { bodyHeight: 0 });
    expect(container.querySelector('[data-master-body]')).not.toBeNull();
    expect(container.querySelectorAll('[data-automation-lane]')).toHaveLength(0);
    expect(container.querySelectorAll('[data-master-ruler-lane]')).toHaveLength(0);
  });

  it('the lanes\' room is its shown effect lanes — no heading row, nothing while folded', () => {
    expect(masterLanesViewHeight({ masterLanes: [{ id: 1 }, { id: 2, height: 90 }, { id: 3, hidden: true }], masterLanesCollapsed: false })).toBe(64 + 90);
    expect(masterLanesViewHeight({ masterLanes: [{ id: 1 }], masterLanesCollapsed: true })).toBe(0);
    expect(masterLanesViewHeight({ masterLanes: [], masterLanesCollapsed: false })).toBe(0);
  });
});
