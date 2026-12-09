import { describe, it, expect, vi, afterEach } from 'vitest';
import { settleWithin } from '../settleWithin';

// A SAVE NEVER WAITS ON THE THUMBNAIL (2026-12-09): the picture of the
// canvas for Home is drawn by a library that never finishes while the
// window is hidden or covered (measured in the desktop app: still pending
// after 5 s) — and the save sat behind it, writing nothing, saying nothing.
// Anything optional that a save waits for gets a limit.
afterEach(() => { vi.useRealTimers(); });

describe('settleWithin', () => {
  it('a result in time is the result', async () => {
    expect(await settleWithin(Promise.resolve('picture'), 1000)).toBe('picture');
  });

  it('one that never comes is given up on at the limit', async () => {
    vi.useFakeTimers();
    const waiting = settleWithin(new Promise<string>(() => {}), 1500);
    let settled: string | undefined | 'not yet' = 'not yet';
    void waiting.then((value) => { settled = value; });
    await vi.advanceTimersByTimeAsync(1499);
    expect(settled).toBe('not yet');
    await vi.advanceTimersByTimeAsync(1);
    expect(settled).toBeUndefined();
  });

  it('one that fails is nothing, not an error', async () => {
    expect(await settleWithin(Promise.reject(new Error('no canvas')), 1000)).toBeUndefined();
  });
});
