import { useSyncExternalStore } from 'react';

/**
 * THE MICROPHONE'S METER LIVES OUTSIDE THE TRACKS STATE (2026-12-09, "fix
 * those two re-render issues too"): the mic is read 60 times a second, and
 * while its level sat in the tracks reducer every reading re-rendered the
 * whole app — the editor, every track, every clip — for one meter's bar, and
 * re-wrote the project tab's mirror of the state. Here a reading reaches only
 * the components that subscribe: the one track header that shows it.
 *
 * `peak` only ever rises between resets (a recording's start and stop), as
 * the reducer's `recordingPeakLevel` did; the level and the recent peak are
 * the latest reading's.
 */
export interface RecordingMeters {
  /** 0–100, the current level */
  level: number;
  /** 0–100+, the highest peak since the last reset */
  peak: number;
  /** 0–100, the meter's held recent peak (3 s) */
  recentPeak: number;
}

const SILENT: RecordingMeters = Object.freeze({ level: 0, peak: 0, recentPeak: 0 });

let current: RecordingMeters = SILENT;
const listeners = new Set<() => void>();
const notify = () => { for (const l of listeners) l(); };

export const recordingMeters = {
  get: (): RecordingMeters => current,

  /** A reading. The same reading again changes nothing and tells no one. */
  set(level: number, peak: number, recentPeak: number): void {
    const highest = Math.max(current.peak, peak);
    if (level === current.level && highest === current.peak && recentPeak === current.recentPeak) return;
    current = { level, peak: highest, recentPeak };
    notify();
  },

  /** Back to silence, the peak too: a recording's start and stop */
  reset(): void {
    if (current === SILENT) return;
    current = SILENT;
    notify();
  },

  subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
  },
};

const getSilent = () => SILENT;
const noSubscription = () => () => {};

/** The mic's meter, for the component that draws it. `live` false = this
 *  component shows no mic meter: it gets silence and never re-renders for a
 *  reading. */
export function useRecordingMeters(live: boolean): RecordingMeters {
  return useSyncExternalStore(live ? recordingMeters.subscribe : noSubscription, live ? recordingMeters.get : getSilent);
}

const getClipped = () => current.peak > 100;

/** Whether the mic has clipped since the last reset. Re-renders its component
 *  only when that answer changes. */
export function useRecordingClipped(): boolean {
  return useSyncExternalStore(recordingMeters.subscribe, getClipped);
}
