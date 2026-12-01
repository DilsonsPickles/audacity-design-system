import React from 'react';
import { useFileBrowser, type FileBrowser, type UseFileBrowserOptions } from './useFileBrowser';

const FileBrowserContext = React.createContext<FileBrowser | null>(null);

/**
 * THE FILES PANEL'S STATE LIVES HERE, NOT IN APP (2026-12-01, "why is this
 * preview player so laggy?"): the hook used to be called by App, so every
 * selection and every step of a preview (loading, ready, playing) re-rendered
 * the whole editor — four times a file. A provider's own state re-renders
 * only what reads it: the panel. It still sits above the docks, so moving the
 * panel between them loses nothing.
 */
export function FileBrowserProvider({ children, ...options }: UseFileBrowserOptions & { children: React.ReactNode }) {
  const browser = useFileBrowser(options);
  return <FileBrowserContext.Provider value={browser}>{children}</FileBrowserContext.Provider>;
}

export function useFileBrowserContext(): FileBrowser {
  const browser = React.useContext(FileBrowserContext);
  if (!browser) throw new Error('useFileBrowserContext must be used within a FileBrowserProvider');
  return browser;
}
