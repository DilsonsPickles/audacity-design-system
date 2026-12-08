/**
 * TableRow - Table row component
 */

import React from 'react';
import './Table.css';

/** Any other attribute (a role, tabIndex, aria-selected, key handlers, data- hooks) goes on the row. */
export interface TableRowProps extends Omit<React.HTMLAttributes<HTMLDivElement>, 'children' | 'className' | 'onClick'> {
  /**
   * Row cells
   */
  children: React.ReactNode;
  /**
   * Whether row is selected
   */
  selected?: boolean;
  /**
   * Click handler
   */
  onClick?: React.MouseEventHandler<HTMLDivElement>;
  /**
   * Optional className
   */
  className?: string;
}

/**
 * TableRow component
 */
export function TableRow({
  children,
  selected = false,
  onClick,
  className = '',
  ...rest
}: TableRowProps) {
  const rowClasses = [
    'table__row',
    selected && 'table__row--selected',
    onClick && 'table__row--clickable',
    className,
  ].filter(Boolean).join(' ');

  return (
    <div {...rest} className={rowClasses} onClick={onClick}>
      {children}
    </div>
  );
}

export default TableRow;
