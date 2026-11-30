import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PreferencesProvider } from '@audacity-ui/components';
import { DecodeCache } from '../decodeAudio';
import { previewPeaks, useFileBrowser } from '../useFileBrowser';
import type { FileEntry, FileSource } from '../fileSources';

beforeEach(() => localStorage.clear());
afterEach(cleanup);

const FOLDERS: Record<string, FileEntry[]> = {
  m: [{ id: 'm/Loops', name: 'Loops', kind: 'folder' }, { id: 'm/a.wav', name: 'a.wav', kind: 'audio', size: 4200000 }, { id: 'm/b.wav', name: 'b.wav', kind: 'audio', size: 10 }],
  'm/Loops': [{ id: 'm/Loops/c.wav', name: 'c.wav', kind: 'audio' }],
};
function setup(over: Partial<Parameters<typeof useFileBrowser>[0]> = {}) {
  const source: FileSource = {
    kind: 'desktop',
    places: vi.fn(async () => [{ id: 'm', name: 'Music', removable: false }]),
    list: vi.fn(async (id: string) => { if (!FOLDERS[id]) throw new Error('EPERM'); return FOLDERS[id]; }),
    read: vi.fn(async () => new ArrayBuffer(1)), addFolder: vi.fn(async () => null), removeFolder: vi.fn(async () => {}),
  };
  const manager = { playPreview: vi.fn(async () => {}), stopPreview: vi.fn(), getPreviewPosition: () => null };
  const buffer = { duration: 4, length: 8, numberOfChannels: 1, sampleRate: 44100, getChannelData: () => new Float32Array([0, 0.5, 0, 0, 0, 0, 0, 1]) } as unknown as AudioBuffer;
  const options = { open: true, cache: new DecodeCache(async () => buffer), audioManagerRef: { current: manager as never }, isPlaying: false, isRecording: false, source, ...over };
  const hook = renderHook((p: typeof options) => useFileBrowser(p), { initialProps: options, wrapper: PreferencesProvider });
  const names = () => hook.result.current.rows.map((r) => r.name);
  const openMusic = async () => { await waitFor(() => expect(names()).toEqual(['Music'])); act(() => hook.result.current.onOpenFolder(hook.result.current.rows[0])); await waitFor(() => expect(names()).toContain('a.wav')); };
  return { source, manager, hook, options, names, openMusic };
}

describe('useFileBrowser', () => {
  it('lists nothing before the panel opens, so no folder permission is asked for at launch', () => {
    const { source } = setup({ open: false });
    expect(source.places).not.toHaveBeenCalled();
  });

  it('opens folders, goes up, and searches the folder shown', async () => {
    const t = setup();
    await t.openMusic();
    expect(t.hook.result.current.rows[1].detail).toBe('4.2 MB');
    act(() => t.hook.result.current.setQuery('B.'));
    expect(t.names()).toEqual(['b.wav']);
    act(() => t.hook.result.current.onGoTo(-1));
    await waitFor(() => expect(t.names()).toEqual(['Music']));
  });

  it('reopens where it was left; a folder that will not open says why', async () => {
    const first = setup();
    await first.openMusic();
    first.hook.unmount();
    const again = setup();
    await waitFor(() => expect(again.names()).toContain('a.wav'));
    vi.mocked(again.source.list).mockRejectedValueOnce(new Error('EPERM: operation not permitted'));
    act(() => again.hook.result.current.onRetry());
    await waitFor(() => expect(again.hook.result.current.status).toBe('error'));
    expect(again.hook.result.current.error).toBe('This folder needs your permission to open');
  });

  it('selecting a file loads and plays it; project playback ends it', async () => {
    const t = setup();
    await t.openMusic();
    act(() => t.hook.result.current.onSelectionChange(['m/a.wav'], { preview: true }));
    await waitFor(() => expect(t.hook.result.current.preview?.status).toBe('playing'));
    expect(t.manager.playPreview).toHaveBeenCalledTimes(1);
    t.hook.rerender({ ...t.options, isPlaying: true });
    expect(t.hook.result.current.preview?.status).toBe('ready');
    expect(t.manager.stopPreview).toHaveBeenCalled();
  });

  it('with auto-play off it loads and waits; nothing plays over a recording', async () => {
    const t = setup();
    await t.openMusic();
    act(() => t.hook.result.current.onAutoPlayChange(false));
    act(() => t.hook.result.current.onSelectionChange(['m/a.wav'], { preview: true }));
    await waitFor(() => expect(t.hook.result.current.preview?.status).toBe('ready'));
    expect(t.manager.playPreview).not.toHaveBeenCalled();
    t.hook.rerender({ ...t.options, isRecording: true });
    await act(async () => t.hook.result.current.onPreviewToggle('m/a.wav'));
    expect(t.manager.playPreview).not.toHaveBeenCalled();
  });

  it('a starred folder leads the first list, opens with its trail, and is kept', async () => {
    const first = setup();
    await first.openMusic();
    act(() => first.hook.result.current.onToggleFavourite(first.hook.result.current.rows[0]));
    expect(first.hook.result.current.rows[0]).toMatchObject({ name: 'Loops', favourite: true });
    act(() => first.hook.result.current.onGoTo(-1));
    await waitFor(() => expect(first.hook.result.current.rows.map((r) => [r.name, r.group, r.detail])).toEqual([['Loops', 'Favourites', 'Music'], ['Music', 'Folders', undefined]]));
    first.hook.unmount();

    const again = setup();
    await waitFor(() => expect(again.names()).toEqual(['Loops', 'Music']));
    act(() => again.hook.result.current.onOpenFolder(again.hook.result.current.rows[0]));
    await waitFor(() => expect(again.names()).toEqual(['c.wav']));
    expect(again.hook.result.current.trail.map((s) => s.name)).toEqual(['Music', 'Loops']);
    expect(again.hook.result.current.isFavourite).toBe(true);
    act(() => again.hook.result.current.onToggleFavourite(null));
    expect(again.hook.result.current.isFavourite).toBe(false);
  });

  it('a starred place is listed once; removing a place takes the favourites in it', async () => {
    const t = setup();
    await waitFor(() => expect(t.names()).toEqual(['Music']));
    act(() => t.hook.result.current.onToggleFavourite(t.hook.result.current.rows[0]));
    expect(t.hook.result.current.rows.map((r) => [r.name, r.group])).toEqual([['Music', 'Favourites']]);
    act(() => t.hook.result.current.removePlace(t.hook.result.current.rows[0].id));
    await waitFor(() => expect(t.source.removeFolder).toHaveBeenCalledWith('m'));
    await waitFor(() => expect(t.hook.result.current.rows[0].favourite).toBe(false));
  });

  it('hands out readable files for the rows asked for, never a folder', async () => {
    const t = setup();
    await t.openMusic();
    const items = t.hook.result.current.itemsOf(['m/Loops', 'm/b.wav']);
    expect(items.map((i) => i.name)).toEqual(['b.wav']);
    await items[0].read();
    expect(t.source.read).toHaveBeenCalledWith('m/b.wav');
  });
});

it('the outline is each slice of the file at its loudest', () => {
  const data = new Float32Array([0, 0.5, 0, -1]);
  expect(previewPeaks({ length: 4, numberOfChannels: 1, getChannelData: () => data }, 2)).toEqual([0.5, 1]);
});
