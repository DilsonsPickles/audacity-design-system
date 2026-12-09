/**
 * The Electron shell's bridge (apps/desktop/src/preload.cjs), absent in the
 * browser. Keep in step with the preload.
 */
export type MicrophoneAccessStatus = 'granted' | 'denied' | 'restricted' | 'not-determined' | 'unknown';

declare global {
  interface Window {
    /** The Files panel's read-only bridge (2026-11-30; fileBridge.cjs) */
    electronFiles?: {
      places: () => Promise<Array<{ id: string; name: string; removable: boolean }>>;
      list: (id: string) => Promise<Array<{ id: string; name: string; kind: 'folder' | 'audio'; size?: number }>>;
      read: (id: string) => Promise<Uint8Array>;
      addFolder: () => Promise<{ id: string; name: string } | null>;
      removeFolder: (id: string) => Promise<void>;
      reveal: (id: string) => Promise<void>;
    };
    /** Projects as files (2026-12-09; projectFiles.cjs): written and read
     *  by the main process, only at paths picked in its own dialogs */
    electronProjectFiles?: {
      chooseSave: (name: string) => Promise<{ path: string; name: string } | null>;
      chooseOpen: () => Promise<{ path: string; name: string } | null>;
      write: (path: string, bytes: Uint8Array) => Promise<{ path: string; name: string }>;
      read: (path: string) => Promise<Uint8Array>;
      exists: (paths: string[]) => Promise<boolean[]>;
      rename: (path: string, name: string) => Promise<{ path: string; name: string }>;
      forget: (path: string) => Promise<void>;
      reveal: (path: string) => Promise<void>;
      /** THE RECOVERY FOLDER (2026-12-09; projectRecovery.cjs): audio that is
       *  in no project file yet, a WAV per clip per project. Optional: a
       *  shell not yet restarted has none, and the app then keeps none. */
      recoveryWrite?: (projectId: string, clipId: string, bytes: Uint8Array) => Promise<void>;
      recoveryRead?: (projectId: string) => Promise<Array<{ clipId: string; bytes: Uint8Array }>>;
      recoveryClear?: (projectId: string) => Promise<void>;
      /** Removes the folders of projects not named; how many went */
      recoveryPrune?: (keepProjectIds: string[]) => Promise<number>;
    };
    electronShell?: {
      openNewWindow: () => void;
      /** The window has no native title bar: the app draws one, with the
       *  traffic lights inset over its left end (macOS, 2026-11-11) */
      customTitleBar?: boolean;
      /** The window has macOS vibrancy behind the title bar: the bar is
       *  drawn translucent, the rest of the page solid (2026-11-11) */
      titleBarVibrancy?: boolean;
      /** Draw the window's native parts (vibrancy, traffic lights, menus)
       *  in the app's theme rather than the OS appearance (2026-11-11) */
      setAppearance?: (mode: 'light' | 'dark' | 'system') => void;
      /** The microphone's OS permission (2026-11-04) */
      microphoneAccessStatus?: () => Promise<MicrophoneAccessStatus>;
      /** Prompts while undetermined; resolves to whether access was granted */
      requestMicrophoneAccess?: () => Promise<boolean>;
      /** Opens the OS's microphone privacy pane */
      openMicrophoneSettings?: () => Promise<void>;
      /** The native context-menu event, for right-clicks the title bar's
       *  drag region eats (2026-11-17); returns unsubscribe */
/** Whether the page has unsaved changes: while it has, a close is
       *  handed to it (2026-12-09) */
      setUnsaved?: (unsaved: boolean) => void;
      /** The window was asked to close while unsaved; returns unsubscribe */
      onCloseRequested?: (handler: () => void) => () => void;
      /** Close the window now (the page has asked what it needed to) */
      confirmClose?: () => void;
      /** The close was cancelled */
      cancelClose?: () => void;
            onContextMenuFallback?: (handler: (point: { x: number; y: number }) => void) => () => void;
    };
  }
}
