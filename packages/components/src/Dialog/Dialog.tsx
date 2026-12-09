/**
 * Dialog - Modal dialog component
 * Based on Figma design: node-id=6326-22726
 */

import React, { useEffect, useRef, useState, useCallback } from 'react';
import { DialogHeader } from '../DialogHeader';
import { useFocusTrap } from '../hooks/useFocusTrap';
import { useTheme } from '../ThemeProvider';
import './Dialog.css';

export interface DialogProps {
  /**
   * Whether the dialog is open
   */
  isOpen: boolean;
  /**
   * Dialog title shown in the header
   */
  title: string;
  /**
   * Dialog content
   */
  children: React.ReactNode;
  /**
   * Footer content (typically buttons)
   */
  footer?: React.ReactNode;
  /**
   * Optional header content (appears below title)
   */
  headerContent?: React.ReactNode;
  /**
   * Optional logo URL for header
   */
  logo?: string;
  /**
   * Callback when dialog should close
   */
  onClose?: () => void;
  /** No × in the title bar — for a dialog that is a STATE the app is in
   *  rather than a window the user opened (the timed recording's wait,
   *  2026-10-19); Escape and the footer's buttons still call onClose */
  hideCloseButton?: boolean;
  /**
   * Callback when clicking outside the dialog
   * @default calls onClose
   */
  onClickOutside?: () => void;
  /**
   * Whether clicking outside closes the dialog
   * @default true
   */
  closeOnClickOutside?: boolean;
  /**
   * Whether pressing Escape closes the dialog
   * @default true
   */
  closeOnEscape?: boolean;
  /**
   * Optional className for the dialog
   */
  className?: string;
  /**
   * Optional width for the dialog
   */
  width?: number | string;
  /**
   * Whether the dialog can be maximized
   * @default false
   */
  maximizable?: boolean;
  /**
   * Remove default body padding (16px 16px 24px)
   * Use when dialog content needs custom padding
   * @default false
   */
  noPadding?: boolean;
  /**
   * Show border on top of footer
   * @default true
   */
  footerBorder?: boolean;
  /**
   * Operating system for platform-specific header controls
   * @default 'macos'
   */
  os?: 'macos' | 'windows';
  /**
   * Inline styles (for CSS custom properties)
   */
  style?: React.CSSProperties;
  /**
   * Minimum height for the dialog
   * @default 488
   */
  minHeight?: number | string;
  /**
   * A resize never takes the window below the size it opened at (the size
   * it had when first resized), as an OS window with that minimum would.
   * Off, the floor is 400 x 300.
   */
  minSizeIsOpeningSize?: boolean;
  /**
   * The least width a resize takes the window to, in px — below the 400
   * floor and the opening width (2026-12-09, Plot spectrum's narrow
   * window). The height keeps its own floor.
   */
  minResizeWidth?: number;
  /**
   * Use custom layout (no body wrapper, footer rendered as children)
   * Use this for completely custom dialog layouts like two-column designs
   * @default false
   */
  customLayout?: boolean;
  /**
   * Non-modal window mode: the app behind stays fully interactive.
   * Same dialog chrome (header, drag, resize), but the overlay passes
   * pointer events through, there is no focus trap or body scroll
   * lock, Escape only closes while the window is the one in use (see
   * `isWindowInUse`), and it stacks below true modals (which still
   * open on top of it).
   * @default false
   */
  nonModal?: boolean;
  /**
   * For a non-modal window: Tab goes ROUND the window instead of out
   * of it — past the last control is the first, and back. Only while
   * the window is in use; the app behind is still a click away. (A
   * modal dialog traps Tab already.)
   * @default false
   */
  loopTab?: boolean;
}

/**
 * Dialog component - Modal dialog with overlay
 */
export function Dialog({
  isOpen,
  title,
  children,
  footer,
  headerContent,
  logo,
  onClose,
  hideCloseButton = false,
  onClickOutside,
  closeOnClickOutside = true,
  closeOnEscape = true,
  footerBorder = true,
  className = '',
  width = 400,
  maximizable = false,
  noPadding = false,
  os = 'macos',
  style: externalStyle,
  minHeight,
  minSizeIsOpeningSize = false,
  minResizeWidth,
  customLayout = false,
  nonModal = false,
  loopTab = false,
}: DialogProps) {
  const { theme } = useTheme();
  const dialogRef = useRef<HTMLDivElement>(null);
  const [isMaximized, setIsMaximized] = useState(false);
  const [dialogSize, setDialogSize] = useState({ width: 0, height: 0 });
  // the size the window opened at, taken at its first resize (it is sized
  // by its content until then); the floor when minSizeIsOpeningSize
  const openingSizeRef = useRef<{ width: number; height: number } | null>(null);
  const minSizeIsOpeningSizeRef = useRef(minSizeIsOpeningSize);
  useEffect(() => { minSizeIsOpeningSizeRef.current = minSizeIsOpeningSize; }, [minSizeIsOpeningSize]);
  const minResizeWidthRef = useRef(minResizeWidth);
  useEffect(() => { minResizeWidthRef.current = minResizeWidth; }, [minResizeWidth]);
  useEffect(() => { if (!isOpen) openingSizeRef.current = null; }, [isOpen]);
  const [dialogPosition, setDialogPosition] = useState({ x: 0, y: 0 });
  const [isResizing, setIsResizing] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const resizeStateRef = useRef<{
    startX: number;
    startY: number;
    startWidth: number;
    startHeight: number;
    startLeft: number;
    startTop: number;
    edge: string;
  } | null>(null);
  const dragStateRef = useRef<{
    startX: number;
    startY: number;
    startPosX: number;
    startPosY: number;
  } | null>(null);

  // Enable focus trap when dialog is open (never for non-modal
  // windows — the app behind must stay keyboard-reachable)
  useFocusTrap(dialogRef, isOpen && !nonModal);

  // Handle click outside
  const handleOverlayClick = (e: React.MouseEvent) => {
    // Don't close if we just finished resizing
    if (resizeStateRef.current) {
      return;
    }

    if (e.target === e.currentTarget && closeOnClickOutside) {
      if (onClickOutside) {
        onClickOutside();
      } else if (onClose) {
        onClose();
      }
    }
  };

  // A non-modal window shares the keyboard with the app behind it, so
  // it has to know when a key is meant for IT. That is when focus is
  // inside it — or when focus is nowhere (the page body) and the last
  // thing the pointer pressed was this window: a click on a blank part
  // of the window focuses nothing, and the window used to stop
  // answering Escape from then on.
  const lastPressWasInsideRef = useRef(false);
  useEffect(() => {
    if (!isOpen || !nonModal) return;
    // Kept in the DOM as well as in the ref (`data-window-in-use`):
    // the host app's own shortcut handler has to be able to ask
    const setLastPressInside = (inside: boolean) => {
      lastPressWasInsideRef.current = inside;
      if (dialogRef.current) dialogRef.current.dataset.windowInUse = inside ? 'true' : 'false';
    };
    setLastPressInside(false);
    const onPointerDown = (e: PointerEvent) => {
      setLastPressInside(!!dialogRef.current?.contains(e.target as Node | null));
    };
    // Focus arriving anywhere else (Tab, a shortcut) ends it too
    const onFocusIn = (e: FocusEvent) => {
      const target = e.target as Node | null;
      if (target && !dialogRef.current?.contains(target)) setLastPressInside(false);
    };
    document.addEventListener('pointerdown', onPointerDown, true);
    document.addEventListener('focusin', onFocusIn, true);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true);
      document.removeEventListener('focusin', onFocusIn, true);
    };
  }, [isOpen, nonModal]);
  const isWindowInUse = useCallback((): boolean => {
    const dialog = dialogRef.current;
    if (!dialog) return false;
    const active = document.activeElement;
    if (active && dialog.contains(active)) return true;
    const focusIsNowhere = !active || active === document.body;
    return focusIsNowhere && lastPressWasInsideRef.current;
  }, []);

  // Tab goes round a non-modal window that asks for it. On WINDOW, in
  // the capture phase, and for EVERY Tab while the window is in use —
  // not only at the two ends: the app has Tab handlers of its own on
  // document-capture (the time-selection and flat-navigation routers)
  // that would otherwise carry focus out to a clip or a track.
  useEffect(() => {
    if (!isOpen || !nonModal || !loopTab) return;
    const isHidden = (el: HTMLElement): boolean => {
      for (let node: HTMLElement | null = el; node && node !== document.body; node = node.parentElement) {
        const style = window.getComputedStyle(node);
        if (style.display === 'none' || style.visibility === 'hidden') return true;
      }
      return false;
    };
    const tabStops = (dialog: HTMLElement): HTMLElement[] =>
      Array.from(dialog.querySelectorAll<HTMLElement>(
        'a[href], button, input, select, textarea, [tabindex]',
      )).filter((el) =>
        el.tabIndex >= 0
        && !(el as HTMLButtonElement).disabled
        && el.getAttribute('aria-hidden') !== 'true'
        && !isHidden(el));
    const handleTab = (e: KeyboardEvent) => {
      if (e.key !== 'Tab' || e.metaKey || e.ctrlKey || e.altKey) return;
      const dialog = dialogRef.current;
      if (!dialog || !isWindowInUse()) return;
      const stops = tabStops(dialog);
      if (stops.length === 0) return;
      const active = document.activeElement as HTMLElement | null;
      const at = active ? stops.indexOf(active) : -1;
      let to: number;
      if (at >= 0) {
        to = (at + (e.shiftKey ? -1 : 1) + stops.length) % stops.length;
      } else if (!active || !dialog.contains(active)) {
        // Focus is nowhere: come in at the start (or the end, backwards)
        to = e.shiftKey ? stops.length - 1 : 0;
      } else {
        // On something in the window that is not a stop itself (a
        // roving group's other members, the window's own frame): go
        // to the stop after it, or before it, in reading order
        const after = stops.findIndex(
          (el) => (active.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0,
        );
        to = e.shiftKey
          ? ((after === -1 ? stops.length : after) - 1 + stops.length) % stops.length
          : (after === -1 ? 0 : after);
      }
      e.preventDefault();
      e.stopPropagation();
      const target = stops[to];
      target.focus();
      // As the browser's own Tab does on reaching a text field
      if (target instanceof HTMLInputElement && typeof target.select === 'function') target.select();
    };
    window.addEventListener('keydown', handleTab, true);
    return () => window.removeEventListener('keydown', handleTab, true);
  }, [isOpen, nonModal, loopTab, isWindowInUse]);

  // Handle escape key. Registered in CAPTURE phase + stopImmediate
  // so the app-level Escape handler (which otherwise shuffles track
  // focus) doesn't fire alongside the dialog close.
  useEffect(() => {
    if (!isOpen || !closeOnEscape) return;

    const handleEscape = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || !onClose) return;
      // Non-modal window: Escape belongs to the app (clear selection
      // etc.) unless this window is the one in use.
      if (nonModal && !isWindowInUse()) return;
      // A composite that goes INTO its own controls (a grid cell holding
      // buttons, entered with Enter) marks itself `data-owns-escape`:
      // Escape on a control inside it is that composite's — it steps
      // back out to the cell — and only Escape on the composite itself,
      // or anywhere else, closes the window (2026-10-21).
      // `data-owns-escape="self"` is the composite keeping Escape for
      // ITSELF while it is in a mode of its own (a grip cell carrying a
      // step: Escape lets go).
      const target = e.target instanceof Element ? e.target : null;
      const owner = target?.closest('[data-owns-escape]');
      if (owner && (owner !== target || owner.getAttribute('data-owns-escape') === 'self')) return;
      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation();
      onClose();
    };

    document.addEventListener('keydown', handleEscape, true);
    return () => document.removeEventListener('keydown', handleEscape, true);
  }, [isOpen, closeOnEscape, onClose, nonModal, isWindowInUse]);

  // Prevent body scroll when dialog is open (modal only — a non-modal
  // window leaves the app scrollable)
  useEffect(() => {
    if (isOpen && !nonModal) {
      document.body.style.overflow = 'hidden';
    } else if (!nonModal) {
      document.body.style.overflow = '';
    }

    return () => {
      if (!nonModal) document.body.style.overflow = '';
    };
  }, [isOpen, nonModal]);

  // Initialize dialog size from width prop
  useEffect(() => {
    if (isOpen && dialogRef.current && !isMaximized) {
      const widthValue = typeof width === 'number' ? width : parseInt(width as string) || 400;
      // Only set width initially - let height be controlled by content unless manually resized
      setDialogSize({
        width: widthValue,
        height: 0, // 0 means auto-height based on content
      });
    }
  }, [isOpen, width, isMaximized]);

  // Handle resize mouse down
  const handleResizeMouseDown = (e: React.MouseEvent, edge: string) => {
    if (isMaximized) return;

    e.preventDefault();
    e.stopPropagation();

    const rect = dialogRef.current?.getBoundingClientRect();
    if (!rect) return;

    if (!openingSizeRef.current) openingSizeRef.current = { width: rect.width, height: rect.height };

    resizeStateRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      startWidth: rect.width,
      startHeight: rect.height,
      startLeft: rect.left,
      startTop: rect.top,
      edge,
    };

    // Pin the dialog where it stands before resizing. While centered by
    // the overlay's flex layout, a size change grows it symmetrically
    // from the middle — a real window anchors the opposite edge instead.
    if (dialogPosition.x === 0 && dialogPosition.y === 0) {
      setDialogPosition({ x: rect.left, y: rect.top });
    }

    setIsResizing(true);
  };

  // Handle drag mouse down on header
  const handleDragMouseDown = (e: React.MouseEvent) => {
    if (isMaximized) return;

    const rect = dialogRef.current?.getBoundingClientRect();
    if (!rect) return;

    dragStateRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      startPosX: rect.left,
      startPosY: rect.top,
    };

    setIsDragging(true);
  };

  // Handle resize mouse move
  useEffect(() => {
    if (!isResizing) return;

    const handleMouseMove = (e: MouseEvent) => {
      if (!resizeStateRef.current) return;

      const { startX, startY, startWidth, startHeight, startLeft, startTop, edge } = resizeStateRef.current;
      const deltaX = e.clientX - startX;
      const deltaY = e.clientY - startY;

      let newWidth = startWidth;
      let newHeight = startHeight;
      // Dragging the left/top edge moves that edge and keeps the
      // opposite one pinned, so the position shifts by however much
      // the size actually changed (clamps included). The JS clamps
      // must mirror the CSS caps (max 100vw/vh - 32px) — otherwise
      // the position compensates for growth the stylesheet refuses,
      // and the whole window slides instead of resizing.
      let newLeft = startLeft;
      let newTop = startTop;
      const maxWidth = window.innerWidth - 32;
      const maxHeight = window.innerHeight - 32;
      const opening = minSizeIsOpeningSizeRef.current ? openingSizeRef.current : null;
      const minW = minResizeWidthRef.current ?? Math.max(400, opening?.width ?? 0);
      const minH = Math.max(300, opening?.height ?? 0);
      const clampWidth = (w: number) => Math.min(Math.max(minW, w), Math.max(minW, maxWidth));
      const clampHeight = (h: number) => Math.min(Math.max(minH, h), Math.max(minH, maxHeight));

      if (edge.includes('right')) {
        newWidth = clampWidth(startWidth + deltaX);
      } else if (edge.includes('left')) {
        newWidth = clampWidth(startWidth - deltaX);
        newLeft = startLeft + (startWidth - newWidth);
      }

      if (edge.includes('bottom')) {
        newHeight = clampHeight(startHeight + deltaY);
      } else if (edge.includes('top')) {
        newHeight = clampHeight(startHeight - deltaY);
        newTop = startTop + (startHeight - newHeight);
      }

      setDialogSize({ width: newWidth, height: newHeight });
      if (edge.includes('left') || edge.includes('top')) {
        setDialogPosition({ x: newLeft, y: newTop });
      }
    };

    const handleMouseUp = () => {
      setIsResizing(false);
      // Clear resize state after a small delay to prevent overlay click from closing dialog
      setTimeout(() => {
        resizeStateRef.current = null;
      }, 10);
    };

    document.addEventListener('mousemove', handleMouseMove);
    document.addEventListener('mouseup', handleMouseUp);

    return () => {
      document.removeEventListener('mousemove', handleMouseMove);
      document.removeEventListener('mouseup', handleMouseUp);
    };
  }, [isResizing]);

  // Handle drag mouse move
  useEffect(() => {
    if (!isDragging) return;

    const handleMouseMove = (e: MouseEvent) => {
      if (!dragStateRef.current) return;

      const { startX, startY, startPosX, startPosY } = dragStateRef.current;
      const deltaX = e.clientX - startX;
      const deltaY = e.clientY - startY;

      setDialogPosition({
        x: startPosX + deltaX,
        y: startPosY + deltaY,
      });
    };

    const handleMouseUp = () => {
      setIsDragging(false);
      dragStateRef.current = null;
    };

    document.addEventListener('mousemove', handleMouseMove);
    document.addEventListener('mouseup', handleMouseUp);

    return () => {
      document.removeEventListener('mousemove', handleMouseMove);
      document.removeEventListener('mouseup', handleMouseUp);
    };
  }, [isDragging]);

  if (!isOpen) return null;

  const dialogClasses = `dialog ${isMaximized ? 'dialog--maximized' : ''} ${isResizing ? 'dialog--resizing' : ''} ${isDragging ? 'dialog--dragging' : ''} ${className}`;

  const baseStyle = isMaximized
    ? {
        '--dialog-bg': theme.background.surface.default,
        '--dialog-fg': theme.foreground.text.primary,
        '--dialog-footer-bg': theme.background.surface.default,
        '--dialog-border': theme.border.default,
        '--dialog-footer-border': footerBorder ? theme.border.default : 'transparent',
        '--dialog-shadow': '0px 10px 30px 0px rgba(20, 21, 26, 0.3)',
      } as React.CSSProperties
    : {
        width: dialogSize.width > 0 ? `${dialogSize.width}px` : (typeof width === 'number' ? `${width}px` : width),
        height: dialogSize.height > 0 ? `${dialogSize.height}px` : undefined,
        // The declarative min-height yields once the user has resized by
        // hand — otherwise it silently refuses their shrink and the
        // top-edge drag slides the window instead
        minHeight: dialogSize.height === 0 && minHeight && (typeof minHeight === 'string' || minHeight > 0) ? (typeof minHeight === 'number' ? `${minHeight}px` : minHeight) : undefined,
        position: dialogPosition.x !== 0 || dialogPosition.y !== 0 ? 'fixed' : undefined,
        left: dialogPosition.x !== 0 ? `${dialogPosition.x}px` : undefined,
        top: dialogPosition.y !== 0 ? `${dialogPosition.y}px` : undefined,
        margin: dialogPosition.x !== 0 || dialogPosition.y !== 0 ? '0' : undefined,
        '--dialog-bg': theme.background.surface.default,
        '--dialog-fg': theme.foreground.text.primary,
        '--dialog-footer-bg': theme.background.surface.default,
        '--dialog-border': theme.border.default,
        '--dialog-footer-border': footerBorder ? theme.border.default : 'transparent',
        '--dialog-shadow': '0px 10px 30px 0px rgba(20, 21, 26, 0.3)',
      } as React.CSSProperties;

  const dialogStyle = { ...baseStyle, ...externalStyle };

  return (
    <div
      className={`dialog-overlay${nonModal ? ' dialog-overlay--non-modal' : ''}`}
      onClick={nonModal ? undefined : handleOverlayClick}
    >
      <div
        ref={dialogRef}
        className={dialogClasses}
        style={dialogStyle}
        role="dialog"
        aria-modal={nonModal ? 'false' : 'true'}
        aria-labelledby="dialog-title"
        // A dialog OWNS the keyboard while it is in use: a host app with
        // shortcuts of its own (arrows that move a playhead, Space that
        // plays, Delete that deletes) must leave keys pressed in here
        // alone. This is how it finds out — a DOM marker, because the
        // host's handler is a native listener that sees only the event.
        data-owns-keyboard=""
        // A non-modal window can take focus ITSELF (never by Tab), so a
        // click on a blank part of it focuses the window rather than
        // nothing at all
        tabIndex={nonModal ? -1 : undefined}
      >
        {/* Resize handles */}
        {!isMaximized && (
          <>
            <div className="dialog__resize-handle dialog__resize-handle--top" onMouseDown={(e) => handleResizeMouseDown(e, 'top')} />
            <div className="dialog__resize-handle dialog__resize-handle--right" onMouseDown={(e) => handleResizeMouseDown(e, 'right')} />
            <div className="dialog__resize-handle dialog__resize-handle--bottom" onMouseDown={(e) => handleResizeMouseDown(e, 'bottom')} />
            <div className="dialog__resize-handle dialog__resize-handle--left" onMouseDown={(e) => handleResizeMouseDown(e, 'left')} />
            <div className="dialog__resize-handle dialog__resize-handle--top-left" onMouseDown={(e) => handleResizeMouseDown(e, 'top-left')} />
            <div className="dialog__resize-handle dialog__resize-handle--top-right" onMouseDown={(e) => handleResizeMouseDown(e, 'top-right')} />
            <div className="dialog__resize-handle dialog__resize-handle--bottom-left" onMouseDown={(e) => handleResizeMouseDown(e, 'bottom-left')} />
            <div className="dialog__resize-handle dialog__resize-handle--bottom-right" onMouseDown={(e) => handleResizeMouseDown(e, 'bottom-right')} />
          </>
        )}

        {/* Header */}
        <DialogHeader
          title={title}
          logo={logo}
          onClose={hideCloseButton ? undefined : onClose}
          maximizable={maximizable}
          isMaximized={isMaximized}
          onMaximize={() => setIsMaximized(!isMaximized)}
          onMouseDown={handleDragMouseDown}
          os={os}
        />

        {/* Optional header content */}
        {headerContent && (
          <div className="dialog__header-content">
            {headerContent}
          </div>
        )}

        {/* Body */}
        {customLayout ? (
          // Custom layout - render children directly without wrapper
          children
        ) : (
          <>
            <div className={`dialog__body ${noPadding ? 'dialog__body--no-padding' : ''}`}>
              {children}
            </div>
            {/* Footer - rendered as sibling to body, ignores body padding */}
            {footer}
          </>
        )}
      </div>
    </div>
  );
}

export default Dialog;
