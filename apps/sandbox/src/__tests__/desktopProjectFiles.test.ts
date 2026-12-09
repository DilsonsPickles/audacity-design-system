import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { createRequire } from 'node:module';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

// PROJECTS ARE FILES IN THE DESKTOP APP (2026-12-09, "can't we just write
// project files to disk so we can actually save projects properly?"): the
// main process writes and reads them, and ONLY at paths the user picked in
// a native dialog — the renderer can name any path it likes and is refused
// one that was never picked.
interface Bridge {
  chooseSave(name: string): Promise<{ path: string; name: string } | null>;
  chooseOpen(): Promise<{ path: string; name: string } | null>;
  write(target: string, bytes: Uint8Array): Promise<{ path: string; name: string }>;
  read(target: string): Promise<Uint8Array>;
  exists(targets: string[]): Promise<boolean[]>;
  rename(target: string, name: string): Promise<{ path: string; name: string }>;
  forget(target: string): Promise<void>;
}
const { createProjectFiles } = createRequire(import.meta.url)('../../../desktop/src/projectFiles.cjs') as {
  createProjectFiles(deps: { storeFile: string; showSaveDialog: (name: string) => Promise<string | null>; showOpenDialog: () => Promise<string | null> }): Bridge;
};

let dir: string;
let nextSave: string | null;
let nextOpen: string | null;
let suggested: string[];
const bridge = () => createProjectFiles({
  storeFile: path.join(dir, 'store', 'project-files.json'),
  showSaveDialog: async (name) => { suggested.push(name); return nextSave; },
  showOpenDialog: async () => nextOpen,
});
const bytes = (text: string) => new TextEncoder().encode(text);
const text = (b: Uint8Array) => new TextDecoder().decode(b);

beforeEach(async () => {
  dir = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'project-files-')));
  nextSave = null; nextOpen = null; suggested = [];
});
afterEach(async () => { await fs.rm(dir, { recursive: true, force: true }); });

describe('the desktop shell\'s project files', () => {
  it('Save as: the dialog is offered the project\'s name as a file name, and the place picked can be written', async () => {
    const b = bridge();
    nextSave = path.join(dir, 'My song.audacityweb');
    const picked = await b.chooseSave('My song');
    expect(suggested).toEqual(['My song.audacityweb']);
    expect(picked).toEqual({ path: nextSave, name: 'My song' });
    await b.write(picked!.path, bytes('one'));
    expect(await fs.readFile(nextSave, 'utf8')).toBe('one');
  });

  it('a name typed without the extension gets it', async () => {
    const b = bridge();
    nextSave = path.join(dir, 'Take 2');
    expect(await b.chooseSave('x')).toEqual({ path: path.join(dir, 'Take 2.audacityweb'), name: 'Take 2' });
  });

  it('a cancelled dialog picks nothing', async () => {
    const b = bridge();
    expect(await b.chooseSave('x')).toBeNull();
    expect(await b.chooseOpen()).toBeNull();
  });

  it('a path that was never picked is refused, to write and to read', async () => {
    const b = bridge();
    const stray = path.join(dir, 'stray.audacityweb');
    await fs.writeFile(stray, 'secret');
    await expect(b.write(stray, bytes('x'))).rejects.toThrow('not-allowed');
    await expect(b.read(stray)).rejects.toThrow('not-allowed');
    expect(await fs.readFile(stray, 'utf8')).toBe('secret');
    expect(await b.exists([stray])).toEqual([false]);
  });

  it('a save replaces the file whole, and leaves no temporary file beside it', async () => {
    const b = bridge();
    nextSave = path.join(dir, 'a.audacityweb');
    const { path: p } = (await b.chooseSave('a'))!;
    await b.write(p, bytes('first, and longer'));
    await b.write(p, bytes('second'));
    expect(text(await b.read(p))).toBe('second');
    expect(await fs.readdir(dir)).toEqual(['a.audacityweb', 'store']);
  });

  it('Open: a file picked in the dialog can be read, and saved back to', async () => {
    const b = bridge();
    nextOpen = path.join(dir, 'old.audacityweb');
    await fs.writeFile(nextOpen, 'old');
    const picked = await b.chooseOpen();
    expect(picked).toEqual({ path: nextOpen, name: 'old' });
    expect(text(await b.read(nextOpen))).toBe('old');
    await b.write(nextOpen, bytes('new'));
    expect(await fs.readFile(nextOpen, 'utf8')).toBe('new');
  });

  it('what was picked is remembered across launches', async () => {
    nextSave = path.join(dir, 'kept.audacityweb');
    const first = bridge();
    await first.write((await first.chooseSave('kept'))!.path, bytes('kept'));
    const relaunched = bridge();
    expect(text(await relaunched.read(nextSave))).toBe('kept');
    expect(await relaunched.exists([nextSave, path.join(dir, 'never.audacityweb')])).toEqual([true, false]);
  });

  it('a file that has gone says so', async () => {
    const b = bridge();
    nextSave = path.join(dir, 'gone.audacityweb');
    const { path: p } = (await b.chooseSave('gone'))!;
    await b.write(p, bytes('x'));
    await fs.rm(p);
    await expect(b.read(p)).rejects.toThrow('not-found');
    expect(await b.exists([p])).toEqual([false]);
  });

  it('rename moves the file beside itself, and never over another', async () => {
    const b = bridge();
    nextSave = path.join(dir, 'draft.audacityweb');
    const { path: p } = (await b.chooseSave('draft'))!;
    await b.write(p, bytes('x'));
    await fs.writeFile(path.join(dir, 'taken.audacityweb'), 'other');
    await expect(b.rename(p, 'taken')).rejects.toThrow('exists');
    await expect(b.rename(p, '../escape')).rejects.toThrow('bad-name');
    const moved = await b.rename(p, 'final');
    expect(moved).toEqual({ path: path.join(dir, 'final.audacityweb'), name: 'final' });
    expect(text(await b.read(moved.path))).toBe('x');
    await expect(b.read(p)).rejects.toThrow('not-allowed');
  });

  it('forgetting a file takes it off the list and leaves it on disk', async () => {
    const b = bridge();
    nextSave = path.join(dir, 'f.audacityweb');
    const { path: p } = (await b.chooseSave('f'))!;
    await b.write(p, bytes('x'));
    await b.forget(p);
    await expect(b.read(p)).rejects.toThrow('not-allowed');
    expect(await fs.readFile(p, 'utf8')).toBe('x');
  });
});
