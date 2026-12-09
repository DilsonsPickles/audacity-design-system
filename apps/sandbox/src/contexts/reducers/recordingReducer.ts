import type { TracksState, TracksAction } from '../TracksContext';

export function recordingReducer(state: TracksState, action: TracksAction): TracksState {
  switch (action.type) {
    case 'START_RECORDING':
      return {
        ...state,
        isRecording: true,
        recordingTrackIndex: action.payload.trackIndex,
        recordingStartTime: Date.now(),
      };

    case 'STOP_RECORDING':
      return {
        ...state,
        isRecording: false,
        recordingTrackIndex: null,
        recordingStartTime: 0,
      };

    default:
      return state;
  }
}
