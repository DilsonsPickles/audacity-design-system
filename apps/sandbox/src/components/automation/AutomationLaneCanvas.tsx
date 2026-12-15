import React, { useCallback } from 'react';
import { useTheme } from '@audacity-ui/components';
import { AUTOMATION_LANE_DEFAULT_HEIGHT, type AutomationLane, type AutomationPoint, type TrackAutomation } from '../../utils/automationLanes';
import type { TracksAction } from '../../contexts/TracksContext';
import { AutomationLaneLine } from './AutomationLaneLine';

/**
 * A track's VISIBLE automation lanes in the canvas column, stacked under
 * the track's own height inside its row (core counts them in the row:
 * `laneStackHeight`). Each is an empty track lane with its parameter's
 * line; two lanes of one parameter draw and edit the same curve.
 */
export const AutomationLanesCanvas: React.FC<{
  lanes: readonly AutomationLane[] | undefined;
  /** The track's curves, one per parameter */
  automation: TrackAutomation | undefined;
  trackIndex: number;
  /** Where the lanes start: the track's own height */
  top: number;
  pixelsPerSecond: number;
  width: number;
  dispatch: React.Dispatch<TracksAction>;
}> = ({ lanes, automation, trackIndex, top, pixelsPerSecond, width, dispatch }) => {
  let y = top;
  return (
    <>
      {(lanes ?? []).filter((l) => !l.hidden).map((lane) => {
        const height = lane.height || AUTOMATION_LANE_DEFAULT_HEIGHT;
        const at = y;
        y += height;
        return (
          <AutomationLaneCanvas
            key={lane.id}
            lane={lane}
            points={(lane.param && automation?.[lane.param]) || NO_POINTS}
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

/** One empty curve, so a lane with none gets the same array each render */
const NO_POINTS: AutomationPoint[] = [];

const AutomationLaneCanvas: React.FC<{
  lane: AutomationLane;
  points: AutomationPoint[];
  trackIndex: number;
  top: number;
  height: number;
  pixelsPerSecond: number;
  width: number;
  dispatch: React.Dispatch<TracksAction>;
}> = ({ lane, points, trackIndex, top, height, pixelsPerSecond, width, dispatch }) => {
  const { theme } = useTheme();
  // Stable: the envelope layer binds its document listeners on it
  const param = lane.param;
  const setPoints = useCallback(
    (points: AutomationPoint[]) => {
      if (param) dispatch({ type: 'SET_AUTOMATION_POINTS', payload: { trackIndex, param, points } });
    },
    [dispatch, trackIndex, param],
  );
  return (
    <div
      data-automation-lane={lane.param ?? 'empty'}
      data-automation-lane-id={lane.id}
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
      {/* An empty lane draws nothing until its header gives it a parameter */}
      {param && <AutomationLaneLine
        points={points}
        onPointsChange={setPoints}
        pixelsPerSecond={pixelsPerSecond}
        width={width}
        height={height - 1}
        param={param}
      />}
    </div>
  );
};
