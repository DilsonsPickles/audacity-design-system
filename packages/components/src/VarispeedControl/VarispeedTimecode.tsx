/**
 * VarispeedTimecode — play-at-speed as a member of the timecode family
 * (2026-11-11, "a timecode version of the play at speed slider… modelled
 * on the bpm timecode. It says 'Speed' in same font as bpm and then uses
 * 000 % format so that when it's changed, the width of the timecode
 * doesn't change"). THE DEFAULT FORM on the toolbar; the slider form
 * (VarispeedControl) is behind a Debug panel toggle.
 *
 * BpmStepper's parts and look, one to one: the dark face, the "Speed"
 * name and the "%" unit in the timecode's unit type (TimeCodeUnit — the
 * font "bpm" is set in), the number in the bold Lato digits ZERO-PADDED TO
 * THREE ("001"–"300", tabular figures) so it never changes width, and the
 * up/down arrow column on the right edge. THE DIGITS ARE THE TIMECODE'S
 * CELLS (the same day, "separate unit containers like the main timecode"):
 * a click on a digit edits that digit, and a DOUBLE-CLICK on the face
 * (not on "Speed") types a new percent (Enter commits, Escape cancels); the arrows step a TENTH (the
 * − / = keys' step, on the tenths grid), with BpmStepper's hold-to-repeat;
 * with the stepper focused ↑ ↓ step a tenth, Shift a hundredth, and Enter
 * types. Right-click: "Enter value…" (the typed field) / "Reset to 100%".
 * "Speed" IS ONLY A NAME (2026-12-07): from 2026-11-11 a click on it was
 * the 0 key's 100% toggle; the 0 key and Reset to 100% still do that.
 * A CARET ON THE LEFT OPENS THE CONTROL'S MENU (2026-12-07: "Preserve
 * pitch" lived only behind a right-click — "I actually forgot we had a
 * right click menu on that control and therein lies the problem"): the
 * main timecode's caret, on the other side, opening the same menu the
 * right-click does, under the caret. NO LAMP (the same day, "I don't want
 * Speed to change colour when it's live"): "Speed" keeps the unit colour
 * whatever the speed; `data-varispeed-active` stays as a marker only.
 */
import React, { useEffect, useRef, useState } from 'react';
import { useTheme } from '../ThemeProvider';
import { TimeCodeUnit } from '../TimeCode/TimeCodeUnit';
import { TimeCodeNumber, padDigits } from '../TimeCode/TimeCodeNumber';
import { TimeCodeNumberField } from '../TimeCode/TimeCodeNumberField';
import { useValueContextMenu } from '../hooks/useValueContextMenu';
import { Icon } from '../Icon';
import {
  speedToSlider, sliderToSpeed, stepVarispeed, stepVarispeedFine, formatVarispeedPercent,
  VARISPEED_MIN, VARISPEED_MAX,
} from './VarispeedControl';
import '../BpmStepper/BpmStepper.css';
import './VarispeedControl.css';

/** "001"–"300": the percent zero-padded to three, so the face never changes width */
export const formatVarispeedDigits3 = (speed: number) => String(speedToSlider(speed)).padStart(3, '0');

const HOLD_INITIAL_DELAY = 320;
const HOLD_REPEAT_INTERVAL = 65;

export interface VarispeedTimecodeProps {
  /** The speed the engine runs at */
  speed: number;
  /** Whether play-at-speed is on — the speed is not 1× (a marker only) */
  enabled: boolean;
  /** A speed set — typed, stepped, reset; 1× is off */
  onChange: (speed: number) => void;
  /** Preserve pitch, the preference — the menu's first two items, "Keep
   *  pitch" / "Pitch follows speed (tape)" (2026-12-07); omitted, there are none */
  preservePitch?: boolean;
  onPreservePitchChange?: (preserve: boolean) => void;
}

export function VarispeedTimecode({ speed, enabled, onChange, preservePitch, onPreservePitchChange }: VarispeedTimecodeProps) {
  const { theme } = useTheme();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');
  const holdTimerRef = useRef<number | null>(null);
  const holdIntervalRef = useRef<number | null>(null);
  // The hold repeats from the speed it has reached, not the one it began at
  const speedRef = useRef(speed);
  useEffect(() => { speedRef.current = speed; }, [speed]);

  // BpmStepper's dark variant, token for token
  const style = {
    '--timecode-bg': theme.background.control.timecode.idle,
    '--timecode-text': '#f4f5f9',
    '--timecode-hover': '#4a5068',
    '--timecode-border': 'transparent',
    '--timecode-unit-bg': theme.background.control.timecode.idle,
    '--timecode-unit-text': '#c5c6cd',
    '--timecode-unit-hover-bg': '#4a5068',
    '--timecode-unit-hover-text': '#f4f5f9',
    '--focus-color': theme.border.focus,
  } as React.CSSProperties;

  const percent = formatVarispeedPercent(speed);
  const atMin = speed <= VARISPEED_MIN + 0.0005;
  const atMax = speed >= VARISPEED_MAX - 0.0005;

  const beginEdit = () => {
    setDraft(padDigits(speedToSlider(speed), 3));
    setEditing(true);
  };
  const commitDraft = () => {
    const parsed = Number.parseInt(draft, 10);
    if (Number.isFinite(parsed)) onChange(sliderToSpeed(parsed));
    setEditing(false);
  };

  const valueMenu = useValueContextMenu({
    onEnterValue: beginEdit, onReset: () => onChange(1), resetLabel: '100%',
    // THE MENU LEADS WITH THE PITCH CHOICE (2026-12-07, "reorder the menu
    // around the pitch choice"): two named modes, Logic's way, the one in
    // force checked; picking it again changes nothing
    choices: onPreservePitchChange
      ? [
        { label: 'Keep pitch', checked: !!preservePitch, onSelect: () => { if (!preservePitch) onPreservePitchChange(true); } },
        { label: 'Pitch follows speed (tape)', checked: !preservePitch, onSelect: () => { if (preservePitch) onPreservePitchChange(false); } },
      ]
      : undefined,
  });

  const stepBy = (direction: 1 | -1) => {
    const next = stepVarispeed(speedRef.current, direction);
    speedRef.current = next;
    onChange(next);
  };
  const stopHold = () => {
    if (holdTimerRef.current !== null) { window.clearTimeout(holdTimerRef.current); holdTimerRef.current = null; }
    if (holdIntervalRef.current !== null) { window.clearInterval(holdIntervalRef.current); holdIntervalRef.current = null; }
  };
  const startHold = (direction: 1 | -1) => {
    stepBy(direction);
    holdTimerRef.current = window.setTimeout(() => {
      holdIntervalRef.current = window.setInterval(() => stepBy(direction), HOLD_REPEAT_INTERVAL);
    }, HOLD_INITIAL_DELAY);
  };
  useEffect(() => stopHold, []);

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (editing) return;
    if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      e.preventDefault();
      const step = e.shiftKey ? stepVarispeedFine : stepVarispeed;
      onChange(step(speed, e.key === 'ArrowUp' ? 1 : -1));
    } else if (e.key === 'Enter') {
      // ENTER ONLY — Space is the app's Play, wherever the focus is (2026-11-11:
      // a click on "Speed" left the focus here and Space opened the typing)
      e.preventDefault();
      beginEdit();
    }
  };

  const arrow = (direction: 1 | -1) => (
    <button
      type="button"
      className={`bpm-stepper__arrow bpm-stepper__arrow--${direction > 0 ? 'up' : 'down'}`}
      aria-label={direction > 0 ? 'Faster' : 'Slower'}
      tabIndex={-1}
      disabled={direction > 0 ? atMax : atMin}
      onPointerDown={(e) => { e.preventDefault(); startHold(direction); }}
      onPointerUp={stopHold}
      onPointerLeave={stopHold}
      onPointerCancel={stopHold}
    >
      <svg width="8" height="6" viewBox="0 0 8 6" aria-hidden="true">
        <path d={direction > 0 ? 'M4 0L8 6H0L4 0Z' : 'M4 6L0 0H8L4 6Z'} fill="currentColor" />
      </svg>
    </button>
  );

  return (
    <div
      className="bpm-stepper varispeed-timecode"
      style={style}
      data-varispeed
      data-varispeed-timecode
      data-varispeed-active={enabled ? 'true' : undefined}
      role="spinbutton"
      aria-label={`Playback speed ${percent}`}
      aria-valuemin={1}
      aria-valuemax={300}
      aria-valuenow={speedToSlider(speed)}
      aria-valuetext={percent}
      tabIndex={0}
      onKeyDown={handleKeyDown}
      onContextMenu={valueMenu.onContextMenu}
    >
      {valueMenu.menu}
      <button
        type="button"
        className="varispeed-timecode__menu-button"
        data-varispeed-menu-button
        aria-label="Playback speed options"
        aria-haspopup="menu"
        aria-expanded={valueMenu.open}
        tabIndex={-1}
        onClick={(e) => {
          const rect = e.currentTarget.getBoundingClientRect();
          valueMenu.openAt(rect.left, rect.bottom);
        }}
        onDoubleClick={(e) => e.stopPropagation()}
      >
        <Icon name="caret-down" size={16} color="#f4f5f9" />
      </button>
      <div className="bpm-stepper__display" data-varispeed-display onDoubleClick={(e) => { e.preventDefault(); beginEdit(); }}>
        {/* "Speed" is only the control's NAME (2026-12-07, "remove Speed
            click functionality"; from 2026-11-11 a click on it was the 0
            key's 100% toggle, which the 0 key and Reset to 100% still do) */}
        <span className="varispeed-timecode__label" data-varispeed-label>
          <TimeCodeUnit unit="speed" className="varispeed-timecode__name" />
        </span>
        {editing ? (
          <TimeCodeNumberField
            className="bpm-stepper__input"
            ariaLabel="Type a speed in percent"
            draft={draft}
            digits={3}
            onDraftChange={setDraft}
            onCommit={commitDraft}
            onCancel={() => setEditing(false)}
          />
        ) : (
          <span className="bpm-stepper__cells varispeed-timecode__digits" aria-hidden="true">
            <TimeCodeNumber value={speedToSlider(speed)} digits={3} min={1} max={300} onChange={(n) => onChange(sliderToSpeed(n))} />
          </span>
        )}
        <TimeCodeUnit unit="percent" />
      </div>
      <div className="bpm-stepper__arrows">
        {arrow(1)}
        {arrow(-1)}
      </div>
    </div>
  );
}

export default VarispeedTimecode;
