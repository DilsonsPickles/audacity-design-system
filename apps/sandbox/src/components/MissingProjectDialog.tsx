import { Dialog, DialogFooter, useTheme } from '@audacity-ui/components';

export type MissingProjectChoice = 'locate' | 'remove' | 'cancel';

export interface MissingProjectDialogProps {
  /** The project whose file was not found; null = not showing */
  project: { title: string; displayPath: string } | null;
  onChoice: (choice: MissingProjectChoice) => void;
  os?: 'macos' | 'windows';
}

/**
 * PROJECT FILE NOT FOUND (2026-12-09, "MIssing files?"): opening a recent
 * project whose file has been moved, renamed or deleted says where it was
 * and asks — Locate… (pick the file where it now is; the entry follows it),
 * Remove from list, or Cancel. Nothing is deleted from disk either way.
 */
export function MissingProjectDialog({ project, onChoice, os }: MissingProjectDialogProps) {
  const { theme } = useTheme();
  return (
    <Dialog
      isOpen={project !== null}
      title="Project file not found"
      onClose={() => onChoice('cancel')}
      closeOnClickOutside={false}
      os={os}
      width={440}
      minHeight={0}
      footer={(
        <DialogFooter
          primaryText="Locate…"
          secondaryText="Cancel"
          tertiaryText="Remove from list"
          onPrimaryClick={() => onChoice('locate')}
          onSecondaryClick={() => onChoice('cancel')}
          onTertiaryClick={() => onChoice('remove')}
        />
      )}
    >
      <div data-missing-project style={{ display: 'flex', flexDirection: 'column', gap: 8, fontSize: 12 }}>
        <span>“{project?.title}” is not where it was saved:</span>
        <span style={{ color: theme.foreground.text.secondary, wordBreak: 'break-all' }}>{project?.displayPath}</span>
        <span>It may have been moved, renamed or deleted. If it has moved, locate it to go on working in it</span>
      </div>
    </Dialog>
  );
}
