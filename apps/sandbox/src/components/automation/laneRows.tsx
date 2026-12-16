import type React from 'react';
import type { TrackLanes } from '@audacity-ui/components';
import { AUTOMATION_LANES_HEADING_HEIGHT } from '@audacity-ui/core';
import type { TracksAction } from '../../contexts/TracksContext';
import {
  AUTOMATION_LANE_DEFAULT_HEIGHT,
  type AutomationLane,
  type AutomationParamOption,
  type LaneOwner,
  type TrackAutomation,
} from '../../utils/automationLanes';
import { AutomationLaneHeader } from './AutomationLaneHeader';
import { clearAutomationPoints } from './useClearPointsMenu';

/**
 * ONE CARD'S LANE ROWS, for the header column: the heading row ("Automation
 * · 2 lanes" — the whole row folds the lanes away and brings every one
 * back; its + adds an empty lane) and a row per shown lane with its
 * controls. One builder for a track's lanes and the master's (2026-12-16;
 * moved out of EditorLayout), told apart by `owner` alone.
 */
export function buildLaneRows({ owner, lanes, lanesCollapsed, automation, options, stackHeight, dispatch }: {
  owner: LaneOwner;
  lanes: readonly AutomationLane[];
  lanesCollapsed: boolean;
  automation: TrackAutomation | undefined;
  /** The parameters a lane of this owner can show */
  options: AutomationParamOption[];
  /** The lanes' whole height, heading row included (core's `laneStackHeight`) */
  stackHeight: number;
  dispatch: React.Dispatch<TracksAction>;
}): TrackLanes {
  // Folded away: no lane rows, the heading row alone
  const shown = lanesCollapsed ? [] : lanes.filter((l) => !l.hidden);
  // Folded = the flag, or every lane hidden one by one
  const collapsed = shown.length === 0;
  return {
    height: stackHeight,
    heading: {
      height: AUTOMATION_LANES_HEADING_HEIGHT,
      count: lanes.length,
      shown: shown.length,
      collapsed,
      onToggle: () => dispatch({ type: 'SET_AUTOMATION_LANES_COLLAPSED', payload: { trackIndex: owner, collapsed: !collapsed } }),
      onAdd: () => dispatch({ type: 'ADD_AUTOMATION_LANE', payload: { trackIndex: owner } }),
    },
    rows: shown.map((lane, at) => ({
      id: lane.id,
      height: lane.height || AUTOMATION_LANE_DEFAULT_HEIGHT,
      content: (
        <AutomationLaneHeader
          param={lane.param}
          options={options}
          // Move lane up / down: past the lane shown above or below it
          move={shown.length < 2 ? undefined : {
            up: at === 0 ? undefined : () => dispatch({
              type: 'MOVE_AUTOMATION_LANE', payload: { trackIndex: owner, laneId: lane.id, beforeLaneId: shown[at - 1].id },
            }),
            down: at === shown.length - 1 ? undefined : () => dispatch({
              type: 'MOVE_AUTOMATION_LANE', payload: { trackIndex: owner, laneId: lane.id, beforeLaneId: shown[at + 2]?.id ?? null },
            }),
          }}
          color={lane.color}
          onColorChange={(color) => dispatch({ type: 'SET_AUTOMATION_LANE_COLOR', payload: { trackIndex: owner, laneId: lane.id, color } })}
          onRemove={() => dispatch({ type: 'REMOVE_AUTOMATION_LANE', payload: { trackIndex: owner, laneId: lane.id } })}
          // Clear envelope points: the lane's parameter's whole curve
          hasPoints={!!lane.param && (automation?.[lane.param]?.length ?? 0) > 0}
          onClearPoints={() => { if (lane.param) clearAutomationPoints(dispatch, owner, lane.param); }}
          onParamChange={(param) => dispatch({ type: 'SET_AUTOMATION_LANE_PARAM', payload: { trackIndex: owner, laneId: lane.id, param } })}
        />
      ),
    })),
  };
}
