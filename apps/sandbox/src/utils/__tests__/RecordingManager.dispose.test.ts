import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';

// Tone at its boundary. `open` is held until the test lets the microphone
// answer, as a real getUserMedia takes a moment.
const tone = vi.hoisted(() => ({ opens: [] as Array<() => void>, closed: 0, waveforms: 0 }));
vi.mock('tone', () => {
  class Node {
    gain = { value: 1 };
    connect() { return this; }
    disconnect() { return this; }
    dispose() { return this; }
  }
  class UserMedia extends Node {
    open() { return new Promise<this>((resolve) => { tone.opens.push(() => resolve(this)); }); }
    close() { tone.closed++; return this; }
  }
  class Waveform extends Node {
    constructor() { super(); tone.waveforms++; }
    getValue() { return new Float32Array(2048); }
  }
  return { UserMedia, Gain: Node, Waveform, getDestination: () => new Node() };
});

import { RecordingManager } from '../RecordingManager';

const liveCount = () => (RecordingManager as unknown as { live: Set<unknown> }).live.size;

beforeEach(() => { vi.useFakeTimers(); tone.opens.length = 0; tone.closed = 0; tone.waveforms = 0; });
afterEach(() => { vi.useRealTimers(); });

describe('RecordingManager: disposed while the microphone is still opening (2026-12-09)', () => {
  // React's StrictMode (and any quick unmount) disposes a manager a moment
  // after it was told to start. Its stop found it "not monitoring yet" and did
  // nothing; then the microphone answered and the manager came alive with no
  // one holding it — a second open mic and a second 60-a-second meter loop,
  // for as long as the page lived.
  it('does not come alive afterwards: no meter loop, no open microphone', async () => {
    const onMeterUpdate = vi.fn();
    const manager = new RecordingManager({ onMeterUpdate, onPlayheadUpdate: () => {}, onRecordingComplete: () => {} });
    const starting = manager.startMonitoring();
    manager.dispose();

    tone.opens[0]();                       // the microphone answers, too late
    await vi.advanceTimersByTimeAsync(200);
    await starting;

    expect(liveCount()).toBe(0);
    expect(tone.closed).toBe(1);           // the stream it was handed is closed
    expect(tone.waveforms).toBe(0);
    await vi.advanceTimersByTimeAsync(1000);
    expect(onMeterUpdate).not.toHaveBeenCalled();
  });

  it('disposed during the 100 ms settle after the microphone answered: the same', async () => {
    const onMeterUpdate = vi.fn();
    const manager = new RecordingManager({ onMeterUpdate, onPlayheadUpdate: () => {}, onRecordingComplete: () => {} });
    const starting = manager.startMonitoring();
    tone.opens[0]();
    await vi.advanceTimersByTimeAsync(50);
    manager.dispose();
    await vi.advanceTimersByTimeAsync(200);
    await starting;

    expect(liveCount()).toBe(0);
    expect(tone.closed).toBe(1);
    await vi.advanceTimersByTimeAsync(1000);
    expect(onMeterUpdate).not.toHaveBeenCalled();
  });

  it('a manager left alone starts as before', async () => {
    const onMeterUpdate = vi.fn();
    const manager = new RecordingManager({ onMeterUpdate, onPlayheadUpdate: () => {}, onRecordingComplete: () => {} });
    const starting = manager.startMonitoring();
    tone.opens[0]();
    await vi.advanceTimersByTimeAsync(200);
    await starting;
    expect(liveCount()).toBe(1);
    await vi.advanceTimersByTimeAsync(100);
    expect(onMeterUpdate).toHaveBeenCalled();
    manager.dispose();
    expect(liveCount()).toBe(0);
  });
});
