import { Switch } from '../../ui/check';
import { includeUnchanged, preview, setIncludeUnchanged } from './store';

/**
 * The one choice about the download itself: only what changed, or a whole copy of what was added. It
 * comes with the preview, before which there is no download to think about.
 */
export function DownloadPanel() {
  if (preview.value === null) return null;
  return (
    <section class="side-section">
      <h3>Download</h3>
      <Switch
        checked={includeUnchanged.value}
        hint="The ZIP then holds every file you added, so it can replace the whole folder."
        onChange={(event) => {
          const input = event.currentTarget;
          void setIncludeUnchanged(input.checked).then(() => {
            // The settings are switched off while a finished ZIP is built again, and this one loses the
            // focus with them. It gets it back once they have been drawn as they were.
            requestAnimationFrame(() => {
              if (document.activeElement === document.body) input.focus({ preventScroll: true });
            });
          });
        }}
      >
        Include the unchanged files too
      </Switch>
    </section>
  );
}
