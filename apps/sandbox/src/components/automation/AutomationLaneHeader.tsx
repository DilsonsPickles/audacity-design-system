import React, { useState } from 'react';
import { ContextMenu, ContextMenuItem, Dropdown, GhostButton, useTheme } from '@audacity-ui/components';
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

/** The track header's own content column, so a lane's controls sit under
 *  the track's: 12px in from the card's left and top, and 37px from its
 *  right — clear of the meter strip, the ⋯ under the track's ⋯ */
const INSET_LEFT = 12;
const INSET_TOP = 12;
const INSET_RIGHT = 37;

/**
 * AN AUTOMATION LANE'S HEADER (2026-12-15): a slim card in the track's row,
 * under the track's own header — the PARAMETER the lane shows, in the
 * design system's Dropdown ("Parameter needs to go into a dropdown
 * component"; "Choose parameter" on an empty lane — a lane is a view of one
 * curve, so it can be pointed at any), and a ⋯ menu (Hide lane, Remove
 * lane; a right-click on the card opens it too). It belongs to the track
 * and is never a track: no track index, so the track commands and
 * arrow-stepping pass it by.
 */
export const AutomationLaneHeader: React.FC<AutomationLaneHeaderProps> = ({ param, height, onHide, onRemove, onParamChange }) => {
  const { theme } = useTheme();
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const close = () => setMenu(null);
  const label = param ? paramLabel(param) : undefined;
  return (
    <div
      data-automation-lane-header={param ?? 'empty'}
      role="group"
      aria-label={label ? `${label} automation` : 'Empty automation lane'}
      onContextMenu={(e) => { e.preventDefault(); e.stopPropagation(); setMenu({ x: e.clientX, y: e.clientY }); }}
      onMouseDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
      style={{
        boxSizing: 'border-box',
        height: Math.max(0, height - 2),
        marginTop: 2,
        display: 'flex',
        alignItems: 'flex-start',
        padding: `${INSET_TOP}px ${INSET_RIGHT}px 0 ${INSET_LEFT}px`,
        borderRadius: '4px 0 0 4px',
        background: theme.background.trackHeader.idle,
        overflow: 'hidden',
      }}
    >
      {/* One 24px row, as the track header's Effects button is */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 4, width: '100%', height: 24 }}>
        <div data-automation-lane-param="" style={{ flex: '1 1 0', minWidth: 0 }}>
          <Dropdown
            size="small"
            value={param}
            placeholder="Choose parameter"
            options={AUTOMATION_PARAMS.map((p) => ({ value: p.param, label: p.label, disabled: !p.available }))}
            onChange={(value) => { if (value !== param) onParamChange(value as AutomationParam); }}
          />
        </div>
        <GhostButton
          ariaLabel={label ? `${label} lane menu` : 'Empty lane menu'}
          active={menu !== null}
          onClick={(e: React.MouseEvent<HTMLButtonElement>) => {
            const r = e.currentTarget.getBoundingClientRect();
            setMenu({ x: r.left, y: r.bottom });
          }}
        />
      </div>
      {menu && (
        <ContextMenu isOpen x={menu.x} y={menu.y} onClose={close}>
          <ContextMenuItem label="Hide lane" onClick={() => { close(); onHide(); }} onClose={close} />
          <ContextMenuItem label="Remove lane" onClick={() => { close(); onRemove(); }} onClose={close} />
        </ContextMenu>
      )}
    </div>
  );
};
