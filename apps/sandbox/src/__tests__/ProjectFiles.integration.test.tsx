import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, waitFor } from '@testing-library/react';

import { audioMockFactory } from './audioMock';
import { renderApp } from './integrationHarness';
import { getProjects } from '../utils/projectDatabase';
import { readProjectFile } from '../lib/projectFile';
import { bytesToBlob, type ProjectFilesApi } from '../utils/projectFileStore';

vi.mock('@audacity-ui/audio', () => audioMockFactory());

// PROJECTS ARE FILES IN THE DESKTOP APP (2026-12-09, "can't we just write
// project files to disk so we can actually save projects properly?" →
// "Files you choose" → "Yes, prompt"). The shell's bridge is faked: a map
// of paths to bytes, and the answers its native dialogs would give.
const disk = new Map<string, Uint8Array>();
let nextSave: string | null = null;
const nameOf = (path: string) => path.split('/').pop()!.replace(/\.audacityweb$/, '');
const bridge: ProjectFilesApi = {
  chooseSave: vi.fn(async () => (nextSave ? { path: nextSave, name: nameOf(nextSave) } : null)),
  chooseOpen: async () => null,
  write: async (path, bytes) => { disk.set(path, bytes); return { path, name: nameOf(path) }; },
  read: async (path) => { const b = disk.get(path); if (!b) throw new Error('not-found'); return b; },
  exists: async (paths) => paths.map((p) => disk.has(p)),
  rename: async (path, name) => ({ path, name }),
  forget: async () => {},
  reveal: async () => {},
};

beforeEach(() => { disk.clear(); nextSave = null; window.electronProjectFiles = bridge; });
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
});
