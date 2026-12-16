import React, { useState } from 'react';
import { ContextMenu, ContextMenuItem, TrackControlPanel, useTheme } from '@audacity-ui/components';
import { CLEAR_POINTS_LABEL } from '../automation/useClearPointsMenu';
import { MASTER_CARD_INSET_BOTTOM, MASTER_CARD_INSET_TOP } from '../../utils/masterTrack';
import './MasterRow.css';

export interface MasterTrackHeaderProps {
  /** The master volume, 0..1 (1 = 0 dB) — the toolbar's and the mixer's */
  volume: number;
  onVolumeChange: (volume: number) => void;
  /** The master meter's level, 0–100 */
  level: number;
  /** THE MASTER MUTE (2026-12-15): silences the output, the volume kept. No
      solo: the master is the sum, there is nothing to solo it against */
  muted: boolean;
  onMuteToggle: () => void;
  height: number;
  onOpenEffects: () => void;
  onCollapse: () => void;
  onExpand: () => void;
  onResetHeight: () => void;
  onHide: () => void;
  /** THE MASTER'S LANES (2026-12-16): the card runs on into them — no
   *  2px under it */
  hasLanes?: boolean;
  /** Add automation lane: an empty lane under the row, its parameter
   *  picked in its header. Absent = no item; `canAddLane` false = dimmed
   *  (no master effect has a parameter to show). */
  onAddLane?: () => void;
  canAddLane?: boolean;
  /** CLEAR ENVELOPE POINTS (2026-12-16): empties the master volume
   *  automation; dimmed while it has no points; absent = no such item */
  onClearPoints?: () => void;
  hasPoints?: boolean;
}

/**
 * THE MASTER HEADER (2026-12-15): the master row's part in the track header
 * column, drawn BY THE TRACK HEADER ITSELF ("You're butchering the track
 * header style" — a hand-built lookalike drifted from it), so it is a track
 * card on the rail at every height: its name, M and fx in the top row, the
 * volume slider once it is taller than a collapsed track (no pan knob, no
 * S), its meter, and the gold as its colour edge. Not a track: it carries
 * no track index, so arrow keys, ⌘A and the track commands never land on it.
 */
export const MasterTrackHeader: React.FC<MasterTrackHeaderProps> = ({
  volume, onVolumeChange, level, muted, onMuteToggle, height, onOpenEffects, onCollapse, onExpand, onResetHeight, onHide, onClearPoints, hasPoints = false, hasLanes = false, onAddLane, canAddLane = false,
}) => {
  const { theme } = useTheme();
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const close = () => setMenu(null);
  const act = (fn: () => void) => () => { fn(); close(); };

  return (
    <div
      className="master-header"
      data-master-header=""
      role="group"
      aria-label="Master"
      style={{
        height,
        // As far below the line as in from the left
        paddingTop: MASTER_CARD_INSET_TOP,
        paddingBottom: hasLanes ? 0 : MASTER_CARD_INSET_BOTTOM,
        paddingLeft: 12,
        // The line along the row's top: the panels' own divider
        ['--master-divider' as string]: theme.border.onElevated,
        background: theme.background.trackHeader.parent,
      } as React.CSSProperties}
      onContextMenu={(e) => { e.preventDefault(); setMenu({ x: e.clientX, y: e.clientY }); }}
    >
      <TrackControlPanel
        trackName="Master"
        trackType="stereo"
        icon="volume"
        trackColor={theme.accent.secondary}
        trackHeight={height - MASTER_CARD_INSET_TOP - (hasLanes ? 0 : MASTER_CARD_INSET_BOTTOM)}
        volume={Math.round(volume * 100)}
        onVolumeChange={(v) => onVolumeChange(v / 100)}
        isMuted={muted}
        onMuteToggle={() => onMuteToggle()}
        showSolo={false}
        showPan={false}
        headerEffects
        onEffectsClick={onOpenEffects}
        isMenuOpen={menu !== null}
        onMenuClick={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          setMenu({ x: r.left, y: r.bottom });
        }}
        meterLevelLeft={level}
        meterLevelRight={level}
      />
      {menu && (
        <ContextMenu isOpen x={menu.x} y={menu.y} onClose={close}>
          <ContextMenuItem label="Track height" onClose={close}>
            <ContextMenuItem label="Collapse" onClick={act(onCollapse)} onClose={close} />
            <ContextMenuItem label="Expand" onClick={act(onExpand)} onClose={close} />
            <div className="context-menu-separator" />
            <ContextMenuItem label="Reset height" onClick={act(onResetHeight)} onClose={close} />
          </ContextMenuItem>
          {onAddLane && <ContextMenuItem label="Add automation lane" disabled={!canAddLane} onClick={act(onAddLane)} onClose={close} />}
          {onClearPoints && <ContextMenuItem label={CLEAR_POINTS_LABEL} disabled={!hasPoints} onClick={act(onClearPoints)} onClose={close} />}
          <div className="context-menu-separator" />
          <ContextMenuItem label="Hide master track" onClick={act(onHide)} onClose={close} />
        </ContextMenu>
      )}
    </div>
  );
};
