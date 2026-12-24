import { Button } from './button';
import { openLicenceDialog, SharedLicenceDialog } from './licence-dialog';
import { useStoredLicence } from './licence-store';
import './kit.css';

/**
 * The site header's way to the licence key. It shows whether a licence is active, opens the
 * licence dialog, and is where that dialog lives for the whole page.
 */
export function LicenceButton() {
  const { license, expired } = useStoredLicence();
  const active = license !== null && !expired;
  return (
    <>
      <Button
        class="licence-button"
        size="sm"
        icon={active ? 'circle-check' : 'key'}
        data-active={active ? '' : undefined}
        onClick={openLicenceDialog}
      >
        {active ? 'Licence active' : 'Licence key'}
      </Button>
      <SharedLicenceDialog />
    </>
  );
}
