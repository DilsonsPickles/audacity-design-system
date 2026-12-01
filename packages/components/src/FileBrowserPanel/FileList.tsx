import React from 'react';
import { Icon } from '../Icon';
import { Button } from '../Button';
import type { FileBrowserPreview, FileBrowserRow } from './types';

export interface FileListProps {
  /** What is listed; the list starts over when it changes */
  folderId: string | null;
  label: string;
  rows: FileBrowserRow[];
  status: 'loading' | 'ready' | 'error';
  error?: string;
  onRetry: () => void;
  /** What an empty list says */
  emptyText: string;
  /** A button under the empty text */
  emptyAction?: { label: string; onClick: () => void };
  selectedIds: ReadonlySet<string>;
  onSelectionChange: (ids: string[], options: { preview: boolean }) => void;
  /** `into`: by → or Enter, so the focus goes where it opens */
  onOpenFolder: (row: FileBrowserRow, into: boolean) => void;
  /** ← and Backspace; absent at the top */
  onUp?: () => void;
  onAdd: (ids: string[]) => void;
  onRowContextMenu?: (row: FileBrowserRow, x: number, y: number) => void;
  onDragStart?: (ids: string[], e: React.DragEvent) => void;
  onDragEnd?: () => void;
  onPreviewToggle: (id: string) => void;
  /** From the beginning, whether or not it is playing */
  onPreviewPlay: (id: string) => void;
  preview: FileBrowserPreview | null;
  /** The row whose folder is open beside this list */
  openId?: string;
  /** A level above the folder shown: a press selects nothing (choosing a file
   *  here closes the deeper levels, which a drag must not) */
  above?: boolean;
  tabIndex?: number;
  /** A column: the active row's outline is the focus, not a frame round the list */
  ownFocus?: boolean;
  listRef?: React.RefObject<HTMLDivElement>;
  className?: string;
}

/** One folder's rows: the side docks' whole list, and each column of the
 *  wide view (2026-12-01, taken out of FileBrowserPanel as it was). */
export function FileList({
  folderId, label, rows, status, error, onRetry, emptyText, emptyAction, selectedIds, onSelectionChange, onOpenFolder, onUp, onAdd,
  onRowContextMenu, onDragStart, onDragEnd, onPreviewToggle, onPreviewPlay, preview, openId, above = false, tabIndex = 0, ownFocus = false, listRef: given, className = '',
}: FileListProps) {
  const own = React.useRef<HTMLDivElement>(null);
  const listRef = given ?? own;
  const domId = React.useId();
  const anchorRef = React.useRef<string | null>(null);
  const [activeId, setActiveId] = React.useState<string | null>(null);
  const atPlaces = folderId === null;
  const active = rows.find((r) => r.id === activeId) ?? rows.find((r) => selectedIds.has(r.id)) ?? rows.find((r) => r.id === openId) ?? rows[0];

  // Into another folder: the list starts over, and keeps the focus if it had it
  React.useEffect(() => { anchorRef.current = null; setActiveId(null); }, [folderId]);
  React.useEffect(() => {
    // Up and down alone: scrollIntoView would also scroll the columns
    // sideways, back to a level above as soon as it had been listed
    const list = listRef.current;
    const row = active && list?.querySelector<HTMLElement>(`[data-file-row="${CSS.escape(active.id)}"]`);
    if (!list || !row) return;
    const box = list.getBoundingClientRect();
    const at = row.getBoundingClientRect();
    if (at.top < box.top) list.scrollTop -= box.top - at.top;
    else if (at.bottom > box.bottom) list.scrollTop += at.bottom - box.bottom;
  }, [active?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const audio = rows.filter((r) => r.kind === 'audio');
  const chosen = () => audio.filter((r) => selectedIds.has(r.id)).map((r) => r.id);

  const selectTo = (row: FileBrowserRow) => {
    const from = Math.max(0, rows.findIndex((r) => r.id === (anchorRef.current ?? active?.id)));
    const to = rows.findIndex((r) => r.id === row.id);
    const range = rows.slice(Math.min(from, to), Math.max(from, to) + 1).filter((r) => r.kind === 'audio').map((r) => r.id);
    onSelectionChange(range, { preview: false });
  };
  const selectOnly = (row: FileBrowserRow, withPreview: boolean) => {
    anchorRef.current = row.id;
    onSelectionChange([row.id], { preview: withPreview && row.kind === 'audio' });
  };

  const press = (row: FileBrowserRow, e: React.MouseEvent) => {
    if (e.button !== 0) return;
    setActiveId(row.id);
    if (above) return;
    if (e.shiftKey && row.kind === 'audio') { selectTo(row); return; }
    if ((e.metaKey || e.ctrlKey) && row.kind === 'audio') {
      const next = new Set(chosen());
      if (next.has(row.id)) next.delete(row.id); else next.add(row.id);
      anchorRef.current = row.id;
      onSelectionChange([...next], { preview: false });
      return;
    }
    // A press on one of several selected files may be the start of a drag
    if (!selectedIds.has(row.id)) selectOnly(row, false);
  };
  const click = (row: FileBrowserRow, e: React.MouseEvent) => {
    if (e.detail > 1 || (!above && (e.shiftKey || e.metaKey || e.ctrlKey))) return;
    if (row.kind === 'audio') selectOnly(row, true); else onOpenFolder(row, false);
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    const take = () => { e.preventDefault(); e.stopPropagation(); };
    const mod = e.metaKey || e.ctrlKey;
    if (mod && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'a') {
      take();
      onSelectionChange(audio.map((r) => r.id), { preview: false });
      return;
    }
    if (mod || e.altKey) return;
    if ((e.key === 'ArrowLeft' || e.key === 'Backspace') && !e.shiftKey) {
      take();
      onUp?.();
      return;
    }
    // Escape stops a preview; with none playing it is the app's
    if (e.key === 'Escape' && preview?.status === 'playing') {
      take();
      onPreviewToggle(preview.id);
      return;
    }
    if (!active) return;
    const index = rows.indexOf(active);
    const to = e.key === 'ArrowDown' ? index + 1 : e.key === 'ArrowUp' ? index - 1 : e.key === 'Home' ? 0 : e.key === 'End' ? rows.length - 1 : null;
    if (to !== null) {
      take();
      const row = rows[Math.max(0, Math.min(rows.length - 1, to))];
      const first = !activeId && !selectedIds.has(active.id) && active.id !== openId && e.key === 'ArrowDown';
      const next = first ? active : row;
      if (e.shiftKey) { anchorRef.current ??= active.id; setActiveId(next.id); selectTo(next); return; }
      setActiveId(next.id);
      selectOnly(next, true);
    } else if (e.key === 'Enter') {
      take();
      if (active.kind !== 'audio') { onOpenFolder(active, true); return; }
      const ids = chosen();
      onAdd(ids.includes(active.id) ? ids : [active.id]);
    } else if (e.key === 'ArrowRight' && !e.shiftKey) {
      take();
      // Ableton's (2026-12-01): → starts it over, playing or not
      if (active.kind !== 'audio') onOpenFolder(active, true);
      else if (!e.repeat) onPreviewPlay(active.id);
    } else if ((e.key === 'F10' && e.shiftKey) || e.key === 'ContextMenu') {
      take();
      const rect = listRef.current?.querySelector(`[data-file-row="${CSS.escape(active.id)}"]`)?.getBoundingClientRect();
      if (rect) onRowContextMenu?.(active, rect.left + 24, rect.bottom);
    }
  };

  const rowIndex = React.useMemo(() => new Map(rows.map((r, i) => [r.id, i])), [rows]);
  const rowDomId = (id: string) => `${domId}-${rowIndex.get(id)}`;
  // Runs of rows under one heading, in order
  const groups = rows.reduce<Array<{ name?: string; rows: FileBrowserRow[] }>>((all, row) => {
    const last = all[all.length - 1];
    if (last && last.name === row.group) last.rows.push(row); else all.push({ name: row.group, rows: [row] });
    return all;
  }, []);
  const renderRow = (row: FileBrowserRow) => (
    <div
      key={row.id}
      id={rowDomId(row.id)}
      role="option"
      aria-selected={selectedIds.has(row.id)}
      className="file-browser__row"
      data-file-row={row.id}
      data-kind={row.kind}
      data-open={row.id === openId ? '' : undefined}
      data-active={active?.id === row.id ? '' : undefined}
      draggable={row.kind === 'audio' && !!onDragStart}
      onDragStart={(e) => {
        const ids = chosen();
        onDragStart?.(ids.includes(row.id) ? ids : [row.id], e);
      }}
      onDragEnd={onDragEnd}
      onMouseDown={(e) => press(row, e)}
      onClick={(e) => click(row, e)}
      onDoubleClick={() => { if (row.kind === 'audio') onAdd([row.id]); }}
      onContextMenu={(e) => {
        if (!onRowContextMenu) return;
        e.preventDefault();
        e.stopPropagation();
        setActiveId(row.id);
        if (!above && !selectedIds.has(row.id)) selectOnly(row, false);
        onRowContextMenu(row, e.clientX, e.clientY);
      }}
    >
      <span className="file-browser__glyph" aria-hidden="true">
        <Icon name={row.kind !== 'audio' ? 'folder' : preview?.id === row.id && preview.status === 'playing' ? 'volume' : 'waveform'} size={16} />
      </span>
      <span className="file-browser__name" title={row.name}>{row.name}</span>
      {row.detail && <span className="file-browser__detail">{row.detail}</span>}
      {/* A MARKER, never a button ("too easy to un-favourite a folder"): the
          star inside the folder, and the row menu, are what change it */}
      {row.favourite && !atPlaces && (
        <span className="file-browser__row-star" data-row-star role="img" aria-label="Favourite"><Icon name="star-filled" size={16} /></span>
      )}
      {row.kind !== 'audio' && <span className="file-browser__open" aria-hidden="true"><Icon name="chevron-right" size={16} /></span>}
    </div>
  );
  const note = status === 'loading' ? 'Loading…' : status === 'error' || rows.length > 0 ? null : emptyText;

  return (
    <div
      ref={listRef}
      className={`file-browser__list ${className}`}
      role="listbox"
      aria-multiselectable="true"
      aria-label={label}
      aria-activedescendant={active ? rowDomId(active.id) : undefined}
      aria-busy={status === 'loading'}
      tabIndex={tabIndex}
      data-no-focus-frame={ownFocus && rows.length > 0 ? '' : undefined}
      onKeyDown={onKeyDown}
    >
      {status !== 'error' && groups.map((g) => (
        <div key={g.name ?? ''} role="group" aria-label={g.name}>
          {g.name && <div className="file-browser__group" aria-hidden="true">{g.name}</div>}
          {g.rows.map(renderRow)}
        </div>
      ))}
      {note && (
        <div className="file-browser__note" role="status">
          <span>{note}</span>
          {emptyAction && status === 'ready' && <Button variant="secondary" size="default" onClick={emptyAction.onClick}>{emptyAction.label}</Button>}
        </div>
      )}
      {status === 'error' && (
        <div className="file-browser__note" role="alert">
          <span>{error}</span>
          <Button variant="secondary" size="default" onClick={onRetry}>Try again</Button>
        </div>
      )}
    </div>
  );
}
