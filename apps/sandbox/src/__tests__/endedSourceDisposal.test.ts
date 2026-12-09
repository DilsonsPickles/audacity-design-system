import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import * as Tone from 'tone';
import { disposeEndedSourcesPromptly, ENDED_SOURCE_DISPOSE_MS } from '@audacity-ui/audio';

// THE DESKTOP OUT-OF-MEMORY CRASH (2026-12-09). Tone plays a clip as a stream
// of one-shot sources — a grain player makes about 15 a second per clip — and
// disposes each finished one in a `requestIdleCallback` with no deadline. A
// page that is never idle (playback re-rendering every frame, a hidden
// window) never runs it: measured in the desktop app, 3,385 finished sources
// alive after 45 seconds of looped playback of five clips, all waiting, and
// freed only when playback stopped. Left looping, that is the whole heap.
//
// These run Tone's REAL method (OneShotSource.prototype._onended) on a
// stand-in source, with an idle callback that never comes.

type Source = { onended: (s: unknown) => void; context: { isOffline: boolean }; dispose: ReturnType<typeof vi.fn> };
type OneShotProto = { _onended: (this: Source) => void };

const proto = Object.getPrototypeOf(Tone.ToneBufferSource.prototype) as OneShotProto;
const tonesOwn = proto._onended; // before anything is installed
const noOp = Tone.ToneBufferSource.getDefaults().onended as (s: unknown) => void;
const sourceOf = (over: Partial<Source> = {}): Source => ({ onended: vi.fn(), context: { isOffline: false }, dispose: vi.fn(), ...over });

const g = globalThis as { requestIdleCallback?: unknown };
let starvedIdle: ReturnType<typeof vi.fn>;
let hadIdle: unknown;

beforeEach(() => {
  vi.useFakeTimers();
  hadIdle = g.requestIdleCallback;
  starvedIdle = vi.fn(); // accepts the callback and never runs it
  g.requestIdleCallback = starvedIdle;
});
afterEach(() => {
  vi.useRealTimers();
  g.requestIdleCallback = hadIdle;
  proto._onended = tonesOwn;
  delete (proto as { __promptDisposal?: true }).__promptDisposal;
});

describe('a finished audio source is disposed without waiting for the page to be idle', () => {
  it('Tone alone: a page that is never idle never disposes it', () => {
    const source = sourceOf();
    tonesOwn.call(source);
    vi.advanceTimersByTime(60_000);
    expect(starvedIdle).toHaveBeenCalledTimes(1);
    expect(source.dispose).not.toHaveBeenCalled();
  });

  it('installed: it is disposed on a short timer, idle or not', () => {
    expect(disposeEndedSourcesPromptly(Tone.ToneBufferSource)).toBe(true);
    const source = sourceOf();
    const onended = source.onended;
    proto._onended.call(source);
    expect(onended).toHaveBeenCalledTimes(1);
    expect(onended).toHaveBeenCalledWith(source);
    expect(source.dispose).not.toHaveBeenCalled();
    vi.advanceTimersByTime(ENDED_SOURCE_DISPOSE_MS);
    expect(source.dispose).toHaveBeenCalledTimes(1);
    expect(starvedIdle).not.toHaveBeenCalled();
  });

  it('ends once: a second call neither calls back nor disposes again', () => {
    disposeEndedSourcesPromptly(Tone.ToneBufferSource);
    const source = sourceOf();
    const onended = source.onended;
    proto._onended.call(source);
    proto._onended.call(source);
    vi.advanceTimersByTime(1000);
    expect(onended).toHaveBeenCalledTimes(1);
    expect(source.dispose).toHaveBeenCalledTimes(1);
  });

  it('keeps Tone\'s rules: a source nobody listens to is left alone, and an offline render disposes nothing', () => {
    disposeEndedSourcesPromptly(Tone.ToneBufferSource);
    const unheard = sourceOf({ onended: noOp });
    proto._onended.call(unheard);
    const offline = sourceOf({ context: { isOffline: true } });
    const onended = offline.onended;
    proto._onended.call(offline);
    vi.advanceTimersByTime(1000);
    expect(unheard.dispose).not.toHaveBeenCalled();
    expect(onended).toHaveBeenCalledTimes(1);
    expect(offline.dispose).not.toHaveBeenCalled();
  });

  it('installing twice installs once', () => {
    disposeEndedSourcesPromptly(Tone.ToneBufferSource);
    const installed = proto._onended;
    expect(disposeEndedSourcesPromptly(Tone.ToneBufferSource)).toBe(true);
    expect(proto._onended).toBe(installed);
  });

  it('a Tone without that method is left as it is', () => {
    class Bare { static getDefaults() { return { onended: noOp }; } }
    expect(disposeEndedSourcesPromptly(Bare as unknown as typeof Tone.ToneBufferSource)).toBe(false);
  });
});
