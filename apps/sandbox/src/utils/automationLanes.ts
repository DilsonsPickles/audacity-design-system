/**
 * AUTOMATION LANES (2026-12-15, docs/superpowers/specs/2026-12-15-automation-lanes-design.md):
 * timeline automation lives under its track. A track has ONE CURVE PER
 * PARAMETER (`Track.automation`) and any number of LANES, each a VIEW of one
 * parameter's curve — two lanes of one parameter show and edit the same line
 * ("as many automation lanes as you like", the user's pick: "a second view
 * of one curve"). A clip envelope lives on the clip; the two never share a
 * surface or a tool.
 */
import { AUTOMATION_LANE_DEFAULT_HEIGHT, getEffectByName, formatEffectParameter, type EffectParameterDef } from '@audacity-ui/core';
import { DB_ENVELOPE_SCALE, PAN_ENVELOPE_SCALE, linearEnvelopeScale, type EnvelopeScale } from '@audacity-ui/components';

/**
 * The parameters a lane can show: the track's own Volume and Pan, or a
 * parameter of an effect ON the track (2026-12-15, "Now give me effect
 * parameters") — `fx:<the effect's instance id on its track>:<the
 * parameter's id>`, so reordering the chain moves nothing and two Reverbs
 * are two sets of parameters.
 */
export type AutomationParam = 'volume' | 'pan' | `fx:${number}:${string}`;

export const effectParam = (instanceId: number, paramId: string): AutomationParam => `fx:${instanceId}:${paramId}`;

export function parseEffectParam(param: string): { instanceId: number; paramId: string } | null {
  const m = /^fx:(\d+):([\w-]+)$/.exec(param);
  return m ? { instanceId: Number(m[1]), paramId: m[2] } : null;
}

/** What this file needs of an effect in a track's chain */
export interface LaneEffect {
  name: string;
  /** Unique on its track; given when the effect is added or loaded */
  instanceId?: number;
}

/** Effects with no instance id get one above the highest on the track;
 *  the same array when every one has its own */
export function withEffectInstanceIds<E extends LaneEffect>(effects: E[]): E[] {
  if (effects.every((e) => typeof e.instanceId === 'number')) return effects;
  let next = 1 + effects.reduce((m, e) => Math.max(m, e.instanceId ?? 0), 0);
  return effects.map((e) => (typeof e.instanceId === 'number' ? e : { ...e, instanceId: next++ }));
}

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

/** WHO A LANE BELONGS TO (2026-12-16): a track, by its index, or the master
 *  — the master row's lanes are the tracks' lanes, owned by the master */
export const MASTER_LANES = 'master' as const;
export type LaneOwner = number | typeof MASTER_LANES;
/** The master's stand-in for a track id in `TracksState.selectedLane` (no track has it) */
export const MASTER_LANE_TRACK_ID = -1;

/** The colours a lane's line can take: the track palette's nine, in the
 *  Track color menu's order (2026-12-15, "We also want to be able to
 *  change the lane's line color") */
export const LANE_COLOURS = ['cyan', 'blue', 'violet', 'magenta', 'red', 'orange', 'yellow', 'green', 'teal'] as const;
export type LaneColour = typeof LANE_COLOURS[number];
const isLaneColour = (v: unknown): v is LaneColour => (LANE_COLOURS as readonly unknown[]).includes(v);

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
  /** The line's colour IN THIS LANE (a lane is a view: two lanes of one
   *  curve may differ) — a palette name, drawn in its clip header tone.
   *  Absent = the envelope's own colour */
  color?: LaneColour;
}

export const AUTOMATION_LANE_MIN_HEIGHT = 44;
export const AUTOMATION_LANE_MAX_HEIGHT = 400;
export { AUTOMATION_LANE_DEFAULT_HEIGHT };

export const clampLaneHeight = (h: number): number =>
  Math.min(AUTOMATION_LANE_MAX_HEIGHT, Math.max(AUTOMATION_LANE_MIN_HEIGHT, Math.round(h)));

/** The track's own parameters, in the picker's order */
export const AUTOMATION_PARAMS: ReadonlyArray<{ param: AutomationParam; label: string; available: boolean }> = [
  { param: 'volume', label: 'Volume', available: true },
  { param: 'pan', label: 'Pan', available: true },
];

/** Each effect in the chain that has parameters, with the name the picker
 *  gives it: "Reverb", and "Reverb 2" for a second of the same kind */
function effectsWithParameters(effects: ReadonlyArray<LaneEffect>): Array<{ instanceId: number; label: string; parameters: EffectParameterDef[] }> {
  const seen = new Map<string, number>();
  const out: Array<{ instanceId: number; label: string; parameters: EffectParameterDef[] }> = [];
  for (const effect of effects) {
    const parameters = getEffectByName(effect.name)?.parameters ?? [];
    if (parameters.length === 0 || typeof effect.instanceId !== 'number') continue;
    const n = (seen.get(effect.name) ?? 0) + 1;
    seen.set(effect.name, n);
    out.push({ instanceId: effect.instanceId, label: n === 1 ? effect.name : `${effect.name} ${n}`, parameters });
  }
  return out;
}

/** A row of the picker: a parameter, or — with `children` — an effect,
 *  a parent row whose own list holds its parameters (its `value` is only
 *  the row's key) */
export interface AutomationParamOption {
  value: string;
  label: string;
  /** AUTOMATED (2026-12-16, "a little pip next to the parameters that have
   *  been automated"): its curve has points — the picker gives it a pip */
  marked?: boolean;
  children?: Array<{ value: AutomationParam; label: string; marked?: boolean }>;
}

/**
 * The picker's list for a track: Volume, Pan, then EACH EFFECT AS A PARENT
 * with its parameters under it, in the chain's order (2026-12-15, "perhaps
 * each effect will be a parent menu item in the automation parameter
 * picker?" — a flat "Reverb: Wet/Dry" list for the first hours).
 */
export function automationParamOptions(track: { effects?: ReadonlyArray<LaneEffect>; automation?: TrackAutomation }): AutomationParamOption[] {
  // Automated = its curve has points: what plays, and what a control follows
  const mark = (param: AutomationParam) => ((track.automation?.[param]?.length ?? 0) > 0 ? { marked: true } : {});
  return [
    ...AUTOMATION_PARAMS.map((p) => ({ value: p.param as string, label: p.label, ...mark(p.param) })),
    ...effectsWithParameters(track.effects ?? []).map((e) => ({
      value: `fx:${e.instanceId}`,
      label: e.label,
      children: e.parameters.map((p) => {
        const param = effectParam(e.instanceId, p.id);
        return { value: param, label: p.name, ...mark(param) };
      }),
    })),
  ];
}

/** A parameter's name among a picker's rows — "Volume", "Reverb: Wet/Dry";
 *  undefined when the rows do not offer it */
export function optionLabelOf(options: ReadonlyArray<AutomationParamOption>, param: string | undefined): string | undefined {
  if (!param) return undefined;
  for (const option of options) {
    if (!option.children && option.value === param) return option.label;
    const child = option.children?.find((c) => c.value === param);
    if (child) return `${option.label}: ${child.label}`;
  }
  return undefined;
}

/** What a lane's parameter is: its name, the scale its line is drawn and
 *  edited on, and what the ruler beside it shows */
export interface LaneParamInfo {
  label: string;
  kind: 'db' | 'pan' | 'linear';
  scale: EnvelopeScale;
  /** For 'linear': the parameter's range */
  min?: number;
  max?: number;
}

/** One scale object per parameter definition: the envelope parts bind to it */
const linearScales = new WeakMap<EffectParameterDef, EnvelopeScale>();
function scaleOf(def: EffectParameterDef): EnvelopeScale {
  let scale = linearScales.get(def);
  if (!scale) {
    scale = linearEnvelopeScale({ min: def.min, max: def.max, rest: def.default, format: (v) => formatEffectParameter(def, v) });
    linearScales.set(def, scale);
  }
  return scale;
}

/** A lane's parameter on its track; null for a parameter of an effect the
 *  track does not have (the lane then reads as empty) */
export function laneParamInfo(track: { effects?: ReadonlyArray<LaneEffect> }, param: AutomationParam): LaneParamInfo | null {
  if (param === 'volume') return { label: 'Volume', kind: 'db', scale: DB_ENVELOPE_SCALE };
  if (param === 'pan') return { label: 'Pan', kind: 'pan', scale: PAN_ENVELOPE_SCALE };
  const key = parseEffectParam(param);
  if (!key) return null;
  const effect = effectsWithParameters(track.effects ?? []).find((e) => e.instanceId === key.instanceId);
  const def = effect?.parameters.find((p) => p.id === key.paramId);
  if (!effect || !def) return null;
  return { label: `${effect.label}: ${def.name}`, kind: 'linear', scale: scaleOf(def), min: def.min, max: def.max };
}

export const paramLabel = (param: AutomationParam, track: { effects?: ReadonlyArray<LaneEffect> } = {}): string =>
  laneParamInfo(track, param)?.label ?? param;

const isParam = (v: unknown): v is AutomationParam =>
  v === 'volume' || v === 'pan' || (typeof v === 'string' && parseEffectParam(v) !== null);

/**
 * CONTROLS FOLLOW THEIR AUTOMATION (2026-12-15, "I was expecting the pan
 * knob … to move"): what a parameter's curve says at a time — linear
 * between points, the first held before and the last after — which is what
 * its knob shows while the playhead is there. Undefined with no curve: the
 * knob keeps its own value.
 */
export function automatedValue(track: { automation?: TrackAutomation }, param: AutomationParam, time: number): number | undefined {
  const points = track.automation?.[param];
  if (!points || points.length === 0) return undefined;
  if (time <= points[0].time) return points[0].db;
  const last = points[points.length - 1];
  if (time >= last.time) return last.db;
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i];
    const b = points[i + 1];
    if (time >= a.time && time <= b.time) {
      return b.time === a.time ? b.db : a.db + ((time - a.time) / (b.time - a.time)) * (b.db - a.db);
    }
  }
  return last.db;
}

/** One empty curve, so "no points" is the same array every time */
const NO_POINTS: AutomationPoint[] = [];

/**
 * WHAT THE ENGINE CAN PLAY of a track's effect automation: each ENABLED
 * Reverb's Wet/Dry — the one effect parameter whose node can ramp (the
 * Reverb's decay and pre-delay rebuild the reverb; the Compressor and
 * Limiter process no audio in this prototype). One entry per such effect,
 * by its place in the chain, its curve empty when it has none (the
 * parameter then rests at its own value).
 */
export function playableEffectAutomation(track: {
  effects?: ReadonlyArray<LaneEffect & { enabled?: boolean }>;
  automation?: TrackAutomation;
}): Array<{ effectIndex: number; paramId: 'wet'; points: AutomationPoint[] }> {
  const out: Array<{ effectIndex: number; paramId: 'wet'; points: AutomationPoint[] }> = [];
  (track.effects ?? []).forEach((effect, effectIndex) => {
    if (effect.name !== 'Reverb' || effect.enabled === false) return;
    const points = typeof effect.instanceId === 'number' ? track.automation?.[effectParam(effect.instanceId, 'wet')] : undefined;
    out.push({ effectIndex, paramId: 'wet', points: points ?? NO_POINTS });
  });
  return out;
}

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
        ...(isLaneColour(lane.color) ? { color: lane.color } : {}),
      });
    }
  }
  return {
    ...(lanes.length > 0 ? { automationLanes: lanes } : {}),
    ...(Object.keys(automation).length > 0 ? { automation } : {}),
  };
}

/**
 * THE SELECTED LANE, IF IT COUNTS (2026-12-16): `TracksState.selectedLane`
 * names a track's id and a lane's; this is where and whether — the track's
 * row now, and only while the lane is there, shown (not hidden, its
 * track's lanes not folded away) and its track is selected. Every reader
 * goes through this, so a stale pair means nothing.
 */
export function selectedLaneOf(state: {
  tracks: ReadonlyArray<{ id: number; automationLanes?: readonly AutomationLane[]; automationLanesCollapsed?: boolean }>;
  selectedTrackIndices: readonly number[];
  selectedLane: { trackId: number; laneId: number } | null;
  masterLanes?: readonly AutomationLane[];
  masterLanesCollapsed?: boolean;
  showMasterTrack?: boolean;
}): { trackIndex: LaneOwner; laneId: number } | null {
  const picked = state.selectedLane;
  if (!picked) return null;
  // The master's: while its row is shown and its lanes are not folded away
  if (picked.trackId === MASTER_LANE_TRACK_ID) {
    if (!state.showMasterTrack || state.masterLanesCollapsed) return null;
    const lane = state.masterLanes?.find((l) => l.id === picked.laneId);
    return lane && !lane.hidden ? { trackIndex: MASTER_LANES, laneId: lane.id } : null;
  }
  const trackIndex = state.tracks.findIndex((t) => t.id === picked.trackId);
  if (trackIndex < 0 || !state.selectedTrackIndices.includes(trackIndex)) return null;
  const track = state.tracks[trackIndex];
  if (track.automationLanesCollapsed) return null;
  const lane = track.automationLanes?.find((l) => l.id === picked.laneId);
  return lane && !lane.hidden ? { trackIndex, laneId: lane.id } : null;
}

