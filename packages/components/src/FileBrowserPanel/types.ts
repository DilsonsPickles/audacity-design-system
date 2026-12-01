export interface FileBrowserRow {
  id: string;
  name: string;
  kind: 'place' | 'folder' | 'audio';
  /** The quiet text at the row's end (a file's size) */
  detail?: string;
  /** A folder that can be a favourite, and whether it is — absent = it cannot be */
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

/** One open level of the column view (2026-12-01): the places first */
export interface FileBrowserColumn {
  /** The folder; null = the places */
  id: string | null;
  /** Where it is in the trail; -1 = the places. Opened from a favourite, the
   *  columns start part of the way down it */
  trailIndex: number;
  name: string;
  rows: FileBrowserRow[];
  status: 'loading' | 'ready' | 'error';
  error?: string;
  /** The row whose folder is the next column */
  openId?: string;
}
