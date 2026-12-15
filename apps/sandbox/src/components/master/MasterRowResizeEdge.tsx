import React from 'react';
import { MASTER_TRACK_DEFAULT_HEIGHT } from '../../utils/masterTrack';
import './MasterRow.css';

/**
 * The master row's top edge: dragged up the row grows (it is pinned at the
 * bottom), a double-click puts it back to the default. Self-cleaning
 * listeners, attached at the press.
 */
export const MasterRowResizeEdge: React.FC<{ height: number; onHeightChange: (height: number) => void }> = ({ height, onHeightChange }) => (
  <div
    className="master-row-resize-edge"
    data-master-resize-edge=""
    aria-hidden="true"
    onMouseDown={(e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      const startY = e.clientY;
      const startHeight = height;
      const move = (ev: MouseEvent) => onHeightChange(startHeight + (startY - ev.clientY));
      const up = () => {
        document.removeEventListener('mousemove', move);
        document.removeEventListener('mouseup', up);
      };
      document.addEventListener('mousemove', move);
      document.addEventListener('mouseup', up);
    }}
    onDoubleClick={() => onHeightChange(MASTER_TRACK_DEFAULT_HEIGHT)}
  />
);
