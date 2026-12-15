import React from 'react';
import { Button, useTheme } from '@audacity-ui/components';
import './MasterRow.css';

/**
 * THE HIDDEN-AUTOMATION STRIP (2026-12-15, "Still plays, with a sign"): with
 * the master row hidden, its automation still plays — this 20px line says
 * so and shows the row again.
 */
export const MasterAutomationStrip: React.FC<{ onShow: () => void }> = ({ onShow }) => {
  const { theme } = useTheme();
  return (
    <div
      className="master-automation-strip"
      data-master-automation-strip=""
      role="status"
      style={{
        // The line along the row's top: the panels' own divider
        ['--master-divider' as string]: theme.border.onElevated,
        background: theme.background.surface.default,
        color: theme.foreground.text.secondary,
      } as React.CSSProperties}
    >
      <span>Master volume automation is on</span>
      <Button variant="secondary" size="small" onClick={onShow}>Show</Button>
    </div>
  );
};
