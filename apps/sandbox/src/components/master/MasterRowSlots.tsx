import { useCallback } from 'react';
import { EnvelopeDbRuler, useTheme } from '@audacity-ui/components';
import type { MasterEnvelopePoint } from '../../utils/masterTrack';
import { useTracks } from '../../contexts/useTracks';
import { MASTER_TRACK_DEFAULT_HEIGHT, MASTER_TRACK_MIN_HEIGHT } from '../../utils/masterTrack';
import { MasterTrackHeader } from './MasterTrackHeader';
import { MasterLane } from './MasterLane';
import { MasterAutomationStrip } from './MasterAutomationStrip';
import { MasterRowResizeEdge } from './MasterRowResizeEdge';
import { clearMasterEnvelope } from '../automation/useClearPointsMenu';

export interface MasterVolumeProps {
  /** 0..1, 1 = 0 dB */
  volume: number;
  onVolumeChange: (volume: number) => void;
  /** The master meter, 0–100 */
  level: number;
  muted: boolean;
  onMuteToggle: () => void;
}

/**
 * THE MASTER ROW'S TWO HALVES (2026-12-15), placed by EditorLayout: the
 * header at the foot of the track header column, the lane at the foot of
 * the canvas column. Both read the one state, so their heights agree:
 * the row's height while shown, the 20px strip while hidden with points,
 * nothing otherwise.
 */
export function MasterHeaderSlot({ master, onOpenEffects }: { master: MasterVolumeProps; onOpenEffects: () => void }) {
  const { state, dispatch } = useTracks();
  const setHeight = (height: number) => dispatch({ type: 'SET_MASTER_TRACK_HEIGHT', payload: height });
  const show = () => dispatch({ type: 'SET_SHOW_MASTER_TRACK', payload: true });
  if (!state.showMasterTrack) {
    return state.masterEnvelope.length > 0 ? <MasterAutomationStrip onShow={show} /> : null;
  }
  return (
    <div style={{ position: 'relative' }}>
      <MasterRowResizeEdge height={state.masterTrackHeight} onHeightChange={setHeight} />
      <MasterTrackHeader
        volume={master.volume}
        onVolumeChange={master.onVolumeChange}
        level={master.level}
        muted={master.muted}
        onMuteToggle={master.onMuteToggle}
        height={state.masterTrackHeight}
        onOpenEffects={onOpenEffects}
        onCollapse={() => setHeight(MASTER_TRACK_MIN_HEIGHT)}
        onExpand={() => setHeight(MASTER_TRACK_DEFAULT_HEIGHT)}
        onResetHeight={() => setHeight(MASTER_TRACK_DEFAULT_HEIGHT)}
        onHide={() => dispatch({ type: 'SET_SHOW_MASTER_TRACK', payload: false })}
        // Clear envelope points: the master volume automation, emptied
        hasPoints={state.masterEnvelope.length > 0}
        onClearPoints={() => clearMasterEnvelope(dispatch)}
      />
    </div>
  );
}

export function MasterLaneSlot({ pixelsPerSecond, contentWidth, scrollLeft, rulerWidth }: {
  pixelsPerSecond: number;
  contentWidth: number;
  scrollLeft: number;
  /** The vertical rulers' column, kept blank beside the lane (0 when they are hidden) */
  rulerWidth: number;
}) {
  const { state, dispatch } = useTracks();
  const { theme } = useTheme();
  // Stable: the envelope layer binds its document listeners on it, and
  // during playback this re-renders every frame (the playhead is state)
  const setPoints = useCallback(
    (points: MasterEnvelopePoint[]) => dispatch({ type: 'SET_MASTER_ENVELOPE', payload: points }),
    [dispatch],
  );
  if (!state.showMasterTrack) {
    // The strip's other half: a blank line the strip's height, so the columns stay level
    return state.masterEnvelope.length > 0
      ? <div data-master-strip-spacer="" style={{ height: 20, flexShrink: 0, boxSizing: 'border-box', borderTop: `1px solid ${theme.border.onElevated}`, background: theme.background.surface.default }} />
      : null;
  }
  const height = state.masterTrackHeight;
  return (
    <div style={{ display: 'flex', flexShrink: 0, height, position: 'relative' }}>
      <MasterRowResizeEdge height={height} onHeightChange={(h) => dispatch({ type: 'SET_MASTER_TRACK_HEIGHT', payload: h })} />
      <div style={{ flex: 1, minWidth: 0 }}>
        <MasterLane
          points={state.masterEnvelope}
          onPointsChange={setPoints}
          onClearPoints={() => clearMasterEnvelope(dispatch)}
          pixelsPerSecond={pixelsPerSecond}
          contentWidth={contentWidth}
          scrollLeft={scrollLeft}
          height={height}
          playheadPosition={state.playheadPosition}
        />
      </div>
      {rulerWidth > 0 && (
        // Under the vertical rulers, a track's ruler cell: the track's
        // colour on the canvas, and the dB scale the line is drawn on
        <div
          data-master-ruler-cell=""
          style={{
            width: rulerWidth,
            flexShrink: 0,
            boxSizing: 'border-box',
            position: 'relative',
            overflow: 'hidden',
            background: `linear-gradient(${theme.background.canvas.track.idle}, ${theme.background.canvas.track.idle}), ${theme.background.canvas.default}`,
            borderTop: `1px solid ${theme.border.onElevated}`,
          }}
        >
          <EnvelopeDbRuler height={height - 1} width={rulerWidth} />
        </div>
      )}
    </div>
  );
}
