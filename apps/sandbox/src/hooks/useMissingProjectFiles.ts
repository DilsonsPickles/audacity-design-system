import React from 'react';
import type { StoredProject } from '@audacity-ui/components';
import { projectFilesApi } from '../utils/projectFileStore';

/**
 * WHICH RECENT PROJECTS' FILES HAVE GONE (2026-12-09, "MIssing files?"; the
 * desktop app): the paths of the listed projects whose file is not where it
 * was — moved, renamed or deleted outside the app. Asked of the shell when
 * the list changes and whenever the window is returned to (that is when a
 * file has had the chance to move), so Home marks the card before anyone
 * opens it. Empty in the browser.
 */
export function useMissingProjectFiles(projects: StoredProject[]): ReadonlySet<string> {
  const [missing, setMissing] = React.useState<ReadonlySet<string>>(() => new Set());
  const paths = React.useMemo(
    () => [...new Set(projects.map((p) => p.filePath).filter((p): p is string => !!p))].sort(),
    [projects],
  );
  const key = paths.join('\n');

  React.useEffect(() => {
    const api = projectFilesApi();
    if (!api) return;
    let cancelled = false;
    const check = () => {
      if (paths.length === 0) { setMissing((prev) => (prev.size === 0 ? prev : new Set())); return; }
      void api.exists(paths).then((there) => {
        if (cancelled) return;
        const gone = paths.filter((_, i) => !there[i]);
        setMissing((prev) => (prev.size === gone.length && gone.every((p) => prev.has(p)) ? prev : new Set(gone)));
      }).catch(() => undefined);
    };
    check();
    window.addEventListener('focus', check);
    return () => { cancelled = true; window.removeEventListener('focus', check); };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `key` stands for `paths`
  }, [key]);

  return missing;
}
