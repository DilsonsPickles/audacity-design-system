import React from 'react';
import { ContextMenu, ContextMenuItem, FileBrowserPanel, type FileBrowserRow } from '@audacity-ui/components';
import { useFileBrowserContext } from '../../files/FileBrowserContext';
import type { AudioFileItem, DecodeCache } from '../../files/decodeAudio';
import { FILE_DRAG_TYPE, setDraggedFiles } from '../../files/fileDrag';

export interface FilesDockPanelProps {
  cache: DecodeCache;
  os: 'macos' | 'windows';
  /** The bottom dock shows a column per folder (2026-12-01) */
  layout?: 'list' | 'columns';
  /** At the playhead, on the track you are on (or a new one) */
  onAdd: (items: AudioFileItem[]) => void;
  /** At the playhead, each on a track of its own */
  onAddToNewTracks: (items: AudioFileItem[]) => void;
}

/** THE FILES PANEL in its dock (2026-11-30): the browser's state, the row
 *  menu, and the drag out of it onto the tracks (files/fileDrag.ts) */
export function FilesDockPanel({ cache, os, layout = 'list', onAdd, onAddToNewTracks }: FilesDockPanelProps) {
  const browser = useFileBrowserContext();
  const [menu, setMenu] = React.useState<{ row: FileBrowserRow; x: number; y: number; depth?: number } | null>(null);
  // The columns show every open level, so each is listed
  const { loadLevels } = browser;
  React.useEffect(() => { if (layout === 'columns') loadLevels(); }, [layout, loadLevels]);
  const menuIds = menu && browser.selected.includes(menu.row.id) ? browser.selected : menu ? [menu.row.id] : [];
  const close = () => setMenu(null);
  const run = (action: () => void) => () => { close(); action(); };

  return (
    <>
      <FileBrowserPanel
        layout={layout}
        columns={browser.columns}
        columnWidths={browser.columnWidths}
        onColumnWidthsChange={browser.onColumnWidthsChange}
        trail={browser.trail}
        rows={browser.rows}
        status={browser.status}
        error={browser.error}
        onRetry={browser.onRetry}
        query={browser.query}
        onQueryChange={browser.setQuery}
        selectedIds={browser.selectedIds}
        onSelectionChange={browser.onSelectionChange}
        onOpenFolder={browser.onOpenFolder}
        onGoTo={browser.onGoTo}
        onAdd={(ids) => onAdd(browser.itemsOf(ids))}
        onAddFolder={browser.onAddFolder}
        onToggleFavourite={() => browser.onToggleFavourite(null)}
        isFavourite={browser.isFavourite}
        onRowContextMenu={(row, x, y, depth) => setMenu({ row, x, y, depth })}
        onDragStart={(ids, e) => {
          const items = browser.itemsOf(ids);
          setDraggedFiles(items);
          e.dataTransfer.effectAllowed = 'copy';
          e.dataTransfer.setData(FILE_DRAG_TYPE, String(items.length));
          // Read them now, so the landing preview can be drawn to length
          items.slice(0, 8).forEach((i) => { cache.get(i).catch(() => undefined); });
        }}
        onDragEnd={() => setDraggedFiles([])}
        preview={browser.preview}
        getPreviewPosition={browser.getPreviewPosition}
        onPreviewToggle={browser.onPreviewToggle}
        onPreviewPlay={browser.onPreviewPlay}
        onPreviewSeek={browser.onPreviewSeek}
        autoPlay={browser.autoPlay}
        onAutoPlayChange={browser.onAutoPlayChange}
      />
      <ContextMenu isOpen={menu !== null} onClose={close} x={menu?.x ?? 0} y={menu?.y ?? 0}>
        {menu?.row.kind === 'audio' && (
          <>
            <ContextMenuItem label="Add at playhead" onClick={run(() => onAdd(browser.itemsOf(menuIds)))} />
            <ContextMenuItem label={menuIds.length > 1 ? 'Add to new tracks' : 'Add to new track'} onClick={run(() => onAddToNewTracks(browser.itemsOf(menuIds)))} />
            <ContextMenuItem isDivider label="" />
            <ContextMenuItem label={browser.preview?.id === menu.row.id && browser.preview.status === 'playing' ? 'Stop' : 'Play'} onClick={run(() => browser.onPreviewToggle(menu.row.id))} />
          </>
        )}
        {menu && menu.row.kind !== 'audio' && <ContextMenuItem label="Open" onClick={run(() => browser.onOpenFolder(menu.row, menu.depth))} />}
        {menu && menu.row.favourite !== undefined && (
          <ContextMenuItem label={menu.row.favourite ? 'Remove from favourites' : 'Add to favourites'} onClick={run(() => browser.onToggleFavourite(menu.row, menu.depth))} />
        )}
        {menu && browser.reveal && <ContextMenuItem label={os === 'macos' ? 'Show in Finder' : 'Show in File Explorer'} onClick={run(() => browser.reveal?.(menu.row.id))} />}
        {menu?.row.kind === 'place' && browser.isRemovable(menu.row.id) && (
          <>
            <ContextMenuItem isDivider label="" />
            <ContextMenuItem label="Remove from list" onClick={run(() => browser.removePlace(menu.row.id))} />
          </>
        )}
      </ContextMenu>
    </>
  );
}
