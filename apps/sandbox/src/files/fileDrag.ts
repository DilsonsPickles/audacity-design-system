import type { AudioFileItem } from './decodeAudio';
import { isAudioFileName } from './audioFileTypes';

/**
 * A drag OF FILES, from the Files panel or from the desktop — both are HTML
 * drags, so the canvas has one drop for the two. The panel's files cannot
 * travel in the DataTransfer (they are read through a source), so they wait
 * here while the drag is out; the type marks the drag as ours.
 */
export const FILE_DRAG_TYPE = 'application/x-audacity-files';

let dragged: AudioFileItem[] = [];
export const setDraggedFiles = (items: AudioFileItem[]): void => { dragged = items; };
export const getDraggedFiles = (): AudioFileItem[] => dragged;

const has = (dt: DataTransfer, type: string) => Array.from(dt.types).includes(type);
export const isPanelFileDrag = (dt: DataTransfer | null): boolean => !!dt && has(dt, FILE_DRAG_TYPE);
export const isFileDrag = (dt: DataTransfer | null): boolean => !!dt && (has(dt, FILE_DRAG_TYPE) || has(dt, 'Files'));

/** How many are on their way; a desktop drag hides its names until the drop */
export function dragCount(dt: DataTransfer): number {
  if (isPanelFileDrag(dt)) return Math.max(1, dragged.length);
  return Math.max(1, Array.from(dt.items ?? []).filter((i) => i.kind === 'file').length);
}

/** The audio in a drop, in order; what is not audio is left out */
export function droppedFiles(dt: DataTransfer): AudioFileItem[] {
  if (isPanelFileDrag(dt)) return dragged;
  return Array.from(dt.files).filter((f) => isAudioFileName(f.name) || f.type.startsWith('audio/')).map((f) => ({
    key: `drop:${f.name}:${f.size}:${f.lastModified}`,
    name: f.name,
    read: () => f.arrayBuffer(),
  }));
}
