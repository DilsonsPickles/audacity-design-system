import React, { useState } from 'react';
import { ContextMenu, ContextMenuItem, Dropdown, GhostButton } from '@audacity-ui/components';
import { AUTOMATION_PARAMS, type AutomationParam } from '../../utils/automationLanes';

/** A track with no list of its own: Volume and Pan */
const TRACK_PARAMS = AUTOMATION_PARAMS.map((p) => ({ value: p.param, label: p.label }));

export interface AutomationLaneHeaderProps {
  /** Absent = an empty lane: the Dropdown asks for its parameter */
  param?: AutomationParam;
  /** What the lane can show on ITS track: Volume, Pan, then each of the
   *  track's effects' parameters (`automationParamOptions(track)`).
   *  Absent = Volume and Pan */
  options?: ReadonlyArray<{ value: AutomationParam; label: string }>;
  onHide: () => void;
  onRemove: () => void;
  /** The lane shows another parameter's curve */
  onParamChange: (param: AutomationParam) => void;
}

/** The track header's own padding: its cell already stops at the meter
 *  strip, so 12px each side puts the Dropdown on the Effects button's left
 *  edge and the ⋯ under the track's ⋯ */
const INSET = 12;

/**
 * WHAT IS IN A LANE'S ROW OF THE EXTENDED TRACK HEADER (2026-12-15, "the
 * automation lane really ought to be PART of the track header"): the card,
 * its seam, colour edge, tone and focus frame are the track header's
 * (TrackControlSidePanel `trackLanes`); this is only the row's controls —
 * the PARAMETER the lane shows, in the design system's Dropdown ("Choose
 * parameter" on an empty lane), and a ⋯ menu (Hide lane, Remove lane; a
 * right-click anywhere in the row opens it too). One 24px row, as the
 * header's Effects button is, centred in the lane's height. It is never a
 * track: no track index, so the track commands and arrow-stepping pass it by.
 */
export const AutomationLaneHeader: React.FC<AutomationLaneHeaderProps> = ({ param: laneParam, options = TRACK_PARAMS, onHide, onRemove, onParamChange }) => {
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const close = () => setMenu(null);
  // A parameter the track no longer offers (its effect was removed) reads as empty
  const label = options.find((o) => o.value === laneParam)?.label;
  const param = label ? laneParam : undefined;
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
        height: '100%',
        display: 'flex',
        alignItems: 'center',
        paddingLeft: INSET,
        paddingRight: INSET,
        overflow: 'hidden',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 4, width: '100%', height: 24 }}>
        <div data-automation-lane-param="" style={{ flex: '1 1 0', minWidth: 0 }}>
          <Dropdown
            size="small"
            value={param}
            placeholder="Choose parameter"
            options={options.map((o) => ({ value: o.value, label: o.label }))}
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
