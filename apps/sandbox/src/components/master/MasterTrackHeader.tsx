import React, { useRef, useState } from 'react';
import { Button, ContextMenu, ContextMenuItem, Icon, Slider, ToggleButton, TrackMeter, useTheme } from '@audacity-ui/components';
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
 * THE MASTER HEADER (2026-12-15): the master row's part in the track
 * header column, a CARD on the rail as a track's header is (inset, rounded
 * on the left, flush with the canvas), its edge strip in the master gold — "Master" in the master gold, the master volume, its
 * meter, the effects and a menu (Track height ▸, Hide master track). Not a
 * track: it carries no track index, so arrow keys, ⌘A and the track
 * commands never land on it.
 */
export const MasterTrackHeader: React.FC<MasterTrackHeaderProps> = ({
  volume, onVolumeChange, level, muted, onMuteToggle, height, onOpenEffects, onCollapse, onExpand, onResetHeight, onHide,
}) => {
  const { theme } = useTheme();
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const openMenu = (x: number, y: number) => setMenu({ x, y });
  const close = () => setMenu(null);
  const act = (fn: () => void) => () => { fn(); close(); };
  // The default 64 holds both rows; under it only the name row shows
  const compact = height < 60;

  return (
    <div
      className={`master-header${compact ? ' master-header--compact' : ''}`}
      data-master-header=""
      role="group"
      aria-label="Master"
      style={{
        height,
        ['--master-gold' as string]: theme.accent.secondary,
        background: theme.background.trackHeader.parent,
        color: theme.foreground.text.primary,
      } as React.CSSProperties}
      onContextMenu={(e) => { e.preventDefault(); openMenu(e.clientX, e.clientY); }}
    >
      <div
        className="master-header__card"
        data-master-card=""
        style={{ background: theme.background.trackHeader.idle }}
      >
      <span aria-hidden="true" className="master-header__edge" />
      <div className="master-header__top">
        <span className="master-header__name">Master</span>
        <button
          ref={menuButtonRef}
          type="button"
          className="master-header__menu-button"
          data-master-menu-button=""
          aria-label="Master options"
          aria-haspopup="menu"
          aria-expanded={menu !== null}
          onClick={() => {
            const r = menuButtonRef.current?.getBoundingClientRect();
            openMenu(r ? r.left : 0, r ? r.bottom : 0);
          }}
        >
          <Icon name="menu" size={16} />
        </button>
      </div>
      {!compact && (
        <div className="master-header__controls">
          <Slider
            value={Math.round(volume * 100)}
            min={0}
            max={100}
            onChange={(v) => onVolumeChange(v / 100)}
            ariaLabel="Master volume"
            className="master-header__volume"
          />
          <ToggleButton active={muted} onClick={onMuteToggle} ariaLabel="Mute master" size={20}>
            M
          </ToggleButton>
          <span data-master-effects="" className="master-header__effects">
            <Button variant="secondary" size="small" onClick={onOpenEffects} ariaLabel="Master effects">fx</Button>
          </span>
        </div>
      )}
      <div className="master-header__meter">
        <TrackMeter volume={level} />
      </div>
      </div>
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
