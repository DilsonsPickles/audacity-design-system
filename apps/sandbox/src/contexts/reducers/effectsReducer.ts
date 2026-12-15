import type { TracksState, TracksAction, Track } from '../TracksContext';
import { parseEffectParam, withEffectInstanceIds } from '../../utils/automationLanes';

/** A track without the automation of one of its effects: the lanes that
 *  showed its parameters become empty, their curves go (2026-12-15) */
function withoutEffectAutomation(track: Track, instanceId: number | undefined): Track {
  if (instanceId === undefined) return track;
  const isIts = (param: string | undefined) => !!param && parseEffectParam(param)?.instanceId === instanceId;
  const out = { ...track };
  if (track.automationLanes?.some((l) => isIts(l.param))) {
    out.automationLanes = track.automationLanes.map((l) => {
      if (!isIts(l.param)) return l;
      const { param: _param, ...empty } = l;
      return empty;
    });
  }
  if (track.automation && Object.keys(track.automation).some(isIts)) {
    const automation = Object.fromEntries(Object.entries(track.automation).filter(([param]) => !isIts(param)));
    if (Object.keys(automation).length > 0) out.automation = automation;
    else delete out.automation;
  }
  return out;
}

export function effectsReducer(state: TracksState, action: TracksAction): TracksState {
  switch (action.type) {
    // Track effects actions
    case 'ADD_TRACK_EFFECT': {
      const { trackIndex, effect } = action.payload;
      const newTracks = [...state.tracks];
      newTracks[trackIndex] = {
        ...newTracks[trackIndex],
        // Each effect on a track has an instance id of its own: what its
        // parameters' automation is keyed by
        effects: withEffectInstanceIds([...(newTracks[trackIndex].effects || []), { ...effect, instanceId: undefined }]),
      };
      return { ...state, tracks: newTracks };
    }

    case 'UPDATE_TRACK_EFFECT': {
      const { trackIndex, effectIndex, updates } = action.payload;
      const newTracks = [...state.tracks];
      const effects = newTracks[trackIndex].effects || [];
      newTracks[trackIndex] = {
        ...newTracks[trackIndex],
        effects: effects.map((effect, idx) =>
          idx === effectIndex ? { ...effect, ...updates } : effect
        ),
      };
      return { ...state, tracks: newTracks };
    }

    case 'REMOVE_TRACK_EFFECT': {
      const { trackIndex, effectIndex } = action.payload;
      const newTracks = [...state.tracks];
      const effects = newTracks[trackIndex].effects || [];
      newTracks[trackIndex] = {
        ...withoutEffectAutomation(newTracks[trackIndex], effects[effectIndex]?.instanceId),
        effects: effects.filter((_, idx) => idx !== effectIndex),
      };
      return { ...state, tracks: newTracks };
    }

    case 'REORDER_TRACK_EFFECTS': {
      const { trackIndex, fromIndex, toIndex } = action.payload;
      const newTracks = [...state.tracks];
      const effects = [...(newTracks[trackIndex].effects || [])];
      const [movedEffect] = effects.splice(fromIndex, 1);
      effects.splice(toIndex, 0, movedEffect);
      newTracks[trackIndex] = {
        ...newTracks[trackIndex],
        effects,
      };
      return { ...state, tracks: newTracks };
    }

    case 'TOGGLE_ALL_TRACK_EFFECTS': {
      const { trackIndex, enabled } = action.payload;
      const newTracks = [...state.tracks];
      newTracks[trackIndex] = {
        ...newTracks[trackIndex],
        effectsEnabled: enabled,
      };
      return { ...state, tracks: newTracks };
    }

    // Master effects actions
    case 'SET_MASTER_EFFECTS': {
      return {
        ...state,
        masterEffects: action.payload,
      };
    }

    case 'ADD_MASTER_EFFECT': {
      return {
        ...state,
        masterEffects: [...state.masterEffects, action.payload],
      };
    }

    case 'UPDATE_MASTER_EFFECT': {
      const { effectIndex, updates } = action.payload;
      return {
        ...state,
        masterEffects: state.masterEffects.map((effect, idx) =>
          idx === effectIndex ? { ...effect, ...updates } : effect
        ),
      };
    }

    case 'REMOVE_MASTER_EFFECT': {
      return {
        ...state,
        masterEffects: state.masterEffects.filter((_, idx) => idx !== action.payload),
      };
    }

    case 'REORDER_MASTER_EFFECTS': {
      const { fromIndex, toIndex } = action.payload;
      const newMasterEffects = [...state.masterEffects];
      const [movedEffect] = newMasterEffects.splice(fromIndex, 1);
      newMasterEffects.splice(toIndex, 0, movedEffect);
      return {
        ...state,
        masterEffects: newMasterEffects,
      };
    }

    case 'TOGGLE_ALL_MASTER_EFFECTS': {
      return {
        ...state,
        masterEffectsEnabled: action.payload,
      };
    }

    default:
      return state;
  }
}
