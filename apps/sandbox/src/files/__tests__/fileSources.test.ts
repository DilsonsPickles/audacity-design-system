// @vitest-environment jsdom
import { mkdtemp, mkdir, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { browserSource, inputSource, sortEntries, listErrorText, type HandleStore } from '../fileSources';
import { AUDIO_EXTENSIONS } from '../audioFileTypes';

const { createFileBridge, AUDIO_EXTENSIONS: BRIDGE_EXTENSIONS } = createRequire(import.meta.url)('../../../../desktop/src/fileBridge.cjs');

class FakeFile { kind = 'file' as const; constructor(public name: string, private bytes = 4) {}
  async getFile() { return { size: this.bytes, arrayBuffer: async () => new ArrayBuffer(this.bytes) }; } }
class FakeDir { kind = 'directory' as const; permission: PermissionState = 'granted';
  constructor(public name: string, public children: Array<FakeDir | FakeFile> = []) {}
  async *values() { yield* this.children; }
  async getDirectoryHandle(n: string) { return this.children.find((c) => c.name === n); }
  async getFileHandle(n: string) { return this.children.find((c) => c.name === n); }
  async isSameEntry(o: unknown) { return o === this; }
  async queryPermission() { return this.permission; }
  async requestPermission() { return this.permission; } }
const asHandle = (d: FakeDir) => d as unknown as FileSystemDirectoryHandle;
const memoryStore = (): HandleStore => ({ load: async () => [], put: vi.fn(async () => {}), remove: vi.fn(async () => {}) });

it('sorts folders first, then by name with numbers as numbers', () => {
  expect(sortEntries([
    { id: '1', name: 'Take 10.wav', kind: 'audio' }, { id: '2', name: 'take 2.wav', kind: 'audio' }, { id: '3', name: 'Zed', kind: 'folder' },
  ]).map((e) => e.name)).toEqual(['Zed', 'take 2.wav', 'Take 10.wav']);
});

describe('the browser source', () => {
  const root = new FakeDir('Samples', [new FakeFile('kick.wav', 8), new FakeFile('notes.txt'), new FakeFile('.hidden.wav'), new FakeDir('Loops', [new FakeFile('beat.mp3')])]);
  it('lists audio and folders only, opens a folder inside, reads a file, adds a folder once', async () => {
    const store = memoryStore();
    const source = browserSource(async () => asHandle(root), store);
    const place = (await source.addFolder())!;
    expect(await source.addFolder()).toEqual(place);
    expect(store.put).toHaveBeenCalledTimes(1);
    const entries = await source.list(place.id);
    expect(entries.map((e) => [e.name, e.kind])).toEqual([['Loops', 'folder'], ['kick.wav', 'audio']]);
    expect((await source.list(entries[0].id)).map((e) => e.name)).toEqual(['beat.mp3']);
    expect((await source.read(entries[1].id)).byteLength).toBe(8);
  });
  it('a cancelled picker is null; a refused folder says it needs permission', async () => {
    expect(await browserSource(async () => { throw new DOMException('', 'AbortError'); }, memoryStore()).addFolder()).toBeNull();
    const locked = new FakeDir('Locked'); locked.permission = 'denied';
    const source = browserSource(async () => asHandle(locked), memoryStore());
    const error = await source.list((await source.addFolder())!.id).catch((e: unknown) => e);
    expect(listErrorText(error, 'macos')).toBe('This folder needs your permission to open');
  });
});

it('the folder input builds the tree from the files it was given', async () => {
  const file = (p: string) => Object.assign(new File(['x'], p.split('/').pop()!), { webkitRelativePath: p });
  const source = inputSource(async () => [file('Set/a.wav'), file('Set/Drums/b.mp3'), file('Set/Docs/c.txt')].map((f) => f as unknown as File));
  const place = (await source.addFolder())!;
  expect((await source.list(place.id)).map((e) => e.name)).toEqual(['Drums', 'a.wav']);
  expect((await source.list(`${place.id}/Drums`)).map((e) => e.name)).toEqual(['b.mp3']);
});

describe('the desktop bridge', () => {
  let base: string, music: string, secret: string, picked: string | null;
  const bridge = () => createFileBridge({ standardPlaces: () => [{ path: music, name: 'Music' }], storeFile: path.join(base, 'store', 'folders.json'), pickFolder: async () => picked, reveal: vi.fn() });
  beforeEach(async () => {
    base = await mkdtemp(path.join(tmpdir(), 'files-bridge-'));
    music = path.join(base, 'Music'); secret = path.join(base, 'Music secret'); picked = null;
    await mkdir(path.join(music, 'Loops'), { recursive: true }); await mkdir(secret);
    await writeFile(path.join(music, 'a.wav'), 'abcd'); await writeFile(path.join(music, 'a.txt'), 'x'); await writeFile(path.join(music, '.b.wav'), 'x');
    await writeFile(path.join(secret, 's.wav'), 'x');
    await symlink(path.join(secret, 's.wav'), path.join(music, 'link.wav'));
  });
  it('shares the audio list with the app', () => expect([...BRIDGE_EXTENSIONS].sort()).toEqual([...AUDIO_EXTENSIONS].sort()));
  it('lists and reads audio inside its folders', async () => {
    const b = bridge();
    const entries = await b.list(music);
    expect(entries.map((e: { name: string }) => e.name).sort()).toEqual(['Loops', 'a.wav', 'link.wav']);
    expect((await b.read(path.join(music, 'a.wav'))).length).toBe(4);
  });
  it('refuses everything outside them: a sibling folder, "..", a link out, a file that is not audio', async () => {
    const b = bridge();
    for (const attempt of [() => b.list(secret), () => b.list(path.join(music, '..')), () => b.list('/'), () => b.list('Music'),
      () => b.read(path.join(secret, 's.wav')), () => b.read(path.join(music, 'link.wav')), () => b.read(path.join(music, 'a.txt')), () => b.reveal(secret)]) {
      await expect(attempt()).rejects.toThrow('not-allowed');
    }
  });
  it('a picked folder opens, is kept between launches, and closes when removed', async () => {
    picked = secret;
    await bridge().addFolder();
    const next = bridge();
    expect((await next.places()).map((p: { name: string }) => p.name)).toEqual(['Music', 'Music secret']);
    expect(await next.list(secret)).toHaveLength(1);
    await next.removeFolder(secret);
    await expect(next.list(secret)).rejects.toThrow('not-allowed');
  });
});
