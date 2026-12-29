import React, { useState, useRef, useEffect, useLayoutEffect } from 'react';
import { createPortal } from 'react-dom';
import { useTheme } from '../ThemeProvider';
import { FLOATING_WINDOW_PREFIX, isElectronHost, openFloatingWindow } from '../utils/floatingWindow';
import '../assets/fonts/musescore-icon.css';
import './Dropdown.css';

export interface DropdownOption {
  value: string;
  label: string;
  disabled?: boolean;
  /**
   * A PARENT OPTION (2026-12-15, "perhaps each effect will be a parent menu
   * item in the automation parameter picker?"): with children, the row
   * opens a list of its own beside it and is not itself a value — only a
   * child is picked (its `value` is just the row's key). The trigger names
   * a chosen child with its parent: "Reverb: Wet/Dry". One level deep.
   */
  children?: DropdownOption[];
  /**
   * A PIP (2026-12-16, "Can we add a little pip next to the parameters that
   * have been automated?"): a small dot after the option's label — the
   * host's way to say "this one has something on it". A parent row wears
   * one when any of its children does. What the mark MEANS is the
   * Dropdown's `markLabel`, read to screen readers.
   */
  marked?: boolean;
}

export interface DropdownProps {
  /**
   * Available options
   */
  options: DropdownOption[];
  /**
   * Current value
   */
  value?: string;
  /**
   * Placeholder text when no value selected
   */
  placeholder?: string;
  /**
   * Disabled state
   */
  disabled?: boolean;
  /**
   * Change handler
   */
  onChange?: (value: string) => void;
  /**
   * Additional CSS classes
   */
  className?: string;
  /**
   * Width of the dropdown (CSS value)
   */
  width?: string;
  /**
   * Tab index for keyboard navigation
   */
  tabIndex?: number;
  /** 'small': a 24px trigger, for tight bars such as the app's title bar
   *  (2026-11-11); the default is 28px */
  size?: 'default' | 'small';
  /**
   * What a marked option's pip means, in a word ("automated"): added to
   * the accessible name of each marked row. Absent = the pip is a picture
   * only.
   */
  markLabel?: string;
}

// THE LIST TOUCHES ITS TRIGGER (2026-11-18, "they should be touching
// edges"): no gap between the trigger's edge and the list's, below or above
const MENU_GAP = 0;

/** How long an open child list waits before closing when the pointer is on
 *  another row of the main list: long enough to cross it on the way over */
const SUB_CLOSE_MS = 200;

/** A marked option's pip: after its label, a picture (the row's accessible
 *  name carries the word) */
const PIP = <span className="dropdown__option-pip" aria-hidden="true" />;

export const Dropdown: React.FC<DropdownProps> = ({
  options,
  value,
  placeholder = 'Select option',
  disabled = false,
  onChange,
  className = '',
  width,
  tabIndex,
  size = 'default',
  markLabel,
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [hoveredIndex, setHoveredIndex] = useState<number>(-1);
  const [menuPosition, setMenuPosition] = useState<{ top: number; left: number; width: number } | null>(null);
  // THE LIST AS ITS OWN OS WINDOW (2026-11-17, "I want those dropdowns
  // dropping down and overlapping the window"): under Electron a list
  // that would run past its window's bottom edge opens DOWNWARD in a
  // frameless child window at screen coordinates — a native menu's
  // behaviour — instead of flipping above the trigger (the flip stays
  // as the plain browser's fallback, where popups cannot be chromeless).
  const [popupWin, setPopupWin] = useState<Window | null>(null);
  const popupNameRef = useRef(`${FLOATING_WINDOW_PREFIX}-${Math.random().toString(36).slice(2)}`);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  // PARENT OPTIONS: which parent's list is open beside the main one (its
  // index in `options`), where, and the row the keyboard has in it (−1 =
  // the keyboard is in the main list)
  const [openParent, setOpenParent] = useState<number | null>(null);
  const [subIndex, setSubIndex] = useState(-1);
  const [subPosition, setSubPosition] = useState<{ top: number; left: number } | null>(null);
  const subMenuRef = useRef<HTMLDivElement>(null);
  const rowRefs = useRef<Array<HTMLDivElement | null>>([]);
  const closeSubTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hasParents = options.some((o) => o.children && o.children.length > 0);
  const cancelCloseSub = () => {
    if (closeSubTimer.current) clearTimeout(closeSubTimer.current);
    closeSubTimer.current = null;
  };
  const closeSub = () => {
    cancelCloseSub();
    setOpenParent(null);
    setSubIndex(-1);
  };
  const openSub = (index: number, keyboard = false) => {
    cancelCloseSub();
    setOpenParent(index);
    setSubIndex(keyboard ? 0 : -1);
  };

  const selectedOption = options.find((opt) => opt.value === value);
  // A chosen child is named with its parent: "Reverb: Wet/Dry"
  const selectedParent = selectedOption ? undefined : options.find((opt) => opt.children?.some((c) => c.value === value));
  const selectedChild = selectedParent?.children?.find((c) => c.value === value);
  const displayText = selectedOption
    ? selectedOption.label
    : selectedParent && selectedChild ? `${selectedParent.label}: ${selectedChild.label}` : placeholder;

  // Close dropdown when clicking outside
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      const isClickInsideDropdown = dropdownRef.current?.contains(event.target as Node);
      const isClickInsideMenu = menuRef.current?.contains(event.target as Node)
        || subMenuRef.current?.contains(event.target as Node);

      if (!isClickInsideDropdown && !isClickInsideMenu) {
        setIsOpen(false);
      }
    };

    // The trigger's own document: a dropdown in a popout (an OS window
    // the app portals into) listens and draws THERE (2026-11-16)
    const doc = dropdownRef.current?.ownerDocument ?? document;
    if (isOpen) {
      doc.addEventListener('mousedown', handleClickOutside);
    }

    return () => {
      doc.removeEventListener('mousedown', handleClickOutside);
    };
  }, [isOpen]);

  const handleToggle = () => {
    if (!disabled) {
      const newIsOpen = !isOpen;
      setIsOpen(newIsOpen);
      if (newIsOpen) {
        // Set initial hovered index to the first item when opening
        setHoveredIndex(0);
      }
    }
  };

  const handleSelect = (optionValue: string) => {
    onChange?.(optionValue);
    setIsOpen(false);
    setHoveredIndex(-1);
    closeSub();
    // Return focus to trigger button after selection, but only if the dropdown
    // is part of the tab order. When tabIndex={-1} the dropdown is embedded in
    // a composite widget and stealing focus breaks the parent's keyboard handling.
    if (triggerRef.current && tabIndex !== -1) {
      triggerRef.current.focus();
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (disabled) return;

    // IN A PARENT'S LIST: ↑ ↓ move in it, Enter picks, ← or Escape come
    // back out to the main list (the dropdown stays open)
    const sub = isOpen && openParent !== null ? options[openParent]?.children ?? [] : [];
    if (sub.length > 0 && subIndex >= 0) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        setSubIndex((i) => Math.max(0, Math.min(sub.length - 1, i + (e.key === 'ArrowDown' ? 1 : -1))));
      } else if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        handleSelect(sub[subIndex].value);
      } else if (e.key === 'ArrowLeft' || e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        closeSub();
      }
      return;
    }
    if (isOpen && e.key === 'Escape' && openParent !== null) {
      // A list opened by the pointer: Escape closes it first
      e.preventDefault();
      e.stopPropagation();
      closeSub();
      return;
    }
    const hoveredIsParent = isOpen && hoveredIndex >= 0 && (options[hoveredIndex]?.children?.length ?? 0) > 0;
    if (hoveredIsParent && (e.key === 'ArrowRight' || e.key === 'Enter' || e.key === ' ')) {
      e.preventDefault();
      openSub(hoveredIndex, true);
      return;
    }

    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      if (isOpen) {
        // If dropdown is open and an item is hovered, select it
        if (hoveredIndex >= 0 && hoveredIndex < options.length) {
          handleSelect(options[hoveredIndex].value);
        }
      } else {
        // If dropdown is closed, open it
        handleToggle();
      }
    } else if (e.key === 'Escape' && isOpen) {
      // Only handle Escape if dropdown is open
      e.preventDefault();
      e.stopPropagation(); // Prevent Dialog from closing
      setIsOpen(false);
      setHoveredIndex(-1);
      // Return focus to the trigger button
      if (triggerRef.current) {
        triggerRef.current.focus();
      }
    } else if (e.key === 'ArrowDown' && isOpen) {
      // Only handle arrow keys when dropdown is already open
      e.preventDefault();
      setHoveredIndex((prev) => (prev < options.length - 1 ? prev + 1 : prev));
    } else if (e.key === 'ArrowUp' && isOpen) {
      // Only handle arrow keys when dropdown is already open
      e.preventDefault();
      setHoveredIndex((prev) => (prev > 0 ? prev - 1 : prev));
    }
    // When dropdown is closed, arrow keys will be handled by parent (TabGroupField)
  };

  // Calculate menu position when dropdown opens and update on scroll
  useEffect(() => {
    const updatePosition = () => {
      if (triggerRef.current) {
        const rect = triggerRef.current.getBoundingClientRect();
        setMenuPosition({
          top: rect.bottom + MENU_GAP,
          left: rect.left,
          width: rect.width,
        });
      }
    };

    if (isOpen) {
      updatePosition();
      const win = triggerRef.current?.ownerDocument.defaultView ?? window;
      win.addEventListener('scroll', updatePosition, true);
      win.addEventListener('resize', updatePosition);
      return () => {
        win.removeEventListener('scroll', updatePosition, true);
        win.removeEventListener('resize', updatePosition);
      };
    } else {
      setMenuPosition(null);
    }
  }, [isOpen]);

  // THE LIST STAYS REACHABLE WHEN THE WINDOW ENDS BELOW IT (2026-11-17,
  // the popout Plot spectrum window's Size list ran past the window's
  // bottom edge — an OS window's content cannot overflow the window):
  // once the menu has a size and the room below runs out, UNDER ELECTRON
  // it moves into a frameless child window at screen coordinates and
  // keeps dropping DOWN, overlapping the window edge like a native menu
  // ("I want those dropdowns dropping down and overlapping the window");
  // in a plain browser it FLIPS above the trigger, or clamps when
  // neither side fits (its max-height scroll takes over). A layout
  // effect, so the first paint is already in place.
  useLayoutEffect(() => {
    if (!isOpen || popupWin || !menuRef.current || !triggerRef.current || !menuPosition) return;
    const menu = menuRef.current;
    const trigger = triggerRef.current;
    const rect = trigger.getBoundingClientRect();
    const win = menu.ownerDocument.defaultView ?? window;
    const h = menu.offsetHeight;
    const EDGE = 10;
    // A LIST WIDER THAN ITS TRIGGER (2026-12-29, its options are never
    // wrapped) is kept inside the window's right edge
    const w = menu.offsetWidth;
    const maxLeft = Math.max(EDGE, win.innerWidth - EDGE - w);
    if (menuPosition.left > maxLeft + 0.5) {
      setMenuPosition((p) => (p ? { ...p, left: maxLeft } : p));
      return;
    }
    if (rect.bottom + MENU_GAP + h <= win.innerHeight - EDGE) return; // fits below

    // A list with parent options stays in its window: a child list beside
    // it would be cut by a window sized to the main one
    if (isElectronHost() && !hasParents) {
      const popup = openFloatingWindow(trigger, popupNameRef.current, rect.left, rect.bottom + MENU_GAP, Math.max(rect.width, w), h + 2);
      if (popup) {
        setPopupWin(popup);
        return;
      }
    }
    const above = rect.top - MENU_GAP - h;
    const top = above >= EDGE ? above : Math.max(EDGE, win.innerHeight - EDGE - h);
    if (Math.abs(top - menuPosition.top) > 0.5) {
      setMenuPosition((p) => (p ? { ...p, top } : p));
    }
  }, [isOpen, menuPosition, popupWin, hasParents]);

  // A closed dropdown has no child list open
  useEffect(() => {
    if (!isOpen) closeSub();
    return cancelCloseSub;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);

  // THE CHILD LIST SITS BESIDE ITS PARENT'S ROW: to its right, its first
  // row level with the parent's — to the left when the window ends there,
  // and pulled up when it would run past the window's foot
  useLayoutEffect(() => {
    if (!isOpen || openParent === null) {
      setSubPosition(null);
      return;
    }
    const rowEl = rowRefs.current[openParent];
    const menu = menuRef.current;
    if (!rowEl || !menu) return;
    const row = rowEl.getBoundingClientRect();
    const main = menu.getBoundingClientRect();
    const win = menu.ownerDocument.defaultView ?? window;
    const sub = subMenuRef.current;
    const w = sub?.offsetWidth ?? 0;
    const h = sub?.offsetHeight ?? 0;
    const EDGE = 10;
    let left = main.right - 1;
    if (w > 0 && left + w > win.innerWidth - EDGE && main.left - w + 1 >= EDGE) left = main.left - w + 1;
    // 5px = the list's own top padding and border, so the rows line up
    let top = row.top - 5;
    if (h > 0 && top + h > win.innerHeight - EDGE) top = Math.max(EDGE, win.innerHeight - EDGE - h);
    setSubPosition((p) => (p && Math.abs(p.top - top) < 0.5 && Math.abs(p.left - left) < 0.5 ? p : { top, left }));
  }, [isOpen, openParent, menuPosition, subPosition]);

  // The list window's life follows the dropdown's: closing the dropdown
  // closes the window, and the user closing the window closes the dropdown
  useEffect(() => {
    if (!isOpen && popupWin) {
      setPopupWin(null);
      if (!popupWin.closed) popupWin.close();
    }
  }, [isOpen, popupWin]);
  useEffect(() => {
    if (!popupWin) return;
    const closeDropdown = () => setIsOpen(false);
    popupWin.addEventListener('pagehide', closeDropdown);
    // scrolling the opener moves the trigger out from under the list —
    // a native menu would close, so this one does
    const openerWin = triggerRef.current?.ownerDocument.defaultView ?? window;
    openerWin.addEventListener('scroll', closeDropdown, true);
    return () => {
      popupWin.removeEventListener('pagehide', closeDropdown);
      openerWin.removeEventListener('scroll', closeDropdown, true);
      if (!popupWin.closed) popupWin.close();
    };
  }, [popupWin]);

  // Focus management: when dropdown opens, focus the menu
  useEffect(() => {
    if (isOpen && menuRef.current) {
      menuRef.current.focus();
    }
  }, [isOpen]);

  const { theme } = useTheme();

  // Trigger + menu backgrounds come from the input-control token, not a
  // hardcoded white: its light value IS #FFFFFF (so light mode / the website
  // is unchanged) while dark mode gets the dark input surface. Without this,
  // the themed --dropdown-text (light in dark mode) sat on a white box.
  const controlBg = theme.background.control.input.idle;

  const style = {
    '--dropdown-bg': controlBg,
    '--dropdown-border': theme.border.input.idle,
    '--dropdown-border-hover': theme.border.input.hover,
    '--dropdown-border-active': theme.border.focus,
    '--dropdown-text': theme.foreground.text.primary,
    '--dropdown-menu-bg': controlBg,
    '--dropdown-menu-shadow': '0px 10px 30px 0px rgba(20, 21, 26, 0.3)',
    '--dropdown-option-hover-bg': theme.background.surface.hover,
    '--dropdown-pip': theme.accent.primary,
    ...(width ? { width } : {}),
  } as React.CSSProperties;

  const menuVars = {
    '--dropdown-menu-bg': controlBg,
    '--dropdown-border': theme.border.input.idle,
    '--dropdown-text': theme.foreground.text.primary,
    '--dropdown-option-hover-bg': theme.background.surface.hover,
    '--dropdown-pip': theme.accent.primary,
  } as React.CSSProperties;

  const getStateClass = () => {
    if (disabled) return 'dropdown--disabled';
    if (isOpen) return 'dropdown--active';
    return '';
  };

  return (
    <div
      ref={dropdownRef}
      className={`dropdown${size === 'small' ? ' dropdown--small' : ''} ${className}`}
      style={style}
      onKeyDown={handleKeyDown}
    >
      <button
        ref={triggerRef}
        type="button"
        className={`dropdown__trigger ${getStateClass()}`}
        onClick={handleToggle}
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        tabIndex={tabIndex}
      >
        <span className="dropdown__text">{displayText}</span>
        <span className="dropdown__icon musescore-icon">{'\uEF12'}</span>
      </button>

      {isOpen && !disabled && menuPosition && createPortal(
        <div
          ref={menuRef}
          className="dropdown__menu"
          role="listbox"
          tabIndex={-1}
          style={{
            // in its own OS window the list IS the window: it fills it,
            // and the window's native shadow replaces the CSS one (which
            // the window's bounds would clip)
            ...(popupWin
              ? ({ position: 'fixed', top: 0, left: 0, right: 0, '--dropdown-menu-shadow': 'none' } as React.CSSProperties)
              : ({ position: 'fixed', top: `${menuPosition.top}px`, left: `${menuPosition.left}px`,
                // AT LEAST THE TRIGGER'S WIDTH, NEVER WRAPPED (2026-12-29, "the
                // dropdown menu doesn't need to match the size of the dropdown"):
                // a list whose options are longer than a narrow trigger grows
                // to its longest one
                minWidth: `${menuPosition.width}px`, width: 'max-content', '--dropdown-menu-shadow': '0px 10px 30px 0px rgba(20, 21, 26, 0.3)' } as React.CSSProperties)),
            ...menuVars,
          }}
        >
          {options.map((option, index) => {
            if (option.disabled) {
              // Render separator for disabled items
              return (
                <div
                  key={option.value}
                  className="dropdown__separator"
                  role="separator"
                />
              );
            }
            // A PARENT: its row opens its own list beside it, on hover,
            // a click, → or Enter; it is never the value itself
            if (option.children && option.children.length > 0) {
              const holdsValue = option.children.some((c) => c.value === value);
              // A parent is marked when any of its children is
              const parentMarked = option.marked || option.children.some((c) => c.marked);
              return (
                <div
                  key={option.value}
                  ref={(el) => { rowRefs.current[index] = el; }}
                  className={`dropdown__option dropdown__option--parent ${holdsValue ? 'dropdown__option--selected' : ''} ${
                    hoveredIndex === index || openParent === index ? 'dropdown__option--hover' : ''}`}
                  onClick={() => openSub(index)}
                  onMouseEnter={() => { setHoveredIndex(index); openSub(index); }}
                  role="option"
                  aria-selected={holdsValue}
                  aria-haspopup="listbox"
                  aria-expanded={openParent === index}
                  aria-label={parentMarked && markLabel ? `${option.label}, ${markLabel}` : undefined}
                >
                  <span className="dropdown__option-label">{option.label}{parentMarked && PIP}</span>
                  <span className="dropdown__option-arrow" aria-hidden="true">▸</span>
                </div>
              );
            }
            return (
              <div
                key={option.value}
                className={`dropdown__option ${
                  option.value === value ? 'dropdown__option--selected' : ''
                } ${hoveredIndex === index ? 'dropdown__option--hover' : ''}`}
                onClick={() => handleSelect(option.value)}
                onMouseEnter={() => {
                  setHoveredIndex(index);
                  // An open child list closes — after a moment, since the
                  // pointer may only be crossing this row on its way to it
                  if (openParent !== null && !closeSubTimer.current) closeSubTimer.current = setTimeout(closeSub, SUB_CLOSE_MS);
                }}
                onMouseLeave={() => setHoveredIndex(-1)}
                role="option"
                aria-selected={option.value === value}
                aria-label={option.marked && markLabel ? `${option.label}, ${markLabel}` : undefined}
              >
                {option.label}{option.marked && PIP}
              </div>
            );
          })}
        </div>,
        popupWin && !popupWin.closed
          ? popupWin.document.body
          : triggerRef.current?.ownerDocument.body ?? document.body
      )}

      {/* THE OPEN PARENT'S LIST, beside its row — a list of its own, not
          inside the main one (which scrolls and would clip it) */}
      {isOpen && !disabled && menuPosition && openParent !== null && (options[openParent]?.children?.length ?? 0) > 0 && createPortal(
        <div
          ref={subMenuRef}
          className="dropdown__menu dropdown__menu--sub"
          role="listbox"
          aria-label={options[openParent].label}
          tabIndex={-1}
          onMouseEnter={cancelCloseSub}
          style={{
            position: 'fixed',
            top: `${subPosition?.top ?? 0}px`,
            left: `${subPosition?.left ?? 0}px`,
            // measured before it is placed
            visibility: subPosition ? 'visible' : 'hidden',
            '--dropdown-menu-shadow': '0px 10px 30px 0px rgba(20, 21, 26, 0.3)',
            ...menuVars,
          } as React.CSSProperties}
        >
          {options[openParent].children!.map((child, ci) => (
            <div
              key={child.value}
              className={`dropdown__option ${child.value === value ? 'dropdown__option--selected' : ''} ${subIndex === ci ? 'dropdown__option--hover' : ''}`}
              onClick={() => handleSelect(child.value)}
              onMouseEnter={() => setSubIndex(ci)}
              onMouseLeave={() => setSubIndex(-1)}
              role="option"
              aria-selected={child.value === value}
              aria-label={child.marked && markLabel ? `${child.label}, ${markLabel}` : undefined}
            >
              {child.label}{child.marked && PIP}
            </div>
          ))}
        </div>,
        triggerRef.current?.ownerDocument.body ?? document.body
      )}
    </div>
  );
};

export default Dropdown;
