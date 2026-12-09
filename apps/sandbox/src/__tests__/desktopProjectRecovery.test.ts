import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { createRequire } from 'node:module';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

// THE RECOVERY FOLDER (2026-12-09, "Now do the recovery folder for unsaved
// audio"): audio that is in no project file yet — a recording, an import —
// is written here as it is made, a WAV per clip in a folder per project, so
// a reload or a crash brings it back. The main process keeps it, under its
// own folder, and takes nothing from the page but ids it can check.
interface Recovery {
  write(projectId: string, clipId: string, bytes: Uint8Array): Promise<void>;
  read(projectId: string): Promise<Array<{ clipId: string; bytes: Uint8Array }>>;
  clear(projectId: string): Promise<void>;
  prune(keep: string[]): Promise<number>;
}
const { createProjectRecovery } = createRequire(import.meta.url)('../../../desktop/src/projectRecovery.cjs') as {
  createProjectRecovery(deps: { dir: string }): Recovery;
};

let dir: string;
const bytes = (text: string) => new TextEncoder().encode(text);
const text = (b: Uint8Array) => new TextDecoder().decode(b);

beforeEach(async () => { dir = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'recovery-'))); });
afterEach(async () => { await fs.rm(dir, { recursive: true, force: true }); });

describe('the desktop shell\'s recovery folder', () => {
  it('a clip\'s audio written for a project is read back with it, across launches', async () => {
    const first = createProjectRecovery({ dir: path.join(dir, 'recovery') });
    await first.write('project-1', '1796782885619', bytes('take one'));
    await first.write('project-1', '1796782885700', bytes('take two'));
    await first.write('project-2', '5', bytes('another project'));
    const relaunched = createProjectRecovery({ dir: path.join(dir, 'recovery') });
    const back = await relaunched.read('project-1');
    expect(back.map((c) => [c.clipId, text(c.bytes)]).sort()).toEqual([['1796782885619', 'take one'], ['1796782885700', 'take two']]);
  });

  it('a project with nothing kept reads as nothing', async () => {
    expect(await createProjectRecovery({ dir: path.join(dir, 'never-made') }).read('project-1')).toEqual([]);
  });

  it('writing a clip again replaces it, and leaves no temporary file', async () => {
    const r = createProjectRecovery({ dir });
    await r.write('p', '7', bytes('first, and longer'));
    await r.write('p', '7', bytes('second'));
    expect((await r.read('p')).map((c) => text(c.bytes))).toEqual(['second']);
    expect(await fs.readdir(path.join(dir, 'p'))).toEqual(['7.wav']);
  });

  it('clearing a project takes its audio and leaves the others', async () => {
    const r = createProjectRecovery({ dir });
    await r.write('saved', '1', bytes('x'));
    await r.write('other', '2', bytes('y'));
    await r.clear('saved');
    await r.clear('never-there');
    expect(await r.read('saved')).toEqual([]);
    expect(await r.read('other')).toHaveLength(1);
  });

  it('pruning keeps the projects named and removes the rest', async () => {
    const r = createProjectRecovery({ dir });
    await r.write('kept', '1', bytes('x'));
    await r.write('gone', '2', bytes('y'));
    await r.write('gone-too', '3', bytes('z'));
    expect(await r.prune(['kept', 'not-on-disk'])).toBe(2);
    expect(await fs.readdir(dir)).toEqual(['kept']);
  });

  it('an id that is not a plain name is refused, and nothing is written outside the folder', async () => {
    const r = createProjectRecovery({ dir: path.join(dir, 'recovery') });
    for (const bad of ['../escape', 'a/b', '..', '', '.hidden', 'a\\b']) {
      await expect(r.write(bad, '1', bytes('x'))).rejects.toThrow('bad-id');
      await expect(r.write('p', bad, bytes('x'))).rejects.toThrow('bad-id');
      await expect(r.read(bad)).rejects.toThrow('bad-id');
      await expect(r.clear(bad)).rejects.toThrow('bad-id');
    }
    expect(await fs.readdir(dir)).toEqual([]);
  });
});
