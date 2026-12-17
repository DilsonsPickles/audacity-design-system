/**
 * The lane's edit callback is stable: the envelope layer binds its document
 * listeners on it, and during playback the slot re-renders every frame (the
 * playhead is state) — an inline callback re-bound them every frame.
 */
import { describe, it, expect, afterEach, vi } from 'vitest';
import { render, cleanup } from '@testing-library/react';
import { PreferencesProvider, ThemeProvider } from '@audacity-ui/components';
import { TracksStateContext, TracksDispatchContext } from '../../../contexts/tracksContextObjects';
import { initialState, type TracksState } from '../../../contexts/TracksContext';
import { MasterLaneSlot } from '../MasterRowSlots';

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe('the master lane slot', () => {
  it('does not re-bind the envelope layer\'s document listeners as the playhead moves', () => {
    const dispatch = vi.fn();
    // One array, as the state holds it between edits
    const masterEnvelope = [{ time: 1, db: 0 }];
    const at = (playheadPosition: number): TracksState => ({
      ...initialState, showMasterTrack: true, envelopeMode: true, masterEnvelope, playheadPosition,
    });
    const tree = (state: TracksState) => (
      <PreferencesProvider><ThemeProvider>
        <TracksDispatchContext.Provider value={dispatch}>
          <TracksStateContext.Provider value={state}>
            <MasterLaneSlot pixelsPerSecond={100} contentWidth={2000} scrollLeft={0} rulerWidth={0} size={64} bodyHeight={64} bodyRef={{ current: null }} onBodyScroll={() => {}} onResize={() => {}} onResizeReset={() => {}} />
          </TracksStateContext.Provider>
        </TracksDispatchContext.Provider>
      </ThemeProvider></PreferencesProvider>
    );
    const { rerender } = render(tree(at(0)));
    const add = vi.spyOn(document, 'addEventListener');
    rerender(tree(at(0.5)));
    rerender(tree(at(1)));
    expect(add.mock.calls.filter(([type]) => type === 'mousemove')).toHaveLength(0);
  });
});
