import React, { useState } from 'react';
import { ContextMenu, ContextMenuItem, TrackControlPanel, useTheme } from '@audacity-ui/components';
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
  volume, onVolumeChange, level, muted, onMuteToggle, height, onOpenEffects, onCollapse, onExpand, onResetHeight, onHide,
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
        trackHeight={height - 4}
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
          <div className="context-menu-separator" />
          <ContextMenuItem label="Hide master track" onClick={act(onHide)} onClose={close} />
        </ContextMenu>
      )}
    </div>
  );
};
