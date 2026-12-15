/**
 * AUTOMATION LANES (2026-12-15, docs/superpowers/specs/2026-12-15-automation-lanes-design.md):
 * timeline automation lives under its track. A track has ONE CURVE PER
 * PARAMETER (`Track.automation`) and any number of LANES, each a VIEW of one
 * parameter's curve — two lanes of one parameter show and edit the same line
 * ("as many automation lanes as you like", the user's pick: "a second view
 * of one curve"). A clip envelope lives on the clip; the two never share a
 * surface or a tool.
 */
import { AUTOMATION_LANE_DEFAULT_HEIGHT } from '@audacity-ui/core';

/** The parameters a lane can show */
export type AutomationParam = 'volume' | 'pan';

export interface AutomationPoint {
  /** Absolute project seconds — lane automation stays put when clips move */
  time: number;
  /** The value, in the field the envelope parts keep every value in —
   *  Volume: dB, −∞ = silence (the clip envelope's scale); Pan: −100 hard
   *  left … 100 hard right */
  db: number;
}

/** A track's curves, one per parameter, in time order; a parameter with
 *  no points has no entry */
export type TrackAutomation = Partial<Record<AutomationParam, AutomationPoint[]>>;

/** A lane: a view of one parameter's curve — or EMPTY, added with no
 *  parameter and given one in its header ("I want to add empty automation
 *  lanes", 2026-12-15) */
export interface AutomationLane {
  /** Unique on its track */
  id: number;
  /** Absent = an empty lane: no line, no ruler scale, nothing played */
  param?: AutomationParam;
  /** Absent = AUTOMATION_LANE_DEFAULT_HEIGHT */
  height?: number;
  /** Hidden: not drawn; the curve still plays */
  hidden?: boolean;
}

export const AUTOMATION_LANE_MIN_HEIGHT = 44;
export const AUTOMATION_LANE_MAX_HEIGHT = 400;
export { AUTOMATION_LANE_DEFAULT_HEIGHT };

export const clampLaneHeight = (h: number): number =>
  Math.min(AUTOMATION_LANE_MAX_HEIGHT, Math.max(AUTOMATION_LANE_MIN_HEIGHT, Math.round(h)));

/** The picker's list, in its order. `available: false` is shown dimmed. */
export const AUTOMATION_PARAMS: ReadonlyArray<{ param: AutomationParam; label: string; available: boolean }> = [
  { param: 'volume', label: 'Volume', available: true },
  { param: 'pan', label: 'Pan', available: true },
];

export const paramLabel = (param: AutomationParam): string =>
  AUTOMATION_PARAMS.find((p) => p.param === param)?.label ?? param;

const isParam = (v: unknown): v is AutomationParam => v === 'volume' || v === 'pan';

/** Points from a save: JSON writes −∞ as null */
function readPoints(raw: unknown): AutomationPoint[] {
  if (!Array.isArray(raw)) return [];
  return (raw as Array<Record<string, unknown>>)
    .filter((p) => p && typeof p.time === 'number')
    .map((p) => ({ time: p.time as number, db: typeof p.db === 'number' ? p.db : -Infinity }))
    .sort((a, b) => a.time - b.time);
}

/**
 * A track's lanes and curves from a save. A save from the first cut (each
 * lane holding its own points, one lane per parameter) reads as lanes over
 * curves; lanes without ids get them in order.
 */
export function readTrackAutomation(rawLanes: unknown, rawAutomation: unknown): { automationLanes?: AutomationLane[]; automation?: TrackAutomation } {
  const automation: TrackAutomation = {};
  if (rawAutomation && typeof rawAutomation === 'object') {
    for (const [param, pts] of Object.entries(rawAutomation as Record<string, unknown>)) {
      if (!isParam(param)) continue;
      const points = readPoints(pts);
      if (points.length > 0) automation[param] = points;
    }
  }
  const lanes: AutomationLane[] = [];
  if (Array.isArray(rawLanes)) {
    let nextId = 1 + rawLanes.reduce((m: number, l) => (l && typeof l.id === 'number' ? Math.max(m, l.id) : m), 0);
    for (const l of rawLanes) {
      if (!l || typeof l !== 'object') continue;
      const lane = l as Record<string, unknown>;
      if (lane.param !== undefined && !isParam(lane.param)) continue;
      const param = lane.param as AutomationParam | undefined;
      if (param && Array.isArray(lane.points) && !automation[param]) {
        const points = readPoints(lane.points);
        if (points.length > 0) automation[param] = points;
      }
      lanes.push({
        id: typeof lane.id === 'number' ? lane.id : nextId++,
        ...(param ? { param } : {}),
        ...(typeof lane.height === 'number' ? { height: clampLaneHeight(lane.height) } : {}),
        ...(lane.hidden === true ? { hidden: true } : {}),
      });
    }
  }
  return {
    ...(lanes.length > 0 ? { automationLanes: lanes } : {}),
    ...(Object.keys(automation).length > 0 ? { automation } : {}),
  };
}
