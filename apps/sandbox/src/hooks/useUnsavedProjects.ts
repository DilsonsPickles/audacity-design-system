import React from 'react';
import type { StoredProject } from '@audacity-ui/components';

export interface UseUnsavedProjectsDeps {
  currentProjectId: string | null;
  /** Whether the project in front has changes its file does not */
  currentUnsaved: boolean;
  /** The stored list: a tab not looked at since launch reads its entry's flag */
  projects: StoredProject[];
  openProjectIds: string[];
}

/**
 * WHICH OPEN PROJECTS ARE UNSAVED (2026-12-09, projects are files). Only the
 * project in front can change, so each tab's answer is remembered as it was
 * when the tab was left; a tab restored at launch and not yet looked at
 * reads the flag its draft was stored with.
 */
export function useUnsavedProjects(deps: UseUnsavedProjectsDeps): (id: string) => boolean {
  const { currentProjectId, currentUnsaved, projects, openProjectIds } = deps;
  const [seen, setSeen] = React.useState<ReadonlyMap<string, boolean>>(() => new Map());

  React.useEffect(() => {
    if (!currentProjectId) return;
    setSeen((prev) => {
      if (prev.get(currentProjectId) === currentUnsaved) return prev;
      return new Map(prev).set(currentProjectId, currentUnsaved);
    });
  }, [currentProjectId, currentUnsaved]);

  // A closed tab is forgotten: opened again, it is read afresh
  React.useEffect(() => {
    setSeen((prev) => {
      const kept = [...prev].filter(([id]) => openProjectIds.includes(id));
      return kept.length === prev.size ? prev : new Map(kept);
    });
  }, [openProjectIds]);

  return React.useCallback((id: string) => {
    if (id === currentProjectId) return currentUnsaved;
    return seen.get(id) ?? !!projects.find((p) => p.id === id)?.unsaved;
  }, [currentProjectId, currentUnsaved, seen, projects]);
}
