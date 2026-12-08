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
 * chevron column on the right edge (until 2026-12-08 an up/down arrow pair
 * stepping a tenth with hold-to-repeat). THE DIGITS ARE THE TIMECODE'S
 * CELLS (the same day, "separate unit containers like the main timecode"):
 * a click on a digit edits that digit, and a DOUBLE-CLICK on the face
 * (not on "Speed") types a new percent (Enter commits, Escape cancels);
 * with the stepper focused ↑ ↓ step a tenth (the − / = keys' step, on the
 * tenths grid), Shift a hundredth, and Enter types. The right-click opens
 * the chevron's menu. "Speed" IS ONLY A NAME (2026-12-07): from 2026-11-11
 * a click on it was the 0 key's 100% toggle; the 0 key still does that.
 * A CHEVRON ON THE RIGHT OPENS THE CONTROL'S MENU (2026-12-08, "both bpm
 * and speed lose their stepper icons and have the chevron on the right" —
 * BpmStepper's chevron column, where the up/down arrows were; before it
 * "Speed ▾" was the button for a day, and from 2026-12-07 a caret on the
 * face's LEFT, because "Preserve pitch" lived only behind a right-click).
 * The menu leads with SPEEDS — 25, 50, 75, 100, 200% (`VARISPEED_MENU_PRESETS`),
 * the one in use checked — then a divider, "Preserve pitch" and "Enter
 * value…" (one divider since the same day, "remove the divider");
 * 100% is a speed there, so there is no "Reset to 100%". "Speed" is a name,
 * in the number's section (no seam between them). NO LAMP (2026-12-07, "I don't want
 * Speed to change colour when it's live"): "Speed" keeps the unit colour
 * whatever the speed; `data-varispeed-active` stays as a marker only.
 */
import React, { useState } from 'react';
import { useTheme } from '../ThemeProvider';
import { TimeCodeUnit } from '../TimeCode/TimeCodeUnit';
import { TimeCodeNumber, padDigits } from '../TimeCode/TimeCodeNumber';
import { TimeCodeNumberField } from '../TimeCode/TimeCodeNumberField';
import { useValueContextMenu } from '../hooks/useValueContextMenu';
import { Icon } from '../Icon';
import {
  speedToSlider, sliderToSpeed, stepVarispeed, stepVarispeedFine, formatVarispeedPercent,
} from './VarispeedControl';
import '../BpmStepper/BpmStepper.css';
import './VarispeedControl.css';

/** "001"–"300": the percent zero-padded to three, so the face never changes width */
export const formatVarispeedDigits3 = (speed: number) => String(speedToSlider(speed)).padStart(3, '0');

/** The menu's speeds, in percent (2026-12-08, "some default values like
 *  25, 50, 75, 100, 200") */
export const VARISPEED_MENU_PRESETS = [25, 50, 75, 100, 200] as const;

export interface VarispeedTimecodeProps {
  /** The speed the engine runs at */
  speed: number;
  /** Whether play-at-speed is on — the speed is not 1× (a marker only) */
  enabled: boolean;
  /** A speed set — typed, stepped, reset; 1× is off */
  onChange: (speed: number) => void;
  /** Preserve pitch, the preference — the menu's first item, a checkable
   *  "Preserve pitch" (2026-12-07); omitted, there is none */
  preservePitch?: boolean;
  onPreservePitchChange?: (preserve: boolean) => void;
}

export function VarispeedTimecode({ speed, enabled, onChange, preservePitch, onPreservePitchChange }: VarispeedTimecodeProps) {
  const { theme } = useTheme();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');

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
    onEnterValue: beginEdit,
    // ONE DIVIDER, between the speeds and the pitch toggle ("remove the
    // divider", 2026-12-08): "Enter value…" runs on after "Preserve pitch"
    dividerAfterChoices: false,
    // THE SPEEDS FIRST, then the pitch setting (2026-12-08): 100% is one of
    // the speeds, so there is no "Reset to 100%"; the 0 key still toggles it.
    // "Preserve pitch" is one checkable item, the Preferences checkbox's name
    // ("why can't it just be a toggle?", 2026-12-07)
    choices: [
      ...VARISPEED_MENU_PRESETS.map((pct) => ({
        label: `${pct}%`,
        checked: speedToSlider(speed) === pct,
        onSelect: () => onChange(sliderToSpeed(pct)),
      })),
      ...(onPreservePitchChange
        ? ['divider' as const, { label: 'Preserve pitch', checked: !!preservePitch, onSelect: () => onPreservePitchChange(!preservePitch) }]
        : []),
    ],
  });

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
      <div className="bpm-stepper__display" data-varispeed-display onDoubleClick={(e) => { e.preventDefault(); beginEdit(); }}>
        {/* "Speed" is the control's NAME, in the number's section — no seam
            between them, only before the chevron (2026-12-08, "divider still
            there"; for an hour it was a section of its own). Never the 100%
            toggle (2026-12-07; the 0 key does that) */}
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
      <button
        type="button"
        className="bpm-stepper__menu-button"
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
        <Icon name="caret-down" size={16} />
      </button>
    </div>
  );
}

export default VarispeedTimecode;
