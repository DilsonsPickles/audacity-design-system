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
  /** A control's own setting as CHOICES, the menu's FIRST items, a divider
   *  after them — the one checked is the one in force (play-at-speed's
   *  "Keep pitch" / "Pitch follows speed", 2026-12-07; until then a lone
   *  "Preserve pitch" checkbox at the menu's foot) */
  choices?: ReadonlyArray<{ label: string; checked: boolean; onSelect: () => void }>;
}

export function useValueContextMenu({ onEnterValue, onReset, resetLabel = 'default', disabled = false, choices }: ValueContextMenuOptions) {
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
   *  speed timecode's caret, 2026-12-07), under it rather than at a pointer */
  const openAt = React.useCallback((x: number, y: number) => {
    if (disabled) return;
    setPos({ x, y });
    setOpen(true);
  }, [disabled]);
  const menu = (
    <ContextMenu isOpen={open} onClose={close} x={pos.x} y={pos.y} className="value-context-menu">
      {choices?.map((c) => (
        <ContextMenuItem key={c.label} label={c.label} checked={c.checked} onClick={c.onSelect} onClose={close} />
      ))}
      {choices && choices.length > 0 && <div className="context-menu-separator" />}
      <ContextMenuItem label="Enter value…" onClick={onEnterValue} onClose={close} />
      {onReset && <ContextMenuItem label={`Reset to ${resetLabel}`} onClick={onReset} onClose={close} />}
    </ContextMenu>
  );
  return { onContextMenu, openAt, menu, open, close };
}
