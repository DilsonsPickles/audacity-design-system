import { buildProjectFile, readProjectFile } from '../lib/projectFile';
import { getProject, saveProject, updateProject, type StoredProject } from './projectDatabase';
import { markClipAudioSafe } from './audioRecovery';
import type { MasterTrackData } from './masterTrack';

/**
 * PROJECTS ARE FILES IN THE DESKTOP APP (2026-12-09, "can't we just write
 * project files to disk so we can actually save projects properly?"): a
 * project is a `.audacityweb` file at a path the user picked; ⌘S writes to
 * it. The main process does the reading and writing (projectFiles.cjs) —
 * this is the page's side. In the browser there is no such bridge and
 * projects stay in the app's own storage, downloaded to save.
 *
 * The stored row (projectDatabase) of a project with a file is its entry in
 * the recent list and its RECOVERY DRAFT: the autosave goes on writing the
 * tracks there, flagged `unsaved` while they differ from the file, so a
 * reload brings the tab back with its edits. The audio is never in the row
 * — it is read from the file.
 */
export type ProjectFilesApi = NonNullable<Window['electronProjectFiles']>;

export function projectFilesApi(): ProjectFilesApi | null {
  return (typeof window !== 'undefined' && window.electronProjectFiles) || null;
}

/** A path as the user reads it: the home folder as ~ */
export function displayPath(filePath: string): string {
  return filePath.replace(/^\/Users\/[^/]+\//, '~/').replace(/^[A-Za-z]:\\Users\\[^\\]+\\/, '~\\');
}

/** The bytes the bridge hands over, as a Blob (a copy: IPC's view may sit
 *  on a buffer a Blob does not take) */
export function bytesToBlob(bytes: Uint8Array): Blob {
  return new Blob([new Uint8Array(bytes)]);
}

export interface ProjectContent {
  tracks: unknown[]; // justified: the serialised tracks — the file's own shape
  masterEffects: unknown[]; // justified: the serialised effects — the file's own shape
  masterTrack?: MasterTrackData;
  playheadPosition: number;
  audioBuffers: Record<string, ArrayBuffer>;
  thumbnailDataUrl?: string;
}

/** Writes the project to `filePath` and records that it is saved there.
 *  The row keeps the tracks (the draft) and gives up any audio it held. */
export async function writeProjectFile(
  api: ProjectFilesApi,
  id: string,
  filePath: string,
  content: ProjectContent,
): Promise<{ path: string; name: string }> {
  const existing = await getProject(id);
  const blob = await buildProjectFile({ title: existing?.title ?? 'Untitled', ...content });
  const written = await api.write(filePath, new Uint8Array(await blob.arrayBuffer()));
  const saved = (row: StoredProject): StoredProject => ({
    ...row,
    title: written.name,
    filePath: written.path,
    untitled: false,
    unsaved: false,
    dateModified: Date.now(),
    thumbnailUrl: content.thumbnailDataUrl ?? row.thumbnailUrl,
    data: { tracks: content.tracks, masterEffects: content.masterEffects, masterTrack: content.masterTrack, playheadPosition: content.playheadPosition },
  });
  const updated = await updateProject(id, saved);
  if (!updated) {
    await saveProject(saved({ id, title: written.name, dateCreated: Date.now(), dateModified: Date.now(), isCloudProject: false }));
  }
  // The audio is in the file now: the recovery folder gives it up
  markClipAudioSafe(id, Object.keys(content.audioBuffers));
  await api.recoveryClear?.(id).catch(() => undefined);
  return written;
}

/** A local project as it opens. One with a file is read FROM the file —
 *  unless its draft has unsaved edits, which are kept, with the file's
 *  audio. Throws 'not-found' when the file has gone. */
export async function loadLocalProject(id: string): Promise<StoredProject | null> {
  const project = await getProject(id);
  const api = projectFilesApi();
  if (!project || !api) return project;
  const opened = project.filePath ? await fromFile(api, project, project.filePath) : project;
  return withRecoveredAudio(api, opened);
}

async function fromFile(api: ProjectFilesApi, project: StoredProject, filePath: string): Promise<StoredProject> {
  const bundle = await readProjectFile(bytesToBlob(await api.read(filePath)));
  if (project.unsaved && project.data?.tracks) {
    return { ...project, data: { ...project.data, audioBuffers: bundle.audioBuffers } };
  }
  return {
    ...project,
    thumbnailUrl: bundle.thumbnailDataUrl ?? project.thumbnailUrl,
    data: {
      tracks: bundle.tracks,
      masterEffects: bundle.masterEffects ?? [],
      masterTrack: bundle.masterTrack,
      playheadPosition: bundle.playheadPosition,
      audioBuffers: bundle.audioBuffers,
    },
  };
}

/** THE RECOVERY FOLDER (2026-12-09; utils/audioRecovery.ts): the audio made
 *  since the project's file was last written — or all of it, for a project
 *  with no file — joins what the project opens with. Every clip the project
 *  opens with audio for is then SAFE: nothing writes it to the folder again. */
async function withRecoveredAudio(api: ProjectFilesApi, project: StoredProject): Promise<StoredProject> {
  const recovered = await api.recoveryRead?.(project.id).catch(() => []) ?? [];
  const audioBuffers: Record<string, ArrayBuffer> = { ...(project.data?.audioBuffers ?? {}) };
  for (const clip of recovered) {
    const copy = new Uint8Array(clip.bytes);
    audioBuffers[clip.clipId] = copy.buffer;
  }
  markClipAudioSafe(project.id, Object.keys(audioBuffers));
  if (recovered.length === 0) return project;
  return {
    ...project,
    data: { tracks: [], playheadPosition: 0, ...(project.data ?? {}), audioBuffers },
  };
}

/** The name for a new project: "Untitled", then "Untitled 2", … past the
 *  ones already in use */
export function untitledName(taken: string[]): string {
  const used = new Set(taken);
  if (!used.has('Untitled')) return 'Untitled';
  for (let n = 2; ; n++) if (!used.has(`Untitled ${n}`)) return `Untitled ${n}`;
}
