import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { ThemeProvider } from '../../ThemeProvider/ThemeProvider';
import { AccessibilityProfileProvider } from '../../contexts/AccessibilityProfileContext';
import { FileBrowserPanel, type FileBrowserColumn, type FileBrowserPanelProps } from '../FileBrowserPanel';

afterEach(cleanup);

const PLACES: FileBrowserColumn = { id: null, trailIndex: -1, name: 'Folders', status: 'ready', openId: 'm', rows: [{ id: 'm', name: 'Music', kind: 'place' }, { id: 'k', name: 'Desktop', kind: 'place' }] };
const MUSIC: FileBrowserColumn = { id: 'm', trailIndex: 0, name: 'Music', status: 'ready', openId: 'l', rows: [{ id: 'l', name: 'Loops', kind: 'folder' }, { id: 'v', name: 'Vox', kind: 'folder' }, { id: 'a', name: 'a.wav', kind: 'audio' }] };
const LOOPS: FileBrowserColumn = { id: 'l', trailIndex: 1, name: 'Loops', status: 'ready', rows: [{ id: 'x', name: 'x.wav', kind: 'audio' }, { id: 'y', name: 'y.wav', kind: 'audio' }] };

function setup(over: Partial<FileBrowserPanelProps> = {}) {
  const spies = {
    onRetry: vi.fn(), onQueryChange: vi.fn(), onSelectionChange: vi.fn(), onOpenFolder: vi.fn(), onGoTo: vi.fn(), onAdd: vi.fn(), onAddFolder: vi.fn(),
    onRowContextMenu: vi.fn(), onDragStart: vi.fn(), onPreviewToggle: vi.fn(), onPreviewPlay: vi.fn(), onPreviewSeek: vi.fn(), onAutoPlayChange: vi.fn(), onToggleFavourite: vi.fn(), onColumnWidthsChange: vi.fn(),
  };
  function Host() {
    const [selected, setSelected] = React.useState<string[]>([]);
    return (
      <FileBrowserPanel
        layout="columns" columns={[PLACES, MUSIC, LOOPS]} trail={[{ id: 'm', name: 'Music' }, { id: 'l', name: 'Loops' }]} rows={LOOPS.rows}
        status="ready" query="" preview={null} getPreviewPosition={() => null} autoPlay isFavourite={false} selectedIds={new Set(selected)} {...spies} {...over}
        onSelectionChange={(ids, o) => { setSelected(ids); spies.onSelectionChange(ids, o); }}
      />
    );
  }
  const { container } = render(<ThemeProvider><AccessibilityProfileProvider initialProfileId="au4-tab-groups"><Host /></AccessibilityProfileProvider></ThemeProvider>);
  const column = (i: number) => container.querySelector(`[data-file-column="${i}"]`) as HTMLElement;
  const list = (i: number) => column(i).querySelector('[role="listbox"]') as HTMLElement;
  const row = (id: string) => container.querySelector(`[data-file-row="${id}"]`) as HTMLElement;
  const click = (id: string) => { fireEvent.mouseDown(row(id)); fireEvent.click(row(id), { detail: 1 }); };
  return { container, column, list, row, click, ...spies };
}

describe('the Files panel as columns', () => {
  it('a column for the places and for each open folder, the open row of each marked; the deepest is the tab stop', () => {
    const t = setup();
    expect([0, 1, 2].map((i) => t.list(i).getAttribute('aria-label'))).toEqual(['Favourites and folders', 'Files in Music', 'Files in Loops']);
    expect([...t.container.querySelectorAll('[data-open]')].map((r) => r.getAttribute('data-file-row'))).toEqual(['m', 'l']);
    expect([0, 1, 2].map((i) => t.list(i).tabIndex)).toEqual([-1, -1, 0]);
  });

  it('a folder opens from the column it is in; a file in a level above closes the deeper ones and is selected', () => {
    const t = setup();
    t.click('v');
    expect(t.onOpenFolder).toHaveBeenCalledWith(MUSIC.rows[1], 1);
    t.click('k');
    expect(t.onOpenFolder).toHaveBeenLastCalledWith(PLACES.rows[1], 0);
    expect(t.onGoTo).not.toHaveBeenCalled();
    // a press alone changes nothing: it may be a drag
    fireEvent.mouseDown(t.row('a'));
    expect(t.onGoTo).not.toHaveBeenCalled();
    fireEvent.dragStart(t.row('a'));
    expect(t.onDragStart.mock.calls[0][0]).toEqual(['a']);
    t.click('a');
    expect(t.onGoTo).toHaveBeenCalledWith(0);
    expect(t.onSelectionChange).toHaveBeenLastCalledWith(['a'], { preview: true });
  });

  it('← goes back a column and closes nothing; → goes into the one that is open; ↑ ↓ open no folder', () => {
    const t = setup();
    act(() => t.list(2).focus());
    fireEvent.keyDown(t.list(2), { key: 'ArrowLeft' });
    expect(document.activeElement).toBe(t.list(1));
    expect(t.list(1).tabIndex).toBe(0);
    fireEvent.keyDown(t.list(1), { key: 'ArrowRight' }); // its active row is the open folder
    expect(document.activeElement).toBe(t.list(2));
    fireEvent.keyDown(t.list(2), { key: 'ArrowLeft' });
    fireEvent.keyDown(t.list(1), { key: 'ArrowDown' });
    expect(t.row('v').hasAttribute('data-active')).toBe(true);
    expect(t.onOpenFolder).not.toHaveBeenCalled();
    expect(t.onGoTo).not.toHaveBeenCalled();
    fireEvent.keyDown(t.list(1), { key: 'Enter' });
    expect(t.onOpenFolder).toHaveBeenCalledWith(MUSIC.rows[1], 1);
    fireEvent.keyDown(t.list(0), { key: 'ArrowLeft' }); // nothing before the places
    expect(t.onGoTo).not.toHaveBeenCalled();
  });

  it('the preview is one thin strip along the foot, there before a file is chosen; its headphones switch auto-play (2026-12-01)', () => {
    const t = setup();
    const strip = t.container.querySelector('[data-file-preview]') as HTMLElement;
    expect(strip.dataset.filePreview).toBe('none');
    expect(t.container.querySelector('[data-file-columns] [data-file-preview]')).toBeNull();
    const listen = strip.querySelector('button[aria-pressed]') as HTMLElement;
    expect([listen.getAttribute('aria-label'), listen.getAttribute('aria-pressed')]).toEqual(['Play files as I select them', 'true']);
    fireEvent.click(listen);
    expect(t.onAutoPlayChange).toHaveBeenCalledWith(false);
    cleanup();
    const shown = setup({ preview: { id: 'elsewhere', name: 'x.wav', status: 'playing', duration: 2, peaks: [0.5, 1] } });
    expect(shown.container.querySelector('[data-file-preview="playing"] button[aria-label="Stop x.wav"]')).not.toBeNull();
  });

  it('a column’s edge drags its width, kept at the release; a double-click puts it back', () => {
    const t = setup({ columnWidths: [160] });
    expect([0, 1].map((i) => t.column(i).style.width)).toEqual(['160px', '220px']);
    const edge = t.column(1).querySelector('.file-browser__column-edge')!;
    fireEvent(edge, new MouseEvent('pointerdown', { bubbles: true, clientX: 400, button: 0 }));
    act(() => { document.dispatchEvent(new MouseEvent('pointermove', { clientX: 450 })); });
    expect(t.column(1).style.width).toBe('270px');
    expect(t.onColumnWidthsChange).not.toHaveBeenCalled();
    act(() => { document.dispatchEvent(new MouseEvent('pointerup', { clientX: 450 })); });
    expect(t.onColumnWidthsChange).toHaveBeenLastCalledWith([160, 270]);
    fireEvent.doubleClick(edge);
    expect(t.onColumnWidthsChange).toHaveBeenLastCalledWith([160, 220]);
  });

  it('a level still listing, and one that would not open, say so in their own column', () => {
    const t = setup({ columns: [PLACES, { ...MUSIC, rows: [], status: 'error', error: 'Nope' }, { ...LOOPS, rows: [], status: 'loading' }], rows: [], status: 'loading' });
    expect(t.column(1).textContent).toContain('Nope');
    expect(t.column(2).textContent).toContain('Loading…');
    fireEvent.click(t.column(1).querySelector('button')!);
    expect(t.onRetry).toHaveBeenCalledWith(1);
  });

  it('bringing a row into view scrolls its own list, never the columns sideways', () => {
    const into = vi.fn();
    const real = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = into;
    const t = setup();
    act(() => t.list(1).focus());
    fireEvent.keyDown(t.list(1), { key: 'ArrowDown' });
    Element.prototype.scrollIntoView = real;
    expect(into).not.toHaveBeenCalled();
  });

  it('the path bar is under the columns too, there (empty) before a folder is opened so nothing jumps', () => {
    const t = setup();
    const path = t.container.querySelector('nav[aria-label="Path"]') as HTMLElement;
    expect([...path.querySelectorAll('[data-path-step]')].map((s) => s.lastElementChild!.textContent)).toEqual(['Music', 'Loops']);
    cleanup();
    const top = setup({ trail: [], columns: [PLACES], rows: PLACES.rows });
    expect(top.container.querySelector('nav[aria-label="Path"]')!.children).toHaveLength(0);
  });

  it('a row’s menu says which column it is in', () => {
    const t = setup();
    fireEvent.contextMenu(t.row('v'), { clientX: 5, clientY: 6 });
    expect(t.onRowContextMenu).toHaveBeenCalledWith(MUSIC.rows[1], 5, 6, 1);
  });
});
