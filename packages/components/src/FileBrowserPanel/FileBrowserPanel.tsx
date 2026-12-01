import React from 'react';
import { useTheme } from '../ThemeProvider';
import { isLightColour } from '../utils/isLightColour';
import { Icon } from '../Icon';
import { GhostButton } from '../GhostButton';
import { SearchField } from '../SearchField';
import { FileList } from './FileList';
import { FileBrowserColumns } from './FileBrowserColumns';
import { PreviewStrip } from './PreviewStrip';
import type { FileBrowserColumn, FileBrowserPreview, FileBrowserRow } from './types';
import './FileBrowserPanel.css';

export type { FileBrowserColumn, FileBrowserPreview, FileBrowserRow } from './types';

/**
 * THE FILES PANEL (2026-11-30, "a local file browser panel"): the audio on
 * this computer, a folder at a time — the places first, then whatever is
 * opened — with a search of the folder shown and a preview along the foot.
 * Presentational: the host lists, reads, plays and imports.
 *
 * The list is ONE tab stop. ↑ ↓ move and select (Shift extends, ⌘A takes
 * every file), Enter opens a folder or adds the selected files, → opens a
 * folder or plays a file from its start (Escape stops it), ← and Backspace go up. Space is not taken: it is
 * the project's Play wherever the focus is.
 *
 * In the bottom dock, wide and short, it is COLUMNS (2026-12-01,
 * FileBrowserColumns) where there is room for them.
 */
export interface FileBrowserPanelProps {
  /** From the place down to the folder shown; empty = the places */
  trail: Array<{ id: string; name: string }>;
  rows: FileBrowserRow[];
  status: 'loading' | 'ready' | 'error';
  /** Why the folder would not open */
  error?: string;
  /** `depth` = the column, in the column view */
  onRetry: (depth?: number) => void;
  query: string;
  onQueryChange: (query: string) => void;
  selectedIds: ReadonlySet<string>;
  onSelectionChange: (ids: string[], options: { preview: boolean }) => void;
  /** `depth` = the column the row is in; absent = the folder shown */
  onOpenFolder: (row: FileBrowserRow, depth?: number) => void;
  /** To a step of the trail; -1 = the places */
  onGoTo: (trailIndex: number) => void;
  /** Add these files to the project */
  onAdd: (ids: string[]) => void;
  onAddFolder: () => void;
  /** Star or unstar the folder shown */
  onToggleFavourite: () => void;
  /** The folder shown is a favourite */
  isFavourite: boolean;
  onRowContextMenu?: (row: FileBrowserRow, x: number, y: number, depth?: number) => void;
  onDragStart?: (ids: string[], e: React.DragEvent) => void;
  onDragEnd?: () => void;
  preview: FileBrowserPreview | null;
  /** Seconds into the previewed file, read each frame while it plays */
  getPreviewPosition: () => number | null;
  onPreviewToggle: (id: string) => void;
  /** From the beginning, whether or not it is playing */
  onPreviewPlay: (id: string) => void;
  onPreviewSeek: (id: string, seconds: number) => void;
  autoPlay: boolean;
  onAutoPlayChange: (on: boolean) => void;
  /** What an empty list of places says */
  emptyPlacesText?: string;
  /** 'columns' = a column per open folder, where there is room (the drawer) */
  layout?: 'list' | 'columns';
  /** The open levels, the places first; the column view's */
  columns?: FileBrowserColumn[];
  columnWidths?: number[];
  onColumnWidthsChange?: (widths: number[]) => void;
  className?: string;
}

/** Narrower than this, a panel beside others in the drawer is the list */
export const COLUMNS_MIN_WIDTH = 480;

export function FileBrowserPanel({
  trail, rows, status, error, onRetry, query, onQueryChange, selectedIds, onSelectionChange,
  onOpenFolder, onGoTo, onAdd, onAddFolder, onToggleFavourite, isFavourite, onRowContextMenu, onDragStart, onDragEnd,
  preview, getPreviewPosition, onPreviewToggle, onPreviewPlay, onPreviewSeek, autoPlay, onAutoPlayChange,
  emptyPlacesText = 'Add a folder to see the audio in it', layout = 'list', columns, columnWidths = [], onColumnWidthsChange, className = '',
}: FileBrowserPanelProps) {
  const { theme } = useTheme();
  const listRef = React.useRef<HTMLDivElement>(null);
  const rootRef = React.useRef<HTMLDivElement>(null);
  const atPlaces = trail.length === 0;
  const folderId = atPlaces ? null : trail[trail.length - 1].id;

  const [narrow, setNarrow] = React.useState(false);
  React.useLayoutEffect(() => {
    const el = rootRef.current;
    if (!el || layout !== 'columns' || typeof ResizeObserver === 'undefined') return;
    const measure = () => { const w = el.clientWidth; if (w > 0) setNarrow(w < COLUMNS_MIN_WIDTH); };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [layout]);
  const wide = layout === 'columns' && !!columns && !narrow;

  const upLabel = `Up to ${trail.length > 1 ? trail[trail.length - 2].name : 'Folders'}`;
  const starButton = (
    <span className="file-browser__star" data-on={isFavourite ? '' : undefined}>
      <GhostButton size="compact" icon={isFavourite ? 'star-filled' : 'star'} ariaLabel={isFavourite ? 'Remove from favourites' : 'Add to favourites'} onClick={onToggleFavourite} />
    </span>
  );
  const addFolderButton = <GhostButton size="compact" icon="plus" ariaLabel="Add a folder" onClick={onAddFolder} />;
  const searchField = (
    <SearchField
      value={query}
      onChange={onQueryChange}
      onClear={() => onQueryChange('')}
      placeholder="Search this folder"
      fullWidth
      inputProps={{
        onKeyDown: (e) => {
          if (e.key !== 'ArrowDown') return;
          e.preventDefault();
          listRef.current?.focus();
        },
      }}
    />
  );
  // THE PATH BAR (2026-12-01, "we need breadcrumb back. Look at macOS's path
  // thing at the bottom"): every folder from the place down to this one, as
  // the Finder's — each above this one a click back to it
  const pathBar = (
    <nav className="file-browser__path" aria-label="Path">
      {trail.map((step, i) => {
        const content = <><Icon name="folder" size={14} /><span>{step.name}</span></>;
        return (
          <React.Fragment key={step.id}>
            {i > 0 && <span className="file-browser__path-next" aria-hidden="true">›</span>}
            {i < trail.length - 1
              ? <button type="button" className="file-browser__path-step" data-path-step title={step.name} onClick={() => onGoTo(i)}>{content}</button>
              : <span className="file-browser__path-step" data-path-step aria-current="location" title={step.name}>{content}</span>}
          </React.Fragment>
        );
      })}
    </nav>
  );
  const foot = (
    <div className="file-browser__foot">
      <PreviewStrip preview={preview} getPosition={getPreviewPosition} onToggle={onPreviewToggle} onSeek={onPreviewSeek} autoPlay={autoPlay} onAutoPlayChange={onAutoPlayChange} />
    </div>
  );

  return (
    <div
      ref={rootRef}
      className={`file-browser ${wide ? 'file-browser--columns ' : ''}${className}`}
      data-file-browser
      role="region"
      aria-label="Files"
      style={{
        '--fb-bg': theme.background.surface.default,
        colorScheme: isLightColour(theme.background.surface.default) ? 'light' : 'dark',
        '--fb-text': theme.foreground.text.primary,
        '--fb-text-secondary': theme.foreground.text.secondary,
        '--fb-icon': theme.foreground.icon.primary,
        '--fb-border': theme.border.default,
        '--fb-hover': theme.background.surface.hover,
        '--fb-accent': theme.accent.primary,
        '--fb-on-accent': theme.foreground.text.inverse,
        '--fb-selected': `color-mix(in srgb, ${theme.accent.primary} 18%, transparent)`,
        '--fb-selected-focus': `color-mix(in srgb, ${theme.accent.primary} 32%, transparent)`,
      } as React.CSSProperties}
    >
      {wide ? (
        <>
          <div className="file-browser__head">
            {addFolderButton}
            <span className="file-browser__here file-browser__head-name">{atPlaces ? 'Folders' : trail[trail.length - 1].name}</span>
            {!atPlaces && starButton}
            <span className="file-browser__head-space" />
            {!atPlaces && <div className="file-browser__head-search">{searchField}</div>}
          </div>
          <FileBrowserColumns
            columns={columns}
            selectedIds={selectedIds}
            onSelectionChange={onSelectionChange}
            onOpenFolder={onOpenFolder}
            onGoTo={onGoTo}
            onRetry={onRetry}
            onAdd={onAdd}
            onAddFolder={onAddFolder}
            onRowContextMenu={onRowContextMenu}
            onDragStart={onDragStart}
            onDragEnd={onDragEnd}
            emptyPlacesText={emptyPlacesText}
            searching={query.trim() !== ''}
            preview={preview}
            onPreviewToggle={onPreviewToggle}
            onPreviewPlay={onPreviewPlay}
            widths={columnWidths}
            onWidthsChange={(w) => onColumnWidthsChange?.(w)}
            lastListRef={listRef}
          />
          {foot}
          {pathBar}
        </>
      ) : (
        <>
          <div className="file-browser__head">
            {/* THE ARROW IS THE WAY UP (2026-12-01, "do we need the arrow AND the
                breadcrumb?"): the parent's name beside it did the same thing, cut
                short; it is the arrow's tooltip now, and the folder's own name has
                the row */}
            {!atPlaces && (
              <span className="file-browser__up" title={upLabel}>
                <GhostButton size="compact" icon="chevron-left" ariaLabel={upLabel} onClick={() => onGoTo(trail.length - 2)} />
              </span>
            )}
            <span className="file-browser__trail">
              <span className="file-browser__here" title={atPlaces ? undefined : trail[trail.length - 1].name}>{atPlaces ? 'Folders' : trail[trail.length - 1].name}</span>
            </span>
            {!atPlaces && starButton}
            {atPlaces && addFolderButton}
          </div>
          {!atPlaces && <div className="file-browser__search">{searchField}</div>}
          <FileList
            folderId={folderId}
            label={atPlaces ? 'Favourites and folders' : `Files in ${trail[trail.length - 1].name}`}
            rows={rows}
            status={status}
            error={error}
            onRetry={() => onRetry()}
            emptyText={query.trim() && !atPlaces ? 'No files match' : atPlaces ? emptyPlacesText : 'No audio files in this folder'}
            emptyAction={atPlaces ? { label: 'Add a folder…', onClick: onAddFolder } : undefined}
            selectedIds={selectedIds}
            onSelectionChange={onSelectionChange}
            onOpenFolder={(row) => onOpenFolder(row)}
            onUp={atPlaces ? undefined : () => onGoTo(trail.length - 2)}
            onAdd={onAdd}
            onRowContextMenu={onRowContextMenu}
            onDragStart={onDragStart}
            onDragEnd={onDragEnd}
            onPreviewToggle={onPreviewToggle}
            onPreviewPlay={onPreviewPlay}
            preview={preview}
            listRef={listRef}
          />
          {!atPlaces && foot}
          {!atPlaces && pathBar}
        </>
      )}
    </div>
  );
}
