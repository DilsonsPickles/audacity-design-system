/**
 * useValueContextMenu — the right-click menu every draggable VALUE control
 * carries (2026-10-15): "Enter value…" (the host opens ManualValueDialog,
 * or its own typed entry) and, when the control has a default, "Reset to
 * …". The hook owns the menu's open state and position; the host spreads
 * `onContextMenu` on the control's wrapper and renders `menu`.
 */
import React from 'react';
import { ContextMenu } from '../ContextMenu/ContextMenu';
import { ContextMenuItem } from '../ContextMenuItem/ContextMenuItem';

export interface ValueContextMenuOptions {
  /** "Enter value…" */
  onEnterValue: () => void;
  /** "Reset to <resetLabel>" — omitted, there is no reset item */
  onReset?: () => void;
  /** What the reset goes to, for the item's label: "default", "1×", "centre" */
  resetLabel?: string;
  /** The menu does not open (a disabled control) */
  disabled?: boolean;
  /** A control's own choices, checkable, as the menu's FIRST items with a
   *  divider after them (play-at-speed's "Preserve pitch", 2026-12-07;
   *  until then at the menu's foot). A `'divider'` entry splits them into
   *  groups (the speed presets above the pitch toggle, 2026-12-08) */
  choices?: ReadonlyArray<ValueMenuChoice | 'divider'>;
  /** A divider between the choices and "Enter value…" (default true); the
   *  speed menu runs them on (2026-12-08, "remove the divider") */
  dividerAfterChoices?: boolean;
}

export interface ValueMenuChoice { label: string; checked: boolean; onSelect: () => void }

export function useValueContextMenu({ onEnterValue, onReset, resetLabel = 'default', disabled = false, choices, dividerAfterChoices = true }: ValueContextMenuOptions) {
  const [open, setOpen] = React.useState(false);
  const [pos, setPos] = React.useState({ x: 0, y: 0 });
  const close = React.useCallback(() => setOpen(false), []);
  const onContextMenu = React.useCallback((e: React.MouseEvent) => {
    if (disabled) return;
    e.preventDefault();
    e.stopPropagation();
    setPos({ x: e.clientX, y: e.clientY });
    setOpen(true);
  }, [disabled]);
  /** Opens the menu at a point — for a control's own menu BUTTON (the
   *  speed and BPM timecodes' chevrons), under it rather than at a pointer */
  const openAt = React.useCallback((x: number, y: number) => {
    if (disabled) return;
    setPos({ x, y });
    setOpen(true);
  }, [disabled]);
  const menu = (
    <ContextMenu isOpen={open} onClose={close} x={pos.x} y={pos.y} className="value-context-menu">
      {choices?.map((c, i) => (c === 'divider'
        ? <div key={`divider-${i}`} className="context-menu-separator" />
        : <ContextMenuItem key={c.label} label={c.label} checked={c.checked} onClick={c.onSelect} onClose={close} />
      ))}
      {dividerAfterChoices && choices && choices.length > 0 && <div className="context-menu-separator" />}
      <ContextMenuItem label="Enter value…" onClick={onEnterValue} onClose={close} />
      {onReset && <ContextMenuItem label={`Reset to ${resetLabel}`} onClick={onReset} onClose={close} />}
    </ContextMenu>
  );
  return { onContextMenu, openAt, menu, open, close };
}
