/**
 * The value of something OPTIONAL, or undefined when it fails or takes
 * longer than `limitMs` — for work a save must not wait on. (2026-12-09:
 * the Home thumbnail is drawn by a library that never finishes while the
 * window is hidden or covered, and a save sat behind it for ever.)
 */
export function settleWithin<T>(work: Promise<T>, limitMs: number): Promise<T | undefined> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(undefined), limitMs);
    work.then(
      (value) => { clearTimeout(timer); resolve(value); },
      () => { clearTimeout(timer); resolve(undefined); },
    );
  });
}
