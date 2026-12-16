/**
 * The master row as a project saves it: the master volume automation
 * (points in absolute project seconds), whether the row is shown, and its
 * height. JSON writes a −∞ point's dB as null — read back here as −∞.
 */

import { laneStackHeight } from '@audacity-ui/core';
import { AUTOMATION_LANE_DEFAULT_HEIGHT, automationParamOptions, readTrackAutomation, type AutomationLane, type AutomationParamOption, type LaneEffect, type TrackAutomation } from './automationLanes';

export interface MasterEnvelopePoint {
  time: number;
  db: number;
}

export interface MasterTrackData {
  envelope: MasterEnvelopePoint[];
  show: boolean;
  height: number;
  /** THE MASTER'S LANES (2026-12-16): views of its effects' parameters,
   *  under its row; their curves; whether they are folded away. Absent in
   *  a save from before them = none. */
  lanes?: AutomationLane[];
  automation?: TrackAutomation;
  lanesCollapsed?: boolean;
}

// 64 (2026-12-15, "make the master track shorter"): two rows, the name and
// the controls; it was a track's 114
export const MASTER_TRACK_DEFAULT_HEIGHT = 64;
/** The card's insets in its row: 12px above (the gutter's 12px to the left, matched — "make sure the
    space above the track header matches the space to the left") and 2px below */
export const MASTER_CARD_INSET_TOP = 12;
export const MASTER_CARD_INSET_BOTTOM = 2;
/** A collapsed track's 44px card and the insets */
export const MASTER_TRACK_MIN_HEIGHT = 44 + MASTER_CARD_INSET_TOP + MASTER_CARD_INSET_BOTTOM;
export const MASTER_TRACK_MAX_HEIGHT = 400;

export const DEFAULT_MASTER_TRACK: MasterTrackData = {
  envelope: [],
  show: false,
  height: MASTER_TRACK_DEFAULT_HEIGHT,
  lanes: [],
  automation: {},
  lanesCollapsed: false,
};

export const clampMasterTrackHeight = (height: number): number =>
  Math.min(MASTER_TRACK_MAX_HEIGHT, Math.max(MASTER_TRACK_MIN_HEIGHT, Math.round(height)));

function readPoint(raw: unknown): MasterEnvelopePoint | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const { time, db } = raw as { time?: unknown; db?: unknown };
  if (typeof time !== 'number' || !Number.isFinite(time)) return null;
  if (db === null || db === -Infinity) return { time, db: -Infinity };
  if (typeof db !== 'number' || !Number.isFinite(db)) return null;
  return { time, db };
}

/** A saved master row, checked field by field; anything malformed is the default's. */
export function readMasterTrack(raw: unknown): MasterTrackData {
  if (typeof raw !== 'object' || raw === null) return DEFAULT_MASTER_TRACK;
  const { envelope, show, height, lanes, automation, lanesCollapsed } = raw as {
    envelope?: unknown; show?: unknown; height?: unknown; lanes?: unknown; automation?: unknown; lanesCollapsed?: unknown;
  };
  // The tracks' own reader; the master's volume is its envelope, never a
  // lane's curve, and it has no pan
  const read = readTrackAutomation(lanes, automation);
  const isFx = (param: string | undefined) => param !== 'volume' && param !== 'pan';
  const readLanes = (read.automationLanes ?? []).map((l) => {
    if (isFx(l.param)) return l;
    const { param: _not, ...empty } = l;
    return empty;
  });
  const readAutomation: TrackAutomation = {};
  for (const [param, pts] of Object.entries(read.automation ?? {})) {
    if (isFx(param) && pts) readAutomation[param as keyof TrackAutomation] = pts;
  }
  const points = Array.isArray(envelope)
    ? envelope.map(readPoint).filter((p): p is MasterEnvelopePoint => p !== null).sort((a, b) => a.time - b.time)
    : DEFAULT_MASTER_TRACK.envelope;
  return {
    envelope: points,
    show: typeof show === 'boolean' ? show : DEFAULT_MASTER_TRACK.show,
    height: typeof height === 'number' && Number.isFinite(height)
      ? clampMasterTrackHeight(height)
      : DEFAULT_MASTER_TRACK.height,
    lanes: readLanes,
    automation: readAutomation,
    lanesCollapsed: lanesCollapsed === true,
  };
}

/** The master row to save, from the tracks state. */
export function masterTrackOf(state: {
  masterEnvelope: MasterEnvelopePoint[];
  showMasterTrack: boolean;
  masterTrackHeight: number;
  masterLanes?: AutomationLane[];
  masterAutomation?: TrackAutomation;
  masterLanesCollapsed?: boolean;
}): MasterTrackData {
  return {
    envelope: state.masterEnvelope,
    show: state.showMasterTrack,
    height: state.masterTrackHeight,
    lanes: state.masterLanes ?? [],
    automation: state.masterAutomation ?? {},
    lanesCollapsed: !!state.masterLanesCollapsed,
  };
}

/** The master's lanes' whole height under its row, heading row included — core's rule for a track's */
export const masterLaneStackHeight = (state: { masterLanes: AutomationLane[]; masterLanesCollapsed: boolean }): number =>
  laneStackHeight({ automationLanes: state.masterLanes, automationLanesCollapsed: state.masterLanesCollapsed });

/** What a master lane can show: its effects' parameters — never Volume (the
 *  master's volume is its row's own line) nor Pan (it has none) */
export const masterParamOptions = (state: { masterEffects: ReadonlyArray<LaneEffect>; masterAutomation: TrackAutomation }): AutomationParamOption[] =>
  automationParamOptions({ effects: state.masterEffects, automation: state.masterAutomation })
    .filter((o) => o.value !== 'volume' && o.value !== 'pan');

/** Whether any of the master's automation has points: its volume line, or an effect's curve */
export const masterHasAutomation = (state: { masterEnvelope: MasterEnvelopePoint[]; masterAutomation: TrackAutomation }): boolean =>
  state.masterEnvelope.length > 0 || Object.values(state.masterAutomation).some((pts) => (pts?.length ?? 0) > 0);

/** THE MASTER PANEL's lanes, all of them: its Volume lane (the row's own
 *  height) and each shown effect lane — 0 while the panel is folded */
export const masterPanelContentHeight = (state: { masterTrackHeight: number; masterLanes: AutomationLane[]; masterLanesCollapsed: boolean }): number =>
  (state.masterLanesCollapsed
    ? 0
    : state.masterTrackHeight + state.masterLanes.reduce((sum, l) => sum + (l.hidden ? 0 : l.height || AUTOMATION_LANE_DEFAULT_HEIGHT), 0));

/** How much of its lanes the panel shows before they scroll, to start with */
export const MASTER_PANEL_DEFAULT_BODY = 192;
export const MASTER_PANEL_MIN_BODY = 44;
export const MASTER_PANEL_MAX_BODY = 600;
