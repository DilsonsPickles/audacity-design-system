// @vitest-environment jsdom
/**
 * THE GHOST MATCHES ITS CLIP (2026-12-16, "Not sure, what do you think?" —
 * my call): a clip's body draws its waveform as it will sound, shrunk by
 * its fades, its crossfades and its clip envelope; the ghost under it is
 * handed the same, so the two never disagree. jsdom draws no canvas, so
 * this reads what the ghost hands the clip body.
 */
import { describe, it, expect, afterEach, vi } from 'vitest';
import { render, cleanup } from '@testing-library/react';
import type { Clip } from '../../../contexts/TracksContext';

vi.mock('@audacity-ui/components', async (original) => {
  const actual = await original<typeof import('@audacity-ui/components')>();
  return {
    ...actual,
    ClipBody: (props: { fadeRegions?: unknown; envelope?: unknown; showEnvelope?: boolean }) => (
      <div
        data-test-body=""
        data-fade-regions={JSON.stringify(props.fadeRegions ?? null)}
        data-envelope={JSON.stringify(props.envelope ?? null)}
        data-show-envelope={String(props.showEnvelope ?? false)}
      />
    ),
  };
});

import { LaneClipGhosts } from '../LaneClipGhosts';

afterEach(cleanup);

const clip = (over: Partial<Clip>): Clip => ({ id: 1, name: 'Take', start: 0, duration: 4, waveform: [0, 0.5], envelopePoints: [], ...over } as Clip);
const bodies = (c: HTMLElement) => Array.from(c.querySelectorAll<HTMLElement>('[data-lane-clip-ghost]')).map((g) => {
  const body = g.querySelector('[data-test-body]') as HTMLElement;
  return {
    id: g.getAttribute('data-lane-clip-ghost'),
    fades: JSON.parse(body.getAttribute('data-fade-regions')!) as Array<{ side: string; start: number; end: number }> | null,
    envelope: JSON.parse(body.getAttribute('data-envelope')!),
    showEnvelope: body.getAttribute('data-show-envelope'),
  };
});
const draw = (clips: Clip[]) => render(<LaneClipGhosts clips={clips} trackColor="blue" pixelsPerSecond={100} height={63} />).container;

describe('a ghost clip is drawn as its clip is', () => {
  it('a clip\'s quick fades shape its ghost, in the clip\'s own time', () => {
    const [ghost] = bodies(draw([clip({ start: 2, fadeIn: 1, fadeOut: 0.5 })]));
    expect(ghost.fades?.map((f) => [f.side, f.start, f.end])).toEqual([['in', 0, 1], ['out', 3.5, 4]]);
  });

  it('a clip with no fades has none on its ghost', () => {
    const [ghost] = bodies(draw([clip({})]));
    expect(ghost.fades ?? []).toEqual([]);
  });

  it('two clips that overlap crossfade in their ghosts too, each over the shared stretch', () => {
    // 0–4 and 3–7: the overlap is 3–4
    const [a, b] = bodies(draw([clip({ id: 1, start: 0, duration: 4 }), clip({ id: 2, start: 3, duration: 4 })]));
    expect(a.fades?.map((f) => [f.side, f.start, f.end])).toEqual([['out', 3, 4]]);
    expect(b.fades?.map((f) => [f.side, f.start, f.end])).toEqual([['in', 0, 1]]);
  });

  it('a clip\'s envelope shapes its ghost, and the envelope\'s own line is not drawn again', () => {
    const points = [{ time: 1, db: -12 }, { time: 3, db: 0 }];
    const [ghost] = bodies(draw([clip({ envelopePoints: points })]));
    expect(ghost.envelope).toEqual(points);
    expect(ghost.showEnvelope).toBe('false');
  });
});
