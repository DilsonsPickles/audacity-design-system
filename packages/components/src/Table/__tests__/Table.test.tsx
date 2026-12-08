import React from 'react';
import { render, cleanup, fireEvent } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ThemeProvider } from '../../ThemeProvider/ThemeProvider';
import { Table, TableHeader, TableHeaderCell, TableBody, TableRow, TableCell } from '..';

afterEach(cleanup);

describe('Table parts', () => {
  it('pass their own attributes through, so a host can give them roles, focus and data hooks', () => {
    const onClick = vi.fn();
    const onKeyDown = vi.fn();
    const { container } = render(
      <ThemeProvider>
        <Table role="table" aria-label="Things" data-things>
          <TableHeader role="rowgroup" rowProps={{ role: 'row' }}>
            <TableHeaderCell role="columnheader" data-head>Name</TableHeaderCell>
          </TableHeader>
          <TableBody role="rowgroup" data-body>
            <TableRow role="row" tabIndex={0} aria-selected data-row="1" onClick={onClick} onKeyDown={onKeyDown}>
              <TableCell role="cell" data-cell>One</TableCell>
            </TableRow>
          </TableBody>
        </Table>
      </ThemeProvider>,
    );
    const table = container.querySelector('[data-things]')!;
    expect(table.classList.contains('table')).toBe(true);
    expect(table.getAttribute('role')).toBe('table');
    expect(table.getAttribute('aria-label')).toBe('Things');
    expect(container.querySelector('.table__header')!.getAttribute('role')).toBe('rowgroup');
    expect(container.querySelector('.table__header-row')!.getAttribute('role')).toBe('row');
    expect(container.querySelector('[data-head]')!.getAttribute('role')).toBe('columnheader');
    expect(container.querySelector('[data-body]')!.getAttribute('role')).toBe('rowgroup');
    const row = container.querySelector('[data-row="1"]') as HTMLElement;
    expect(row.classList.contains('table__row')).toBe(true);
    expect(row.tabIndex).toBe(0);
    expect(row.getAttribute('aria-selected')).toBe('true');
    fireEvent.click(row);
    expect(onClick).toHaveBeenCalledTimes(1);
    expect(onClick.mock.calls[0][0].type).toBe('click');
    fireEvent.keyDown(row, { key: 'Enter' });
    expect(onKeyDown).toHaveBeenCalledTimes(1);
    expect(container.querySelector('[data-cell]')!.getAttribute('role')).toBe('cell');
  });
});
