import type { TracksState, TracksAction } from '../TracksContext';
import { clampMasterTrackHeight } from '../../utils/masterTrack';

/**
 * The master row: its volume automation (an edit — the outer reducer puts
 * it on the undo chain) and whether it is shown and how tall (the view).
 */
export function masterTrackReducer(state: TracksState, action: TracksAction): TracksState {
  switch (action.type) {
    case 'SET_MASTER_ENVELOPE':
      return { ...state, masterEnvelope: [...action.payload].sort((a, b) => a.time - b.time) };
    case 'SET_SHOW_MASTER_TRACK':
      return state.showMasterTrack === action.payload ? state : { ...state, showMasterTrack: action.payload };
    case 'SET_MASTER_TRACK_HEIGHT': {
      const height = clampMasterTrackHeight(action.payload);
      return height === state.masterTrackHeight ? state : { ...state, masterTrackHeight: height };
    }
    // THE MASTER PANEL folded to its title bar (2026-12-16): the view
    case 'SET_MASTER_PANEL_FOLDED':
      return state.masterLanesCollapsed === action.payload ? state : { ...state, masterLanesCollapsed: action.payload };
    case 'LOAD_MASTER_TRACK':
      return {
        ...state,
        masterEnvelope: action.payload.envelope,
        showMasterTrack: action.payload.show,
        masterTrackHeight: clampMasterTrackHeight(action.payload.height),
        masterLanes: action.payload.lanes ?? [],
        masterAutomation: action.payload.automation ?? {},
        masterLanesCollapsed: !!action.payload.lanesCollapsed,
      };
    default:
      return state;
  }
}
