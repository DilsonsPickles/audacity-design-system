import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';

// Tone at its boundary: just the nodes the recorder builds. `stopGate` holds
// the recorder's stop open, as reading a long recording back does
const tone = vi.hoisted(() => ({ releaseStop: null as null | (() => void) }));
vi.mock('tone', () => {
  class Node {
    gain = { value: 1 };
    connect() { return this; }
    disconnect() { return this; }
    dispose() { return this; }
  }
  class UserMedia extends Node {
    async open() { return this; }
    close() { return this; }
  }
  class Waveform extends Node {
    getValue() { return new Float32Array(2048); }
  }
  class Recorder extends Node {
    start() {}
    stop() {
      return new Promise((resolve) => {
        tone.releaseStop = () => resolve({ arrayBuffer: async () => new ArrayBuffer(8) });
      });
    }
  }
  return {
    UserMedia,
    Gain: Node,
    Waveform,
    Recorder,
    getDestination: () => new Node(),
    getContext: () => ({ rawContext: { decodeAudioData: async () => ({ duration: 1 }) } }),
  };
});

import { RecordingManager } from '../RecordingManager';

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); tone.releaseStop = null; });

describe('RecordingManager: the playhead when a recording stops (2026-12-07)', () => {
  it('stops moving the playhead at the press, not when the recording has been read back', async () => {
    const positions: number[] = [];
    const onRecordingComplete = vi.fn();
    const manager = new RecordingManager({
      onMeterUpdate: () => {},
      onPlayheadUpdate: (p) => { positions.push(p); },
      onRecordingComplete,
    });
    const started = manager.startRecording(4);
    await vi.advanceTimersByTimeAsync(100);
    await started;

    await vi.advanceTimersByTimeAsync(1000);
    expect(positions.length).toBeGreaterThan(0);
    expect(positions[positions.length - 1]).toBeCloseTo(5, 1);

    // Stop is pressed; the recording takes half a second to come back
    const stopped = manager.stopRecording();
    const atPress = positions.length;
    await vi.advanceTimersByTimeAsync(500);
    expect(positions.length).toBe(atPress);

    tone.releaseStop?.();
    await vi.advanceTimersByTimeAsync(0);
    await stopped;
    expect(onRecordingComplete).toHaveBeenCalledTimes(1);
    expect(positions.length).toBe(atPress);
    manager.dispose();
  });
});
