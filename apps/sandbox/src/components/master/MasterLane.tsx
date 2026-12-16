import React from 'react';
import { PlayheadCursor, useTheme, CLIP_CONTENT_OFFSET } from '@audacity-ui/components';
import { AutomationLaneLine } from '../automation/AutomationLaneLine';
import { useClearPointsMenu } from '../automation/useClearPointsMenu';
import type { MasterEnvelopePoint } from '../../utils/masterTrack';
import './MasterRow.css';

export interface MasterLaneProps {
  /** The master volume automation, absolute project seconds */
  points: MasterEnvelopePoint[];
  onPointsChange: (points: MasterEnvelopePoint[]) => void;
  /** Clear envelope points (the lane's right-click menu). The host makes it
   *  an undo step of its own; absent = an ordinary change to no points */
  onClearPoints?: () => void;
  pixelsPerSecond: number;
  /** The canvas content's width (the timeline's) */
  contentWidth: number;
  /** The canvas scroller's scrollLeft — the lane follows it */
  scrollLeft: number;
  height: number;
  playheadPosition: number;
}

/**
 * THE MASTER LANE (2026-12-15): the master row's part under the canvas —
 * the master's Volume automation lane, the same lane line the tracks'
 * lanes use (`AutomationLaneLine`): ALWAYS EDITABLE, never by the Clip
 * envelope tool (tying the two broke the clip workflow), in project
 * seconds. Drawn as an empty track lane, with the tracks' playhead.
 */
export const MasterLane: React.FC<MasterLaneProps> = ({
  points, onPointsChange, onClearPoints, pixelsPerSecond, contentWidth, scrollLeft, height, playheadPosition,
}) => {
  const { theme } = useTheme();
  const width = Math.max(1, contentWidth);
  // A right-click in the lane: Clear envelope points, as in a track's lane
  const clearMenu = useClearPointsMenu({ hasPoints: points.length > 0, onClear: () => (onClearPoints ? onClearPoints() : onPointsChange([])) });
  return (
    <div
      className="master-lane"
      data-master-lane=""
      onContextMenu={clearMenu.onContextMenu}
      style={{
        height,
        // The line along the row's top: the panels' own divider
        ['--master-divider' as string]: theme.border.onElevated,
        // An empty track lane: the track's overlay on the canvas
        background: `linear-gradient(${theme.background.canvas.track.idle}, ${theme.background.canvas.track.idle}), ${theme.background.canvas.default}`,
      } as React.CSSProperties}
    >
      <div
        className="master-lane__content"
        data-master-lane-content=""
        style={{ width: width + CLIP_CONTENT_OFFSET, height, transform: `translateX(-${scrollLeft}px)` }}
      >
        <AutomationLaneLine
          points={points}
          onPointsChange={onPointsChange}
          pixelsPerSecond={pixelsPerSecond}
          width={width}
          height={height}
        />
        {/* The tracks' own playhead (white, edged in black) */}
        <PlayheadCursor position={playheadPosition} pixelsPerSecond={pixelsPerSecond} height={height} showTopIcon={false} />
      </div>
      {clearMenu.menu}
    </div>
  );
};
