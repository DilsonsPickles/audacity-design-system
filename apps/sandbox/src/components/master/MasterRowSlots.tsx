import { useCallback } from 'react';
import { EnvelopeDbRuler, PlayheadCursor, CLIP_CONTENT_OFFSET, useTheme } from '@audacity-ui/components';
import { AUTOMATION_LANES_HEADING_HEIGHT, AUTOMATION_LANE_SEAM } from '@audacity-ui/core';
import type { MasterEnvelopePoint } from '../../utils/masterTrack';
import { useTracks } from '../../contexts/useTracks';
import { MASTER_TRACK_DEFAULT_HEIGHT, MASTER_TRACK_MIN_HEIGHT, masterHasAutomation, masterLaneStackHeight, masterParamOptions } from '../../utils/masterTrack';
import { AUTOMATION_LANE_DEFAULT_HEIGHT, MASTER_LANES, laneParamInfo, selectedLaneOf } from '../../utils/automationLanes';
import { AutomationLanesCanvas } from '../automation/AutomationLaneCanvas';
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
    return masterHasAutomation(state) ? <MasterAutomationStrip onShow={show} volumeOnly={state.masterEnvelope.length > 0 && !masterHasAutomation({ masterEnvelope: [], masterAutomation: state.masterAutomation })} /> : null;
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
        // THE MASTER'S LANES (2026-12-16): its effects' parameters, under
        // the row — drawn by the side panel as one card with this header
        hasLanes={state.masterLanes.length > 0}
        onAddLane={() => dispatch({ type: 'ADD_AUTOMATION_LANE', payload: { trackIndex: MASTER_LANES } })}
        canAddLane={masterParamOptions(state).length > 0}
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
    return masterHasAutomation(state)
      ? <div data-master-strip-spacer="" style={{ height: 20, flexShrink: 0, boxSizing: 'border-box', borderTop: `1px solid ${theme.border.onElevated}`, background: theme.background.surface.default }} />
      : null;
  }
  const height = state.masterTrackHeight;
  // THE MASTER'S LANES (2026-12-16): under the row, level with their rows
  // in the header column — the tracks' own lane canvas, owned by the master
  const lanesHeight = masterLaneStackHeight(state);
  const laneWidth = Math.max(1, contentWidth);
  const shownLanes = state.masterLanesCollapsed ? [] : state.masterLanes.filter((l) => !l.hidden);
  const picked = selectedLaneOf(state);
  const selectedLaneId = picked && picked.trackIndex === MASTER_LANES ? picked.laneId : undefined;
  const idle = theme.background.canvas.track.idle;
  const selectedTone = `linear-gradient(color-mix(in srgb, ${theme.accent.primary} 18%, transparent), color-mix(in srgb, ${theme.accent.primary} 18%, transparent)), ${theme.background.canvas.track.selected}`;
  return (
    <div style={{ flexShrink: 0 }}>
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
    {lanesHeight > 0 && (
      <div data-master-lanes="" style={{ display: 'flex', flexShrink: 0, height: lanesHeight, background: theme.background.canvas.default }}>
        <div style={{ flex: 1, minWidth: 0, position: 'relative', overflow: 'hidden' }}>
          {/* Follows the canvas's horizontal scroll, as the row's own lane does */}
          <div style={{ position: 'absolute', top: 0, left: 0, width: laneWidth + CLIP_CONTENT_OFFSET, height: lanesHeight, transform: `translateX(-${scrollLeft}px)` }}>
            <AutomationLanesCanvas
              lanes={state.masterLanesCollapsed ? undefined : state.masterLanes}
              automation={state.masterAutomation}
              trackIndex={MASTER_LANES}
              top={0}
              headingHeight={AUTOMATION_LANES_HEADING_HEIGHT}
              selectedLaneId={selectedLaneId}
              pixelsPerSecond={pixelsPerSecond}
              width={laneWidth}
              dispatch={dispatch}
              effects={state.masterEffects}
            />
            <PlayheadCursor position={state.playheadPosition} pixelsPerSecond={pixelsPerSecond} height={lanesHeight} showTopIcon={false} />
          </div>
        </div>
        {rulerWidth > 0 && (
          // The ruler cells: a blank one level with the heading row, then
          // each lane's own scale under its 1px seam
          <div style={{ width: rulerWidth, flexShrink: 0 }}>
            <div data-master-ruler-lanes-heading="" style={{ height: AUTOMATION_LANES_HEADING_HEIGHT, paddingTop: AUTOMATION_LANE_SEAM, boxSizing: 'border-box' }}>
              <div style={{ height: AUTOMATION_LANES_HEADING_HEIGHT - AUTOMATION_LANE_SEAM, background: idle }} />
            </div>
            {shownLanes.map((lane) => {
              const h = lane.height || AUTOMATION_LANE_DEFAULT_HEIGHT;
              const info = lane.param ? laneParamInfo({ effects: state.masterEffects }, lane.param) : null;
              return (
                <div
                  key={lane.id}
                  data-master-ruler-lane=""
                  data-lane-selected={selectedLaneId === lane.id ? '' : undefined}
                  style={{ height: h, paddingTop: AUTOMATION_LANE_SEAM, boxSizing: 'border-box' }}
                >
                  <div style={{ height: h - AUTOMATION_LANE_SEAM, position: 'relative', overflow: 'hidden', background: selectedLaneId === lane.id ? selectedTone : idle }}>
                    {info && (
                      <EnvelopeDbRuler
                        height={h - AUTOMATION_LANE_SEAM}
                        width={rulerWidth}
                        kind={info.kind === 'linear' ? 'linear' : info.kind === 'pan' ? 'pan' : 'db'}
                        range={info.kind === 'linear' ? { min: info.min ?? 0, max: info.max ?? 1 } : undefined}
                      />
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    )}
    </div>
  );
}
