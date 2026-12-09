import * as Tone from 'tone';

/**
 * A FINISHED AUDIO SOURCE IS DISPOSED WITHOUT WAITING FOR THE PAGE TO BE IDLE
 * (2026-12-09, the desktop app's out-of-memory crash).
 *
 * Tone plays a clip as a stream of one-shot sources: a Player makes one per
 * start, a GrainPlayer one per GRAIN — about 15 a second per clip at our
 * grain size — and each stays connected to its player's output until it is
 * disposed. Tone disposes a finished one in `requestIdleCallback` with NO
 * deadline (OneShotSource._onended), and a page that is never idle never runs
 * it: while audio plays the app re-renders every frame, and a hidden window's
 * idle callbacks barely run at all. Measured in the desktop app, looping five
 * clips: 3,385 finished sources alive after 45 seconds, every one of them
 * stopped and waiting, about half a megabyte a second — and all of it freed
 * the moment playback stopped, which is why nothing showed at rest. Left
 * looping, that is the whole heap in a few hours.
 *
 * Tone's own fallback, for a browser with no requestIdleCallback, is a 10 ms
 * timer. This makes that the rule: the same method, the same order, the
 * timer always. A hidden window throttles timers to about one a second, which
 * still runs them.
 *
 * It replaces one method on OneShotSource's prototype (ToneBufferSource's and
 * ToneOscillatorNode's parent), so it reaches every source Tone makes.
 */
interface OneShotSource {
  onended: (source: unknown) => void;
  context: { isOffline: boolean };
  dispose(): unknown;
}
interface OneShotPrototype {
  _onended?: (this: OneShotSource) => void;
  __promptDisposal?: true;
}
interface BufferSourceClass {
  prototype: object;
  getDefaults?: () => { onended?: unknown };
}

/** Tone's fallback delay, in ms */
export const ENDED_SOURCE_DISPOSE_MS = 10;

/** Installs it (once). False when this Tone has no such method to replace —
 *  then nothing is changed. */
export function disposeEndedSourcesPromptly(bufferSource: BufferSourceClass = Tone.ToneBufferSource as unknown as BufferSourceClass): boolean {
  const proto = Object.getPrototypeOf(bufferSource.prototype) as OneShotPrototype | null;
  // Tone marks "no listener" and "already ended" with its one shared no-op
  const noOp = bufferSource.getDefaults?.().onended;
  if (!proto || typeof proto._onended !== 'function' || typeof noOp !== 'function') return false;
  if (proto.__promptDisposal) return true;

  proto._onended = function (this: OneShotSource) {
    if (this.onended === noOp) return;
    this.onended(this);
    // only ever called once
    this.onended = noOp as OneShotSource['onended'];
    // an offline render keeps its sources: it is read back afterwards
    if (!this.context.isOffline) setTimeout(() => this.dispose(), ENDED_SOURCE_DISPOSE_MS);
  };
  proto.__promptDisposal = true;
  return true;
}
