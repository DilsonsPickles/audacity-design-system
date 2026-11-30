import React from 'react';
import { usePreferences, type FileBrowserPreview, type FileBrowserRow } from '@audacity-ui/components';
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

const PEAKS = 160;
/** The outline the preview strip draws: each slice's highest sample */
export function previewPeaks(buffer: Pick<AudioBuffer, 'length' | 'getChannelData' | 'numberOfChannels'>, count = PEAKS): number[] {
  const channels = Array.from({ length: buffer.numberOfChannels }, (_, c) => buffer.getChannelData(c));
  const slice = buffer.length / count;
  // (a stride keeps an hour-long file's outline to about a million reads)
  const stride = Math.max(1, Math.floor(slice / 4096));
  return Array.from({ length: count }, (_, i) => {
    let peak = 0;
    const end = Math.min(buffer.length, Math.floor((i + 1) * slice));
    for (let s = Math.floor(i * slice); s < end; s += stride) {
      for (const channel of channels) peak = Math.max(peak, Math.abs(channel[s]));
    }
    return Math.min(1, peak);
  });
}

/** The Files panel's state and what it does; kept by App, so moving the
 *  panel between docks loses nothing */
export function useFileBrowser({ open, cache, audioManagerRef, isPlaying, isRecording, source: given }: UseFileBrowserOptions) {
  const { preferences, updatePreference } = usePreferences();
  const os = preferences.operatingSystem === 'windows' ? 'windows' : 'macos';
  const sourceRef = React.useRef<FileSource | null>(given ?? null);
  const source = React.useCallback(() => (sourceRef.current ??= getFileSource(dexieHandleStore)), []);

  const [trail, setTrail] = React.useState(preferences.fileBrowserTrail);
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
  const entriesRef = React.useRef(entries);
  entriesRef.current = entries;

  const load = React.useCallback(async (next: typeof trail) => {
    const token = ++loadToken.current;
    setStatus('loading');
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
      setStatus('ready');
    } catch (e) {
      if (token !== loadToken.current) return;
      setEntries([]);
      setError(listErrorText(e, os));
      setStatus('error');
    }
  }, [source, os, updatePreference]);

  const go = React.useCallback((next: typeof trail) => {
    setTrail(next);
    updatePreference('fileBrowserTrail', next);
    setEntries([]);
    setQuery('');
    setSelected([]);
    void load(next);
  }, [load, updatePreference]);

  // Listed afresh each time the panel opens: files come and go behind it
  const trailRef = React.useRef(trail);
  trailRef.current = trail;
  React.useEffect(() => {
    if (open) void load(trailRef.current);
  }, [open, load]);

  const rows = React.useMemo<FileBrowserRow[]>(() => {
    if (trail.length === 0) return places.map((p) => ({ id: p.id, name: p.name, kind: 'place' as const }));
    const q = query.trim().toLowerCase();
    return entries
      .filter((e) => !q || e.name.toLowerCase().includes(q))
      .map((e) => ({ id: e.id, name: e.name, kind: e.kind, detail: e.size !== undefined ? formatFileSize(e.size) : undefined }));
  }, [trail.length, places, entries, query]);

  const itemOf = React.useCallback((id: string): AudioFileItem | null => {
    const entry = entriesRef.current.find((e) => e.id === id && e.kind === 'audio');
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
        setPreview({ id, name: item.name, status: 'ready', duration: buffer.duration, peaks: previewPeaks(buffer) });
      } catch {
        if (token === previewToken.current) setPreview({ id, name: item.name, status: 'error', duration: 0, peaks: [] });
        return;
      }
    }
    if (andPlay) play(id, 0);
  }, [itemOf, stopPreview, cache, play]);

  const autoPlay = preferences.fileBrowserAutoPlay;
  // Holding an arrow key runs past files: only the one it rests on is read
  const settleRef = React.useRef<number>();
  const onSelectionChange = React.useCallback((ids: string[], options: { preview: boolean }) => {
    setSelected(ids);
    window.clearTimeout(settleRef.current);
    if (options.preview && ids.length === 1) {
      settleRef.current = window.setTimeout(() => void show(ids[0], autoPlay), 120);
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

  // The project starting to play or record, and the panel closing, end it
  React.useEffect(() => { if (isPlaying || isRecording) stopPreview(); }, [isPlaying, isRecording, stopPreview]);
  React.useEffect(() => { if (!open) { window.clearTimeout(settleRef.current); stopPreview(); } }, [open, stopPreview]);

  const onAddFolder = React.useCallback(async () => {
    try {
      const added = await source().addFolder();
      if (added) go([added]);
    } catch {
      toast.error('Folder not added', 'This folder could not be opened');
    }
  }, [source, go]);

  const removePlace = React.useCallback(async (id: string) => {
    await source().removeFolder(id);
    void load([]);
  }, [source, load]);

  return {
    trail, rows, status, error, query, preview, autoPlay,
    selectedIds: React.useMemo(() => new Set(selected), [selected]),
    selected,
    setQuery,
    onSelectionChange,
    onRetry: () => void load(trail),
    onOpenFolder: (row: FileBrowserRow) => go(row.kind === 'place' ? [{ id: row.id, name: row.name }] : [...trail, { id: row.id, name: row.name }]),
    onGoTo: (index: number) => go(trail.slice(0, index + 1)),
    onAddFolder: () => void onAddFolder(),
    onAutoPlayChange: (on: boolean) => { updatePreference('fileBrowserAutoPlay', on); if (!on) stopPreview(); },
    onPreviewToggle,
    onPreviewSeek: (id: string, seconds: number) => play(id, seconds),
    getPreviewPosition: () => audioManagerRef.current.getPreviewPosition(),
    stopPreview,
    itemsOf,
    isRemovable: (id: string) => places.some((p) => p.id === id && p.removable),
    removePlace: (id: string) => void removePlace(id),
    reveal: sourceRef.current?.reveal ? (id: string) => void sourceRef.current?.reveal?.(id).catch(() => undefined) : undefined,
  };
}

export type FileBrowser = ReturnType<typeof useFileBrowser>;
