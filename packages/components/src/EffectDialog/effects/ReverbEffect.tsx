import React, { useState } from 'react';
import { ContextMenu } from '../../ContextMenu/ContextMenu';
import { ContextMenuItem } from '../../ContextMenuItem/ContextMenuItem';
import { ManualValueDialog } from '../../ManualValueDialog/ManualValueDialog';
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
   * a knob's right-click menu LEADS with "Automate Wet/Dry" —
   * the host gives the parameter an automation lane under its track. For a
   * parameter that has one already (`hasLane`, or a value in `automated`)
   * the item reads "Show Wet/Dry automation" and the host shows that lane
   * rather than make a second. Absent = no such item (a master effect).
   */
  onAutomate?: (param: ReverbParam) => void;
  /** The parameters that already have an automation lane */
  hasLane?: Partial<Record<ReverbParam, boolean>>;
}

export type ReverbParam = 'decay' | 'preDelay' | 'wet';
const PARAM_NAMES: Record<ReverbParam, string> = { decay: 'Decay', preDelay: 'Pre-Delay', wet: 'Wet/Dry' };

/**
 * EACH KNOB AS A VALUE CONTROL (2026-12-15, "I need 'Enter value' and
 * 'Reset' on these controls like we have on other interactive controls"):
 * what "Enter value…" types in — the knob's own unit and range, which for
 * the pre-delay (kept in seconds) and Wet/Dry (kept 0–1) is not the stored
 * number — and what "Reset to …" goes back to, the effect's default.
 */
const VALUE_ENTRY: Record<ReverbParam, { unit: string; min: number; max: number; step: number; decimals: number; scale: number; fallback: number; resetLabel: string }> = {
  decay: { unit: 's', min: 0.1, max: 10, step: 0.1, decimals: 1, scale: 1, fallback: 1.5, resetLabel: '1.5 s' },
  preDelay: { unit: 'ms', min: 0, max: 500, step: 1, decimals: 0, scale: 1000, fallback: 0.01, resetLabel: '10 ms' },
  wet: { unit: '%', min: 0, max: 100, step: 1, decimals: 0, scale: 100, fallback: 1, resetLabel: '100%' },
};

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
  const menuFor = (param: ReverbParam) => (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setMenu({ param, x: e.clientX, y: e.clientY });
  };
  // "Enter value…": which knob's value dialog is open
  const [entering, setEntering] = useState<ReverbParam | null>(null);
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
  /** THE PIP (2026-12-16, "a little pip next to the parameters that have
   *  been automated"): after an automated knob's name — the lane picker's
   *  own dot */
  const pipFor = (id: ReverbParam) => (isAutomated(id)
    ? <span className="reverb-effect__knob-pip" data-automated-pip="" role="img" aria-label="Automated" />
    : null);
  /** Set one knob from its menu: Reset, or the typed value */
  const setParam = (id: ReverbParam, value: number) => {
    if (id === 'decay') handleDecayChange(value);
    else if (id === 'preDelay') handlePreDelayChange(value);
    else handleWetChange(value);
  };

  const style = {
    '--reverb-label-color': theme.foreground.text.primary,
    '--reverb-pip-color': theme.accent.primary,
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
          <span className="reverb-effect__knob-label">Decay{pipFor('decay')}</span>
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
          <span className="reverb-effect__knob-label">Pre-Delay{pipFor('preDelay')}</span>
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
          <span className="reverb-effect__knob-label">Wet/Dry{pipFor('wet')}</span>
          <span className="reverb-effect__knob-value">{(shown.wet * 100).toFixed(0)}%</span>
        </div>
      </div>
      {/* A KNOB'S RIGHT-CLICK MENU: Automate (a track's effect), then the
          value controls' own pair — Enter value… and Reset to its default,
          dimmed while the knob is automated (the curve has the parameter) */}
      {menu && (
        <ContextMenu isOpen x={menu.x} y={menu.y} onClose={closeMenu}>
          {onAutomate && (
            <ContextMenuItem
              label={hasLane?.[menu.param] || isAutomated(menu.param)
                ? `Show ${PARAM_NAMES[menu.param]} automation`
                : `Automate ${PARAM_NAMES[menu.param]}`}
              onClick={() => { const { param } = menu; closeMenu(); onAutomate(param); }}
              onClose={closeMenu}
            />
          )}
          {onAutomate && <div className="context-menu-separator" role="separator" />}
          <ContextMenuItem
            label="Enter value…"
            disabled={isAutomated(menu.param)}
            onClick={() => { const { param } = menu; closeMenu(); setEntering(param); }}
            onClose={closeMenu}
          />
          <ContextMenuItem
            label={`Reset to ${VALUE_ENTRY[menu.param].resetLabel}`}
            disabled={isAutomated(menu.param)}
            onClick={() => { const { param } = menu; closeMenu(); setParam(param, VALUE_ENTRY[param].fallback); }}
            onClose={closeMenu}
          />
        </ContextMenu>
      )}
      {entering && (
        <ManualValueDialog
          isOpen
          title={PARAM_NAMES[entering]}
          value={shown[entering] * VALUE_ENTRY[entering].scale}
          unit={VALUE_ENTRY[entering].unit}
          min={VALUE_ENTRY[entering].min}
          max={VALUE_ENTRY[entering].max}
          step={VALUE_ENTRY[entering].step}
          decimals={VALUE_ENTRY[entering].decimals}
          onApply={(v) => setParam(entering, v / VALUE_ENTRY[entering].scale)}
          onClose={() => setEntering(null)}
        />
      )}
    </div>
  );
};

export default ReverbEffect;
