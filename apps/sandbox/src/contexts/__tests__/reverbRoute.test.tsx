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

const MASTER_WET_CURVE = [{ time: 2, db: 30 }];

function Chains({ masterAutomation }: { masterAutomation?: Record<string, { time: number; db: number }[]> }) {
  const engine = useAudioEngine();
  React.useEffect(() => {
    engine.updateEffectChains(
      [{
        id: 1, name: 'T', clips: [],
        effects: [{ name: 'Reverb', enabled: true, instanceId: 1 }],
        automation: { 'fx:1:wet': WET_CURVE },
      } as unknown as Track],
      [{ name: 'Reverb', enabled: true, instanceId: 1 } as never],
      masterAutomation,
    );
  }, [engine, masterAutomation]);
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
    // The track's Reverb, then the master's (no curve: it rests at its own value)
    expect(entries).toHaveLength(2);
    expect(entries[1].points).toEqual([]);
    expect(entries[0].points).toBe(WET_CURVE);
    expect(entries[0].param).toEqual({ value: 1 });
    expect(entries[0].base()).toBe(100);
    expect(entries[0].toParam(50)).toBe(0.5);
    expect(entries[0].toParam(250)).toBe(1);
  });

  // THE MASTER'S LANES (2026-12-16): a master Reverb's Wet/Dry curve is heard too
  it('a master Reverb\'s Wet/Dry automation reaches the engine with the master\'s curve', () => {
    setEffectParamAutomation.mockClear();
    render(<AudioEngineProvider><Chains masterAutomation={{ 'fx:1:wet': MASTER_WET_CURVE }} /></AudioEngineProvider>);
    const entries = setEffectParamAutomation.mock.calls[0][0] as Array<{ param: unknown; points: unknown; toParam: (v: number) => number }>;
    expect(entries).toHaveLength(2);
    expect(entries[1].points).toBe(MASTER_WET_CURVE);
    expect(entries[1].toParam(30)).toBeCloseTo(0.3);
    // …and it is the master's own node, not the track's
    expect(entries[1].param).not.toBe(entries[0].param);
  });
});

