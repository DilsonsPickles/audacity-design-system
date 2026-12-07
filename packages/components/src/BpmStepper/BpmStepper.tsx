/**
 * BpmStepper — compact BPM input styled to match the TimeCode component.
 *
 * Shows the value as bold Lato digits on the dark TimeCode surface, the
 * `TimeCodeUnit` "bpm" suffix, and A CHEVRON ON THE RIGHT EDGE that opens
 * the control's menu (2026-12-08, "both bpm and speed lose their stepper
 * icons and have the chevron on the right" — the main timecode's caret
 * column; until then an up/down arrow pair with hold-to-repeat). THE DIGITS
 * ARE THE TIMECODE'S CELLS (2026-11-11): the value zero-padded to three, a
 * click on a digit edits that digit, and a DOUBLE-CLICK on the face types a
 * new value (Enter commits, Escape cancels), as the main timecode does.
 * Focused, ↑ ↓ step by `step` (default 1).
 */
import React, { useState } from 'react';
import { Icon } from '../Icon';
import { useTheme } from '../ThemeProvider';
import { TimeCodeUnit } from '../TimeCode/TimeCodeUnit';
import { TimeCodeNumber, padDigits } from '../TimeCode/TimeCodeNumber';
import { TimeCodeNumberField } from '../TimeCode/TimeCodeNumberField';
import { useValueContextMenu } from '../hooks/useValueContextMenu';
import './BpmStepper.css';

export interface BpmStepperProps {
  value: number;
  onChange: (value: number) => void;
  min?: number;
  max?: number;
  step?: number;
  disabled?: boolean;
  /** Visual variant; defaults to dark to match the TimeCode toolbar look. */
  variant?: 'light' | 'dark';
  /** Tab index for the editable number cell. */
  tabIndex?: number;
  /** aria-label for the whole stepper. */
  ariaLabel?: string;
}

export function BpmStepper({
  value,
  onChange,
  min = 20,
  max = 300,
  step = 1,
  disabled = false,
  variant = 'dark',
  tabIndex = 0,
  ariaLabel = 'BPM',
}: BpmStepperProps) {
  const { theme } = useTheme();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');

  // Theme vars mirror TimeCode so visuals stay in sync if the design system
  // shifts those token values later.
  const style = {
    '--timecode-bg': variant === 'light' ? '#FFFFFF' : theme.background.control.timecode.idle,
    '--timecode-text': variant === 'light' ? theme.foreground.text.primary : '#f4f5f9',
    '--timecode-hover': variant === 'light' ? 'rgba(0, 0, 0, 0.05)' : '#4a5068',
    '--timecode-border': variant === 'light' ? '#D4D5D9' : 'transparent',
    '--timecode-unit-bg': variant === 'light' ? '#FFFFFF' : theme.background.control.timecode.idle,
    '--timecode-unit-text': variant === 'light' ? theme.foreground.text.primary : '#c5c6cd',
    '--timecode-unit-hover-bg': variant === 'light' ? 'rgba(0, 0, 0, 0.05)' : '#4a5068',
    '--timecode-unit-hover-text': variant === 'light' ? theme.foreground.text.primary : '#f4f5f9',
    '--focus-color': theme.border.focus,
  } as React.CSSProperties;

  const clamp = (n: number) => Math.max(min, Math.min(max, n));

  const commitDraft = () => {
    const parsed = Number.parseInt(draft, 10);
    if (Number.isFinite(parsed)) onChange(clamp(parsed));
    setEditing(false);
  };

  const cancelEdit = () => {
    setEditing(false);
  };

  const beginEdit = () => {
    if (disabled) return;
    setDraft(padDigits(value, 3));
    setEditing(true);
  };


  const stepBy = (direction: 1 | -1) => onChange(clamp(value + direction * step));
  // Right-click: "Enter value…" (the display's own typed field) / "Reset to
  // 120 bpm" (2026-10-15)
  const valueMenu = useValueContextMenu({ onEnterValue: beginEdit, onReset: () => onChange(clamp(120)), resetLabel: '120 bpm', disabled });

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (disabled || editing) return;
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      stepBy(1);
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      stepBy(-1);
    } else if (e.key === 'Enter') {
      // ENTER ONLY — Space is the app's Play, wherever the focus is (2026-11-11:
      // a click on "Speed" left the focus here and Space opened the typing)
      e.preventDefault();
      beginEdit();
    }
  };

  return (
    <div
      className={`bpm-stepper${disabled ? ' bpm-stepper--disabled' : ''}`}
      style={style}
      role="spinbutton"
      aria-label={ariaLabel}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={value}
      aria-disabled={disabled || undefined}
      tabIndex={disabled ? -1 : tabIndex}
      onKeyDown={handleKeyDown}
      onContextMenu={valueMenu.onContextMenu}
    >
      {valueMenu.menu}
      <div className="bpm-stepper__display" onDoubleClick={(e) => { e.preventDefault(); beginEdit(); }}>
        {editing ? (
          <TimeCodeNumberField
            className="bpm-stepper__input"
            ariaLabel="Type a tempo"
            draft={draft}
            digits={3}
            onDraftChange={setDraft}
            onCommit={commitDraft}
            onCancel={() => cancelEdit()}
          />
        ) : (
          <span className="bpm-stepper__cells" aria-hidden="true">
            <TimeCodeNumber value={value} digits={3} min={min} max={max} onChange={(n) => onChange(clamp(n))} disabled={disabled} />
          </span>
        )}
        <TimeCodeUnit unit="bpm" />
      </div>
      <button
        type="button"
        className="bpm-stepper__menu-button"
        data-bpm-menu-button
        aria-label="Tempo options"
        aria-haspopup="menu"
        aria-expanded={valueMenu.open}
        tabIndex={-1}
        disabled={disabled}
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

export default BpmStepper;
