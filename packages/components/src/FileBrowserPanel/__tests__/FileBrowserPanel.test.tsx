import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { ThemeProvider } from '../../ThemeProvider/ThemeProvider';
import { AccessibilityProfileProvider } from '../../contexts/AccessibilityProfileContext';
import { FileBrowserPanel, type FileBrowserPanelProps, type FileBrowserRow } from '../FileBrowserPanel';

afterEach(cleanup);

const ROWS: FileBrowserRow[] = [
  { id: 'd', name: 'Loops', kind: 'folder' },
  { id: 'a', name: 'a.wav', kind: 'audio', detail: '4.2 MB' },
  { id: 'b', name: 'b.wav', kind: 'audio' },
  { id: 'c', name: 'c.wav', kind: 'audio' },
];

function setup(over: Partial<FileBrowserPanelProps> = {}) {
  const spies = {
    onRetry: vi.fn(), onQueryChange: vi.fn(), onSelectionChange: vi.fn(), onOpenFolder: vi.fn(), onGoTo: vi.fn(), onAdd: vi.fn(),
    onAddFolder: vi.fn(), onRowContextMenu: vi.fn(), onDragStart: vi.fn(), onPreviewToggle: vi.fn(), onPreviewPlay: vi.fn(), onPreviewSeek: vi.fn(), onAutoPlayChange: vi.fn(), onToggleFavourite: vi.fn(),
  };
  function Host() {
    const [selected, setSelected] = React.useState<string[]>([]);
    return (
      <FileBrowserPanel
        trail={[{ id: 'm', name: 'Music' }, { id: 's', name: 'Samples' }]} rows={ROWS} status="ready" query="" preview={null}
        getPreviewPosition={() => null} autoPlay isFavourite={false} selectedIds={new Set(selected)} {...spies} {...over}
        onSelectionChange={(ids, o) => { setSelected(ids); spies.onSelectionChange(ids, o); }}
      />
    );
  }
  const { container } = render(<ThemeProvider><AccessibilityProfileProvider initialProfileId="au4-tab-groups"><Host /></AccessibilityProfileProvider></ThemeProvider>);
  const list = container.querySelector('[role="listbox"]') as HTMLElement;
  const row = (id: string) => container.querySelector(`[data-file-row="${id}"]`) as HTMLElement;
  const click = (id: string, init: MouseEventInit = {}) => { fireEvent.mouseDown(row(id), init); fireEvent.click(row(id), { detail: 1, ...init }); };
  const key = (k: string, init: KeyboardEventInit = {}) => fireEvent.keyDown(list, { key: k, ...init });
  return { container, list, row, click, key, ...spies };
}

describe('FileBrowserPanel', () => {
  it('a press selects without a preview (it may be a drag); the click previews; a folder opens', () => {
    const t = setup();
    fireEvent.mouseDown(t.row('a'));
    expect(t.onSelectionChange).toHaveBeenLastCalledWith(['a'], { preview: false });
    fireEvent.click(t.row('a'), { detail: 1 });
    expect(t.onSelectionChange).toHaveBeenLastCalledWith(['a'], { preview: true });
    t.click('d');
    expect(t.onOpenFolder).toHaveBeenCalledWith(ROWS[0]);
  });

  it('Shift+click takes the range, Cmd+click toggles, Cmd+A takes every file and no folder', () => {
    const t = setup();
    t.click('a'); t.click('c', { shiftKey: true });
    expect(t.onSelectionChange).toHaveBeenLastCalledWith(['a', 'b', 'c'], { preview: false });
    t.click('b', { metaKey: true });
    expect(t.onSelectionChange).toHaveBeenLastCalledWith(['a', 'c'], { preview: false });
    t.key('a', { metaKey: true });
    expect(t.onSelectionChange).toHaveBeenLastCalledWith(['a', 'b', 'c'], { preview: false });
  });

  it('the arrows walk and preview; Shift extends; Enter opens a folder or adds the selection', () => {
    const t = setup();
    act(() => t.list.focus());
    t.key('ArrowDown');
    expect(t.onSelectionChange).toHaveBeenLastCalledWith(['d'], { preview: false });
    t.key('Enter');
    expect(t.onOpenFolder).toHaveBeenCalledWith(ROWS[0]);
    t.key('ArrowDown');
    expect(t.onSelectionChange).toHaveBeenLastCalledWith(['a'], { preview: true });
    t.key('ArrowDown', { shiftKey: true });
    expect(t.onSelectionChange).toHaveBeenLastCalledWith(['a', 'b'], { preview: false });
    t.key('Enter');
    expect(t.onAdd).toHaveBeenCalledWith(['a', 'b']);
  });

  it('→ plays a file, ← goes up, and its keys never reach the app; Space does', () => {
    const t = setup();
    const heard = vi.fn();
    const listen = (e: KeyboardEvent) => heard(e.key);
    document.addEventListener('keydown', listen);
    t.click('a');
    for (const k of ['ArrowRight', 'ArrowLeft', 'Enter', ' ']) t.key(k);
    document.removeEventListener('keydown', listen);
    expect(t.onPreviewPlay).toHaveBeenCalledWith('a');
    expect(t.onGoTo).toHaveBeenCalledWith(0);
    expect(heard.mock.calls.map((c) => c[0])).toEqual([' ']);
  });

  it('→ plays from the start each time, playing or not, and not over and over while held; Escape stops it (2026-12-01)', () => {
    const playing = { id: 'a', name: 'a.wav', status: 'playing' as const, duration: 2, peaks: [1, 1] };
    const t = setup({ preview: playing });
    const heard = vi.fn();
    const listen = (e: KeyboardEvent) => heard(e.key);
    document.addEventListener('keydown', listen);
    t.click('a');
    t.key('ArrowRight'); t.key('ArrowRight');
    expect(t.onPreviewPlay).toHaveBeenCalledTimes(2);
    t.key('ArrowRight', { repeat: true });
    expect(t.onPreviewPlay).toHaveBeenCalledTimes(2);
    expect(t.onPreviewToggle).not.toHaveBeenCalled();
    t.key('Escape');
    expect(t.onPreviewToggle).toHaveBeenCalledWith('a');
    expect(heard).not.toHaveBeenCalled();
    cleanup();
    const quiet = setup();
    quiet.key('Escape'); // nothing playing: the app's
    document.removeEventListener('keydown', listen);
    expect(heard).toHaveBeenCalledWith('Escape');
  });

  it('a double-click adds the file; a drag carries the selection, or the row alone outside it', () => {
    const t = setup();
    fireEvent.doubleClick(t.row('b'));
    expect(t.onAdd).toHaveBeenCalledWith(['b']);
    t.click('a'); t.click('b', { shiftKey: true });
    fireEvent.dragStart(t.row('a'));
    expect(t.onDragStart.mock.calls[0][0]).toEqual(['a', 'b']);
    fireEvent.dragStart(t.row('c'));
    expect(t.onDragStart.mock.calls[1][0]).toEqual(['c']);
    expect(t.row('d').getAttribute('draggable')).toBe('false');
  });

  it('the preview strip plays from where it is pressed and says what it cannot read', () => {
    const t = setup({ preview: { id: 'a', name: 'a.wav', status: 'ready', duration: 10, peaks: [0.2, 1] } });
    const wave = t.container.querySelector('[role="slider"]') as HTMLElement;
    wave.getBoundingClientRect = () => ({ left: 100, width: 200 }) as DOMRect;
    fireEvent(wave, new MouseEvent('pointerdown', { bubbles: true, clientX: 150, button: 0 }));
    expect(t.onPreviewSeek).toHaveBeenCalledWith('a', 2.5);
    const bad = setup({ preview: { id: 'a', name: 'a.wav', status: 'error', duration: 0, peaks: [] } });
    expect(bad.container.textContent).toContain('This file could not be read as audio');
  });

  it('a favourite’s row wears a star that is only a marker; the star inside the folder is what changes it', () => {
    const rows: FileBrowserRow[] = [{ ...ROWS[0], favourite: true }, { id: 'e', name: 'Vox', kind: 'folder', favourite: false }, ROWS[1]];
    const t = setup({ rows, isFavourite: true });
    const star = t.row('d').querySelector('[data-row-star]') as HTMLElement;
    fireEvent.mouseDown(star); fireEvent.click(star, { detail: 1 });
    expect(t.onToggleFavourite).not.toHaveBeenCalled();
    expect(t.onOpenFolder).toHaveBeenCalledWith(rows[0]);
    expect(t.container.querySelectorAll('[data-row-star]')).toHaveLength(1);
    fireEvent.click(t.container.querySelector('button[aria-label="Remove from favourites"]')!);
    expect(t.onToggleFavourite).toHaveBeenCalledTimes(1);
  });

  it('the favourites list itself needs no stars', () => {
    const t = setup({ trail: [], rows: [{ id: 'f', name: 'Loops', kind: 'place', group: 'Favourites', favourite: true }] });
    expect(t.container.querySelector('[data-row-star]')).toBeNull();
  });

  it('groups rows under their headings, the arrows walking straight through', () => {
    const t = setup({ trail: [], rows: [
      { id: 'f', name: 'Loops', kind: 'place', group: 'Favourites', favourite: true }, { id: 'm', name: 'Music', kind: 'place', group: 'Folders', favourite: false },
    ] });
    expect([...t.container.querySelectorAll('[role="group"]')].map((g) => g.getAttribute('aria-label'))).toEqual(['Favourites', 'Folders']);
    t.key('ArrowDown'); t.key('ArrowDown');
    expect(t.onSelectionChange).toHaveBeenLastCalledWith(['m'], { preview: false });
  });

  it('the header is the way up, the folder\'s name and its star: the arrow says where it goes, and no parent name repeats it (2026-12-01)', () => {
    const t = setup();
    const up = t.container.querySelector('button[aria-label="Up to Music"]') as HTMLElement;
    expect((up.parentElement as HTMLElement).title).toBe('Up to Music');
    fireEvent.click(up);
    expect(t.onGoTo).toHaveBeenCalledWith(0);
    expect(t.container.querySelector('.file-browser__trail')!.textContent).toBe('Samples');
    expect(t.container.querySelector('.file-browser__head')!.textContent).not.toContain('Music');
    // one way up: the arrow, and the star (2026-12-01: a home icon beside it was a second "back")
    expect([...t.container.querySelectorAll('.file-browser__head button')].map((b) => b.getAttribute('aria-label'))).toEqual(['Up to Music', 'Add to favourites']);
    cleanup();
    const top = setup({ trail: [{ id: 'm', name: 'Music' }] });
    expect(top.container.querySelector('button[aria-label="Up to Folders"]')).not.toBeNull();
  });

  it('the path runs along the foot, the Finder\'s: every folder down to this one, each above it a way back (2026-12-01)', () => {
    const t = setup({ trail: [{ id: 'm', name: 'Music' }, { id: 's', name: 'Samples' }, { id: 'k', name: 'Kicks' }] });
    const path = t.container.querySelector('nav[aria-label="Path"]') as HTMLElement;
    const steps = [...path.querySelectorAll('[data-path-step]')];
    expect(steps.map((s) => [s.lastElementChild!.textContent, s.tagName, s.getAttribute('aria-current')])).toEqual([
      ['Music', 'BUTTON', null], ['Samples', 'BUTTON', null], ['Kicks', 'SPAN', 'location'],
    ]);
    fireEvent.click(steps[0]);
    expect(t.onGoTo).toHaveBeenLastCalledWith(0);
    fireEvent.click(steps[1]);
    expect(t.onGoTo).toHaveBeenLastCalledWith(1);
    // it is the panel's last row
    expect(t.container.querySelector('[data-file-browser]')!.lastElementChild).toBe(path);
    cleanup();
    expect(setup({ trail: [], rows: [] }).container.querySelector('nav[aria-label="Path"]')).toBeNull();
  });

  it('an error offers Try again; no places offers Add a folder', () => {
    const t = setup({ status: 'error', error: 'Nope', rows: [] });
    fireEvent.click([...t.container.querySelectorAll('button')].find((b) => b.textContent === 'Try again')!);
    expect(t.onRetry).toHaveBeenCalled();
    const empty = setup({ trail: [], rows: [] });
    fireEvent.click([...empty.container.querySelectorAll('button')].find((b) => b.textContent === 'Add a folder…')!);
    expect(empty.onAddFolder).toHaveBeenCalled();
  });
});
