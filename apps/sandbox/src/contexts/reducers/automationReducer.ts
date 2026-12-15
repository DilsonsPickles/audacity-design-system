import type { TracksState, TracksAction, Track } from '../TracksContext';
import { clampLaneHeight, type AutomationLane, type AutomationParam } from '../../utils/automationLanes';

/** Change one lane on one track; `null` from `edit` removes the lane */
function withLane(
  state: TracksState,
  trackIndex: number,
  param: AutomationParam,
  edit: (lane: AutomationLane | undefined) => AutomationLane | null,
): TracksState {
  const track = state.tracks[trackIndex];
  if (!track || track.type === 'label' || track.type === 'folder' || track.type === 'midi') return state;
  const lanes = track.automationLanes ?? [];
  const at = lanes.findIndex((l) => l.param === param);
  const next = edit(at >= 0 ? lanes[at] : undefined);
  let out: AutomationLane[];
  if (next === null) {
    if (at < 0) return state;
    out = lanes.filter((_l, i) => i !== at);
  } else if (at >= 0) {
    if (next === lanes[at]) return state;
    out = lanes.map((l, i) => (i === at ? next : l));
  } else {
    out = [...lanes, next];
  }
  const tracks = state.tracks.slice();
  const updated: Track = { ...track, automationLanes: out.length > 0 ? out : undefined };
  if (!updated.automationLanes) delete updated.automationLanes;
  tracks[trackIndex] = updated;
  return { ...state, tracks };
}

/**
 * AUTOMATION LANES (2026-12-15): add, edit and remove are edits (the outer
 * reducer puts them on the undo chain); hiding and resizing are the view.
 */
export function automationReducer(state: TracksState, action: TracksAction): TracksState {
  switch (action.type) {
    case 'ADD_AUTOMATION_LANE': {
      const { trackIndex, param } = action.payload;
      // A parameter with a lane already: show that lane
      return withLane(state, trackIndex, param, (lane) =>
        lane ? (lane.hidden ? { ...lane, hidden: false } : lane) : { param, points: [] });
    }
    case 'SET_AUTOMATION_POINTS': {
      const { trackIndex, param, points } = action.payload;
      return withLane(state, trackIndex, param, (lane) =>
        lane ? { ...lane, points: [...points].sort((a, b) => a.time - b.time) } : lane ?? null);
    }
    case 'REMOVE_AUTOMATION_LANE':
      return withLane(state, action.payload.trackIndex, action.payload.param, () => null);
    case 'SET_AUTOMATION_LANE_HIDDEN': {
      const { trackIndex, param, hidden } = action.payload;
      return withLane(state, trackIndex, param, (lane) =>
        !lane ? null : !!lane.hidden === hidden ? lane : { ...lane, hidden });
    }
    case 'SET_AUTOMATION_LANE_HEIGHT': {
      const { trackIndex, param } = action.payload;
      const height = clampLaneHeight(action.payload.height);
      return withLane(state, trackIndex, param, (lane) =>
        !lane ? null : lane.height === height ? lane : { ...lane, height });
    }
    default:
      return state;
  }
}
