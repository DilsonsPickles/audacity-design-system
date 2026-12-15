// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest';
import { renderHook, cleanup, act } from '@testing-library/react';
import type { AudioPlaybackManager } from '@audacity-ui/audio';
import { useMasterMeter } from '../useMasterMeter';

afterEach(cleanup);

function setup() {
  const setMasterVolume = vi.fn();
  // justified: shape-only test stub — useMasterMeter only calls setMasterVolume on the ref
  const audioManagerRef = { current: { setMasterVolume } as unknown as AudioPlaybackManager };
  const { result } = renderHook(() => useMasterMeter({ masterMeterLevel: 0, audioManagerRef }));
  return { result, setMasterVolume };
}

describe('the master mute', () => {
  it('silences the output and keeps the volume; unmuting puts the volume back', () => {
    const { result, setMasterVolume } = setup();
    act(() => result.current.handleMasterVolumeChange(0.6));
    act(() => result.current.toggleMasterMute());
    expect(result.current.masterMuted).toBe(true);
    expect(result.current.masterVolume).toBe(0.6);
    expect(setMasterVolume).toHaveBeenLastCalledWith(0);
    act(() => result.current.toggleMasterMute());
    expect(result.current.masterMuted).toBe(false);
    expect(setMasterVolume).toHaveBeenLastCalledWith(0.6);
  });

  it('a volume moved while muted is kept, and the output stays silent', () => {
    const { result, setMasterVolume } = setup();
    act(() => result.current.toggleMasterMute());
    act(() => result.current.handleMasterVolumeChange(0.3));
    expect(result.current.masterVolume).toBe(0.3);
    expect(setMasterVolume).toHaveBeenLastCalledWith(0);
    act(() => result.current.toggleMasterMute());
    expect(setMasterVolume).toHaveBeenLastCalledWith(0.3);
  });
});
