import { describe, it, expect } from 'vitest';
import { mixRegion, clipRenderWindow, type RegionBuffer } from '@audacity-ui/audio';

// PLOT SPECTRUM READS A RANGE AS IT IS HEARD (2026-12-08, the spec's AC18 /
// #5903, "analyse as heard"): the audio package mixes the clips that
// overlap a range to mono, and a clip with its own speed or pitch is
// rendered first — these are the two pure pieces of that

const buffer = (rate: number, channels: number[][]): RegionBuffer => ({
  sampleRate: rate,
  length: channels[0].length,
  numberOfChannels: channels.length,
  getChannelData: (ch: number) => Float32Array.from(channels[ch]),
});

describe('mixRegion', () => {
  it('averages a clip’s channels, sums the clips and honours where each reads from', () => {
    const rate = 10;
    // a stereo clip at 0 s reading from 0.2 s into its source; a mono clip at 0.5 s
    const a = { start: 0, duration: 1, offset: 0.2, buffer: buffer(rate, [[0, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1], [0, 0, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3]]) };
    const b = { start: 0.5, duration: 0.5, offset: 0, buffer: buffer(rate, [[10, 10, 10, 10, 10]]) };
    const out = mixRegion([a, b], 0, 1)!;
    expect(out.sampleRate).toBe(10);
    expect(out.rates).toEqual([10]);
    expect(Array.from(out.samples)).toEqual([2, 2, 2, 2, 2, 12, 12, 12, 12, 12]);
  });

  it('reads only the part of a clip inside the range', () => {
    const c = { start: 0, duration: 1, offset: 0, buffer: buffer(10, [[0, 1, 2, 3, 4, 5, 6, 7, 8, 9]]) };
    expect(Array.from(mixRegion([c], 0.3, 0.6)!.samples)).toEqual([3, 4, 5]);
  });

  it('lists every rate it met, and is null with nothing to read', () => {
    const one = { start: 0, duration: 1, offset: 0, buffer: buffer(10, [[1, 1, 1, 1, 1, 1, 1, 1, 1, 1]]) };
    const two = { start: 0, duration: 1, offset: 0, buffer: buffer(20, [Array(20).fill(1)]) };
    expect(mixRegion([one, two], 0, 1)!.rates).toEqual([10, 20]);
    expect(mixRegion([], 0, 1)).toBeNull();
  });
});

describe('clipRenderWindow', () => {
  it('a plain clip needs no render', () => {
    expect(clipRenderWindow({ start: 0, duration: 4, trimStart: 0 }, 1, 2).render).toBe(false);
  });

  it('a stretched or pitched clip renders the part inside the range, from the right place in its source', () => {
    // twice as long as its source, 1 s trimmed off the head
    const w = clipRenderWindow({ start: 10, duration: 8, trimStart: 1, stretchFactor: 2 }, 12, 30);
    expect(w).toEqual({ render: true, from: 12, to: 18, sourceOffset: 1 + 2 / 2 });
    expect(clipRenderWindow({ start: 0, duration: 4, pitchSemitones: -2 }, 0, 4)).toEqual({ render: true, from: 0, to: 4, sourceOffset: 0 });
  });
});
