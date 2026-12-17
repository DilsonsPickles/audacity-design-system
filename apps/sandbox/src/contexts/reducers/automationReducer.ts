import type { TracksState, TracksAction, Track } from '../TracksContext';
import { clampLaneHeight, laneParamInfo, MASTER_LANES, MASTER_LANE_TRACK_ID, type AutomationLane, type AutomationParam, type AutomationPoint, type LaneOwner, type TrackAutomation } from '../../utils/automationLanes';

/** Change one track's lanes and curves; lanes are refused on label, folder
 *  and MIDI tracks. Returns the state as it was when nothing changed. */
function withTrack(
  state: TracksState,
  trackIndex: LaneOwner,
  edit: (track: Track) => Track,
): TracksState {
  if (trackIndex === MASTER_LANES) return withMaster(state, edit);
  const track = state.tracks[trackIndex];
  if (!track || track.type === 'label' || track.type === 'folder' || track.type === 'midi') return state;
  const next = edit(track);
  if (next === track) return state;
  if (next.automationLanes && next.automationLanes.length === 0) delete next.automationLanes;
  // No lanes, nothing folded
  if (!next.automationLanes && next.automationLanesCollapsed) delete next.automationLanesCollapsed;
  if (next.automation && Object.keys(next.automation).length === 0) delete next.automation;
  const tracks = state.tracks.slice();
  tracks[trackIndex] = next;
  return { ...state, tracks };
}

/**
 * THE MASTER AS A LANE OWNER (2026-12-16): the same edits, run over the
 * master standing in as a track — its effects, its lanes and its curves —
 * and written back. ITS VOLUME IS A LANE LIKE ANY OTHER (2026-12-17), and
 * its points are the master's own volume line (`masterEnvelope`, what the
 * engine plays and the save keeps): handed to the edit as the stand-in's
 * `volume` curve and taken back out, never kept in `masterAutomation`.
 */
function withMaster(state: TracksState, edit: (track: Track) => Track): TracksState {
  const stand: Track = {
    id: MASTER_LANE_TRACK_ID,
    name: 'Master',
    clips: [],
    effects: state.masterEffects,
    automation: state.masterEnvelope.length > 0 ? { ...state.masterAutomation, volume: state.masterEnvelope } : state.masterAutomation,
    automationLanes: state.masterLanes,
    ...(state.masterLanesCollapsed ? { automationLanesCollapsed: true } : {}),
  };
  const next = edit(stand);
  if (next === stand) return state;
  const { volume, ...automation }: TrackAutomation = next.automation ?? {};
  // No volume curve = no points: the same empty line, kept by identity
  const envelope = volume ?? (state.masterEnvelope.length === 0 ? state.masterEnvelope : []);
  const same = (a: TrackAutomation, b: TrackAutomation) => {
    const ka = Object.keys(a) as AutomationParam[];
    return ka.length === Object.keys(b).length && ka.every((k) => a[k] === b[k]);
  };
  const lanes = next.automationLanes ?? [];
  return {
    ...state,
    masterLanes: lanes,
    masterEnvelope: envelope,
    masterAutomation: same(automation, state.masterAutomation) ? state.masterAutomation : automation,
    // The fold is the master PANEL's (its Volume lane is always there)
    masterLanesCollapsed: !!next.automationLanesCollapsed,
  };
}

/** The master has no pan: its lanes show its Volume and its effects' parameters */
const refusedByMaster = (owner: LaneOwner, param: AutomationParam | undefined) =>
  owner === MASTER_LANES && param === 'pan';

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
      if (refusedByMaster(trackIndex, param)) return state;
      return withTrack(state, trackIndex, (track) => {
        const lanes = track.automationLanes ?? [];
        const id = 1 + lanes.reduce((m, l) => Math.max(m, l.id), 0);
        // No parameter = an empty lane, picked later in its header. A lane
        // added to a track whose lanes are folded away UNFOLDS them: what
        // was asked for is seen.
        const { automationLanesCollapsed: _fold, ...open } = track;
        return { ...open, automationLanes: [...lanes, param ? { id, param } : { id }] };
      });
    }
    // A parameter the track does not have — an effect's that is not in its
    // chain — is refused by both (2026-12-15, effect parameters)
    case 'SET_AUTOMATION_POINTS': {
      const { trackIndex, param, points } = action.payload;
      if (refusedByMaster(trackIndex, param)) return state;
      return withTrack(state, trackIndex, (track) => (laneParamInfo(track, param) ? withCurve(track, param, points) : track));
    }
    case 'SET_AUTOMATION_LANE_PARAM': {
      const { trackIndex, laneId, param } = action.payload;
      if (refusedByMaster(trackIndex, param)) return state;
      return withTrack(state, trackIndex, (track) => {
        if (!laneParamInfo(track, param)) return track;
        const was = track.automationLanes?.find((l) => l.id === laneId)?.param;
        const out = withLane(track, laneId, (lane) => (lane.param === param ? lane : { ...lane, param }));
        // NO LANE, NO AUTOMATION (2026-12-16): the parameter the lane leaves
        // loses its points with the last lane that showed them, as Remove
        // lane does it — until then they stayed and went on playing unseen
        if (out === track || !was || out.automationLanes?.some((l) => l.param === was)) return out;
        return withCurve(out, was, []);
      });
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
      return withTrack(state, trackIndex, (track) => {
        const out = withLane(track, laneId, (lane) => {
          if (!!lane.hidden === hidden) return lane;
          if (hidden) return { ...lane, hidden: true };
          const { hidden: _was, ...shown } = lane;
          return shown;
        });
        // Showing a lane unfolds the track's lanes, or it would not be seen
        if (hidden || !out.automationLanesCollapsed || !out.automationLanes?.some((l) => l.id === laneId)) return out;
        const { automationLanesCollapsed: _fold, ...open } = out;
        return open;
      });
    }
    case 'SET_AUTOMATION_LANE_HEIGHT': {
      const { trackIndex, laneId } = action.payload;
      const height = clampLaneHeight(action.payload.height);
      return withTrack(state, trackIndex, (track) => withLane(track, laneId, (lane) => (lane.height === height ? lane : { ...lane, height })));
    }
    // THE TRACK'S CHEVRON (2026-12-15, "how can I collapse the lanes to save
    // height?"): every lane of the track away at once, or back. UNFOLDING
    // SHOWS EVERY LANE — the ones hidden one by one too — so the chevron
    // is also the way back to a lane hidden from its own menu.
    case 'SET_AUTOMATION_LANES_COLLAPSED': {
      const { trackIndex, collapsed } = action.payload;
      return withTrack(state, trackIndex, (track) => {
        const lanes = track.automationLanes;
        if (!lanes || lanes.length === 0) return track;
        if (collapsed) return track.automationLanesCollapsed ? track : { ...track, automationLanesCollapsed: true };
        const anyHidden = lanes.some((l) => l.hidden);
        if (!track.automationLanesCollapsed && !anyHidden) return track;
        const { automationLanesCollapsed: _was, ...rest } = track;
        return anyHidden
          ? { ...rest, automationLanes: lanes.map((l) => { if (!l.hidden) return l; const { hidden: _h, ...lane } = l; return lane; }) }
          : rest;
      });
    }
    // REORDER (2026-12-15, "I should be able to reorder the automation
    // lanes"): a lane to just before another of its track's, or to the end.
    // Within its track only — a lane is a view of THAT track's curves.
    // An edit, as a track's order is.
    case 'MOVE_AUTOMATION_LANE': {
      const { trackIndex, laneId, beforeLaneId } = action.payload;
      return withTrack(state, trackIndex, (track) => {
        const lanes = track.automationLanes ?? [];
        const from = lanes.findIndex((l) => l.id === laneId);
        if (from < 0 || beforeLaneId === laneId) return track;
        if (beforeLaneId !== null && !lanes.some((l) => l.id === beforeLaneId)) return track;
        const rest = lanes.filter((l) => l.id !== laneId);
        const to = beforeLaneId === null ? rest.length : rest.findIndex((l) => l.id === beforeLaneId);
        if (to === from) return track;
        return { ...track, automationLanes: [...rest.slice(0, to), lanes[from], ...rest.slice(to)] };
      });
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
