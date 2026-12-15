import React, { useState } from 'react';
import { ContextMenu, ContextMenuItem, GhostButton, useTheme } from '@audacity-ui/components';
import { AUTOMATION_PARAMS, paramLabel, type AutomationParam } from '../../utils/automationLanes';

export interface AutomationLaneHeaderProps {
  /** Absent = an empty lane: the picker asks for its parameter */
  param?: AutomationParam;
  height: number;
  onHide: () => void;
  onRemove: () => void;
  /** The lane shows another parameter's curve */
  onParamChange: (param: AutomationParam) => void;
}

/**
 * AN AUTOMATION LANE'S HEADER (2026-12-15): a slim card in the track's row,
 * under the track's own header — the parameter's name, a picker of the
 * parameter the lane shows ("Volume ▾": a lane is a view of one curve, so
 * it can be pointed at any), and a menu (Hide lane, Remove lane). It belongs to the track and is never a track: no
 * track index, so the track commands and arrow-stepping pass it by.
 */
export const AutomationLaneHeader: React.FC<AutomationLaneHeaderProps> = ({ param, height, onHide, onRemove, onParamChange }) => {
  const { theme } = useTheme();
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const [picker, setPicker] = useState<{ x: number; y: number } | null>(null);
  const close = () => setMenu(null);
  const closePicker = () => setPicker(null);
  const label = param ? paramLabel(param) : 'Choose parameter';
  return (
    <div
      data-automation-lane-header={param ?? 'empty'}
      role="group"
      aria-label={param ? `${label} automation` : 'Empty automation lane'}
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
      <button
        type="button"
        data-automation-lane-param=""
        aria-haspopup="menu"
        aria-expanded={picker !== null}
        aria-label={param ? `${label}, the parameter this lane shows` : 'Choose the parameter this lane automates'}
        onClick={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          setPicker({ x: r.left, y: r.bottom });
        }}
        style={{
          display: 'inline-flex', alignItems: 'center', gap: 4,
          height: 20, margin: '-2px 0 0 -4px', padding: '0 4px',
          border: 'none', borderRadius: 3, cursor: 'pointer',
          background: picker ? theme.background.surface.hover : 'transparent',
          color: 'inherit', font: 'inherit',
        }}
      >
        {label}
        <span aria-hidden="true" style={{ fontSize: 9, opacity: 0.8 }}>▼</span>
      </button>
      {picker && (
        <ContextMenu isOpen x={picker.x} y={picker.y} onClose={closePicker}>
          {AUTOMATION_PARAMS.map((p) => (
            <ContextMenuItem
              key={p.param}
              label={p.label}
              checked={p.param === param}
              disabled={!p.available}
              onClick={() => { closePicker(); if (p.param !== param) onParamChange(p.param); }}
              onClose={closePicker}
            />
          ))}
        </ContextMenu>
      )}
      <GhostButton
        ariaLabel={param ? `${label} lane menu` : 'Empty lane menu'}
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
