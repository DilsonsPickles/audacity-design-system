import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, configure, fireEvent, waitFor } from '@testing-library/react';

import { audioMockFactory } from './audioMock';
import { renderApp } from './integrationHarness';
import { getProjects } from '../utils/projectDatabase';
import { buildProjectFile, readProjectFile } from '../lib/projectFile';
import { bytesToBlob, type ProjectFilesApi } from '../utils/projectFileStore';

vi.mock('@audacity-ui/audio', () => audioMockFactory());

// Every flow here runs the whole app, and a save gives the Home thumbnail up
// to 1.5 s (it never draws in jsdom): the default second is not enough once
// the full suite is running beside it
configure({ asyncUtilTimeout: 10000 });

// PROJECTS ARE FILES IN THE DESKTOP APP (2026-12-09, "can't we just write
// project files to disk so we can actually save projects properly?" →
// "Files you choose" → "Yes, prompt"). The shell's bridge is faked: a map
// of paths to bytes, and the answers its native dialogs would give.
const disk = new Map<string, Uint8Array>();
let nextSave: string | null = null;
let nextOpen: string | null = null;
/** Paths whose folder has gone: a write there fails as the file system's does */
const unwritable = new Set<string>();
const nameOf = (path: string) => path.split('/').pop()!.replace(/\.audacityweb$/, '');
const bridge: ProjectFilesApi = {
  chooseSave: vi.fn(async () => (nextSave ? { path: nextSave, name: nameOf(nextSave) } : null)),
  chooseOpen: async () => (nextOpen ? { path: nextOpen, name: nameOf(nextOpen) } : null),
  write: async (path, bytes) => {
    if (unwritable.has(path)) throw new Error(`ENOENT: no such file or directory, open '${path}'`);
    disk.set(path, bytes);
    return { path, name: nameOf(path) };
  },
  read: async (path) => { const b = disk.get(path); if (!b) throw new Error('not-found'); return b; },
  exists: async (paths) => paths.map((p) => disk.has(p)),
  rename: async (path, name) => ({ path, name }),
  forget: async () => {},
  reveal: async () => {},
};

beforeEach(() => { disk.clear(); unwritable.clear(); nextSave = null; nextOpen = null; window.electronProjectFiles = bridge; });
afterEach(async () => {
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 250)); });
  cleanup();
  delete window.electronProjectFiles;
});

const tabs = (container: HTMLElement) => Array.from(container.querySelectorAll<HTMLElement>('[data-project-tab]'));
const tabText = (container: HTMLElement) => tabs(container).map((t) => t.querySelector('.tab')?.textContent?.trim() ?? t.textContent?.trim());
const prompt = () => document.body.querySelector<HTMLElement>('[data-save-changes]');
const promptButton = (label: string) => {
  const dialog = prompt()!.closest('.dialog') as HTMLElement;
  return Array.from(dialog.querySelectorAll('button')).find((b) => b.textContent?.trim() === label) as HTMLElement;
};

async function newProjectWithATrack(container: HTMLElement, findByLabelText: (label: string) => Promise<HTMLElement>) {
  fireEvent.click(container.querySelector('[data-project-tab-new]') as HTMLElement);
  await findByLabelText('Play');
  await waitFor(() => expect(tabs(container)).toHaveLength(1));
  // ⌘T: a new audio track — an edit
  fireEvent.keyDown(document, { key: 't', code: 'KeyT', metaKey: true });
  await waitFor(() => expect(container.querySelectorAll('[data-track-panel-index]').length).toBe(1));
}

describe('projects are files (the desktop app)', () => {
  it('a new project is "Untitled", and an edit puts a dot after its name', async () => {
    const { container, findByLabelText } = renderApp();
    fireEvent.click(container.querySelector('[data-project-tab-new]') as HTMLElement);
    await findByLabelText('Play');
    await waitFor(() => expect(tabText(container)).toEqual(['Untitled']));
    expect(tabs(container)[0].hasAttribute('data-unsaved')).toBe(false);
    fireEvent.keyDown(document, { key: 't', code: 'KeyT', metaKey: true });
    await waitFor(() => expect(tabText(container)).toEqual(['Untitled •']));
    expect(tabs(container)[0].hasAttribute('data-unsaved')).toBe(true);
  });

  it('closing an unsaved project asks; Cancel closes nothing', async () => {
    const { container, findByLabelText } = renderApp();
    await newProjectWithATrack(container, findByLabelText);
    await waitFor(() => expect(tabs(container)[0].hasAttribute('data-unsaved')).toBe(true));
    fireEvent.click(container.querySelector('[data-project-tab-close]') as HTMLElement);
    await waitFor(() => expect(prompt()).toBeTruthy());
    expect(prompt()!.textContent).toContain('Save changes to “Untitled” before closing?');
    fireEvent.click(promptButton('Cancel'));
    await waitFor(() => expect(prompt()).toBeNull());
    expect(tabs(container)).toHaveLength(1);
    expect(container.querySelectorAll('[data-track-panel-index]').length).toBe(1);
  });

  it('Don\'t save: the tab closes and a project never saved to a file is gone', async () => {
    const { container, findByLabelText } = renderApp();
    await newProjectWithATrack(container, findByLabelText);
    await waitFor(() => expect(tabs(container)[0].hasAttribute('data-unsaved')).toBe(true));
    fireEvent.click(container.querySelector('[data-project-tab-close]') as HTMLElement);
    await waitFor(() => expect(prompt()).toBeTruthy());
    fireEvent.click(promptButton("Don't save"));
    await waitFor(() => expect(tabs(container)).toHaveLength(0));
    await waitFor(async () => expect(await getProjects()).toHaveLength(0));
    expect(disk.size).toBe(0);
  });

  it('Save: asks where (it has no file yet), writes the project there, and closes', async () => {
    const { container, findByLabelText } = renderApp();
    await newProjectWithATrack(container, findByLabelText);
    await waitFor(() => expect(tabs(container)[0].hasAttribute('data-unsaved')).toBe(true));
    nextSave = '/Users/someone/Music/First song.audacityweb';
    fireEvent.click(container.querySelector('[data-project-tab-close]') as HTMLElement);
    await waitFor(() => expect(prompt()).toBeTruthy());
    fireEvent.click(promptButton('Save'));
    await waitFor(() => expect(disk.has(nextSave!)).toBe(true));
    expect(bridge.chooseSave).toHaveBeenLastCalledWith('Untitled');
    const bundle = await readProjectFile(bytesToBlob(disk.get(nextSave)!));
    expect(bundle.tracks).toHaveLength(1);
    await waitFor(() => expect(tabs(container)).toHaveLength(0));
    // …and it is now a recent project, named after its file
    await waitFor(async () => {
      const [entry] = await getProjects();
      expect(entry).toMatchObject({ title: 'First song', filePath: nextSave, untitled: false, unsaved: false });
    });
  });

  it('Save, with the place cancelled, closes nothing', async () => {
    const { container, findByLabelText } = renderApp();
    await newProjectWithATrack(container, findByLabelText);
    await waitFor(() => expect(tabs(container)[0].hasAttribute('data-unsaved')).toBe(true));
    fireEvent.click(container.querySelector('[data-project-tab-close]') as HTMLElement);
    await waitFor(() => expect(prompt()).toBeTruthy());
    fireEvent.click(promptButton('Save'));
    await waitFor(() => expect(prompt()).toBeNull());
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 150)); });
    expect(tabs(container)).toHaveLength(1);
  });

  it('a new project nothing was done to closes without asking, and leaves nothing behind', async () => {
    const { container, findByLabelText } = renderApp();
    fireEvent.click(container.querySelector('[data-project-tab-new]') as HTMLElement);
    await findByLabelText('Play');
    await waitFor(() => expect(tabs(container)).toHaveLength(1));
    fireEvent.click(container.querySelector('[data-project-tab-close]') as HTMLElement);
    await waitFor(() => expect(tabs(container)).toHaveLength(0));
    expect(prompt()).toBeNull();
    await waitFor(async () => expect(await getProjects()).toHaveLength(0));
  });

  it('in the browser (no shell) nothing asks: a project closes as it always did', async () => {
    delete window.electronProjectFiles;
    const { container, findByLabelText } = renderApp();
    await newProjectWithATrack(container, findByLabelText);
    expect(tabText(container)[0]).not.toContain('Untitled');
    fireEvent.click(container.querySelector('[data-project-tab-close]') as HTMLElement);
    await waitFor(() => expect(tabs(container)).toHaveLength(0));
    expect(prompt()).toBeNull();
    expect(await getProjects()).toHaveLength(1);
  });

  // A PROJECT WHOSE FILE HAS GONE (2026-12-09, "MIssing files?")
  it('the master row opens with the file and is written back with it', async () => {
    const path = '/Users/someone/Music/Mastered.audacityweb';
    const masterTrack = { envelope: [{ time: 1, db: 0 }, { time: 4, db: -Infinity }], show: true, height: 150 };
    const blob = await buildProjectFile({ title: 'Mastered', tracks: [], masterEffects: [], playheadPosition: 0, audioBuffers: {}, masterTrack });
    disk.set(path, new Uint8Array(await blob.arrayBuffer()));
    nextOpen = path;
    const { container, findByLabelText, findByText } = renderApp();
    fireEvent.click(await findByText('Open other...'));
    await findByLabelText('Play');
    await waitFor(() => expect(tabText(container)).toEqual(['Mastered']));
    disk.delete(path);
    // ⌘S is the native menu's: the palette runs the same File › Save Project
    fireEvent.keyDown(document.body, { key: 'p', code: 'KeyP', metaKey: true });
    const input = await waitFor(() => {
      const field = document.body.querySelector<HTMLInputElement>('[data-command-palette] .search-field__input');
      if (!field) throw new Error('palette not open yet');
      return field;
    });
    fireEvent.change(input, { target: { value: 'Save Project' } });
    await waitFor(() => expect(document.body.querySelector('[data-command-palette] [role="option"]')?.textContent).toContain('Save Project'));
    fireEvent.keyDown(input, { key: 'Enter' });
    await waitFor(() => expect(disk.has(path)).toBe(true));
    const written = await readProjectFile(bytesToBlob(disk.get(path)!));
    expect(written.masterTrack).toMatchObject(masterTrack);
  });

  describe('a project whose file is missing', () => {
    const SONG = '/Users/someone/Music/First song.audacityweb';
    const card = (container: HTMLElement, title: string) => Array.from(container.querySelectorAll<HTMLElement>('.project-thumbnail'))
      .find((c) => c.querySelector('.project-thumbnail__title')?.textContent === title);
    const missingPrompt = () => document.body.querySelector<HTMLElement>('[data-missing-project]');
    const missingButton = (label: string) => Array.from((missingPrompt()!.closest('.dialog') as HTMLElement).querySelectorAll('button'))
      .find((b) => b.textContent?.trim() === label) as HTMLElement;

    /** A project saved to SONG, its tab closed: Home shows its card */
    async function savedProjectOnHome(container: HTMLElement, findByLabelText: (label: string) => Promise<HTMLElement>) {
      await newProjectWithATrack(container, findByLabelText);
      await waitFor(() => expect(tabs(container)[0].hasAttribute('data-unsaved')).toBe(true));
      nextSave = SONG;
      fireEvent.click(container.querySelector('[data-project-tab-close]') as HTMLElement);
      await waitFor(() => expect(prompt()).toBeTruthy());
      fireEvent.click(promptButton('Save'));
      // (the save gives the Home thumbnail up to 1.5 s)
      await waitFor(() => expect(tabs(container)).toHaveLength(0), { timeout: 5000 });
      await waitFor(() => expect(card(container, 'First song')).toBeTruthy());
    }
    /** The file goes, and the app looks again (it does when its window is returned to) */
    async function loseTheFile(container: HTMLElement) {
      disk.delete(SONG);
      act(() => { window.dispatchEvent(new Event('focus')); });
      await waitFor(() => expect(card(container, 'First song')!.hasAttribute('data-missing')).toBe(true));
    }

    it('is marked on Home — and unmarked when the file is back', async () => {
      const { container, findByLabelText } = renderApp();
      await savedProjectOnHome(container, findByLabelText);
      expect(card(container, 'First song')!.hasAttribute('data-missing')).toBe(false);
      const bytes = disk.get(SONG)!;
      await loseTheFile(container);
      expect(card(container, 'First song')!.querySelector('.project-thumbnail__date')?.textContent).toBe('File not found');
      disk.set(SONG, bytes);
      act(() => { window.dispatchEvent(new Event('focus')); });
      await waitFor(() => expect(card(container, 'First song')!.hasAttribute('data-missing')).toBe(false));
    });

    it('opening it says where it was and asks; Cancel leaves it on the list', async () => {
      const { container, findByLabelText } = renderApp();
      await savedProjectOnHome(container, findByLabelText);
      await loseTheFile(container);
      fireEvent.click(card(container, 'First song')!.querySelector('button')!);
      await waitFor(() => expect(missingPrompt()).toBeTruthy());
      expect(missingPrompt()!.textContent).toContain('~/Music/First song.audacityweb');
      fireEvent.click(missingButton('Cancel'));
      await waitFor(() => expect(missingPrompt()).toBeNull());
      expect(tabs(container)).toHaveLength(0);
      expect(await getProjects()).toHaveLength(1);
    });

    it('Remove from list takes it off Home', async () => {
      const { container, findByLabelText } = renderApp();
      await savedProjectOnHome(container, findByLabelText);
      await loseTheFile(container);
      fireEvent.click(card(container, 'First song')!.querySelector('button')!);
      await waitFor(() => expect(missingPrompt()).toBeTruthy());
      fireEvent.click(missingButton('Remove from list'));
      await waitFor(async () => expect(await getProjects()).toHaveLength(0));
      await waitFor(() => expect(card(container, 'First song')).toBeUndefined());
    });

    it('Locate… points it at the file where it now is, and opens it', async () => {
      const { container, findByLabelText } = renderApp();
      await savedProjectOnHome(container, findByLabelText);
      const moved = '/Users/someone/Desktop/Moved song.audacityweb';
      disk.set(moved, disk.get(SONG)!);
      await loseTheFile(container);
      nextOpen = moved;
      fireEvent.click(card(container, 'First song')!.querySelector('button')!);
      await waitFor(() => expect(missingPrompt()).toBeTruthy());
      fireEvent.click(missingButton('Locate…'));
      await waitFor(() => expect(tabText(container)).toEqual(['Moved song']));
      await findByLabelText('Play');
      expect(container.querySelectorAll('[data-track-panel-index]').length).toBe(1);
      const [entry] = await getProjects();
      expect(entry).toMatchObject({ title: 'Moved song', filePath: moved });
    });

    it('a save whose folder has gone asks where instead, and the project lives there from then on', async () => {
      const { container, findByLabelText } = renderApp();
      await savedProjectOnHome(container, findByLabelText);
      fireEvent.click(card(container, 'First song')!.querySelector('button')!);
      await waitFor(() => expect(tabText(container)).toEqual(['First song']));
      await findByLabelText('Play');
      await waitFor(() => expect(container.querySelectorAll('[data-track-panel-index]').length).toBe(1));
      fireEvent.keyDown(document, { key: 't', code: 'KeyT', metaKey: true });
      await waitFor(() => expect(tabText(container)).toEqual(['First song •']));
      unwritable.add(SONG);
      const elsewhere = '/Users/someone/Desktop/First song.audacityweb';
      nextSave = elsewhere;
      fireEvent.click(container.querySelector('[data-project-tab-close]') as HTMLElement);
      await waitFor(() => expect(prompt()).toBeTruthy());
      fireEvent.click(promptButton('Save'));
      await waitFor(() => expect(disk.has(elsewhere)).toBe(true), { timeout: 5000 });
      const bundle = await readProjectFile(bytesToBlob(disk.get(elsewhere)!));
      expect(bundle.tracks).toHaveLength(2);
      await waitFor(async () => {
        const entries = await getProjects();
        expect(entries.map((e) => e.filePath)).toEqual([elsewhere]);
      });
    });

    it('Locate…, with no file picked, changes nothing', async () => {
      const { container, findByLabelText } = renderApp();
      await savedProjectOnHome(container, findByLabelText);
      await loseTheFile(container);
      fireEvent.click(card(container, 'First song')!.querySelector('button')!);
      await waitFor(() => expect(missingPrompt()).toBeTruthy());
      fireEvent.click(missingButton('Locate…'));
      await waitFor(() => expect(missingPrompt()).toBeNull());
      expect(tabs(container)).toHaveLength(0);
      expect((await getProjects())[0]).toMatchObject({ title: 'First song', filePath: SONG });
    });
  });
});
