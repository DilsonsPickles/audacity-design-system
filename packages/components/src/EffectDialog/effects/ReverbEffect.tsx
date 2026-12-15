import React, { useState } from 'react';
import { ContextMenu } from '../../ContextMenu/ContextMenu';
import { ContextMenuItem } from '../../ContextMenuItem/ContextMenuItem';
import { useTheme } from '../../ThemeProvider';
import { Knob } from '../../Knob';
import './ReverbEffect.css';

export interface ReverbEffectProps {
  /**
   * Initial decay time in seconds
   */
  initialDecay?: number;

  /**
   * Initial pre-delay time in seconds
   */
  initialPreDelay?: number;

  /**
   * Initial wet/dry mix (0-1, where 1 is 100% wet)
   */
  initialWet?: number;

  /**
   * Called when parameters change
   */
  onChange?: (params: { decay: number; preDelay: number; wet: number }) => void;
  /**
   * CONTROLS FOLLOW THEIR AUTOMATION (2026-12-15, "I was expecting the pan
   * knob … to move"): the value of each AUTOMATED parameter where the
   * playhead is, in the knob's own units (decay s, pre-delay s, wet 0–1).
   * A knob listed here shows that value, moves as the host updates it, and
   * does not turn — the curve has the parameter. Absent = its own value.
   */
  automated?: { decay?: number; preDelay?: number; wet?: number };
  /**
   * RIGHT-CLICK A KNOB TO AUTOMATE IT (2026-12-15, "we need to be able to
   * open an effect, right click a parameter and automate that"): with this
   * a right-click on a knob opens a menu of one item, "Automate Wet/Dry" —
   * the host gives the parameter an automation lane under its track. For a
   * parameter that has one already (`hasLane`, or a value in `automated`)
   * the item reads "Show Wet/Dry automation" and the host shows that lane
   * rather than make a second. Absent = no menu (a master effect).
   */
  onAutomate?: (param: ReverbParam) => void;
  /** The parameters that already have an automation lane */
  hasLane?: Partial<Record<ReverbParam, boolean>>;
}

export type ReverbParam = 'decay' | 'preDelay' | 'wet';
const PARAM_NAMES: Record<ReverbParam, string> = { decay: 'Decay', preDelay: 'Pre-Delay', wet: 'Wet/Dry' };

/**
 * ReverbEffect - Controls for the Reverb audio effect
 * A convolution-based reverb that creates spatial/room effects
 */
export const ReverbEffect: React.FC<ReverbEffectProps> = ({
  initialDecay = 1.5,
  initialPreDelay = 0.01,
  initialWet = 1,
  onChange,
  automated,
  onAutomate,
  hasLane,
}) => {
  const [menu, setMenu] = useState<{ param: ReverbParam; x: number; y: number } | null>(null);
  const closeMenu = () => setMenu(null);
  const menuFor = (param: ReverbParam) => (onAutomate
    ? (e: React.MouseEvent) => { e.preventDefault(); e.stopPropagation(); setMenu({ param, x: e.clientX, y: e.clientY }); }
    : undefined);
  const { theme } = useTheme();
  const [decay, setDecay] = useState(initialDecay);
  const [preDelay, setPreDelay] = useState(initialPreDelay);
  const [wet, setWet] = useState(initialWet);
  // What each knob SHOWS: its automated value, else its own
  const shown = {
    decay: automated?.decay ?? decay,
    preDelay: automated?.preDelay ?? preDelay,
    wet: automated?.wet ?? wet,
  };
  const isAutomated = (id: 'decay' | 'preDelay' | 'wet') => automated?.[id] !== undefined;

  const style = {
    '--reverb-label-color': theme.foreground.text.primary,
    '--reverb-input-bg': theme.background.control.input.idle,
    '--reverb-input-border': theme.border.input.idle,
  } as React.CSSProperties;

  const handleDecayChange = (value: number) => {
    setDecay(value);
    onChange?.({ decay: value, preDelay, wet });
  };

  const handlePreDelayChange = (value: number) => {
    setPreDelay(value);
    onChange?.({ decay, preDelay: value, wet });
  };

  const handleWetChange = (value: number) => {
    setWet(value);
    onChange?.({ decay, preDelay, wet: value });
  };

  return (
    <div className="reverb-effect" style={style}>
      {/* Knobs Row */}
      <div className="reverb-effect__knobs">
        <div className="reverb-effect__knob-container" data-reverb-knob="decay" data-automated={isAutomated('decay') || undefined} onContextMenu={menuFor('decay')}>
          <Knob
            value={shown.decay}
            min={0.1}
            max={10}
            step={0.1}
            mode="unipolar"
            label="Decay"
            onChange={isAutomated('decay') ? undefined : handleDecayChange}
          />
          <span className="reverb-effect__knob-label">Decay</span>
          <span className="reverb-effect__knob-value">{shown.decay.toFixed(1)}s</span>
        </div>

        <div className="reverb-effect__knob-container" data-reverb-knob="preDelay" data-automated={isAutomated('preDelay') || undefined} onContextMenu={menuFor('preDelay')}>
          <Knob
            value={shown.preDelay}
            min={0}
            max={0.5}
            step={0.01}
            mode="unipolar"
            label="Pre-Delay"
            onChange={isAutomated('preDelay') ? undefined : handlePreDelayChange}
          />
          <span className="reverb-effect__knob-label">Pre-Delay</span>
          <span className="reverb-effect__knob-value">{(shown.preDelay * 1000).toFixed(0)}ms</span>
        </div>

        <div className="reverb-effect__knob-container" data-reverb-knob="wet" data-automated={isAutomated('wet') || undefined} onContextMenu={menuFor('wet')}>
          <Knob
            value={shown.wet}
            min={0}
            max={1}
            step={0.01}
            mode="unipolar"
            label="Wet/Dry"
            onChange={isAutomated('wet') ? undefined : handleWetChange}
          />
          <span className="reverb-effect__knob-label">Wet/Dry</span>
          <span className="reverb-effect__knob-value">{(shown.wet * 100).toFixed(0)}%</span>
        </div>
      </div>
      {menu && onAutomate && (
        <ContextMenu isOpen x={menu.x} y={menu.y} onClose={closeMenu}>
          <ContextMenuItem
            label={hasLane?.[menu.param] || isAutomated(menu.param)
              ? `Show ${PARAM_NAMES[menu.param]} automation`
              : `Automate ${PARAM_NAMES[menu.param]}`}
            onClick={() => { const { param } = menu; closeMenu(); onAutomate(param); }}
            onClose={closeMenu}
          />
        </ContextMenu>
      )}
    </div>
  );
};

export default ReverbEffect;
