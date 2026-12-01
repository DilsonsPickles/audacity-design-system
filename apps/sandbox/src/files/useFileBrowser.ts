import React from 'react';
import { usePreferences, type FileBrowserColumn, type FileBrowserPreview, type FileBrowserRow } from '@audacity-ui/components';
import type { AudioPlaybackManager } from '@audacity-ui/audio';
import { toast } from '@audacity-ui/components';
import { formatFileSize } from './audioFileTypes';
import { getFileSource, listErrorText, type FileEntry, type FilePlace, type FileSource } from './fileSources';
import { dexieHandleStore } from './handleStore';
import type { AudioFileItem, DecodeCache } from './decodeAudio';

export interface UseFileBrowserOptions {
  /** The panel is open: nothing is listed before it first is, so no folder
   *  permission is asked for at launch */
  open: boolean;
  cache: DecodeCache;
  audioManagerRef: React.MutableRefObject<AudioPlaybackManager>;
  isPlaying: boolean;
  isRecording: boolean;
  /** Tests hand one in */
  source?: FileSource;
}

/** A favourite's row: its folder may be in the same list */
const FAVOURITE_ROW = 'favourite:';
const realId = (rowId: string): string => (rowId.startsWith(FAVOURITE_ROW) ? rowId.slice(FAVOURITE_ROW.length) : rowId);

type Levels = Record<string, { entries: FileEntry[]; error?: string }>;

// (fine enough for the strip across the whole drawer)
const PEAKS = 1200;
/** The outline the preview strip draws: each slice's highest sample */
export function previewPeaks(buffer: Pick<AudioBuffer, 'length' | 'getChannelData' | 'numberOfChannels'>, count = PEAKS): number[] {
  const channels = Array.from({ length: buffer.numberOfChannels }, (_, c) => buffer.getChannelData(c));
  const slice = buffer.length / count;
  // (a stride keeps an hour-long file's outline to about a million reads)
  const stride = Math.max(1, Math.floor(slice / 768));
  return Array.from({ length: count }, (_, i) => {
    let peak = 0;
    const end = Math.min(buffer.length, Math.floor((i + 1) * slice));
    for (let s = Math.floor(i * slice); s < end; s += stride) {
      for (const channel of channels) peak = Math.max(peak, Math.abs(channel[s]));
    }
    return Math.min(1, peak);
  });
}

/** Worked out once a file: reselecting it is free (a 4-minute file took up to
 *  75 ms every time it was selected) */
const knownPeaks = new WeakMap<AudioBuffer, number[]>();
function peaksOf(buffer: AudioBuffer): number[] {
  let peaks = knownPeaks.get(buffer);
  if (!peaks) { peaks = previewPeaks(buffer); knownPeaks.set(buffer, peaks); }
  return peaks;
}

/** Selections closer together than this are a run (a held arrow key) */
const SETTLE_MS = 120;

/** The Files panel's state and what it does; kept by FileBrowserProvider,
 *  above the docks, so moving the panel between them loses nothing */
export function useFileBrowser({ open, cache, audioManagerRef, isPlaying, isRecording, source: given }: UseFileBrowserOptions) {
  const { preferences, updatePreference } = usePreferences();
  const os = preferences.operatingSystem === 'windows' ? 'windows' : 'macos';
  const sourceRef = React.useRef<FileSource | null>(given ?? null);
  const source = React.useCallback(() => (sourceRef.current ??= getFileSource(dexieHandleStore)), []);

  const [trail, setTrail] = React.useState(preferences.fileBrowserTrail);
  // The favourite the trail was opened from: the columns start there
  const [storedRoot, setRoot] = React.useState(preferences.fileBrowserTrailRoot);
  const [places, setPlaces] = React.useState<FilePlace[]>([]);
  const [entries, setEntries] = React.useState<FileEntry[]>([]);
  const [status, setStatus] = React.useState<'loading' | 'ready' | 'error'>('loading');
  const [error, setError] = React.useState<string | undefined>();
  const [query, setQuery] = React.useState('');
  const [selected, setSelected] = React.useState<string[]>([]);
  const [preview, setPreview] = React.useState<FileBrowserPreview | null>(null);
  const loadToken = React.useRef(0);
  const previewToken = React.useRef(0);
  const bufferRef = React.useRef<{ id: string; buffer: AudioBuffer } | null>(null);
  // Every open level's listing, by folder id (the column view, 2026-12-01)
  const [levels, setLevels] = React.useState<Levels>({});
  const levelsRef = React.useRef(levels);
  levelsRef.current = levels;
  const entriesRef = React.useRef(entries);
  entriesRef.current = entries;

  /** `quiet`: what is shown is known already, and only being refreshed */
  const load = React.useCallback(async (next: typeof trail, quiet = false) => {
    const token = ++loadToken.current;
    if (!quiet) setStatus('loading');
    setError(undefined);
    try {
      const found = await source().places();
      if (token !== loadToken.current) return;
      setPlaces(found);
      // A trail from an earlier session may start in a folder since removed
      const here = next.length > 0 && found.some((p) => p.id === next[0].id) ? next : [];
      if (here.length !== next.length) { setTrail(here); updatePreference('fileBrowserTrail', here); }
      const listed = here.length > 0 ? await source().list(here[here.length - 1].id) : [];
      if (token !== loadToken.current) return;
      setEntries(listed);
      if (here.length > 0) setLevels((l) => ({ ...l, [here[here.length - 1].id]: { entries: listed } }));
      setStatus('ready');
    } catch (e) {
      if (token !== loadToken.current) return;
      setEntries([]);
      setError(listErrorText(e, os));
      setStatus('error');
    }
  }, [source, os, updatePreference]);

  const rootRef = React.useRef(storedRoot);
  rootRef.current = storedRoot;
  /** `root`: opened from a favourite or a place; absent = on from here */
  const go = React.useCallback((next: typeof trail, root = rootRef.current) => {
    const from = root < next.length ? root : 0;
    setTrail(next);
    setRoot(from);
    updatePreference('fileBrowserTrail', next);
    updatePreference('fileBrowserTrailRoot', from);
    const known = next.length > 0 ? levelsRef.current[next[next.length - 1].id] : undefined;
    const quiet = known !== undefined && !known.error;
    setEntries(quiet ? known.entries : []);
    if (quiet) setStatus('ready');
    // What is no longer open is forgotten, and listed afresh if it is again
    setLevels((l) => Object.fromEntries(next.flatMap((t) => (l[t.id] ? [[t.id, l[t.id]]] : []))));
    setQuery('');
    setSelected([]);
    void load(next, quiet);
  }, [load, updatePreference]);

  const listLevel = React.useCallback((id: string) => {
    source().list(id).then(
      (found) => setLevels((l) => ({ ...l, [id]: { entries: found } })),
      (e) => setLevels((l) => ({ ...l, [id]: { entries: [], error: listErrorText(e, os) } })),
    );
  }, [source, os]);
  // Listed afresh each time the panel opens: files come and go behind it
  const trailRef = React.useRef(trail);
  trailRef.current = trail;
  React.useEffect(() => {
    if (!open) return;
    setLevels({});
    void load(trailRef.current);
  }, [open, load]);

  // FAVOURITE FOLDERS (2026-11-30, "let me set 'favourite folders'"): any
  // folder, starred; they lead the first list. One whose place is not here
  // (a folder not opened this session) waits, unseen
  const stored = preferences.fileBrowserFavourites;
  const favourites = React.useMemo(
    () => stored.filter((t) => t.length > 0 && places.some((p) => p.id === t[0].id)),
    [stored, places],
  );
  const favouriteIds = React.useMemo(() => new Set(favourites.map((t) => t[t.length - 1].id)), [favourites]);
  // (unstarred while inside it, it is a folder like any other)
  const root = storedRoot < trail.length && favouriteIds.has(trail[storedRoot].id) ? storedRoot : 0;
  /** The open levels above the last, where they are not known yet */
  const loadLevels = React.useCallback(() => {
    trail.slice(root, -1).forEach(({ id }) => { if (!levelsRef.current[id]) listLevel(id); });
  }, [trail, root, listLevel]);
  /** A column's index as a length of the trail */
  const lengthAt = (depth: number) => (depth === 0 ? 0 : root + depth);
  /** The trail a row opens */
  const trailOf = React.useCallback((row: FileBrowserRow, length = trail.length): typeof trail => (
    favourites.find((t) => `${FAVOURITE_ROW}${t[t.length - 1].id}` === row.id)
      ?? (row.kind === 'place' ? [{ id: row.id, name: row.name }] : [...trail.slice(0, length), { id: row.id, name: row.name }])
  ), [favourites, trail]);
  const onToggleFavourite = React.useCallback((row: FileBrowserRow | null, length?: number) => {
    const target = row ? trailOf(row, length) : trail;
    const id = target[target.length - 1]?.id;
    if (id === undefined) return;
    const has = stored.some((t) => t[t.length - 1]?.id === id);
    updatePreference('fileBrowserFavourites', has ? stored.filter((t) => t[t.length - 1]?.id !== id) : [...stored, target]);
  }, [trailOf, trail, stored, updatePreference]);

  const placeRows = React.useMemo<FileBrowserRow[]>(() => {
    const starred = favourites.map((t): FileBrowserRow => ({
      id: `${FAVOURITE_ROW}${t[t.length - 1].id}`, name: t[t.length - 1].name, kind: 'place', favourite: true, group: 'Favourites',
      // whose it is, for the ones that share a name
      detail: t.length > 1 && favourites.some((o) => o !== t && o[o.length - 1].name === t[t.length - 1].name) ? t[t.length - 2].name : undefined,
    }));
    // A starred place is listed once, above
    const rest = places.filter((p) => !favouriteIds.has(p.id));
    return [...starred, ...rest.map((p): FileBrowserRow => ({ id: p.id, name: p.name, kind: 'place', favourite: false, group: starred.length > 0 ? 'Folders' : undefined }))];
  }, [places, favourites, favouriteIds]);
  const rowsOf = React.useCallback((list: FileEntry[], search: string): FileBrowserRow[] => {
    const q = search.trim().toLowerCase();
    return list
      .filter((e) => !q || e.name.toLowerCase().includes(q))
      .map((e) => ({ id: e.id, name: e.name, kind: e.kind, detail: e.size !== undefined ? formatFileSize(e.size) : undefined, favourite: e.kind === 'folder' ? favouriteIds.has(e.id) : undefined }));
  }, [favouriteIds]);
  const rows = React.useMemo(
    () => (trail.length === 0 ? placeRows : rowsOf(entries, query)),
    [trail.length, placeRows, rowsOf, entries, query],
  );

  /** The places, then every open folder (2026-12-01). The last is `rows` */
  const columns = React.useMemo<FileBrowserColumn[]>(() => {
    const shown = trail.slice(root);
    const last = shown.length;
    return [null, ...shown].map((folder, i): FileBrowserColumn => {
      const next = shown[i];
      const level = folder ? levels[folder.id] : undefined;
      const above = i < last && folder;
      return {
        id: folder?.id ?? null,
        trailIndex: folder ? root + i - 1 : -1,
        name: folder?.name ?? 'Folders',
        rows: !folder ? placeRows : i === last ? rows : level ? rowsOf(level.entries, '') : [],
        status: above ? (level ? (level.error ? 'error' : 'ready') : 'loading') : i === last ? status : 'ready',
        error: above ? level?.error : i === last ? error : undefined,
        openId: !next ? undefined : folder ? next.id : (placeRows.find((r) => r.id === (root > 0 ? `${FAVOURITE_ROW}${next.id}` : next.id)) ?? placeRows.find((r) => realId(r.id) === next.id))?.id,
      };
    });
  }, [trail, root, levels, placeRows, rowsOf, rows, status, error]);

  const itemOf = React.useCallback((id: string): AudioFileItem | null => {
    const all = [entriesRef.current, ...Object.values(levelsRef.current).map((l) => l.entries)];
    const entry = all.flat().find((e) => e.id === id && e.kind === 'audio');
    return entry ? { key: `${source().kind}:${id}:${entry.size ?? ''}`, name: entry.name, read: () => source().read(id) } : null;
  }, [source]);
  const itemsOf = React.useCallback(
    (ids: string[]) => ids.map(itemOf).filter((i): i is AudioFileItem => i !== null),
    [itemOf],
  );

  // ── Preview ──
  const stopPreview = React.useCallback(() => {
    previewToken.current += 1;
    audioManagerRef.current.stopPreview();
    setPreview((p) => (p?.status === 'playing' ? { ...p, status: 'ready' } : p));
  }, [audioManagerRef]);

  const recordingRef = React.useRef(isRecording);
  recordingRef.current = isRecording;
  const play = React.useCallback((id: string, offset: number) => {
    const held = bufferRef.current;
    // Nothing is played over a recording: the microphone would hear it
    if (!held || held.id !== id || recordingRef.current) return;
    setPreview((p) => (p && p.id === id ? { ...p, status: 'playing' } : p));
    void audioManagerRef.current.playPreview(held.buffer, offset, () => {
      setPreview((p) => (p && p.id === id ? { ...p, status: 'ready' } : p));
    });
  }, [audioManagerRef]);

  const show = React.useCallback(async (id: string, andPlay: boolean) => {
    const item = itemOf(id);
    if (!item) return;
    stopPreview();
    const token = previewToken.current;
    if (bufferRef.current?.id !== id) {
      bufferRef.current = null;
      setPreview({ id, name: item.name, status: 'loading', duration: 0, peaks: [] });
      try {
        const buffer = await cache.get(item);
        if (token !== previewToken.current) return;
        bufferRef.current = { id, buffer };
        setPreview({ id, name: item.name, status: 'ready', duration: buffer.duration, peaks: peaksOf(buffer) });
      } catch {
        if (token === previewToken.current) setPreview({ id, name: item.name, status: 'error', duration: 0, peaks: [] });
        return;
      }
    }
    if (andPlay) play(id, 0);
  }, [itemOf, stopPreview, cache, play]);

  const autoPlay = preferences.fileBrowserAutoPlay;
  // Holding an arrow key runs past files: only the first and the one it
  // rests on are read. A selection on its own is read AT ONCE (2026-12-01:
  // every click and key press waited 120 ms before anything happened)
  const settleRef = React.useRef<number>();
  const lastPreviewAt = React.useRef(-Infinity);
  const onSelectionChange = React.useCallback((ids: string[], options: { preview: boolean }) => {
    setSelected(ids);
    window.clearTimeout(settleRef.current);
    if (options.preview && ids.length === 1) {
      const now = performance.now();
      const alone = now - lastPreviewAt.current > SETTLE_MS;
      lastPreviewAt.current = now;
      if (alone) void show(ids[0], autoPlay);
      else settleRef.current = window.setTimeout(() => void show(ids[0], autoPlay), SETTLE_MS);
    }
  }, [show, autoPlay]);
  React.useEffect(() => () => window.clearTimeout(settleRef.current), []);

  const previewRef = React.useRef(preview);
  previewRef.current = preview;
  const onPreviewToggle = React.useCallback((id: string) => {
    window.clearTimeout(settleRef.current);
    if (previewRef.current?.id === id && previewRef.current.status === 'playing') stopPreview();
    else void show(id, true);
  }, [show, stopPreview]);

  const onPreviewPlay = React.useCallback((id: string) => {
    window.clearTimeout(settleRef.current);
    void show(id, true);
  }, [show]);

  // The project starting to play or record, and the panel closing, end it
  React.useEffect(() => { if (isPlaying || isRecording) stopPreview(); }, [isPlaying, isRecording, stopPreview]);
  React.useEffect(() => { if (!open) { window.clearTimeout(settleRef.current); stopPreview(); } }, [open, stopPreview]);

  const onAddFolder = React.useCallback(async () => {
    try {
      const added = await source().addFolder();
      if (added) go([added], 0);
    } catch {
      toast.error('Folder not added', 'This folder could not be opened');
    }
  }, [source, go]);

  const removePlace = React.useCallback(async (id: string) => {
    await source().removeFolder(id);
    // its favourites go with it
    updatePreference('fileBrowserFavourites', stored.filter((t) => t[0]?.id !== id));
    // Out of it, if that is where the panel is
    if (trailRef.current.length === 0 || trailRef.current[0].id === id) go([]);
    else void load(trailRef.current, true);
  }, [source, load, go, stored, updatePreference]);

  return {
    trail, rows, columns, loadLevels, status, error, query, preview, autoPlay,
    selectedIds: React.useMemo(() => new Set(selected), [selected]),
    selected,
    setQuery,
    onSelectionChange,
    /** Of one open level (counted as `columns` is), or the folder shown */
    onRetry: (depth?: number) => {
      if (depth !== undefined && depth > 0 && lengthAt(depth) < trail.length) listLevel(trail[lengthAt(depth) - 1].id);
      else void load(trail);
    },
    onOpenFolder: (row: FileBrowserRow, depth?: number) => {
      const next = trailOf(row, depth === undefined ? undefined : lengthAt(depth));
      go(next, row.id.startsWith(FAVOURITE_ROW) ? next.length - 1 : row.kind === 'place' ? 0 : undefined);
    },
    onGoTo: (index: number) => go(trail.slice(0, index + 1)),
    onToggleFavourite: (row: FileBrowserRow | null, depth?: number) => onToggleFavourite(row, depth === undefined ? undefined : lengthAt(depth)),
    isFavourite: trail.length > 0 && favouriteIds.has(trail[trail.length - 1].id),
    onAddFolder: () => void onAddFolder(),
    columnWidths: preferences.fileBrowserColumnWidths,
    onColumnWidthsChange: (widths: number[]) => updatePreference('fileBrowserColumnWidths', widths),
    onAutoPlayChange: (on: boolean) => { updatePreference('fileBrowserAutoPlay', on); if (!on) stopPreview(); },
    onPreviewToggle,
    onPreviewPlay,
    onPreviewSeek: (id: string, seconds: number) => play(id, seconds),
    getPreviewPosition: () => audioManagerRef.current.getPreviewPosition(),
    stopPreview,
    itemsOf,
    isRemovable: (id: string) => places.some((p) => p.id === realId(id) && p.removable),
    removePlace: (id: string) => void removePlace(realId(id)),
    reveal: sourceRef.current?.reveal ? (id: string) => void sourceRef.current?.reveal?.(realId(id)).catch(() => undefined) : undefined,
  };
}

export type FileBrowser = ReturnType<typeof useFileBrowser>;
