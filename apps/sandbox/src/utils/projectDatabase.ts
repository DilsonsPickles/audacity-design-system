/**
 * Project Database using IndexedDB via Dexie
 * Stores full project data including audio waveforms and clips
 */

import Dexie, { Table } from 'dexie';

export interface StoredProject {
  id: string;
  title: string;
  dateCreated: number;
  dateModified: number;
  thumbnailUrl?: string;
  isCloudProject: boolean;
  isUploading?: boolean;
  data?: {
    tracks: unknown[]; // justified: load boundary — deserialized JSON from IndexedDB, caller casts to Track[] after validation
    masterEffects?: unknown[]; // justified: load boundary — deserialized JSON from IndexedDB, open effect shape
    playheadPosition: number;
    audioBuffers?: Record<string, ArrayBuffer>; // WAV data keyed by clip ID
  };
}

class ProjectDatabase extends Dexie {
  projects!: Table<StoredProject, string>;

  constructor() {
    super('AudacityProjects');
    this.version(1).stores({
      projects: 'id, dateModified, dateCreated',
    });
  }
}

const db = new ProjectDatabase();

/** One row of the project list: what Home and the tabs show, and how many
 *  tracks the project has — never the project itself */
export type ProjectListEntry = Omit<StoredProject, 'data'> & { trackCount: number };

/**
 * THE PROJECT LIST IS NAMES AND DATES, NOT THE PROJECTS (2026-12-09, found
 * chasing the desktop out-of-memory crash): this returned every stored
 * project WHOLE — tracks, waveforms, audio — about 64 MB for 27 projects,
 * and the app held up to three copies of the answer. The rows are walked one
 * at a time now and only the entry is kept, so a project's data is garbage
 * as soon as the next row is read. To read a project, `getProject(id)`.
 *
 * (IndexedDB still decodes each row to hand it over — it cannot read part of
 * a record. A separate table of entries would avoid that, at the cost of a
 * schema change that older checkouts of the app could not open.)
 */
export async function getProjects(): Promise<ProjectListEntry[]> {
  try {
    const entries: ProjectListEntry[] = [];
    await db.projects.orderBy('dateModified').reverse().each((project) => {
      const { data, ...entry } = project;
      entries.push({ ...entry, trackCount: Array.isArray(data?.tracks) ? data.tracks.length : 0 });
    });
    return entries;
  } catch (error) {
    console.error('Error loading projects from IndexedDB:', error);
    return [];
  }
}

/**
 * Save a project to IndexedDB
 */
export async function saveProject(project: StoredProject): Promise<void> {
  try {
    const now = Date.now();
    const existingProject = await db.projects.get(project.id);

    if (existingProject) {
      // Update existing project
      await db.projects.put({
        ...project,
        dateModified: now,
      });
    } else {
      // Add new project
      await db.projects.add({
        ...project,
        dateCreated: now,
        dateModified: now,
      });
    }
  } catch (error) {
    console.error('Error saving project to IndexedDB:', error);
    throw error;
  }
}

/**
 * Get a single project by ID
 */
export async function getProject(id: string): Promise<StoredProject | null> {
  try {
    const project = await db.projects.get(id);
    return project || null;
  } catch (error) {
    console.error('Error getting project from IndexedDB:', error);
    return null;
  }
}

/**
 * Delete a project from IndexedDB
 */
export async function deleteProject(id: string): Promise<void> {
  try {
    await db.projects.delete(id);
  } catch (error) {
    console.error('Error deleting project from IndexedDB:', error);
    throw error;
  }
}

/**
 * Delete multiple projects
 */
export async function deleteProjects(ids: string[]): Promise<void> {
  try {
    await db.projects.bulkDelete(ids);
  } catch (error) {
    console.error('Error deleting projects from IndexedDB:', error);
    throw error;
  }
}

/**
 * Clear all projects (use with caution!)
 */
export async function clearAllProjects(): Promise<void> {
  await db.projects.clear();
}

/**
 * Get storage usage info
 */
export async function getStorageInfo(): Promise<{ used: number; total: number; available: number }> {
  try {
    if ('storage' in navigator && 'estimate' in navigator.storage) {
      const estimate = await navigator.storage.estimate();
      const used = estimate.usage || 0;
      const total = estimate.quota || 0;
      return {
        used,
        total,
        available: total - used,
      };
    }
    return { used: 0, total: 0, available: 0 };
  } catch (error) {
    console.error('Error getting storage info:', error);
    return { used: 0, total: 0, available: 0 };
  }
}
