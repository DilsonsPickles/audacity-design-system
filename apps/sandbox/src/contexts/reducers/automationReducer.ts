import type { TracksState, TracksAction, Track } from '../TracksContext';
import { clampLaneHeight, laneParamInfo, type AutomationLane, type AutomationParam, type AutomationPoint } from '../../utils/automationLanes';

/** Change one track's lanes and curves; lanes are refused on label, folder
 *  and MIDI tracks. Returns the state as it was when nothing changed. */
function withTrack(
  state: TracksState,
  trackIndex: number,
  edit: (track: Track) => Track,
): TracksState {
  const track = state.tracks[trackIndex];
  if (!track || track.type === 'label' || track.type === 'folder' || track.type === 'midi') return state;
  const next = edit(track);
  if (next === track) return state;
  if (next.automationLanes && next.automationLanes.length === 0) delete next.automationLanes;
  if (next.automation && Object.keys(next.automation).length === 0) delete next.automation;
  const tracks = state.tracks.slice();
  tracks[trackIndex] = next;
  return { ...state, tracks };
}

/** A track with one curve set; no points clears it */
function withCurve(track: Track, param: AutomationParam, points: AutomationPoint[]): Track {
  const automation = { ...(track.automation ?? {}) };
  if (points.length > 0) automation[param] = [...points].sort((a, b) => a.time - b.time);
  else delete automation[param];
  return { ...track, automation };
}

/** A track with one lane changed; `null` removes it */
function withLane(track: Track, laneId: number, edit: (lane: AutomationLane) => AutomationLane | null): Track {
  const lanes = track.automationLanes ?? [];
  const at = lanes.findIndex((l) => l.id === laneId);
  if (at < 0) return track;
  const next = edit(lanes[at]);
  if (next === lanes[at]) return track;
  return {
    ...track,
    automationLanes: next === null ? lanes.filter((_l, i) => i !== at) : lanes.map((l, i) => (i === at ? next : l)),
  };
}

/**
 * AUTOMATION LANES (2026-12-15): a track's curves (one per parameter) and
 * its lanes (views of them, as many as you like). Adding, removing and
 * re-pointing lanes and editing curves are edits (the outer reducer puts
 * them on the undo chain); hiding and resizing a lane are the view.
 */
export function automationReducer(state: TracksState, action: TracksAction): TracksState {
  switch (action.type) {
    case 'ADD_AUTOMATION_LANE': {
      const { trackIndex, param } = action.payload;
      return withTrack(state, trackIndex, (track) => {
        const lanes = track.automationLanes ?? [];
        const id = 1 + lanes.reduce((m, l) => Math.max(m, l.id), 0);
        // No parameter = an empty lane, picked later in its header
        return { ...track, automationLanes: [...lanes, param ? { id, param } : { id }] };
      });
    }
    // A parameter the track does not have — an effect's that is not in its
    // chain — is refused by both (2026-12-15, effect parameters)
    case 'SET_AUTOMATION_POINTS': {
      const { trackIndex, param, points } = action.payload;
      return withTrack(state, trackIndex, (track) => (laneParamInfo(track, param) ? withCurve(track, param, points) : track));
    }
    case 'SET_AUTOMATION_LANE_PARAM': {
      const { trackIndex, laneId, param } = action.payload;
      return withTrack(state, trackIndex, (track) => (laneParamInfo(track, param)
        ? withLane(track, laneId, (lane) => (lane.param === param ? lane : { ...lane, param }))
        : track));
    }
    case 'REMOVE_AUTOMATION_LANE': {
      const { trackIndex, laneId } = action.payload;
      return withTrack(state, trackIndex, (track) => {
        const lane = track.automationLanes?.find((l) => l.id === laneId);
        if (!lane) return track;
        const out = withLane(track, laneId, () => null);
        // The curve goes with the last lane that shows it (an empty lane shows none)
        if (!lane.param || out.automationLanes?.some((l) => l.param === lane.param)) return out;
        return withCurve(out, lane.param, []);
      });
    }
    case 'SET_AUTOMATION_LANE_HIDDEN': {
      const { trackIndex, laneId, hidden } = action.payload;
      return withTrack(state, trackIndex, (track) => withLane(track, laneId, (lane) => (!!lane.hidden === hidden ? lane : { ...lane, hidden })));
    }
    case 'SET_AUTOMATION_LANE_HEIGHT': {
      const { trackIndex, laneId } = action.payload;
      const height = clampLaneHeight(action.payload.height);
      return withTrack(state, trackIndex, (track) => withLane(track, laneId, (lane) => (lane.height === height ? lane : { ...lane, height })));
    }
    // The line's colour in this lane — an edit, as a track's colour is
    case 'SET_AUTOMATION_LANE_COLOR': {
      const { trackIndex, laneId, color } = action.payload;
      return withTrack(state, trackIndex, (track) => withLane(track, laneId, (lane) => {
        if (lane.color === color) return lane;
        const { color: _was, ...rest } = lane;
        return color ? { ...rest, color } : rest;
      }));
    }
    default:
      return state;
  }
}
