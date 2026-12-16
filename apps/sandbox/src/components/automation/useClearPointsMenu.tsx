import React, { useState } from 'react';
import { ContextMenu, ContextMenuItem } from '@audacity-ui/components';
import type { TracksAction } from '../../contexts/TracksContext';
import type { AutomationParam, LaneOwner } from '../../utils/automationLanes';

/** What the action is called wherever it appears: a lane's ⋯ menu, a
 *  right-click in a lane, the master's menu */
export const CLEAR_POINTS_LABEL = 'Clear envelope points';

/**
 * CLEAR IS ITS OWN UNDO STEP: point edits coalesce (a drag is one step, by
 * a 250ms window), so a clear made straight after an edit would fold into
 * it and one undo would take both back. The undo gesture brackets it.
 */
export function clearAutomationPoints(dispatch: React.Dispatch<TracksAction>, trackIndex: LaneOwner, param: AutomationParam): void {
  dispatch({ type: 'BEGIN_UNDO_GESTURE' });
  dispatch({ type: 'SET_AUTOMATION_POINTS', payload: { trackIndex, param, points: [] } });
  dispatch({ type: 'END_UNDO_GESTURE' });
}

/** The master volume automation, emptied — its own undo step, as above */
export function clearMasterEnvelope(dispatch: React.Dispatch<TracksAction>): void {
  dispatch({ type: 'BEGIN_UNDO_GESTURE' });
  dispatch({ type: 'SET_MASTER_ENVELOPE', payload: [] });
  dispatch({ type: 'END_UNDO_GESTURE' });
}

/**
 * A RIGHT-CLICK IN AN AUTOMATION LANE (2026-12-16, "clearing envelope
 * points. That should be an action in the 3 dot menu as well as right
 * clicking in the automation lane"): the lane's own menu at the pointer —
 * Clear envelope points, dimmed while the line has none (an empty lane's
 * too). The lane takes the right-click, so nothing behind it (the canvas's
 * paste menu, a time selection's) opens as well. Shared by the tracks'
 * lanes and the master's.
 */
export function useClearPointsMenu({ hasPoints, onClear }: { hasPoints: boolean; onClear: () => void }): {
  onContextMenu: (e: React.MouseEvent) => void;
  menu: React.ReactNode;
} {
  const [at, setAt] = useState<{ x: number; y: number } | null>(null);
  const close = () => setAt(null);
  return {
    onContextMenu: (e) => {
      e.preventDefault();
      e.stopPropagation();
      setAt({ x: e.clientX, y: e.clientY });
    },
    menu: at && (
      <ContextMenu isOpen x={at.x} y={at.y} onClose={close}>
        <ContextMenuItem
          label={CLEAR_POINTS_LABEL}
          disabled={!hasPoints}
          onClick={() => { close(); onClear(); }}
          onClose={close}
        />
      </ContextMenu>
    ),
  };
}
