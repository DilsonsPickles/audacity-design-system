import React, { useCallback } from 'react';
import { useTheme, useAppearancePrefs, CLIP_CONTENT_OFFSET } from '@audacity-ui/components';
import { AUTOMATION_LANE_SEAM } from '@audacity-ui/core';
import { AUTOMATION_LANE_DEFAULT_HEIGHT, laneParamInfo, type AutomationLane, type AutomationPoint, type LaneEffect, type LaneParamInfo, type TrackAutomation } from '../../utils/automationLanes';
import type { Clip, Track, TracksAction } from '../../contexts/TracksContext';
import { LaneClipGhosts } from './LaneClipGhosts';
import { clearAutomationPoints, useClearPointsMenu } from './useClearPointsMenu';
import { AutomationLaneLine } from './AutomationLaneLine';

/**
 * A track's VISIBLE automation lanes in the canvas column, stacked under
 * the track's own height inside its row (core counts them in the row:
 * `laneStackHeight`). Each is an empty track lane with its parameter's
 * line; two lanes of one parameter draw and edit the same curve. A lane is
 * PART of its track (the extended track header): it is divided from what is
 * above it by its 1px seam — the canvas floor showing through, never a
 * bright line — and takes the track's selected tone with it.
 */
export const AutomationLanesCanvas: React.FC<{
  lanes: readonly AutomationLane[] | undefined;
  /** The track's curves, one per parameter */
  automation: TrackAutomation | undefined;
  trackIndex: number;
  /** Where the lanes' part of the row starts: the track's own height */
  top: number;
  /** THE LANES' HEADING ROW (2026-12-16, a trial): the height of the blank
   *  strip kept level with it — the lanes start under it, and it stays
   *  while they are folded away (`lanes` undefined). Absent / 0 = none. */
  headingHeight?: number;
  pixelsPerSecond: number;
  width: number;
  dispatch: React.Dispatch<TracksAction>;
  /** The track is selected: its lanes take the selected track tone */
  selected?: boolean;
  /** The track's effects: a lane can show one of their parameters */
  effects?: ReadonlyArray<LaneEffect>;
  /** GHOST CLIPS (2026-12-16): the track's clips, drawn again, faint,
   *  behind every lane's line — a reference to the audio — while the
   *  Appearance preference is on. Absent = none. */
  clips?: readonly Clip[];
  trackColor?: Track['color'];
}> = ({ lanes, automation, trackIndex, top, headingHeight = 0, pixelsPerSecond, width, dispatch, selected = false, effects, clips, trackColor }) => {
  const { theme } = useTheme();
  const { showLaneGhostClips, clipStyle } = useAppearancePrefs();
  const ghostClips = showLaneGhostClips && clips && clips.length > 0 ? clips : undefined;
  let y = top + headingHeight;
  return (
    <>
      {headingHeight > 0 && (
        <div
          data-automation-lanes-heading=""
          data-track-index={trackIndex}
          // Part of the track's row, and not the track's lane: a press
          // here starts no time selection and parks no playhead
          onMouseDown={(e) => e.stopPropagation()}
          onClick={(e) => e.stopPropagation()}
          style={{ position: 'absolute', top, left: 0, width: '100%', height: headingHeight }}
        >
          {/* Blank under the 1px seam, in the track's tone */}
          <div
            style={{
              position: 'absolute',
              top: AUTOMATION_LANE_SEAM,
              left: 0,
              width: '100%',
              height: headingHeight - AUTOMATION_LANE_SEAM,
              background: selected ? theme.background.canvas.track.selected : theme.background.canvas.track.idle,
            }}
          />
        </div>
      )}
      {(lanes ?? []).filter((l) => !l.hidden).map((lane) => {
        const height = lane.height || AUTOMATION_LANE_DEFAULT_HEIGHT;
        const at = y;
        y += height;
        // A parameter the track does not have (its effect is gone) reads as empty
        const info = lane.param ? laneParamInfo({ effects }, lane.param) : null;
        return (
          <AutomationLaneCanvas
            key={lane.id}
            lane={lane}
            info={info}
            points={(info && lane.param && automation?.[lane.param]) || NO_POINTS}
            trackIndex={trackIndex}
            top={at}
            height={height}
            pixelsPerSecond={pixelsPerSecond}
            width={width}
            dispatch={dispatch}
            selected={selected}
            ghostClips={ghostClips}
            trackColor={trackColor}
            classic={clipStyle === 'classic'}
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
  info: LaneParamInfo | null;
  points: AutomationPoint[];
  trackIndex: number;
  top: number;
  height: number;
  pixelsPerSecond: number;
  width: number;
  dispatch: React.Dispatch<TracksAction>;
  selected: boolean;
  ghostClips?: readonly Clip[];
  trackColor?: Track['color'];
  classic: boolean;
}> = ({ lane, info, points, trackIndex, top, height, pixelsPerSecond, width, dispatch, selected, ghostClips, trackColor, classic }) => {
  const { theme } = useTheme();
  // Stable: the envelope layer binds its document listeners on it
  const param = info ? lane.param : undefined;
  const setPoints = useCallback(
    (points: AutomationPoint[]) => {
      if (param) dispatch({ type: 'SET_AUTOMATION_POINTS', payload: { trackIndex, param, points } });
    },
    [dispatch, trackIndex, param],
  );
  // A right-click anywhere in the lane: Clear envelope points
  const clearMenu = useClearPointsMenu({
    hasPoints: !!param && points.length > 0,
    onClear: () => { if (param) clearAutomationPoints(dispatch, trackIndex, param); },
  });
  return (
    <div
      data-automation-lane={lane.param ?? 'empty'}
      onContextMenu={clearMenu.onContextMenu}
      data-automation-lane-id={lane.id}
      data-lane-colour={lane.color}
      data-track-index={trackIndex}
      onMouseDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
      style={{ position: 'absolute', top, left: 0, width: '100%', height }}
    >
      {/* Under the lane's 1px seam: an empty track lane, in its track's tone */}
      <div
        data-automation-lane-body=""
        style={{
          position: 'absolute',
          top: AUTOMATION_LANE_SEAM,
          left: 0,
          width: '100%',
          height: height - AUTOMATION_LANE_SEAM,
          background: selected ? theme.background.canvas.track.selected : theme.background.canvas.track.idle,
        }}
      >
        {/* GHOST CLIPS: first, so the line and its points are drawn over
            them; at the line's own origin, the content's left offset */}
        {ghostClips && (
          <div
            data-lane-ghosts=""
            style={{ position: 'absolute', top: 0, left: CLIP_CONTENT_OFFSET, width, height: height - AUTOMATION_LANE_SEAM, pointerEvents: 'none', overflow: 'hidden' }}
          >
            <LaneClipGhosts clips={ghostClips} trackColor={trackColor} classic={classic} pixelsPerSecond={pixelsPerSecond} height={height - AUTOMATION_LANE_SEAM} />
          </div>
        )}
        {/* An empty lane draws nothing until its header gives it a parameter */}
        {param && (
          <AutomationLaneLine
            points={points}
            onPointsChange={setPoints}
            pixelsPerSecond={pixelsPerSecond}
            width={width}
            height={height - AUTOMATION_LANE_SEAM}
            scale={info?.scale}
            // The lane's own line colour: its palette name's clip header
            // tone, the vivid one that reads on the dark canvas
            color={lane.color ? theme.audio.clip[lane.color].header : undefined}
          />
        )}
      </div>
      {clearMenu.menu}
    </div>
  );
};
