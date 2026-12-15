/**
 * A reverb reaches the output only through its effect chain (2026-12-15,
 * the master row's review): the chain ends in the master gain, so a
 * second, direct route to the Destination skipped the master volume and
 * its automation — and played the reverb twice.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, cleanup } from '@testing-library/react';
import React from 'react';

const toDestination = vi.fn();
vi.mock('tone', () => {
  class Reverb {
    toDestination = toDestination;
    wet = { value: 1 };
    generate = () => Promise.resolve();
    connect() { return this; }
    disconnect() {}
    dispose() {}
  }
  return { Reverb };
});
const setMasterEffectChain = vi.fn();
const setTrackEffectChain = vi.fn();
const setEffectParamAutomation = vi.fn();
vi.mock('@audacity-ui/audio', () => ({
  getAudioPlaybackManager: () => ({ setMasterEffectChain, setTrackEffectChain, setEffectParamAutomation }),
}));

import { AudioEngineProvider, useAudioEngine } from '../AudioEngineContext';
import type { Track } from '../TracksContext';

afterEach(cleanup);

const WET_CURVE = [{ time: 1, db: 100 }, { time: 3, db: 0 }];

function Chains() {
  const engine = useAudioEngine();
  React.useEffect(() => {
    engine.updateEffectChains(
      [{
        id: 1, name: 'T', clips: [],
        effects: [{ name: 'Reverb', enabled: true, instanceId: 1 }],
        automation: { 'fx:1:wet': WET_CURVE },
      } as unknown as Track],
      [{ name: 'Reverb', enabled: true } as never],
    );
  }, [engine]);
  return null;
}

describe('a reverb', () => {
  it('is put in its chain and never wired straight to the output', () => {
    render(<AudioEngineProvider><Chains /></AudioEngineProvider>);
    expect(setMasterEffectChain).toHaveBeenCalledWith([expect.anything()]);
    expect(setTrackEffectChain).toHaveBeenCalledWith(0, [expect.anything()]);
    expect(toDestination).not.toHaveBeenCalled();
  });

  // EFFECT PARAMETERS (2026-12-15): the Reverb's Wet/Dry lane reaches the engine
  it('has its Wet/Dry automation handed to the engine: the node\'s wet, the lane\'s curve, a percentage mapped to 0–1', () => {
    setEffectParamAutomation.mockClear();
    render(<AudioEngineProvider><Chains /></AudioEngineProvider>);
    expect(setEffectParamAutomation).toHaveBeenCalledTimes(1);
    const entries = setEffectParamAutomation.mock.calls[0][0] as Array<{ param: unknown; points: unknown; base: () => number; toParam: (v: number) => number }>;
    expect(entries).toHaveLength(1);
    expect(entries[0].points).toBe(WET_CURVE);
    expect(entries[0].param).toEqual({ value: 1 });
    expect(entries[0].base()).toBe(100);
    expect(entries[0].toParam(50)).toBe(0.5);
    expect(entries[0].toParam(250)).toBe(1);
  });
});

