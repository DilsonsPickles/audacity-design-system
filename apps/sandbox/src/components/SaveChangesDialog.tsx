import { Dialog, DialogFooter, useTheme } from '@audacity-ui/components';

export type SaveChangesChoice = 'save' | 'discard' | 'cancel';

export interface SaveChangesDialogProps {
  /** The project being closed; null = not showing */
  projectTitle: string | null;
  onChoice: (choice: SaveChangesChoice) => void;
  os?: 'macos' | 'windows';
}

/**
 * SAVE CHANGES? (2026-12-09, projects are files — "Yes, prompt"): closing a
 * project, or the window, with changes its file does not have asks first,
 * as Audacity does: Save, Don't save (the changes go), or Cancel (nothing
 * closes). Escape and the title bar's close are Cancel.
 */
export function SaveChangesDialog({ projectTitle, onChoice, os }: SaveChangesDialogProps) {
  const { theme } = useTheme();
  return (
    <Dialog
      isOpen={projectTitle !== null}
      title="Save changes?"
      onClose={() => onChoice('cancel')}
      closeOnClickOutside={false}
      os={os}
      width={400}
      minHeight={0}
      footer={(
        <DialogFooter
          primaryText="Save"
          secondaryText="Cancel"
          tertiaryText="Don't save"
          onPrimaryClick={() => onChoice('save')}
          onSecondaryClick={() => onChoice('cancel')}
          onTertiaryClick={() => onChoice('discard')}
        />
      )}
    >
      <div data-save-changes style={{ display: 'flex', flexDirection: 'column', gap: 8, fontSize: 12 }}>
        <span>Save changes to “{projectTitle}” before closing?</span>
        <span style={{ color: theme.foreground.text.secondary }}>If you don't save, the changes are lost</span>
      </div>
    </Dialog>
  );
}
