import React, { useCallback } from 'react';
import { useTheme } from '@audacity-ui/components';
import { AUTOMATION_LANE_DEFAULT_HEIGHT, type AutomationLane, type AutomationPoint } from '../../utils/automationLanes';
import type { TracksAction } from '../../contexts/TracksContext';
import { AutomationLaneLine } from './AutomationLaneLine';

/**
 * A track's VISIBLE automation lanes in the canvas column, stacked under
 * the track's own height inside its row (core counts them in the row:
 * `laneStackHeight`). Each is an empty track lane with its line.
 */
export const AutomationLanesCanvas: React.FC<{
  lanes: readonly AutomationLane[] | undefined;
  trackIndex: number;
  /** Where the lanes start: the track's own height */
  top: number;
  pixelsPerSecond: number;
  width: number;
  dispatch: React.Dispatch<TracksAction>;
}> = ({ lanes, trackIndex, top, pixelsPerSecond, width, dispatch }) => {
  let y = top;
  return (
    <>
      {(lanes ?? []).filter((l) => !l.hidden).map((lane) => {
        const height = lane.height || AUTOMATION_LANE_DEFAULT_HEIGHT;
        const at = y;
        y += height;
        return (
          <AutomationLaneCanvas
            key={lane.param}
            lane={lane}
            trackIndex={trackIndex}
            top={at}
            height={height}
            pixelsPerSecond={pixelsPerSecond}
            width={width}
            dispatch={dispatch}
          />
        );
      })}
    </>
  );
};

const AutomationLaneCanvas: React.FC<{
  lane: AutomationLane;
  trackIndex: number;
  top: number;
  height: number;
  pixelsPerSecond: number;
  width: number;
  dispatch: React.Dispatch<TracksAction>;
}> = ({ lane, trackIndex, top, height, pixelsPerSecond, width, dispatch }) => {
  const { theme } = useTheme();
  // Stable: the envelope layer binds its document listeners on it
  const setPoints = useCallback(
    (points: AutomationPoint[]) =>
      dispatch({ type: 'SET_AUTOMATION_POINTS', payload: { trackIndex, param: lane.param, points } }),
    [dispatch, trackIndex, lane.param],
  );
  return (
    <div
      data-automation-lane={lane.param}
      data-track-index={trackIndex}
      onMouseDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
      style={{
        position: 'absolute',
        top,
        left: 0,
        width: '100%',
        height,
        boxSizing: 'border-box',
        borderTop: `1px solid ${theme.border.onElevated}`,
        background: theme.background.canvas.track.idle,
      }}
    >
      <AutomationLaneLine
        points={lane.points}
        onPointsChange={setPoints}
        pixelsPerSecond={pixelsPerSecond}
        width={width}
        height={height - 1}
        param={lane.param}
      />
    </div>
  );
};
