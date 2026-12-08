/**
 * TableHeader - Table header container
 */

import React from 'react';
import './Table.css';

/** Any other attribute goes on the header's root. */
export interface TableHeaderProps extends Omit<React.HTMLAttributes<HTMLDivElement>, 'children' | 'className'> {
  /**
   * Header cells
   */
  children: React.ReactNode;
  /**
   * Optional className
   */
  className?: string;
  /** Attributes for the header's row (inside the root), e.g. `{ role: 'row' }` */
  rowProps?: React.HTMLAttributes<HTMLDivElement>;
}

/**
 * TableHeader component
 */
export function TableHeader({ children, className = '', rowProps, ...rest }: TableHeaderProps) {
  return (
    <div {...rest} className={`table__header ${className}`}>
      <div {...rowProps} className="table__header-row">
        {children}
      </div>
    </div>
  );
}

export default TableHeader;
