import React, { useState } from 'react';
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
}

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
}) => {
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
        <div className="reverb-effect__knob-container" data-reverb-knob="decay" data-automated={isAutomated('decay') || undefined}>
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

        <div className="reverb-effect__knob-container" data-reverb-knob="preDelay" data-automated={isAutomated('preDelay') || undefined}>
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

        <div className="reverb-effect__knob-container" data-reverb-knob="wet" data-automated={isAutomated('wet') || undefined}>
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
    </div>
  );
};

export default ReverbEffect;
