import { describe, it, expect } from 'vitest';
import {
  effectiveRowHeight,
  computeGroupLayout,
  laneStackHeight,
  trackIndexToY,
  yToTrackIndex,
  AUTOMATION_LANE_DEFAULT_HEIGHT,
} from '../coordinates';

// AUTOMATION LANES (2026-12-15): a track's open lanes sit under it, INSIDE
// its row — so every y-walk that reads the one row-height rule agrees.
const D = 114;

describe('automation lanes in the row-height rule', () => {
  const tracks = [
    { id: 1, clips: [], height: 100, automationLanes: [{ height: 60 }, { height: 50, hidden: true }, { height: 40 }] },
    { id: 2, clips: [], height: 80 },
    { id: 3, clips: [], type: 'folder', collapsed: true },
    { id: 4, clips: [], height: 90, folderId: 3, automationLanes: [{ height: 60 }] },
  ];

  // Since 2026-12-16 the lanes' 32px HEADING ROW (24 for its first hour) is part of it
  it('a track\'s row is its own height plus its lanes\' heading row and its VISIBLE lanes', () => {
    expect(laneStackHeight(tracks[0])).toBe(32 + 100);
    expect(effectiveRowHeight(tracks, 0, D)).toBe(232);
    expect(effectiveRowHeight(tracks, 1, D)).toBe(80);
  });

  it('a lane with no height takes the default', () => {
    expect(laneStackHeight({ automationLanes: [{}] })).toBe(32 + AUTOMATION_LANE_DEFAULT_HEIGHT);
  });

  it('a track hidden in a collapsed group takes no room, lanes and all; a folder row has none', () => {
    expect(effectiveRowHeight(tracks, 3, D)).toBe(0);
    expect(effectiveRowHeight([{ id: 9, type: 'folder', automationLanes: [{ height: 60 }] }], 0, D)).toBe(28);
  });

  it('computeGroupLayout agrees with effectiveRowHeight on every row', () => {
    const layout = computeGroupLayout(tracks, D);
    layout.forEach((row, i) => expect(row.height).toBe(effectiveRowHeight(tracks, i, D)));
  });

  it('the next track starts under the lanes, and a y in a lane resolves to its track', () => {
    const gap = 2;
    const top = (i: number) => trackIndexToY(i, tracks, 0, gap, D);
    expect(top(1) - top(0)).toBe(232 + gap);
    expect(yToTrackIndex(top(0) + 150, tracks, 0, gap, D)).toBe(0);
    expect(yToTrackIndex(top(0) + 110, tracks, 0, gap, D)).toBe(0);
    expect(yToTrackIndex(top(1) + 10, tracks, 0, gap, D)).toBe(1);
  });
});
