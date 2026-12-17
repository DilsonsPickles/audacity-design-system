import React, { useState } from 'react';
import {
  ContextMenu, ContextMenuItem, GhostButton, Slider, ThemeProvider, ToggleButton, TrackMeter, darkTheme, useTheme,
  type ThemeTokens,
} from '@audacity-ui/components';
import { useTracks } from '../../contexts/useTracks';
import { masterHasAutomation } from '../../utils/masterTrack';
import { MASTER_LANES } from '../../utils/automationLanes';
import { MasterAutomationStrip } from './MasterAutomationStrip';
import type { MasterVolumeProps } from './MasterRowSlots';
import './MasterRow.css';

/** The divider between the tracks and the master: dragged */
export const MASTER_DIVIDER_HEIGHT = 4;

/** The master volume (0..1, 1 = 0 dB) as its header reads it */
export function formatMasterDb(volume: number): string {
  if (volume <= 0) return '-∞ dB';
  const text = (20 * Math.log10(volume)).toFixed(1);
  return `${text === '-0.0' ? '0.0' : text} dB`;
}

/**
 * THE MASTER'S OWN TONE: the dark face the timecodes share (the app's one
 * "instrument" surface, dark in both themes), with a seam a step lighter.
 * As CSS variables, for the header and for the lane rows under it.
 */
export function masterToneVars(theme: ThemeTokens): React.CSSProperties {
  const surface = theme.background.control.timecode.idle;
  return {
    ['--master-surface' as string]: surface,
    ['--master-seam' as string]: `color-mix(in srgb, #ffffff 12%, ${surface})`,
    ['--master-text' as string]: darkTheme.foreground.text.primary,
    ['--master-secondary' as string]: darkTheme.foreground.text.secondary,
    // The meter's empty bar: the dark theme's own is darker than a track
    // card and vanishes on this face
    ['--master-meter-empty' as string]: `color-mix(in srgb, #ffffff 22%, ${surface})`,
    // A mid grey that reads on the light rail and on the dark canvas alike
    ['--master-divider-line' as string]: `color-mix(in srgb, ${darkTheme.foreground.text.secondary} 60%, ${surface})`,
    ['--master-divider-hot' as string]: theme.accent.primary,
  } as React.CSSProperties;
}

/** A lane row's controls, in the master's dark tone (the design system's dark theme) */
export function MasterDark({ children }: { children: React.ReactNode }) {
  return <div className="master-dark"><ThemeProvider theme={darkTheme}>{children}</ThemeProvider></div>;
}

/**
 * THE MASTER HEADER (2026-12-17, "I like A, but the meter can be vertical
 * like on other track headers right?" — after REAPER's master, "notice the
 * different rendering for the REAPER track header"): the master sits in
 * the track column, pinned under the tracks, and is DRAWN AS ITS OWN THING
 * — not a track card, not a panel's title bar: a dark, neutral block the
 * column's full width, "Master" as a fixed label, M, fx and its menu, the
 * master volume with its level in dB, and the track headers' own vertical
 * meter at its right. No colour edge, no index, no name to edit. Its
 * automation — its volume's and its effects' — is lanes under it, none
 * until asked for.
 */
export function MasterHeader({ master, onOpenEffects }: { master: MasterVolumeProps; onOpenEffects: () => void }) {
  const { state, dispatch } = useTracks();
  const { theme } = useTheme();
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const close = () => setMenu(null);
  if (!state.showMasterTrack) {
    return masterHasAutomation(state)
      ? (
        <MasterAutomationStrip
          onShow={() => dispatch({ type: 'SET_SHOW_MASTER_TRACK', payload: true })}
          volumeOnly={!masterHasAutomation({ masterEnvelope: [], masterAutomation: state.masterAutomation })}
        />
      )
      : null;
  }
  const folded = state.masterLanesCollapsed;
  const hasLanes = state.masterLanes.some((l) => !l.hidden);
  // VOLUME AUTOMATION IS ADDED ON REQUEST (2026-12-17, "why have it on
  // anyway?"): a Volume lane under the header; once it has one, the menu
  // shows that lane (unfolded, unhidden) rather than add a second
  const volumeLane = state.masterLanes.find((l) => l.param === 'volume');
  const showVolume = () => {
    if (!volumeLane) return dispatch({ type: 'ADD_AUTOMATION_LANE', payload: { trackIndex: MASTER_LANES, param: 'volume' } });
    if (volumeLane.hidden) dispatch({ type: 'SET_AUTOMATION_LANE_HIDDEN', payload: { trackIndex: MASTER_LANES, laneId: volumeLane.id, hidden: false } });
    if (folded) dispatch({ type: 'SET_MASTER_PANEL_FOLDED', payload: false });
  };
  const act = (fn: () => void) => () => { close(); fn(); };
  return (
    <div
      className="master-head"
      data-master-header=""
      role="group"
      aria-label="Master"
      style={{ height: state.masterTrackHeight, ...masterToneVars(theme) }}
      onContextMenu={(e) => { e.preventDefault(); setMenu({ x: e.clientX, y: e.clientY }); }}
    >
      {/* Its controls are the design system's, in its dark theme */}
      <ThemeProvider theme={darkTheme}>
        <div className="master-head__main">
          <div className="master-head__row">
            <span className="master-head__name" data-master-name="">Master</span>
            <ToggleButton active={master.muted} onClick={() => master.onMuteToggle()} ariaLabel="Mute" size={20}>M</ToggleButton>
            <ToggleButton active={false} onClick={() => onOpenEffects()} ariaLabel="Effects" size={20}>fx</ToggleButton>
            <GhostButton
              ariaLabel="Master menu"
              active={menu !== null}
              onClick={(e: React.MouseEvent<HTMLButtonElement>) => {
                const r = e.currentTarget.getBoundingClientRect();
                setMenu({ x: r.left, y: r.bottom });
              }}
            />
          </div>
          <div className="master-head__row">
            <span className="master-head__slider">
              <Slider value={Math.round(master.volume * 100)} onChange={(v) => master.onVolumeChange(v / 100)} />
            </span>
            <span className="master-head__db" data-master-db="">{formatMasterDb(master.volume)}</span>
          </div>
        </div>
        {/* The track headers' own meter strip: left and right */}
        <div className="master-head__meter" data-master-meter="">
          <TrackMeter variant="stereo" volume={master.level} />
          <TrackMeter variant="stereo" volume={master.level} />
        </div>
      </ThemeProvider>
      {/* The menu is the app's own, not the dark block's */}
      {menu && (
        <ContextMenu isOpen x={menu.x} y={menu.y} onClose={close}>
          <ContextMenuItem label={volumeLane ? 'Show volume automation' : 'Add volume automation'} onClick={act(showVolume)} onClose={close} />
          <ContextMenuItem label="Add automation lane" onClick={act(() => dispatch({ type: 'ADD_AUTOMATION_LANE', payload: { trackIndex: MASTER_LANES } }))} onClose={close} />
          {hasLanes && (
            <ContextMenuItem
              label={folded ? 'Show master lanes' : 'Hide master lanes'}
              onClick={act(() => dispatch({ type: 'SET_MASTER_PANEL_FOLDED', payload: !folded }))}
              onClose={close}
            />
          )}
          <div className="context-menu-separator" />
          <ContextMenuItem label="Hide master track" onClick={act(() => dispatch({ type: 'SET_SHOW_MASTER_TRACK', payload: false }))} onClose={close} />
        </ContextMenu>
      )}
    </div>
  );
}

/**
 * THE DIVIDER between the tracks and the master, one half per column:
 * dragged up the master has more room, down less (measured from the
 * press); a double-click puts it back. `size` is what it resizes now.
 */
export function MasterDivider({ size, onResize, onResizeReset }: {
  size: number;
  onResize: (size: number) => void;
  onResizeReset: () => void;
}) {
  const { theme } = useTheme();
  const begin = (e: React.MouseEvent<HTMLElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const startY = e.clientY;
    const start = size;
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
    <div
      className="master-divider"
      data-master-divider=""
      role="separator"
      aria-orientation="horizontal"
      aria-label="Resize the master track"
      onMouseDown={begin}
      onDoubleClick={onResizeReset}
      style={{ height: MASTER_DIVIDER_HEIGHT, ...masterToneVars(theme) }}
    />
  );
}
