import React from 'react';
import { FileList, type FileListProps } from './FileList';
import { PreviewStrip } from './PreviewStrip';
import type { FileBrowserColumn, FileBrowserPreview, FileBrowserRow } from './types';

export const COLUMN_WIDTH = 220;
const COLUMN_MIN = 120;
const COLUMN_MAX = 480;

export interface FileBrowserColumnsProps extends Pick<FileListProps,
  'selectedIds' | 'onSelectionChange' | 'onAdd' | 'onDragStart' | 'onDragEnd' | 'onPreviewToggle' | 'onPreviewPlay'> {
  columns: FileBrowserColumn[];
  /** `depth` = the index in `columns` of the list the row is in */
  onOpenFolder: (row: FileBrowserRow, depth: number) => void;
  onGoTo: (trailIndex: number) => void;
  onRetry: (depth: number) => void;
  onRowContextMenu?: (row: FileBrowserRow, x: number, y: number, depth: number) => void;
  onAddFolder: () => void;
  emptyPlacesText: string;
  /** The last column is being searched */
  searching: boolean;
  preview: FileBrowserPreview | null;
  getPreviewPosition: () => number | null;
  onPreviewSeek: (id: string, seconds: number) => void;
  /** By depth; missing = COLUMN_WIDTH */
  widths: number[];
  onWidthsChange: (widths: number[]) => void;
  /** The last column's list: the search field's ↓ goes into it */
  lastListRef: React.RefObject<HTMLDivElement>;
}

/**
 * THE COLUMN VIEW (2026-12-01, "a pane for each level of folder", the
 * Finder's): the places stay put, then a column per open folder, scrolling
 * sideways, and the selected file's preview at the end. Clicking a folder
 * opens the next column and closes the deeper ones. The columns are ONE tab
 * stop, whichever was last used; → and Enter open a folder and go into it,
 * ← goes back a column and closes nothing. ↑ ↓ never open a folder: opening
 * one may ask the system for permission.
 */
export function FileBrowserColumns({
  columns, onOpenFolder, onGoTo, onRetry, onRowContextMenu, onAddFolder, emptyPlacesText, searching,
  preview, getPreviewPosition, onPreviewSeek, onPreviewToggle, selectedIds, onSelectionChange, widths, onWidthsChange, lastListRef, ...rest
}: FileBrowserColumnsProps) {
  const last = columns.length - 1;
  const rootRef = React.useRef<HTMLDivElement>(null);
  const scrollRef = React.useRef<HTMLDivElement>(null);
  const [used, setUsed] = React.useState<number | null>(null);
  const stop = Math.min(used ?? last, last);

  // → and Enter go into the column they open, once it is there
  const goInto = React.useRef<number | null>(null);
  const focusColumn = (depth: number) => {
    const column = rootRef.current?.querySelector<HTMLElement>(`[data-file-column="${depth}"]`);
    column?.querySelector<HTMLElement>('[role="listbox"]')?.focus();
    // (a focus alone leaves a half-hidden column where it is)
    column?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  };
  React.useLayoutEffect(() => {
    if (goInto.current === null) return;
    const depth = goInto.current;
    if (depth > last) return;
    goInto.current = null;
    focusColumn(depth);
  });

  // The deepest column, and the preview after it, are brought into view
  const lastId = columns[last]?.id;
  const inLast = !!preview && !!columns[last]?.rows.some((r) => r.id === preview.id);
  const showPreview = !!preview && (inLast || preview.status === 'playing');
  React.useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollLeft = el.scrollWidth;
  }, [lastId, showPreview]);

  const [drag, setDrag] = React.useState<{ depth: number; width: number } | null>(null);
  const widthOf = (depth: number) => (drag?.depth === depth ? drag.width : widths[depth] ?? COLUMN_WIDTH);
  const setWidth = (depth: number, width: number) => {
    const next = Array.from({ length: Math.max(widths.length, depth + 1) }, (_, i) => widths[i] ?? COLUMN_WIDTH);
    next[depth] = width;
    onWidthsChange(next);
  };
  const startResize = (depth: number, e: React.PointerEvent) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const from = e.clientX;
    const start = widthOf(depth);
    let width = start;
    const move = (ev: PointerEvent) => {
      width = Math.round(Math.max(COLUMN_MIN, Math.min(COLUMN_MAX, start + ev.clientX - from)));
      setDrag({ depth, width });
    };
    const up = () => {
      document.removeEventListener('pointermove', move);
      document.removeEventListener('pointerup', up);
      document.removeEventListener('pointercancel', up);
      setDrag(null);
      if (width !== start) setWidth(depth, width);
    };
    document.addEventListener('pointermove', move);
    document.addEventListener('pointerup', up);
    document.addEventListener('pointercancel', up);
  };

  const renderColumn = (column: FileBrowserColumn, depth: number) => {
    const above = depth < last;
    return (
      <div key={column.id ?? 'places'} className="file-browser__column" data-file-column={depth} style={{ width: widthOf(depth) }} onFocus={() => setUsed(depth)}>
        <FileList
          {...rest}
          folderId={column.id}
          label={column.id === null ? 'Favourites and folders' : `Files in ${column.name}`}
          rows={column.rows}
          status={column.status}
          error={column.error}
          onRetry={() => onRetry(depth)}
          emptyText={column.id === null ? emptyPlacesText : searching && !above ? 'No files match' : 'No audio files in this folder'}
          emptyAction={column.id === null ? { label: 'Add a folder…', onClick: onAddFolder } : undefined}
          selectedIds={selectedIds}
          onSelectionChange={(ids, options) => {
            // A file chosen in a level above closes the deeper ones; moving
            // over its folders does not
            const file = above && column.rows.some((r) => r.kind === 'audio' && ids.includes(r.id));
            if (file) onGoTo(column.trailIndex);
            onSelectionChange(ids, options);
          }}
          onOpenFolder={(row, into) => {
            if (into) goInto.current = depth + 1;
            if (into && row.id === column.openId) focusColumn(depth + 1);
            else onOpenFolder(row, depth);
          }}
          onUp={depth > 0 ? () => focusColumn(depth - 1) : undefined}
          onRowContextMenu={onRowContextMenu && ((row, x, y) => onRowContextMenu(row, x, y, depth))}
          onPreviewToggle={onPreviewToggle}
          preview={preview}
          openId={column.openId}
          above={above}
          tabIndex={depth === stop ? 0 : -1}
          ownFocus
          listRef={above ? undefined : lastListRef}
        />
        <div
          className="file-browser__column-edge"
          onPointerDown={(e) => startResize(depth, e)}
          onDoubleClick={() => setWidth(depth, COLUMN_WIDTH)}
        />
      </div>
    );
  };

  return (
    <div ref={rootRef} className="file-browser__columns" data-file-columns>
      {columns.slice(0, 1).map((c) => renderColumn(c, 0))}
      <div ref={scrollRef} className="file-browser__columns-scroll">
        {columns.slice(1).map((c, i) => renderColumn(c, i + 1))}
        {showPreview && preview && (
          <div className="file-browser__preview-pane" data-file-preview-pane>
            <span className="file-browser__here" title={preview.name}>{preview.name}</span>
            <PreviewStrip large preview={preview} getPosition={getPreviewPosition} onToggle={onPreviewToggle} onSeek={onPreviewSeek} />
          </div>
        )}
      </div>
    </div>
  );
}
