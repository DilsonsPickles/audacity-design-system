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
    generate = () => Promise.resolve();
    connect() { return this; }
    disconnect() {}
    dispose() {}
  }
  return { Reverb };
});
const setMasterEffectChain = vi.fn();
const setTrackEffectChain = vi.fn();
vi.mock('@audacity-ui/audio', () => ({
  getAudioPlaybackManager: () => ({ setMasterEffectChain, setTrackEffectChain }),
}));

import { AudioEngineProvider, useAudioEngine } from '../AudioEngineContext';
import type { Track } from '../TracksContext';

afterEach(cleanup);

function Chains() {
  const engine = useAudioEngine();
  React.useEffect(() => {
    engine.updateEffectChains(
      [{ id: 1, name: 'T', clips: [], effects: [{ name: 'Reverb', enabled: true }] } as unknown as Track],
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
});
