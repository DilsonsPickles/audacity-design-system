/**
 * Found in the browser (2026-12-15, automation lanes): every envelope
 * overlay named its point masks `point-mask-0`, `point-mask-1`, …, so with
 * two overlays on the page `url(#point-mask-0)` resolved to the FIRST
 * overlay's mask, drawn at that overlay's points — every other overlay's
 * points were masked away. Each overlay's ids are its own now.
 */
import { describe, it, expect, afterEach } from 'vitest';
import { render, cleanup } from '@testing-library/react';
import { EnvelopeOverlay } from '../EnvelopeOverlay';

afterEach(cleanup);

describe('two envelope overlays on one page', () => {
  it('every mask a point uses is defined inside its own overlay', () => {
    const { container } = render(
      <>
        {/* As the automation lanes draw them: a transparent centre is a masked ring */}
        <EnvelopeOverlay points={[{ time: 1, db: 0 }]} duration={10} width={1000} height={64} pointColor="#b8ff00" pointCenterColor="transparent" />
        <EnvelopeOverlay points={[{ time: 5, db: -12 }]} duration={10} width={1000} height={64} pointColor="#b8ff00" pointCenterColor="transparent" />
      </>,
    );
    const svgs = Array.from(container.querySelectorAll('svg.envelope-overlay'));
    expect(svgs).toHaveLength(2);
    const ids = Array.from(container.querySelectorAll('[id]')).map((e) => e.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const svg of svgs) {
      const refs = Array.from(svg.querySelectorAll('[mask]')).map((e) => /url\(#(.+)\)/.exec(e.getAttribute('mask') ?? '')?.[1]);
      expect(refs.length).toBeGreaterThan(0);
      for (const id of refs) expect(svg.querySelector(`[id="${id}"]`)).not.toBeNull();
    }
  });
});
