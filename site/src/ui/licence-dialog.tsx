import { signal } from '@preact/signals';
import { Dialog } from './dialog';
import { LicenceForm } from './licence-form';

export interface LicenceDialogProps {
  open: boolean;
  onClose: () => void;
}

/** The dialog in which a visitor enters a licence key, sees what it unlocks, or removes it. */
export function LicenceDialog({ open, onClose }: LicenceDialogProps) {
  return (
    <Dialog open={open} onClose={onClose} title="Licence key">
      <LicenceForm focusKey />
    </Dialog>
  );
}

const shared = signal(false);

/**
 * Opens the page's one licence dialog, the one the site header draws on every page. A paywall
 * opens this one and keeps none of its own: the paywall is gone the moment a key is accepted, and
 * the dialog must outlive it to say so.
 */
export function openLicenceDialog(): void {
  shared.value = true;
}

/** Draws the dialog that `openLicenceDialog` opens. The site header mounts it, once a page. */
export function SharedLicenceDialog() {
  return (
    <LicenceDialog
      open={shared.value}
      onClose={() => {
        shared.value = false;
      }}
    />
  );
}
