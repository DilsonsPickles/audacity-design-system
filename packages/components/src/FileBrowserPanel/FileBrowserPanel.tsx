import React from 'react';
import { useTheme } from '../ThemeProvider';
import { Icon } from '../Icon';
import { GhostButton } from '../GhostButton';
import { Button } from '../Button';
import { SearchField } from '../SearchField';
import { LabeledCheckbox } from '../LabeledCheckbox';
import './FileBrowserPanel.css';

/**
 * THE FILES PANEL (2026-11-30, "a local file browser panel"): the audio on
 * this computer, a folder at a time — the places first, then whatever is
 * opened — with a search of the folder shown and a preview along the foot.
 * Presentational: the host lists, reads, plays and imports.
 *
 * The list is ONE tab stop. ↑ ↓ move and select (Shift extends, ⌘A takes
 * every file), Enter opens a folder or adds the selected files, → opens a
 * folder or plays a file, ← and Backspace go up. Space is not taken: it is
 * the project's Play wherever the focus is.
 */
export interface FileBrowserRow {
  id: string;
  name: string;
  kind: 'place' | 'folder' | 'audio';
  /** The quiet text at the row's end (a file's size) */
  detail?: string;
  /** A folder that can be starred, and whether it is (2026-11-30, "let me
   *  set 'favourite folders'") — absent = it cannot be */
  favourite?: boolean;
  /** The heading it sits under; rows of a group follow one another */
  group?: string;
}

export interface FileBrowserPreview {
  /** The file in the strip */
  id: string;
  name: string;
  status: 'loading' | 'ready' | 'playing' | 'error';
  duration: number;
  /** 0–1 heights, evenly along the file */
  peaks: number[];
}

export interface FileBrowserPanelProps {
  /** From the place down to the folder shown; empty = the places */
  trail: Array<{ id: string; name: string }>;
  rows: FileBrowserRow[];
  status: 'loading' | 'ready' | 'error';
  /** Why the folder would not open */
  error?: string;
  onRetry: () => void;
  query: string;
  onQueryChange: (query: string) => void;
  selectedIds: ReadonlySet<string>;
  onSelectionChange: (ids: string[], options: { preview: boolean }) => void;
  onOpenFolder: (row: FileBrowserRow) => void;
  /** To a step of the trail; -1 = the places */
  onGoTo: (trailIndex: number) => void;
  /** Add these files to the project */
  onAdd: (ids: string[]) => void;
  onAddFolder: () => void;
  /** Star or unstar a folder: a row, or (null) the folder shown */
  onToggleFavourite: (row: FileBrowserRow | null) => void;
  /** The folder shown is a favourite */
  isFavourite: boolean;
  onRowContextMenu?: (row: FileBrowserRow, x: number, y: number) => void;
  onDragStart?: (ids: string[], e: React.DragEvent) => void;
  onDragEnd?: () => void;
  preview: FileBrowserPreview | null;
  /** Seconds into the previewed file, read each frame while it plays */
  getPreviewPosition: () => number | null;
  onPreviewToggle: (id: string) => void;
  onPreviewSeek: (id: string, seconds: number) => void;
  autoPlay: boolean;
  onAutoPlayChange: (on: boolean) => void;
  /** What an empty list of places says */
  emptyPlacesText?: string;
  className?: string;
}

const formatTime = (seconds: number): string => {
  const s = Math.max(0, Math.floor(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

const WAVE_H = 28;

/** The previewed file's outline: a press on it plays from there */
function PreviewStrip({ preview, getPosition, onToggle, onSeek }: {
  preview: FileBrowserPreview;
  getPosition: () => number | null;
  onToggle: (id: string) => void;
  onSeek: (id: string, seconds: number) => void;
}) {
  const [position, setPosition] = React.useState(0);
  const getRef = React.useRef(getPosition);
  getRef.current = getPosition;
  const playing = preview.status === 'playing';
  React.useEffect(() => {
    if (!playing) { setPosition(0); return; }
    let frame = 0;
    const tick = () => {
      const at = getRef.current();
      if (at !== null) setPosition(at);
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [playing, preview.id]);

  const fraction = preview.duration > 0 ? Math.min(1, position / preview.duration) : 0;
  const ready = preview.status === 'ready' || playing;
  const n = preview.peaks.length;
  // One filled outline, so it holds together at any width (a line a peak came
  // apart into dots in the wide drawer)
  const reach = (p: number) => Math.max(0.5, p * (WAVE_H / 2));
  const path = n === 0 ? '' : `M${preview.peaks.map((p, i) => `${i} ${WAVE_H / 2 - reach(p)}`).join('L')}L${
    preview.peaks.map((p, i) => `${i} ${WAVE_H / 2 + reach(p)}`).reverse().join('L')}Z`;
  const nudge = (seconds: number) => onSeek(preview.id, Math.max(0, Math.min(preview.duration, position + seconds)));

  return (
    <div className="file-browser__preview" data-file-preview={preview.status}>
      <GhostButton size="compact" icon={playing ? 'stop' : 'play'} ariaLabel={playing ? `Stop ${preview.name}` : `Play ${preview.name}`} disabled={!ready} onClick={() => onToggle(preview.id)} />
      {preview.status === 'loading' || preview.status === 'error' ? (
        <span className="file-browser__preview-note" role="status">
          {preview.status === 'loading' ? 'Loading…' : 'This file could not be read as audio'}
        </span>
      ) : (
        <>
          <div
            className="file-browser__wave"
            role="slider"
            tabIndex={0}
            aria-label="Preview position"
            aria-valuemin={0}
            aria-valuemax={Math.round(preview.duration * 10) / 10}
            aria-valuenow={Math.round(position * 10) / 10}
            aria-valuetext={`${formatTime(position)} of ${formatTime(preview.duration)}`}
            onPointerDown={(e) => {
              if (e.button !== 0) return;
              const rect = e.currentTarget.getBoundingClientRect();
              if (rect.width > 0) onSeek(preview.id, ((e.clientX - rect.left) / rect.width) * preview.duration);
            }}
            onKeyDown={(e) => {
              if (e.metaKey || e.ctrlKey || e.altKey) return;
              if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
              e.preventDefault();
              e.stopPropagation();
              nudge((e.key === 'ArrowRight' ? 1 : -1) * (e.shiftKey ? 15 : 1));
            }}
          >
            {n > 0 && (
              <svg viewBox={`0 0 ${Math.max(1, n - 1)} ${WAVE_H}`} preserveAspectRatio="none" aria-hidden="true">
                <path d={path} className="file-browser__wave-rest" />
                <path d={path} className="file-browser__wave-played" style={{ clipPath: `inset(0 ${(1 - fraction) * 100}% 0 0)` }} />
              </svg>
            )}
          </div>
          <span className="file-browser__time">{formatTime(playing ? position : preview.duration)}</span>
        </>
      )}
    </div>
  );
}

export function FileBrowserPanel({
  trail, rows, status, error, onRetry, query, onQueryChange, selectedIds, onSelectionChange,
  onOpenFolder, onGoTo, onAdd, onAddFolder, onToggleFavourite, isFavourite, onRowContextMenu, onDragStart, onDragEnd,
  preview, getPreviewPosition, onPreviewToggle, onPreviewSeek, autoPlay, onAutoPlayChange,
  emptyPlacesText = 'Add a folder to see the audio in it', className = '',
}: FileBrowserPanelProps) {
  const { theme } = useTheme();
  const listRef = React.useRef<HTMLDivElement>(null);
  const anchorRef = React.useRef<string | null>(null);
  const [activeId, setActiveId] = React.useState<string | null>(null);
  const folderId = trail.length > 0 ? trail[trail.length - 1].id : null;
  const atPlaces = folderId === null;
  const active = rows.find((r) => r.id === activeId) ?? rows.find((r) => selectedIds.has(r.id)) ?? rows[0];

  // Into another folder: the list starts over, and keeps the focus if it had it
  React.useEffect(() => { anchorRef.current = null; setActiveId(null); }, [folderId]);
  React.useEffect(() => {
    if (active) listRef.current?.querySelector(`[data-file-row="${CSS.escape(active.id)}"]`)?.scrollIntoView?.({ block: 'nearest' });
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
    if (e.shiftKey || e.metaKey || e.ctrlKey || e.detail > 1) return;
    if (row.kind === 'audio') selectOnly(row, true); else onOpenFolder(row);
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
      if (!atPlaces) onGoTo(trail.length - 2);
      return;
    }
    if (!active) return;
    const index = rows.indexOf(active);
    const to = e.key === 'ArrowDown' ? index + 1 : e.key === 'ArrowUp' ? index - 1 : e.key === 'Home' ? 0 : e.key === 'End' ? rows.length - 1 : null;
    if (to !== null) {
      take();
      const row = rows[Math.max(0, Math.min(rows.length - 1, to))];
      const first = !activeId && !selectedIds.has(active.id) && e.key === 'ArrowDown';
      const next = first ? active : row;
      if (e.shiftKey) { anchorRef.current ??= active.id; setActiveId(next.id); selectTo(next); return; }
      setActiveId(next.id);
      selectOnly(next, true);
    } else if (e.key === 'Enter') {
      take();
      if (active.kind !== 'audio') { onOpenFolder(active); return; }
      const ids = chosen();
      onAdd(ids.includes(active.id) ? ids : [active.id]);
    } else if (e.key === 'ArrowRight' && !e.shiftKey) {
      take();
      if (active.kind === 'audio') onPreviewToggle(active.id); else onOpenFolder(active);
    } else if ((e.key === 'F10' && e.shiftKey) || e.key === 'ContextMenu') {
      take();
      const rect = listRef.current?.querySelector(`[data-file-row="${CSS.escape(active.id)}"]`)?.getBoundingClientRect();
      if (rect) onRowContextMenu?.(active, rect.left + 24, rect.bottom);
    }
  };

  const rowIndex = React.useMemo(() => new Map(rows.map((r, i) => [r.id, i])), [rows]);
  const rowDomId = (id: string) => `file-row-${rowIndex.get(id)}`;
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
        if (!selectedIds.has(row.id)) selectOnly(row, false);
        onRowContextMenu(row, e.clientX, e.clientY);
      }}
    >
      <span className="file-browser__glyph" aria-hidden="true">
        <Icon name={row.kind !== 'audio' ? 'folder' : preview?.id === row.id && preview.status === 'playing' ? 'volume' : 'waveform'} size={16} />
      </span>
      <span className="file-browser__name" title={row.name}>{row.name}</span>
      {row.detail && <span className="file-browser__detail">{row.detail}</span>}
      {/* The pointer's star; the keyboard's is the row menu and the header */}
      {row.favourite !== undefined && (
        <span
          className="file-browser__row-star"
          data-on={row.favourite ? '' : undefined}
          data-row-star
          aria-hidden="true"
          title={row.favourite ? 'Remove from favourites' : 'Add to favourites'}
          onMouseDown={(e) => e.stopPropagation()}
          onClick={(e) => { e.stopPropagation(); onToggleFavourite(row); }}
        >
          <Icon name={row.favourite ? 'star-filled' : 'star'} size={16} />
        </span>
      )}
      {row.kind !== 'audio' && <span className="file-browser__open" aria-hidden="true"><Icon name="chevron-right" size={16} /></span>}
    </div>
  );
  const note = status === 'loading' ? 'Loading…'
    : status === 'error' ? null
      : rows.length > 0 ? null
        : query.trim() ? 'No files match'
          : atPlaces ? emptyPlacesText : 'No audio files in this folder';

  return (
    <div
      className={`file-browser ${className}`}
      data-file-browser
      role="region"
      aria-label="Files"
      style={{
        '--fb-text': theme.foreground.text.primary,
        '--fb-text-secondary': theme.foreground.text.secondary,
        '--fb-icon': theme.foreground.icon.primary,
        '--fb-border': theme.border.default,
        '--fb-hover': theme.background.surface.hover,
        '--fb-accent': theme.accent.primary,
        '--fb-selected': `color-mix(in srgb, ${theme.accent.primary} 18%, transparent)`,
        '--fb-selected-focus': `color-mix(in srgb, ${theme.accent.primary} 32%, transparent)`,
      } as React.CSSProperties}
    >
      <div className="file-browser__head">
        {!atPlaces && <GhostButton size="compact" icon="chevron-left" ariaLabel="Up one folder" onClick={() => onGoTo(trail.length - 2)} />}
        {trail.length > 1 && <GhostButton size="compact" icon="home" ariaLabel="Favourites and folders" onClick={() => onGoTo(-1)} />}
        <nav className="file-browser__trail" aria-label="Folder">
          {atPlaces ? <span className="file-browser__here">Folders</span> : (
            <>
              {trail.length > 1 && (
                <>
                  <button type="button" className="file-browser__crumb" onClick={() => onGoTo(trail.length - 2)} title={trail.slice(0, -1).map((t) => t.name).join(' ▸ ')}>
                    {trail[trail.length - 2].name}
                  </button>
                  <span aria-hidden="true">▸</span>
                </>
              )}
              <span className="file-browser__here">{trail[trail.length - 1].name}</span>
            </>
          )}
        </nav>
        {!atPlaces && (
          <span className="file-browser__star" data-on={isFavourite ? '' : undefined}>
            <GhostButton size="compact" icon={isFavourite ? 'star-filled' : 'star'} ariaLabel={isFavourite ? 'Remove from favourites' : 'Add to favourites'} onClick={() => onToggleFavourite(null)} />
          </span>
        )}
        {atPlaces && <GhostButton size="compact" icon="plus" ariaLabel="Add a folder" onClick={onAddFolder} />}
      </div>
      {!atPlaces && (
        <div className="file-browser__search">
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
        </div>
      )}
      <div
        ref={listRef}
        className="file-browser__list"
        role="listbox"
        aria-multiselectable="true"
        aria-label={atPlaces ? 'Favourites and folders' : `Files in ${trail[trail.length - 1].name}`}
        aria-activedescendant={active ? rowDomId(active.id) : undefined}
        aria-busy={status === 'loading'}
        tabIndex={0}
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
            {atPlaces && rows.length === 0 && status === 'ready' && <Button variant="secondary" size="default" onClick={onAddFolder}>Add a folder…</Button>}
          </div>
        )}
        {status === 'error' && (
          <div className="file-browser__note" role="alert">
            <span>{error}</span>
            <Button variant="secondary" size="default" onClick={onRetry}>Try again</Button>
          </div>
        )}
      </div>
      {!atPlaces && (
        <div className="file-browser__foot">
          {preview && <PreviewStrip preview={preview} getPosition={getPreviewPosition} onToggle={onPreviewToggle} onSeek={onPreviewSeek} />}
          <LabeledCheckbox label="Play files as I select them" checked={autoPlay} onChange={onAutoPlayChange} />
        </div>
      )}
    </div>
  );
}
