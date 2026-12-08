/**
 * TableBody - Table body container with scroll support
 */

import React from 'react';
import './Table.css';

/** Any other attribute goes on the body. */
export interface TableBodyProps extends Omit<React.HTMLAttributes<HTMLDivElement>, 'children' | 'className'> {
  /**
   * Table rows
   */
  children: React.ReactNode;
  /**
   * Optional className
   */
  className?: string;
}

/**
 * TableBody component
 */
export function TableBody({ children, className = '', ...rest }: TableBodyProps) {
  return (
    <div {...rest} className={`table__body ${className}`}>
      {children}
    </div>
  );
}

export default TableBody;
