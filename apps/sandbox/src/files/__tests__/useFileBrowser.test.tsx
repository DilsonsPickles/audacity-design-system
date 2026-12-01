import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PreferencesProvider } from '@audacity-ui/components';
import { DecodeCache } from '../decodeAudio';
import { previewPeaks, useFileBrowser } from '../useFileBrowser';
import { FileBrowserProvider, useFileBrowserContext } from '../FileBrowserContext';
import { render } from '@testing-library/react';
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

  it('plays from the start again while it is playing (→)', async () => {
    const t = setup();
    await t.openMusic();
    await act(async () => t.hook.result.current.onPreviewPlay('m/a.wav'));
    act(() => t.hook.result.current.onPreviewSeek('m/a.wav', 2));
    await act(async () => t.hook.result.current.onPreviewPlay('m/a.wav'));
    expect(t.manager.playPreview.mock.calls.map((c) => (c as unknown as [unknown, number])[1])).toEqual([0, 2, 0]);
    expect(t.hook.result.current.preview?.status).toBe('playing');
  });

  /** WHY THE PREVIEW WAS LAGGY (2026-12-01): measured, not guessed */
  it('a single selection is read at once; a run of them reads the first and the one it rests on', async () => {
    const t = setup();
    await t.openMusic();
    act(() => t.hook.result.current.onSelectionChange(['m/a.wav'], { preview: true }));
    expect(t.source.read).toHaveBeenCalledWith('m/a.wav'); // no wait
    await act(async () => { await new Promise((r) => setTimeout(r, 200)); });
    vi.mocked(t.source.read).mockClear();
    // held arrow: a, b, a, b in quick succession
    act(() => {
      t.hook.result.current.onSelectionChange(['m/b.wav'], { preview: true });
      t.hook.result.current.onSelectionChange(['m/a.wav'], { preview: true });
      t.hook.result.current.onSelectionChange(['m/b.wav'], { preview: true });
    });
    await act(async () => { await new Promise((r) => setTimeout(r, 200)); });
    await waitFor(() => expect(t.hook.result.current.preview).toMatchObject({ id: 'm/b.wav', status: 'playing' }));
  });

  it('a file\'s outline is worked out once, however often it is selected', async () => {
    const reads = vi.fn(() => new Float32Array([0, 0.5, 0, 0, 0, 0, 0, 1]));
    const buffer = { duration: 4, length: 8, numberOfChannels: 1, sampleRate: 44100, getChannelData: reads } as unknown as AudioBuffer;
    const t = setup({ cache: new DecodeCache(async () => buffer) });
    await t.openMusic();
    await act(async () => t.hook.result.current.onPreviewPlay('m/a.wav'));
    await waitFor(() => expect(t.hook.result.current.preview?.peaks.length).toBeGreaterThan(0));
    const after = reads.mock.calls.length;
    await act(async () => t.hook.result.current.onPreviewPlay('m/b.wav'));
    await act(async () => t.hook.result.current.onPreviewPlay('m/a.wav'));
    expect(reads.mock.calls.length).toBe(after);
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
    await waitFor(() => expect(first.hook.result.current.rows.map((r) => [r.name, r.group, r.detail])).toEqual([['Loops', 'Favourites', undefined], ['Music', 'Folders', undefined]]));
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

  it('opened from a favourite, the columns start there and it is the row marked; its place is not', async () => {
    const t = setup();
    await t.openMusic();
    act(() => t.hook.result.current.onToggleFavourite(t.hook.result.current.rows[0]));
    const columns = () => t.hook.result.current.columns.map((c) => [c.name, c.openId, c.trailIndex]);
    // By the place: the whole path
    act(() => t.hook.result.current.onOpenFolder(t.hook.result.current.rows[0]));
    await waitFor(() => expect(columns()).toEqual([['Folders', 'm', -1], ['Music', 'm/Loops', 0], ['Loops', undefined, 1]]));
    // By the favourite: from it on
    act(() => t.hook.result.current.onOpenFolder(t.hook.result.current.columns[0].rows[0], 0));
    await waitFor(() => expect(columns()).toEqual([['Folders', 'favourite:m/Loops', -1], ['Loops', undefined, 1]]));
    expect(t.hook.result.current.trail.map((s) => s.name)).toEqual(['Music', 'Loops']);
    t.hook.unmount();

    // Kept, with the trail; going up past it, or unstarring it, shows the whole path again
    const again = setup();
    await waitFor(() => expect(again.hook.result.current.columns.map((c) => c.name)).toEqual(['Folders', 'Loops']));
    act(() => again.hook.result.current.onToggleFavourite(null));
    expect(again.hook.result.current.columns.map((c) => c.name)).toEqual(['Folders', 'Music', 'Loops']);
    act(() => again.hook.result.current.loadLevels());
    await waitFor(() => expect(again.hook.result.current.columns[1].status).toBe('ready'));
    act(() => again.hook.result.current.onGoTo(0));
    await waitFor(() => expect(again.hook.result.current.columns.map((c) => c.openId)).toEqual(['m', undefined]));
  });

  it('a folder opened in a favourite goes on from it', async () => {
    FOLDERS['m/Loops'].push({ id: 'm/Loops/Deep', name: 'Deep', kind: 'folder' });
    FOLDERS['m/Loops/Deep'] = [];
    const t = setup();
    await t.openMusic();
    act(() => t.hook.result.current.onToggleFavourite(t.hook.result.current.rows[0]));
    act(() => t.hook.result.current.onOpenFolder(t.hook.result.current.columns[0].rows[0], 0));
    await waitFor(() => expect(t.names()).toContain('Deep'));
    act(() => t.hook.result.current.onOpenFolder(t.hook.result.current.columns[1].rows.find((r) => r.name === 'Deep')!, 1));
    expect(t.hook.result.current.trail.map((s) => s.name)).toEqual(['Music', 'Loops', 'Deep']);
    expect(t.hook.result.current.columns.map((c) => c.name)).toEqual(['Folders', 'Loops', 'Deep']);
    await waitFor(() => expect(t.hook.result.current.status).toBe('ready'));
    FOLDERS['m/Loops'].pop();
  });

  it('two favourites of one name say which folder each is in; the rest say nothing', async () => {
    localStorage.setItem('audacity-preferences', JSON.stringify({ fileBrowserFavourites: [
      [{ id: 'm', name: 'Music' }, { id: 'm/a', name: 'A' }, { id: 'm/a/Loops', name: 'Loops' }],
      [{ id: 'm', name: 'Music' }, { id: 'm/b', name: 'B' }, { id: 'm/b/Loops', name: 'Loops' }],
      [{ id: 'm', name: 'Music' }, { id: 'm/Vox', name: 'Vox' }],
    ] }));
    const t = setup();
    await waitFor(() => expect(t.hook.result.current.rows.slice(0, 3).map((r) => [r.name, r.detail])).toEqual([['Loops', 'A'], ['Loops', 'B'], ['Vox', undefined]]));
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

  /** THE COLUMN VIEW (2026-12-01): every open level is listed, the places first */
  it('columns: the places, then each open folder, with the row that opened the next', async () => {
    const t = setup();
    await t.openMusic();
    const columns = () => t.hook.result.current.columns.map((c) => [c.name, c.rows.map((r) => r.name), c.openId]);
    expect(columns()).toEqual([['Folders', ['Music'], 'm'], ['Music', ['Loops', 'a.wav', 'b.wav'], undefined]]);
    act(() => t.hook.result.current.onOpenFolder(t.hook.result.current.rows[0]));
    // The level above is still there while the next one lists
    expect(columns()[1]).toEqual(['Music', ['Loops', 'a.wav', 'b.wav'], 'm/Loops']);
    await waitFor(() => expect(columns()[2]).toEqual(['Loops', ['c.wav'], undefined]));
    // A folder opened from a level above closes the deeper ones
    act(() => t.hook.result.current.onOpenFolder(t.hook.result.current.columns[0].rows[0], 0));
    expect(columns().map((c) => c[0])).toEqual(['Folders', 'Music']);
    expect(t.hook.result.current.columns[1].status).toBe('ready'); // known already: no Loading… flash
    expect(t.hook.result.current.columns[1].rows).toHaveLength(3);
  });

  it('columns: levels not visited this session are listed when asked for, and a search filters the last alone', async () => {
    const first = setup();
    await first.openMusic();
    act(() => first.hook.result.current.onOpenFolder(first.hook.result.current.rows[0]));
    await waitFor(() => expect(first.names()).toEqual(['c.wav']));
    first.hook.unmount();

    const again = setup();
    await waitFor(() => expect(again.names()).toEqual(['c.wav']));
    expect(again.source.list).toHaveBeenCalledTimes(1);
    expect(again.hook.result.current.columns[1].status).toBe('loading');
    act(() => again.hook.result.current.loadLevels());
    await waitFor(() => expect(again.hook.result.current.columns[1].rows.map((r) => r.name)).toEqual(['Loops', 'a.wav', 'b.wav']));
    act(() => again.hook.result.current.setQuery('zzz'));
    expect(again.hook.result.current.columns.map((c) => c.rows.length)).toEqual([1, 3, 0]);
    // A file in a level above can be read too: it is on screen
    expect(again.hook.result.current.itemsOf(['m/a.wav']).map((i) => i.name)).toEqual(['a.wav']);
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

describe('FileBrowserProvider', () => {
  it('selecting and previewing re-render the panel, never the app around it', async () => {
    const source: FileSource = {
      kind: 'desktop', places: async () => [{ id: 'm', name: 'Music', removable: false }], list: async (id) => FOLDERS[id] ?? [],
      read: async () => new ArrayBuffer(1), addFolder: async () => null, removeFolder: async () => {},
    };
    const buffer = { duration: 4, length: 8, numberOfChannels: 1, sampleRate: 44100, getChannelData: () => new Float32Array(8) } as unknown as AudioBuffer;
    const manager = { playPreview: vi.fn(async () => {}), stopPreview: vi.fn(), getPreviewPosition: () => null };
    let appRenders = 0;
    let browser!: ReturnType<typeof useFileBrowserContext>;
    const Panel = () => { browser = useFileBrowserContext(); return null; };
    const Rest = () => { appRenders += 1; return <Panel />; };
    const tree = <Rest />;
    render(
      <PreferencesProvider>
        <FileBrowserProvider open cache={new DecodeCache(async () => buffer)} audioManagerRef={{ current: manager as never }} isPlaying={false} isRecording={false} source={source}>
          {tree}
        </FileBrowserProvider>
      </PreferencesProvider>,
    );
    await waitFor(() => expect(browser.rows.map((r) => r.name)).toEqual(['Music']));
    const before = appRenders;
    act(() => browser.setQuery('x'));
    act(() => browser.onSelectionChange(['m'], { preview: false }));
    expect(browser.selected).toEqual(['m']);
    expect(appRenders).toBe(before);
  });
});

