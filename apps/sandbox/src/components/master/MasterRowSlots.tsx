import React, { useCallback } from 'react';
import { EnvelopeDbRuler, PlayheadCursor, CLIP_CONTENT_OFFSET, useTheme } from '@audacity-ui/components';
import { AUTOMATION_LANE_SEAM } from '@audacity-ui/core';
import type { MasterEnvelopePoint } from '../../utils/masterTrack';
import { useTracks } from '../../contexts/useTracks';
import { masterHasAutomation, masterLanesViewHeight } from '../../utils/masterTrack';
import { AUTOMATION_LANE_DEFAULT_HEIGHT, MASTER_LANES, laneParamInfo, selectedLaneOf } from '../../utils/automationLanes';
import { AutomationLanesCanvas } from '../automation/AutomationLaneCanvas';
import { MasterLane } from './MasterLane';
import { MasterDivider } from './MasterHeader';
import { clearMasterEnvelope } from '../automation/useClearPointsMenu';
import './MasterRow.css';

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
 * THE MASTER UNDER THE CANVAS (2026-12-17): the other half of the master
 * header's block — the divider, then the master's VOLUME LINE at the
 * header's height (beside it, as a track's clips are beside its header;
 * it never scrolls), then its effects' lanes, `bodyHeight` px of them,
 * scrolling inside. The header column's half is `MasterHeader`.
 */
export function MasterLaneSlot({ pixelsPerSecond, contentWidth, scrollLeft, rulerWidth, size, bodyHeight, bodyRef, onBodyScroll, onResize, onResizeReset }: {
  pixelsPerSecond: number;
  contentWidth: number;
  scrollLeft: number;
  /** The vertical rulers' column (0 when they are hidden) */
  rulerWidth: number;
  /** What the divider resizes now (the lanes' viewport, or the row with no lanes) */
  size: number;
  /** The effect lanes' viewport: both halves take it, so they stay level */
  bodyHeight: number;
  bodyRef: React.Ref<HTMLDivElement>;
  onBodyScroll: (scrollTop: number) => void;
  onResize: (size: number) => void;
  onResizeReset: () => void;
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
  const volumeHeight = state.masterTrackHeight;
  const laneWidth = Math.max(1, contentWidth);
  const shownLanes = state.masterLanesCollapsed ? [] : state.masterLanes.filter((l) => !l.hidden);
  const lanesHeight = masterLanesViewHeight(state);
  const picked = selectedLaneOf(state);
  const selectedLaneId = picked && picked.trackIndex === MASTER_LANES ? picked.laneId : undefined;
  const idle = theme.background.canvas.track.idle;
  const selectedTone = `linear-gradient(color-mix(in srgb, ${theme.accent.primary} 18%, transparent), color-mix(in srgb, ${theme.accent.primary} 18%, transparent)), ${theme.background.canvas.track.selected}`;
  return (
    <div data-master-block="" style={{ flexShrink: 0 }}>
      <MasterDivider size={size} onResize={onResize} onResizeReset={onResizeReset} />
      {/* The volume line, beside the header */}
      <div data-master-volume-line="" style={{ display: 'flex', height: volumeHeight, background: theme.background.canvas.default }}>
        <div style={{ flex: 1, minWidth: 0, position: 'relative', overflow: 'hidden' }}>
          <MasterLane
            points={state.masterEnvelope}
            onPointsChange={setPoints}
            onClearPoints={() => clearMasterEnvelope(dispatch)}
            pixelsPerSecond={pixelsPerSecond}
            contentWidth={contentWidth}
            scrollLeft={scrollLeft}
            height={volumeHeight}
            playheadPosition={state.playheadPosition}
          />
        </div>
        {rulerWidth > 0 && (
          <div data-master-ruler-cell="" style={{ width: rulerWidth, flexShrink: 0, height: volumeHeight, position: 'relative', overflow: 'hidden', background: idle }}>
            <EnvelopeDbRuler height={volumeHeight} width={rulerWidth} />
          </div>
        )}
      </div>
      {/* Its effects' lanes: the tracks' own lane canvas, owned by the
          master, following the canvas's horizontal scroll */}
      <div
        ref={bodyRef}
        data-master-panel-body=""
        onScroll={(e) => onBodyScroll(e.currentTarget.scrollTop)}
        style={{ height: bodyHeight, overflowY: 'auto', overflowX: 'hidden', background: theme.background.canvas.default }}
      >
        {lanesHeight > 0 && (
          <div style={{ display: 'flex', height: lanesHeight }}>
            <div data-master-lanes="" style={{ flex: 1, minWidth: 0, position: 'relative', height: lanesHeight, overflow: 'hidden' }}>
              <div style={{ position: 'absolute', top: 0, left: 0, width: laneWidth + CLIP_CONTENT_OFFSET, height: lanesHeight, transform: `translateX(-${scrollLeft}px)` }}>
                <AutomationLanesCanvas
                  lanes={state.masterLanes}
                  automation={state.masterAutomation}
                  trackIndex={MASTER_LANES}
                  top={0}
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
              // Each lane's own ruler cell, under its 1px seam
              <div style={{ width: rulerWidth, flexShrink: 0 }}>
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
    </div>
  );
}
