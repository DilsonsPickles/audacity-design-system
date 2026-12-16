import React, { useCallback, useState } from 'react';
import {
  EnvelopeDbRuler, PlayheadCursor, CLIP_CONTENT_OFFSET, ContextMenu, ContextMenuItem, GhostButton, Slider, ToggleButton, useTheme,
} from '@audacity-ui/components';
import { AUTOMATION_LANE_SEAM } from '@audacity-ui/core';
import type { MasterEnvelopePoint } from '../../utils/masterTrack';
import { useTracks } from '../../contexts/useTracks';
import { masterHasAutomation, masterParamOptions } from '../../utils/masterTrack';
import { AUTOMATION_LANE_DEFAULT_HEIGHT, MASTER_LANES, laneParamInfo, selectedLaneOf } from '../../utils/automationLanes';
import { AutomationLanesCanvas } from '../automation/AutomationLaneCanvas';
import { MasterLane } from './MasterLane';
import { MasterAutomationStrip } from './MasterAutomationStrip';
import { CLEAR_POINTS_LABEL, clearMasterEnvelope } from '../automation/useClearPointsMenu';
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

/** THE MASTER PANEL'S TITLE BAR: one height in both columns */
export const MASTER_BAR_HEIGHT = 32;

/**
 * THE MASTER PANEL (2026-12-16, "can you please sort out the master track
 * rendering? It just looks bad. Is it a wild thought that it could be in a
 * panel?"): the master is a PANEL pinned under the tracks, still lined up
 * with the timeline — a TITLE BAR across both columns, then its lanes:
 * Volume first, then its effects' parameters. The bar folds the panel down
 * to itself; its right half drags the panel taller or shorter, and the
 * lanes scroll inside. It has two halves, placed by EditorLayout: this one
 * is the bar's LEFT half, in the header column (the side panel's footer).
 */
export function MasterBarLeft({ master, onOpenEffects }: { master: MasterVolumeProps; onOpenEffects: () => void }) {
  const { state, dispatch } = useTracks();
  const { theme } = useTheme();
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const close = () => setMenu(null);
  const show = () => dispatch({ type: 'SET_SHOW_MASTER_TRACK', payload: true });
  if (!state.showMasterTrack) {
    return masterHasAutomation(state)
      ? <MasterAutomationStrip onShow={show} volumeOnly={!masterHasAutomation({ masterEnvelope: [], masterAutomation: state.masterAutomation })} />
      : null;
  }
  const folded = state.masterLanesCollapsed;
  const count = 1 + state.masterLanes.filter((l) => !l.hidden).length;
  const canAddLane = masterParamOptions(state).length > 0;
  const addLane = () => dispatch({ type: 'ADD_AUTOMATION_LANE', payload: { trackIndex: MASTER_LANES } });
  const toggle = () => dispatch({ type: 'SET_MASTER_PANEL_FOLDED', payload: !folded });
  return (
    <div
      className="master-bar master-bar--left"
      data-master-header=""
      data-folded={folded ? '' : undefined}
      role="group"
      aria-label="Master"
      style={{
        height: MASTER_BAR_HEIGHT,
        ['--master-divider' as string]: theme.border.onElevated,
        ['--master-bar-line' as string]: theme.border.default,
        ['--master-bar-bg' as string]: theme.background.surface.elevated,
        ['--master-bar-text' as string]: theme.foreground.text.primary,
        ['--master-bar-secondary' as string]: theme.foreground.text.secondary,
        ['--master-bar-edge' as string]: theme.accent.secondary,
      } as React.CSSProperties}
      onContextMenu={(e) => { e.preventDefault(); setMenu({ x: e.clientX, y: e.clientY }); }}
      // The bar's bare space folds and unfolds; its controls are their own
      onClick={(e) => { if (!(e.target as HTMLElement).closest('[data-master-bar-controls]')) toggle(); }}
    >
      <button
        type="button"
        className="master-bar__fold"
        data-master-fold=""
        aria-expanded={!folded}
        aria-label={folded ? 'Show master lanes' : 'Hide master lanes'}
        tabIndex={-1}
      >
        <svg className="master-bar__chevron" width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
          <path d="M1 3 L5 7 L9 3" fill="none" stroke="currentColor" strokeWidth="1.5" />
        </svg>
        <span className="master-bar__name">Master</span>
        <span className="master-bar__count">{count === 1 ? '1 lane' : `${count} lanes`}</span>
      </button>
      <span data-master-bar-controls="" className="master-bar__controls">
        <ToggleButton active={master.muted} onClick={() => master.onMuteToggle()} ariaLabel="Mute" size={20}>M</ToggleButton>
        <ToggleButton active={false} onClick={() => onOpenEffects()} ariaLabel="Effects" size={20}>fx</ToggleButton>
        <span data-master-add="">
          <GhostButton icon="plus" size="small" ariaLabel="Add automation lane" disabled={!canAddLane} onClick={addLane} />
        </span>
        <GhostButton
          ariaLabel="Master menu"
          active={menu !== null}
          onClick={(e: React.MouseEvent<HTMLButtonElement>) => {
            const r = e.currentTarget.getBoundingClientRect();
            setMenu({ x: r.left, y: r.bottom });
          }}
        />
      </span>
      {menu && (
        <ContextMenu isOpen x={menu.x} y={menu.y} onClose={close}>
          <ContextMenuItem label="Add automation lane" disabled={!canAddLane} onClick={() => { close(); addLane(); }} onClose={close} />
          <ContextMenuItem label={folded ? 'Show master lanes' : 'Hide master lanes'} onClick={() => { close(); toggle(); }} onClose={close} />
          <div className="context-menu-separator" />
          <ContextMenuItem label="Hide master track" onClick={() => { close(); dispatch({ type: 'SET_SHOW_MASTER_TRACK', payload: false }); }} onClose={close} />
        </ContextMenu>
      )}
    </div>
  );
}

/**
 * THE VOLUME LANE'S ROW in the header column: the master's first lane, a
 * lane row like the others — its name where their parameter is, the
 * master volume beside it, and a ⋯ of Clear envelope points.
 */
export function MasterVolumeRow({ master }: { master: MasterVolumeProps }) {
  const { state, dispatch } = useTracks();
  const { theme } = useTheme();
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const close = () => setMenu(null);
  const hasPoints = state.masterEnvelope.length > 0;
  return (
    <div
      data-master-volume-row=""
      role="group"
      aria-label="Master volume"
      onContextMenu={(e) => { e.preventDefault(); e.stopPropagation(); setMenu({ x: e.clientX, y: e.clientY }); }}
      style={{ boxSizing: 'border-box', height: '100%', display: 'flex', alignItems: 'center', paddingLeft: 12, paddingRight: 12, overflow: 'hidden' }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, width: '100%', height: 24 }}>
        {/* Level with the other rows' names: their grip's 16px and its 4px gap */}
        <span style={{ marginLeft: 20, flex: 'none', fontSize: 12, color: theme.foreground.text.primary }}>Volume</span>
        <span style={{ flex: '1 1 0', minWidth: 0, display: 'flex', alignItems: 'center' }}>
          <Slider value={Math.round(master.volume * 100)} onChange={(v) => master.onVolumeChange(v / 100)} />
        </span>
        <GhostButton
          ariaLabel="Volume lane menu"
          active={menu !== null}
          onClick={(e: React.MouseEvent<HTMLButtonElement>) => {
            const r = e.currentTarget.getBoundingClientRect();
            setMenu({ x: r.left, y: r.bottom });
          }}
        />
      </div>
      {menu && (
        <ContextMenu isOpen x={menu.x} y={menu.y} onClose={close}>
          <ContextMenuItem label={CLEAR_POINTS_LABEL} disabled={!hasPoints} onClick={() => { close(); clearMasterEnvelope(dispatch); }} onClose={close} />
        </ContextMenu>
      )}
    </div>
  );
}

/**
 * The panel's other half, under the canvas: the bar's RIGHT half — the
 * handle that drags the panel taller or shorter (a double-click puts it
 * back) — then the lanes, `bodyHeight` px of them, scrolling inside.
 */
export function MasterLaneSlot({ pixelsPerSecond, contentWidth, scrollLeft, rulerWidth, bodyHeight, bodyRef, onBodyScroll, onResize, onResizeReset }: {
  pixelsPerSecond: number;
  contentWidth: number;
  scrollLeft: number;
  /** The vertical rulers' column (0 when they are hidden) */
  rulerWidth: number;
  /** The lanes' viewport: both halves take it, so they stay level */
  bodyHeight: number;
  bodyRef: React.Ref<HTMLDivElement>;
  onBodyScroll: (scrollTop: number) => void;
  /** The bar dragged: the body's new height asked for */
  onResize: (height: number) => void;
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
  const shownLanes = state.masterLanes.filter((l) => !l.hidden);
  const lanesHeight = shownLanes.reduce((sum, l) => sum + (l.height || AUTOMATION_LANE_DEFAULT_HEIGHT), 0);
  const contentHeight = volumeHeight + lanesHeight;
  const picked = selectedLaneOf(state);
  const selectedLaneId = picked && picked.trackIndex === MASTER_LANES ? picked.laneId : undefined;
  const idle = theme.background.canvas.track.idle;
  const selectedTone = `linear-gradient(color-mix(in srgb, ${theme.accent.primary} 18%, transparent), color-mix(in srgb, ${theme.accent.primary} 18%, transparent)), ${theme.background.canvas.track.selected}`;
  // THE BAR DRAGS THE PANEL: self-cleaning document listeners, the height
  // measured from the press (up = taller)
  const beginResize = (e: React.MouseEvent<HTMLElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const startY = e.clientY;
    const start = bodyHeight;
    const doc = e.currentTarget.ownerDocument;
    const onMove = (ev: MouseEvent) => onResize(Math.round(start + startY - ev.clientY));
    const onUp = () => {
      doc.removeEventListener('mousemove', onMove);
      doc.removeEventListener('mouseup', onUp);
    };
    doc.addEventListener('mousemove', onMove);
    doc.addEventListener('mouseup', onUp);
  };
  return (
    <div data-master-panel="" style={{ flexShrink: 0 }}>
      <div
        className="master-bar master-bar--right"
        data-master-bar-resize=""
        role="separator"
        aria-orientation="horizontal"
        aria-label="Resize the master panel"
        onMouseDown={beginResize}
        onDoubleClick={onResizeReset}
        style={{
          height: MASTER_BAR_HEIGHT,
          ['--master-divider' as string]: theme.border.onElevated,
          ['--master-bar-line' as string]: theme.border.default,
          ['--master-bar-bg' as string]: theme.background.surface.elevated,
        } as React.CSSProperties}
      />
      <div
        ref={bodyRef}
        data-master-panel-body=""
        onScroll={(e) => onBodyScroll(e.currentTarget.scrollTop)}
        style={{ height: bodyHeight, overflowY: 'auto', overflowX: 'hidden', background: theme.background.canvas.default }}
      >
        <div style={{ display: 'flex', height: contentHeight }}>
          <div style={{ flex: 1, minWidth: 0, position: 'relative', overflow: 'hidden' }}>
            {/* The Volume lane: the master's own line */}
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
            {/* Its effects' lanes: the tracks' own lane canvas, owned by the
                master, following the canvas's horizontal scroll */}
            {lanesHeight > 0 && (
              <div data-master-lanes="" style={{ position: 'relative', height: lanesHeight, overflow: 'hidden' }}>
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
            )}
          </div>
          {rulerWidth > 0 && (
            // The ruler cells: the Volume lane's dB scale, then each lane's
            // own under its 1px seam
            <div style={{ width: rulerWidth, flexShrink: 0 }}>
              <div data-master-ruler-cell="" style={{ height: volumeHeight, position: 'relative', overflow: 'hidden', background: idle }}>
                <EnvelopeDbRuler height={volumeHeight} width={rulerWidth} />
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
      </div>
    </div>
  );
}
