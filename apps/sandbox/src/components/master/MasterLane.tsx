import React, { useState } from 'react';
import { EnvelopeInteractionLayer, EnvelopeOverlay, useTheme, CLIP_CONTENT_OFFSET } from '@audacity-ui/components';
import type { MasterEnvelopePoint } from '../../utils/masterTrack';
import './MasterRow.css';

export interface MasterLaneProps {
  /** The master volume automation, absolute project seconds */
  points: MasterEnvelopePoint[];
  onPointsChange: (points: MasterEnvelopePoint[]) => void;
  /** The Envelope tool: on, the line edits as a clip's does */
  envelopeMode: boolean;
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
 * one volume automation line over the whole project, drawn and edited by
 * the clip envelope's own parts, in project seconds (the layer's 0 is the
 * project's start). Tinted gold so it never reads as a track.
 */
export const MasterLane: React.FC<MasterLaneProps> = ({
  points, onPointsChange, envelopeMode, pixelsPerSecond, contentWidth, scrollLeft, height, playheadPosition,
}) => {
  const { theme } = useTheme();
  const [hidden, setHidden] = useState<number[]>([]);
  const [hovered, setHovered] = useState<number[]>([]);
  const [cursor, setCursor] = useState<{ time: number; db: number } | null>(null);
  const width = Math.max(1, contentWidth);
  const duration = width / Math.max(1e-6, pixelsPerSecond);

  return (
    <div
      className="master-lane"
      data-master-lane=""
      style={{
        height,
        ['--master-gold' as string]: theme.accent.secondary,
        ['--master-lane-bg' as string]: theme.background.canvas.default,
      } as React.CSSProperties}
    >
      <div
        className="master-lane__content"
        data-master-lane-content=""
        style={{ width: width + CLIP_CONTENT_OFFSET, height, transform: `translateX(-${scrollLeft}px)` }}
      >
        <div className="master-lane__curve" style={{ left: CLIP_CONTENT_OFFSET, width, height }}>
          <EnvelopeOverlay
            points={points}
            duration={duration}
            width={width}
            height={height}
            lineColor={envelopeMode ? theme.audio.envelope.line : theme.accent.secondary}
            pointColor={envelopeMode ? theme.audio.envelope.point : theme.accent.secondary}
            pointCenterColor={theme.audio.envelope.pointCenter}
            hiddenPointIndices={hidden}
            hoveredPointIndices={hovered}
            cursorPosition={envelopeMode ? cursor : null}
          />
        </div>
        {envelopeMode && (
          <div data-master-lane-editor="">
            <EnvelopeInteractionLayer
              envelopePoints={points}
              onEnvelopePointsChange={onPointsChange}
              onHiddenPointsChange={setHidden}
              onHoveredPointsChange={setHovered}
              onCursorPositionChange={setCursor}
              enabled
              x={CLIP_CONTENT_OFFSET}
              y={0}
              width={width}
              height={height}
              duration={duration}
              hiddenPointIndices={hidden}
              // 0 is the song's start here, not a clip's origin
              originEatsAll={false}
            />
          </div>
        )}
        <div
          className="master-lane__playhead"
          style={{ left: CLIP_CONTENT_OFFSET + playheadPosition * pixelsPerSecond, background: theme.audio.timeline.playhead }}
        />
      </div>
    </div>
  );
};
