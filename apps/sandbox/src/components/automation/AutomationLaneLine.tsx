import React, { useState } from 'react';
import { EnvelopeInteractionLayer, EnvelopeOverlay, useTheme, CLIP_CONTENT_OFFSET, DB_ENVELOPE_SCALE, PAN_ENVELOPE_SCALE, type EnvelopeScale } from '@audacity-ui/components';
import type { AutomationPoint, AutomationParam } from '../../utils/automationLanes';

export interface AutomationLaneLineProps {
  /** Absolute project seconds (the layer's 0 is the project's start) */
  points: AutomationPoint[];
  onPointsChange: (points: AutomationPoint[]) => void;
  pixelsPerSecond: number;
  /** The timeline's width, without the content's left offset */
  width: number;
  height: number;
  /** What the line automates: its value scale (dB for Volume, the default;
   *  L–C–R for Pan) */
  param?: AutomationParam;
  /** The value scale itself, for a parameter that is neither — an effect's
   *  (`laneParamInfo(track, param).scale`); wins over `param` */
  scale?: EnvelopeScale;
  /** The line's and its points' colour; absent = the envelope's own */
  color?: string;
}

/**
 * AN AUTOMATION LANE'S LINE (2026-12-15): drawn and edited by the clip
 * envelope's own parts, with its gestures — click near the line to add,
 * drag to move, click a point to delete — but ALWAYS EDITABLE: a lane holds
 * nothing else, so it needs no tool, and the Clip envelope tool stays the
 * clips' alone. Shared by track lanes and the master's.
 */
export const AutomationLaneLine: React.FC<AutomationLaneLineProps> = ({
  points, onPointsChange, pixelsPerSecond, width, height, param = 'volume', scale: givenScale, color,
}) => {
  const scale = givenScale ?? (param === 'pan' ? PAN_ENVELOPE_SCALE : DB_ENVELOPE_SCALE);
  const { theme } = useTheme();
  const [hidden, setHidden] = useState<number[]>([]);
  const [hovered, setHovered] = useState<number[]>([]);
  const [cursor, setCursor] = useState<{ time: number; db: number } | null>(null);
  const w = Math.max(1, width);
  const duration = w / Math.max(1e-6, pixelsPerSecond);
  return (
    <>
      <div style={{ position: 'absolute', top: 0, left: CLIP_CONTENT_OFFSET, width: w, height, pointerEvents: 'none' }}>
        <EnvelopeOverlay
          points={points}
          duration={duration}
          width={w}
          height={height}
          lineColor={color ?? theme.audio.envelope.line}
          pointColor={color ?? theme.audio.envelope.point}
          pointCenterColor={theme.audio.envelope.pointCenter}
          hiddenPointIndices={hidden}
          hoveredPointIndices={hovered}
          cursorPosition={cursor}
          scale={scale}
        />
      </div>
      <div data-automation-lane-editor="">
        <EnvelopeInteractionLayer
          envelopePoints={points}
          onEnvelopePointsChange={onPointsChange}
          onHiddenPointsChange={setHidden}
          onHoveredPointsChange={setHovered}
          onCursorPositionChange={setCursor}
          enabled
          x={CLIP_CONTENT_OFFSET}
          y={0}
          width={w}
          height={height}
          duration={duration}
          hiddenPointIndices={hidden}
          // 0 is the project's start here, not a clip's origin
          originEatsAll={false}
          scale={scale}
        />
      </div>
    </>
  );
};
