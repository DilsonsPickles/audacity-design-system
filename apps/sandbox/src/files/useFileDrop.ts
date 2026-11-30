import React from 'react';
import type { Track } from '../contexts/TracksContext';
import { effectiveTrackHeight, effectiveTrackStride } from '../utils/trackFolders';
import type { AudioFileItem, DecodeCache } from './decodeAudio';
import { dragCount, droppedFiles, getDraggedFiles, isFileDrag, isPanelFileDrag } from './fileDrag';
import { landsOnTrack, placementStarts, type FilePlacement } from './planPlacement';

export interface UseFileDropOptions {
  containerRef: React.RefObject<HTMLDivElement | null>;
  tracks: Track[];
  pixelsPerSecond: number;
  leftPadding: number;
  topGap: number;
  trackGap: number;
  defaultTrackHeight: number;
  snapEnabled: boolean;
  snapTime: (time: number) => number;
  /** The clip-edge magnet, when the grid is not in play */
  alignTime: (time: number) => number | null;
  cache?: DecodeCache;
  onDrop?: (items: AudioFileItem[], at: FilePlacement) => void;
}

/** A landing, drawn: where one file will be */
export interface FileDropGhost { left: number; top: number; width: number; height: number; name: string }
export interface FileDropPreview { ghosts: FileDropGhost[]; alignedTime: number | null }

/** A file whose length is not known yet */
const UNKNOWN_WIDTH_PX = 96;

/** The row at a y in the canvas, or null: between rows and below the last */
export function rowAtY(tracks: Track[], y: number, topGap: number, trackGap: number, defaultHeight: number): number | null {
  let top = topGap;
  for (let i = 0; i < tracks.length; i++) {
    const height = effectiveTrackHeight(tracks, i, defaultHeight);
    if (height > 0 && y >= top && y < top + height) return i;
    top += effectiveTrackStride(tracks, i, defaultHeight, trackGap);
  }
  return null;
}

/**
 * FILES DROPPED ON THE CANVAS (2026-11-30), from the Files panel or the
 * desktop: on an audio lane they land there, at the pointer's time, one after
 * another; anywhere else each gets a track of its own, below the others. The
 * time snaps as a clip drag's does — the grid while snapping is on, Shift
 * inverts it, the clip-edge magnet when the grid is not in play.
 */
export function useFileDrop(options: UseFileDropOptions) {
  const ref = React.useRef(options);
  ref.current = options;
  const [preview, setPreview] = React.useState<FileDropPreview | null>(null);

  const resolve = (e: React.DragEvent): { at: FilePlacement; alignedTime: number | null } | null => {
    const { containerRef, tracks, pixelsPerSecond, leftPadding, topGap, trackGap, defaultTrackHeight, snapEnabled, snapTime, alignTime } = ref.current;
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect) return null;
    const raw = Math.max(0, (e.clientX - rect.left - leftPadding) / pixelsPerSecond);
    const useGrid = e.shiftKey ? !snapEnabled : snapEnabled;
    // (as a clip drag: Shift with snapping on is no snap at all)
    const aligned = !useGrid && !e.shiftKey ? alignTime(raw) : null;
    const time = Math.max(0, useGrid ? snapTime(raw) : aligned ?? raw);
    const row = rowAtY(tracks, e.clientY - rect.top, topGap, trackGap, defaultTrackHeight);
    return { at: { trackIndex: landsOnTrack(tracks, row) ? row : null, time }, alignedTime: aligned };
  };

  const onDragOver = (e: React.DragEvent) => {
    if (!isFileDrag(e.dataTransfer) || !ref.current.onDrop) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
    const found = resolve(e);
    if (!found) return;
    const { tracks, pixelsPerSecond, leftPadding, topGap, trackGap, defaultTrackHeight, cache } = ref.current;
    const { at, alignedTime } = found;
    const items = isPanelFileDrag(e.dataTransfer) ? getDraggedFiles() : [];
    const count = dragCount(e.dataTransfer);
    const known = Array.from({ length: count }, (_, i) => (items[i] ? cache?.durationOf(items[i].key) : undefined));
    const widths = known.map((d) => d ?? UNKNOWN_WIDTH_PX / pixelsPerSecond);
    const onTrack = at.trackIndex !== null;
    const starts = placementStarts(widths, at.time, onTrack);
    const strideTo = (index: number) => {
      let top = topGap;
      for (let i = 0; i < index; i++) top += effectiveTrackStride(tracks, i, defaultTrackHeight, trackGap);
      return top;
    };
    const base = strideTo(at.trackIndex ?? tracks.length);
    const height = at.trackIndex !== null ? effectiveTrackHeight(tracks, at.trackIndex, defaultTrackHeight) : defaultTrackHeight;
    const ghosts = starts.map((start, i): FileDropGhost => ({
      left: leftPadding + start * pixelsPerSecond,
      top: onTrack ? base : base + i * (defaultTrackHeight + trackGap),
      width: Math.max(2, widths[i] * pixelsPerSecond),
      height,
      name: items[i]?.name ?? (count > 1 && onTrack ? '' : 'New clip'),
    }));
    setPreview((was) => (JSON.stringify(was) === JSON.stringify({ ghosts, alignedTime }) ? was : { ghosts, alignedTime }));
  };

  const onDragLeave = (e: React.DragEvent) => {
    if (e.relatedTarget instanceof Node && e.currentTarget.contains(e.relatedTarget)) return;
    setPreview(null);
  };

  const onDrop = (e: React.DragEvent) => {
    if (!isFileDrag(e.dataTransfer) || !ref.current.onDrop) return;
    e.preventDefault();
    e.stopPropagation();
    setPreview(null);
    const found = resolve(e);
    if (found) ref.current.onDrop(droppedFiles(e.dataTransfer), found.at);
  };

  // A drag let go elsewhere, or cancelled with Escape, leaves no ghost
  React.useEffect(() => {
    if (!preview) return;
    const clear = () => setPreview(null);
    window.addEventListener('dragend', clear);
    window.addEventListener('drop', clear);
    return () => { window.removeEventListener('dragend', clear); window.removeEventListener('drop', clear); };
  }, [preview]);

  return { preview, handlers: { onDragOver, onDragEnter: onDragOver, onDragLeave, onDrop } };
}

/** A file let go anywhere else must not make the window open it in place of
 *  the app — the browser's, and Electron's, default */
export function useGuardStrayFileDrops(): void {
  React.useEffect(() => {
    const guard = (e: DragEvent) => {
      if (e.defaultPrevented || !isFileDrag(e.dataTransfer)) return;
      // a file input takes its own drops
      if (e.target instanceof Element && e.target.closest('input[type="file"]')) return;
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'none';
    };
    document.addEventListener('dragover', guard);
    document.addEventListener('drop', guard);
    return () => { document.removeEventListener('dragover', guard); document.removeEventListener('drop', guard); };
  }, []);
}
