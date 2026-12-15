/**
 * AUTOMATION LANES (2026-12-15, docs/superpowers/specs/2026-12-15-automation-lanes-design.md):
 * timeline automation lives in a lane under its track, one lane per
 * parameter, added from the track header's Add automation. A clip
 * envelope lives on the clip; the two never share a surface or a tool.
 */
import { AUTOMATION_LANE_DEFAULT_HEIGHT } from '@audacity-ui/core';

/** The parameters a lane can automate. Pan is in the picker but not yet
 *  built: the engine has no pan, and its line needs an L–C–R scale. */
export type AutomationParam = 'volume' | 'pan';

export interface AutomationPoint {
  /** Absolute project seconds — lane automation stays put when clips move */
  time: number;
  /** The value, in the field the envelope parts keep every value in —
   *  Volume: dB, −∞ = silence (the clip envelope's scale); Pan: −100 hard
   *  left … 100 hard right */
  db: number;
}

export interface AutomationLane {
  /** One lane per parameter, so the parameter is the lane's key */
  param: AutomationParam;
  points: AutomationPoint[];
  /** Absent = AUTOMATION_LANE_DEFAULT_HEIGHT */
  height?: number;
  /** Hidden lanes keep their automation, which still plays */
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

/** A track's lane for a parameter, if it has one */
export const laneOf = (lanes: readonly AutomationLane[] | undefined, param: AutomationParam): AutomationLane | undefined =>
  lanes?.find((l) => l.param === param);

/** Points from a saved project: JSON writes −∞ as null */
export function readAutomationLanes(raw: unknown): AutomationLane[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const out: AutomationLane[] = [];
  for (const l of raw) {
    if (!l || typeof l !== 'object') continue;
    const lane = l as Record<string, unknown>;
    if (lane.param !== 'volume' && lane.param !== 'pan') continue;
    const points = Array.isArray(lane.points)
      ? (lane.points as Array<Record<string, unknown>>)
        .filter((p) => p && typeof p.time === 'number')
        .map((p) => ({ time: p.time as number, db: typeof p.db === 'number' ? p.db : -Infinity }))
        .sort((a, b) => a.time - b.time)
      : [];
    out.push({
      param: lane.param,
      points,
      ...(typeof lane.height === 'number' ? { height: clampLaneHeight(lane.height) } : {}),
      ...(lane.hidden === true ? { hidden: true } : {}),
    });
  }
  return out.length > 0 ? out : undefined;
}
