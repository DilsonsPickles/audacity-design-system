import React from 'react';
import { createPortal } from 'react-dom';
import { useTheme } from '../ThemeProvider';
import './Tooltip.css';

export interface TooltipProps {
  /** Tooltip text content */
  content: string;
  /** X position in pixels */
  x: number;
  /** Y position in pixels */
  y: number;
  /** Whether tooltip is visible */
  visible?: boolean;
  /** Offset from cursor/target (default: 8px) */
  offset?: number;
  /** Where the tooltip is portalled; default the module document's body.
   *  A tooltip in another window (a popout) passes that window's body. */
  container?: Element | null;
  /** Wrap the text at this width in px; default one line, however long */
  maxWidth?: number;
}

/** The least room kept between a tooltip and its window's sides */
const EDGE = 8;

/**
 * Tooltip - A floating tooltip component
 *
 * Displays contextual information near a target position.
 * Typically shown on hover or when additional context is needed.
 */
export const Tooltip: React.FC<TooltipProps> = ({
  content,
  x,
  y,
  visible = true,
  offset = 8,
  container,
  maxWidth,
}) => {
  // THEME-AWARE (2026-12-29, "Tooltips should be theme aware"): the context
  // menu's surface, border and text — in the light theme the Figma
  // tooltip's #F8F8F9 / #D4D5D9 / #14151A, which were hard-coded
  const { theme } = useTheme();
  // KEPT INSIDE ITS WINDOW (2026-12-29): centred on x, moved sideways when it
  // would run past the window's side — an OS window's content cannot
  // overflow it — with the arrow staying on x
  const ref = React.useRef<HTMLDivElement>(null);
  const [shift, setShift] = React.useState(0);
  React.useLayoutEffect(() => {
    const el = ref.current;
    if (!visible || !el) return;
    const win = el.ownerDocument.defaultView ?? window;
    const w = el.offsetWidth;
    const left = x - w / 2;
    setShift(Math.max(EDGE, Math.min(left, win.innerWidth - EDGE - w)) - left);
  }, [visible, x, content, maxWidth, container]);
  if (!visible) return null;

  const tooltipElement = (
    <div
      ref={ref}
      className="tooltip"
      style={{
        left: `${x}px`,
        top: `${y - offset}px`,
        '--tooltip-shift': `${shift}px`,
        '--tooltip-bg': theme.background.menu.background,
        '--tooltip-border': theme.border.default,
        '--tooltip-text': theme.foreground.text.primary,
      } as React.CSSProperties}
    >
      <div className="tooltip__content" style={maxWidth ? { maxWidth, whiteSpace: 'normal', lineHeight: '16px' } : undefined}>
        {content}
      </div>
      {/* Triangle pointer - rotated 180deg, positioned at bottom center */}
      <div className="tooltip__arrow">
        <svg width="16" height="7" viewBox="0 0 16 7" fill="none">
          {/* Triangle with stroke - pointing up (will be rotated 180deg in CSS) */}
          <path
            d="M1 6.5L8 1L15 6.5"
            stroke="var(--tooltip-border)"
            strokeWidth="1"
            fill="var(--tooltip-bg)"
            strokeLinejoin="miter"
          />
        </svg>
      </div>
    </div>
  );

  // Render tooltip at document body level to escape stacking context issues
  return createPortal(tooltipElement, container ?? document.body);
};

export default Tooltip;
