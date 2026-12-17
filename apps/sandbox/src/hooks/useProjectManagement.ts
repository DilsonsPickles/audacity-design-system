import { useCallback } from 'react';
import { TracksState, TracksAction } from '../contexts/TracksContext';
import { saveProject, getProject, getProjects } from '../utils/projectDatabase';
import { projectFilesApi, writeProjectFile, displayPath, untitledName } from '../utils/projectFileStore';
import { settleWithin } from '../utils/settleWithin';
import { audioClipIds } from '../utils/audioRecovery';

/** How long a save waits for the Home thumbnail before going on without it */
const THUMBNAIL_LIMIT_MS = 1500;
import { toast } from '@audacity-ui/components';
import type { AudioPlaybackManager } from '@audacity-ui/audio';
import { downloadProjectFile, readProjectFile, projectFileName } from '../lib/projectFile';
import { masterTrackOf, readMasterTrack } from '../utils/masterTrack';

export interface UseProjectManagementOptions {
  dispatch: React.Dispatch<TracksAction>;
  currentProjectId: string | null;
  state: TracksState;
  scrollContainerRef: React.RefObject<HTMLDivElement | null>;
  setIsCloudProject: (value: boolean) => void;
  setCurrentProjectId: (value: string | null) => void;
  audioManagerRef: React.RefObject<AudioPlaybackManager>;
  /** Re-reads the project list after a save changed it (a file's path, a
   *  name) — the desktop app's file saves */
  refreshProjects?: () => Promise<void>;
}

export interface SaveToFileOptions {
  /** Save as: always ask where, even when the project has a file */
  as?: boolean;
  /** Runs after the place is picked and before anything is written (the
   *  "Copying project" block) */
  beforeWrite?: () => Promise<void>;
}

export interface UseProjectManagementReturn {
  createNewProject: () => Promise<string>;
  handleSaveToComputer: () => Promise<void>;
  /** THE DESKTOP APP: saves the project in front to its file — asking where
   *  first when it has none, or for Save as. Resolves to whether it was
   *  saved (false: cancelled, failed, or no desktop shell). */
  saveProjectToFile: (options?: SaveToFileOptions) => Promise<boolean>;
  /** Reads a `.audacityweb` file the user picked from their computer,
   *  reconstructs tracks + audio buffers, persists a new IndexedDB row,
   *  and switches the editor to it. Returns the new project id. */
  openProjectFromFile: (file: File) => Promise<string | null>;
}

/**
 * Hook for managing project creation and saving
 * Handles creating new projects and saving project data to IndexedDB
 */
export function useProjectManagement(options: UseProjectManagementOptions): UseProjectManagementReturn {
  const {
    dispatch,
    currentProjectId,
    state,
    scrollContainerRef,
    setIsCloudProject,
    setCurrentProjectId,
    audioManagerRef,
    refreshProjects,
  } = options;

  // Handler for creating a new project
  // (named by newProjectTitle, below)
  const createNewProject = useCallback(async () => {
    const projectId = `project-${Date.now()}`;

    // In the desktop app a new project is "Untitled" until it is saved to
    // a file (2026-12-09); in the browser it is named by the date, as before
    const untitled = projectFilesApi() !== null;
    const newProject = {
      id: projectId,
      title: untitled
        ? untitledName((await getProjects()).filter((p) => p.untitled).map((p) => p.title))
        : newProjectTitle(new Date()),
      untitled: untitled || undefined,
      dateCreated: Date.now(),
      dateModified: Date.now(),
      isCloudProject: false,
      thumbnailUrl: undefined,
    };

    // Save to IndexedDB
    await saveProject(newProject);

    // Reset state to start fresh
    dispatch({ type: 'RESET_STATE' });
    setIsCloudProject(false);

    setCurrentProjectId(projectId);
    return projectId;
  }, [dispatch, setIsCloudProject, setCurrentProjectId]);

  // Save the open project as a real .audacityweb file the user can move,
  // back up, email, or re-open later. Bundles tracks JSON + per-clip WAVs
  // + a thumbnail JPG into a single ZIP and triggers a browser download.
  // Also mirrors the latest state into IndexedDB so the home tab thumbnail
  // stays current.
  // A thumbnail of the canvas for Home — optional, and never waited on for
  // long: the library that draws it does not finish in a hidden window
  const captureThumbnail = useCallback((): Promise<string | undefined> => {
    const element = scrollContainerRef.current;
    if (!element) return Promise.resolve(undefined);
    return settleWithin((async () => {
      const domtoimage = (await import('dom-to-image-more')).default;
      return domtoimage.toJpeg(element, {
        quality: 0.8,
        bgcolor: '#F5F5F7',
        width: 448,
        height: 252,
        style: { transform: 'scale(1)', transformOrigin: 'top left' },
      });
    })(), THUMBNAIL_LIMIT_MS);
  }, [scrollContainerRef]);

  // PROJECTS ARE FILES IN THE DESKTOP APP (2026-12-09): ⌘S writes the
  // project to its file; one that has none yet — and Save as — asks where
  // in the native dialog first. See utils/projectFileStore.ts.
  const saveProjectToFile = useCallback(async ({ as = false, beforeWrite }: SaveToFileOptions = {}): Promise<boolean> => {
    const api = projectFilesApi();
    if (!api || !currentProjectId) return false;
    try {
      const project = await getProject(currentProjectId);
      if (!project) {
        toast.error('Save failed', 'The project could not be found on this computer');
        return false;
      }
      let filePath = as ? undefined : project.filePath;
      if (!filePath) {
        const picked = await api.chooseSave(project.title || 'Untitled');
        if (!picked) return false;
        filePath = picked.path;
      }
      await beforeWrite?.();
      // The file holds THIS project's audio: the engine holds every open
      // project's, and each clip is encoded only if it is one of ours
      const audioBuffers: Record<string, ArrayBuffer> = {};
      const manager = audioManagerRef.current;
      if (manager) {
        for (const clipId of audioClipIds(state.tracks)) {
          const wav = manager.exportClipBufferAsWav(clipId);
          if (wav) audioBuffers[clipId] = wav;
        }
      }
      const content = {
        tracks: state.tracks,
        masterEffects: state.masterEffects,
        masterTrack: masterTrackOf(state),
        playheadPosition: state.playheadPosition,
        audioBuffers,
        thumbnailDataUrl: await captureThumbnail(),
      };
      // THE FOLDER HAS GONE (2026-12-09, "MIssing files?"): a file that
      // cannot be written where it was — its folder moved, a disk unplugged
      // — asks where instead of failing. (A file merely deleted is written
      // again in its place.)
      let relocated = false;
      const written = await writeProjectFile(api, currentProjectId, filePath, content).catch(async (error: unknown) => {
        if (!/ENOENT/.test(String(error))) throw error;
        toast.info('Folder not found', `${displayPath(filePath)} cannot be written. Choose where to save`);
        const picked = await api.chooseSave(project.title || 'Untitled');
        if (!picked) return null;
        relocated = true;
        return writeProjectFile(api, currentProjectId, picked.path, content);
      });
      if (!written) return false;
      // Save as leaves the file it came from in the recent list
      if (!relocated && project.filePath && project.filePath !== written.path) {
        await saveProject({
          id: `project-${Date.now()}`,
          title: project.title,
          filePath: project.filePath,
          thumbnailUrl: project.thumbnailUrl,
          isCloudProject: false,
          dateCreated: project.dateCreated,
          dateModified: project.dateModified,
        });
      }
      dispatch({ type: 'MARK_SAVED' });
      await refreshProjects?.();
      toast.success('Project saved', displayPath(written.path));
      return true;
    } catch (error) {
      console.error('Error saving project file:', error);
      toast.error('Save failed', 'The project file could not be written. Try again');
      return false;
    }
  }, [currentProjectId, state.tracks, state.masterEffects, state.masterEnvelope, state.showMasterTrack, state.masterTrackHeight, state.masterLanes, state.masterAutomation, state.masterLanesCollapsed, state.playheadPosition, audioManagerRef, captureThumbnail, dispatch, refreshProjects]);

  const handleSaveToComputer = useCallback(async () => {
    // The desktop app saves to the project's file, not to a download
    if (projectFilesApi()) {
      await saveProjectToFile();
      return;
    }
    if (!currentProjectId) {
      toast.error('Download failed', 'There is no project open');
      return;
    }

    try {
      const project = await getProject(currentProjectId);
      if (!project) {
        toast.error('Download failed', 'The project could not be found on this computer');
        return;
      }

      // Capture a thumbnail of the canvas (best-effort).
      let thumbnailDataUrl: string | undefined;
      if (scrollContainerRef.current) {
        try {
          const domtoimage = (await import('dom-to-image-more')).default;
          thumbnailDataUrl = await domtoimage.toJpeg(scrollContainerRef.current, {
            quality: 0.8,
            bgcolor: '#F5F5F7',
            width: 448,
            height: 252,
            style: { transform: 'scale(1)', transformOrigin: 'top left' },
          });
        } catch {
          // Thumbnail is optional.
        }
      }

      // Pull per-clip audio buffers out of the playback manager.
      const wavBuffers: Record<string, ArrayBuffer> = {};
      const audioManager = audioManagerRef.current;
      if (audioManager) {
        const exported = audioManager.exportBuffersAsWav();
        for (const [clipId, wavData] of exported) {
          wavBuffers[clipId] = wavData;
        }
      }

      const title = project.title || 'Untitled Project';

      // Trigger the real file download.
      await downloadProjectFile({
        title,
        tracks: state.tracks,
        masterEffects: state.masterEffects,
        masterTrack: masterTrackOf(state),
        playheadPosition: state.playheadPosition,
        audioBuffers: wavBuffers,
        thumbnailDataUrl,
      });

      // Also persist the latest snapshot to IndexedDB so the home tab
      // shows the current thumbnail next time the user comes back.
      await saveProject({
        ...project,
        data: {
          tracks: state.tracks,
          masterEffects: state.masterEffects,
          masterTrack: masterTrackOf(state),
          playheadPosition: state.playheadPosition,
          audioBuffers: wavBuffers,
        },
        thumbnailUrl: thumbnailDataUrl ?? project.thumbnailUrl,
      });

      // The second line is the destination, nothing more (2026-10-20: the
      // title carries the verb) — the browser's downloads folder
      toast.success('Project downloaded', `Downloads/${projectFileName(title)}`);
    } catch (error) {
      console.error('Error saving project:', error);
      toast.error('Download failed', 'The project file could not be written. Try again');
    }
  }, [currentProjectId, state.tracks, state.masterEffects, state.masterEnvelope, state.showMasterTrack, state.masterTrackHeight, state.masterLanes, state.masterAutomation, state.masterLanesCollapsed, state.playheadPosition, scrollContainerRef, audioManagerRef, saveProjectToFile]);

  const openProjectFromFile = useCallback(
    async (file: File): Promise<string | null> => {
      try {
        const bundle = await readProjectFile(file);

        const audioManager = audioManagerRef.current;
        if (audioManager && Object.keys(bundle.audioBuffers).length > 0) {
          await audioManager.importBuffersFromWav(bundle.audioBuffers);
        }

        const projectId = `project-${Date.now()}`;
        await saveProject({
          id: projectId,
          title: bundle.title,
          dateCreated: Date.now(),
          dateModified: Date.now(),
          isCloudProject: false,
          isUploading: false,
          thumbnailUrl: bundle.thumbnailDataUrl,
          data: {
            tracks: bundle.tracks,
            masterEffects: bundle.masterEffects ?? [],
            masterTrack: bundle.masterTrack,
            playheadPosition: bundle.playheadPosition,
            audioBuffers: bundle.audioBuffers,
          },
        });

        setCurrentProjectId(projectId);
        setIsCloudProject(false);
        dispatch({ type: 'SET_TRACKS', payload: bundle.tracks as TracksState['tracks'] });
        dispatch({
          type: 'SET_MASTER_EFFECTS',
          payload: (Array.isArray(bundle.masterEffects) ? bundle.masterEffects : []) as TracksState['masterEffects'],
        });
        dispatch({ type: 'LOAD_MASTER_TRACK', payload: readMasterTrack(bundle.masterTrack) });
        dispatch({ type: 'SET_PLAYHEAD_POSITION', payload: bundle.playheadPosition });
        if (audioManager) audioManager.loadClips(bundle.tracks as TracksState['tracks'], 0);

        toast.success('Project opened', bundle.title || file.name);
        return projectId;
      } catch (error) {
        console.error('Error opening project file:', error);
        const message = error instanceof Error ? error.message : 'The file could not be read as a project';
        toast.error('Open failed', message);
        return null;
      }
    },
    [audioManagerRef, dispatch, setCurrentProjectId, setIsCloudProject],
  );

  return {
    createNewProject,
    handleSaveToComputer,
    saveProjectToFile,
    openProjectFromFile,
  };
}

/** A new project's name: its date and time TO THE MINUTE (2026-11-19, "does
 *  time need seconds in project name?" — no: the seconds only lengthened
 *  every tab; a project is told apart by its id, not its name) */
export function newProjectTitle(date: Date): string {
  return `New Project ${date.toLocaleString('en-US', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  })}`;
}
