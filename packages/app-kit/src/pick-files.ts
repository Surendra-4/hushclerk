import { isClutterPath, sortByPath } from './intake-file';
import type { IntakeFile } from './intake-file';

export interface PickOptions {
  /** 'single' (the default) for one file, 'multiple' for any number, 'folder' for everything under one folder. */
  mode?: 'single' | 'multiple' | 'folder';
  /**
   * The file types the dialog lists, written as for an input's `accept` attribute:
   * ".docx,.pptx,.xlsx". It narrows the dialog only: the visitor can still pick another type, and
   * browsers ignore it for a folder, so check what comes back.
   */
  accept?: string;
}

/**
 * Opens the browser's file dialog and resolves with what the visitor picked, sorted by path and
 * without system clutter. In 'folder' mode each path starts with the folder's own name.
 * Resolves with an empty list when the dialog is cancelled.
 *
 * Browsers open the dialog only in answer to a click or key press, so call it from that handler.
 */
export function pickFiles({ mode = 'single', accept = '' }: PickOptions = {}): Promise<IntakeFile[]> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.hidden = true;
    input.accept = accept;
    // A browser without folder picking (most phones) ignores `webkitdirectory`; `multiple` then
    // still lets the visitor select the folder's files by hand.
    input.multiple = mode !== 'single';
    input.webkitdirectory = mode === 'folder';

    const settle = (): void => {
      input.remove();
      const picked = Array.from(input.files ?? [], (file) => ({ file, path: file.webkitRelativePath || file.name }));
      resolve(sortByPath(picked.filter(({ path }) => !isClutterPath(path))));
    };
    input.addEventListener('change', settle);
    input.addEventListener('cancel', settle);

    // Browsers have been known to discard a detached input while its dialog is open, and then
    // neither event ever arrives.
    document.body.append(input);
    input.click();
  });
}
