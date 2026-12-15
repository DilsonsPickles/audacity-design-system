import React, { useState } from 'react';
import { ContextMenu, ContextMenuItem, GhostButton, useTheme } from '@audacity-ui/components';
import { paramLabel, type AutomationParam } from '../../utils/automationLanes';

export interface AutomationLaneHeaderProps {
  param: AutomationParam;
  height: number;
  onHide: () => void;
  onRemove: () => void;
}

/**
 * AN AUTOMATION LANE'S HEADER (2026-12-15): a slim card in the track's row,
 * under the track's own header — the parameter's name and a menu (Hide
 * lane, Remove lane). It belongs to the track and is never a track: no
 * track index, so the track commands and arrow-stepping pass it by.
 */
export const AutomationLaneHeader: React.FC<AutomationLaneHeaderProps> = ({ param, height, onHide, onRemove }) => {
  const { theme } = useTheme();
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const close = () => setMenu(null);
  const label = paramLabel(param);
  return (
    <div
      data-automation-lane-header={param}
      role="group"
      aria-label={`${label} automation`}
      onContextMenu={(e) => { e.preventDefault(); e.stopPropagation(); setMenu({ x: e.clientX, y: e.clientY }); }}
      onMouseDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
      style={{
        boxSizing: 'border-box',
        height: Math.max(0, height - 2),
        marginTop: 2,
        display: 'flex',
        alignItems: 'flex-start',
        justifyContent: 'space-between',
        padding: '8px 8px 0 16px',
        borderRadius: '4px 0 0 4px',
        background: theme.background.trackHeader.idle,
        color: theme.foreground.text.secondary,
        fontSize: 12,
        lineHeight: '16px',
      }}
    >
      <span>{label}</span>
      <GhostButton
        ariaLabel={`${label} lane menu`}
        active={menu !== null}
        onClick={(e: React.MouseEvent<HTMLButtonElement>) => {
          const r = e.currentTarget.getBoundingClientRect();
          setMenu({ x: r.left, y: r.bottom });
        }}
      />
      {menu && (
        <ContextMenu isOpen x={menu.x} y={menu.y} onClose={close}>
          <ContextMenuItem label="Hide lane" onClick={() => { close(); onHide(); }} onClose={close} />
          <ContextMenuItem label="Remove lane" onClick={() => { close(); onRemove(); }} onClose={close} />
        </ContextMenu>
      )}
    </div>
  );
};
