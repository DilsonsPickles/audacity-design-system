import React, { useState } from 'react';
import { ContextMenu, ContextMenuItem, Dropdown, GhostButton, Icon, useTheme } from '@audacity-ui/components';
import { CLEAR_POINTS_LABEL } from './useClearPointsMenu';
import { AUTOMATION_PARAMS, LANE_COLOURS, optionLabelOf, type AutomationParam, type AutomationParamOption, type LaneColour } from '../../utils/automationLanes';

/** A track with no list of its own: Volume and Pan */
const TRACK_PARAMS: AutomationParamOption[] = AUTOMATION_PARAMS.map((p) => ({ value: p.param, label: p.label }));

export interface AutomationLaneHeaderProps {
  /** Absent = an empty lane: the Dropdown asks for its parameter */
  param?: AutomationParam;
  /** What the lane can show on ITS track: Volume, Pan, then each of the
   *  track's effects as a parent row with its parameters under it
   *  (`automationParamOptions(track)`). Absent = Volume and Pan */
  options?: ReadonlyArray<AutomationParamOption>;
  onRemove: () => void;
  /** CLEAR ENVELOPE POINTS (2026-12-16): empties the lane's line — the
   *  parameter's whole curve, so another lane showing it empties too.
   *  Dimmed while the line has no points; absent = no such item */
  onClearPoints?: () => void;
  hasPoints?: boolean;
  /** MOVE LANE UP / DOWN (2026-12-15, "I should be able to reorder the
   *  automation lanes"): the menu's form of the row's drag, and the
   *  keyboard's. A missing direction is dimmed (the top lane's up, the
   *  bottom lane's down); absent = neither item (the track's only lane) */
  move?: { up?: () => void; down?: () => void };
  /** The lane shows another parameter's curve */
  onParamChange: (param: AutomationParam) => void;
  /** The lane's line colour; absent = the envelope's own */
  color?: LaneColour;
  /** Line color ▸ in the lane's menu; absent = no such item. `undefined`
   *  = back to the default */
  onColorChange?: (color: LaneColour | undefined) => void;
}

/** A menu row's colour swatch: the Track color menu's round one */
const Swatch: React.FC<{ color: string }> = ({ color }) => (
  <span
    data-lane-colour-swatch=""
    style={{ display: 'inline-block', width: 12, height: 12, borderRadius: '50%', backgroundColor: color, border: '1px solid rgba(0,0,0,0.2)', flexShrink: 0 }}
  />
);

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
 * parameter" on an empty lane), and a ⋯ menu (Remove lane; a
 * right-click anywhere in the row opens it too). One 24px row, as the
 * header's Effects button is, centred in the lane's height. It is never a
 * track: no track index, so the track commands and arrow-stepping pass it by.
 */
export const AutomationLaneHeader: React.FC<AutomationLaneHeaderProps> = ({
  param: laneParam, options = TRACK_PARAMS, onRemove, onClearPoints, hasPoints = false, move, onParamChange, color, onColorChange,
}) => {
  const { theme } = useTheme();
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const close = () => setMenu(null);
  // A parameter the track no longer offers (its effect was removed) reads as empty
  const label = optionLabelOf(options, laneParam);
  const param = label ? laneParam : undefined;
  return (
    <div
      data-automation-lane-header={param ?? 'empty'}
      role="group"
      aria-label={label ? `${label} automation` : 'Empty automation lane'}
      onContextMenu={(e) => { e.preventDefault(); e.stopPropagation(); setMenu({ x: e.clientX, y: e.clientY }); }}
      // Presses and clicks are let through to the row (TrackControlSidePanel):
      // a press on bare space or the grip is the row's reorder drag, a click
      // there selects the track. (Until 2026-12-16 the press was stopped
      // here, so the only place a lane dragged from was the cell under the
      // meter strip — "I don't want to drag the lane using the empty meter
      // space… Drag should happen in empty space. OR in grip icon".)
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
        {/* THE GRIP (2026-12-16, "grip icon that I'd like you to place to the
            left of dropdown"): the app's gripper, leading the row. A picture
            of the row's own drag, not a control — the press is the row's. */}
        <span
          data-track-lane-grip=""
          aria-hidden="true"
          className="automation-lane-grip"
          style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', width: 16, height: 24, flex: 'none', cursor: 'grab', color: theme.foreground.icon.primary }}
        >
          <Icon name="gripper" size={16} />
        </span>
        <div data-automation-lane-param="" style={{ flex: '1 1 0', minWidth: 0 }}>
          <Dropdown
            size="small"
            value={param}
            placeholder="Choose parameter"
            // A parameter that is automated wears a pip in the list
            options={options.map((o) => ({ value: o.value, label: o.label, marked: o.marked, children: o.children }))}
            markLabel="automated"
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
          {/* NO "Hide lane" (2026-12-16, "Can we remove the 'hide' option?"):
              a lane is removed, or the track's lanes are folded away together */}
          <ContextMenuItem label="Remove lane" onClick={() => { close(); onRemove(); }} onClose={close} />
          {onClearPoints && (
            <ContextMenuItem label={CLEAR_POINTS_LABEL} disabled={!hasPoints} onClick={() => { close(); onClearPoints(); }} onClose={close} />
          )}
          {move && <ContextMenuItem isDivider label="" />}
          {move && <ContextMenuItem label="Move lane up" disabled={!move.up} onClick={() => { close(); move.up?.(); }} onClose={close} />}
          {move && <ContextMenuItem label="Move lane down" disabled={!move.down} onClick={() => { close(); move.down?.(); }} onClose={close} />}
          {/* THE LINE'S COLOUR (2026-12-15, "We also want to be able to change
              the lane's line color"): the track palette's nine, as the track
              menu's Track color ▸ lists them, and Default — the envelope's own */}
          {onColorChange && <ContextMenuItem isDivider label="" />}
          {onColorChange && (
            <ContextMenuItem label="Line color" onClose={close}>
              <ContextMenuItem
                label="Default"
                checked={!color}
                icon={<Swatch color={theme.audio.envelope.line} />}
                onClick={() => { onColorChange(undefined); close(); }}
                onClose={close}
              />
              {LANE_COLOURS.map((name) => (
                <ContextMenuItem
                  key={name}
                  label={name.charAt(0).toUpperCase() + name.slice(1)}
                  checked={color === name}
                  icon={<Swatch color={theme.audio.clip[name].header} />}
                  onClick={() => { onColorChange(name); close(); }}
                  onClose={close}
                />
              ))}
            </ContextMenuItem>
          )}
        </ContextMenu>
      )}
    </div>
  );
};
