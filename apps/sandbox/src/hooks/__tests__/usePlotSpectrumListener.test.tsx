import { renderHook, act, cleanup } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { usePlotSpectrumListener } from '../usePlotSpectrumListener';
import { OPEN_PLOT_SPECTRUM_EVENT } from '../../macros/macroActions';

afterEach(cleanup);

describe('usePlotSpectrumListener', () => {
  it('starts closed, opens on the macro step’s event, and closes when asked', () => {
    const { result } = renderHook(() => usePlotSpectrumListener());
    expect(result.current.isPlotSpectrumOpen).toBe(false);
    act(() => { window.dispatchEvent(new CustomEvent(OPEN_PLOT_SPECTRUM_EVENT)); });
    expect(result.current.isPlotSpectrumOpen).toBe(true);
    act(() => { result.current.setIsPlotSpectrumOpen(false); });
    expect(result.current.isPlotSpectrumOpen).toBe(false);
  });
});
