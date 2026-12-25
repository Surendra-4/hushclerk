import type { DroppedFiles } from '@odt/app-kit';
import { createPortal } from 'preact';
import { useLayoutEffect } from 'preact/hooks';
import type { FilesHandler } from './dropzone';
import { useFileDrop } from './file-drop';
import { markAccepted } from './intake';

export interface PageDropTargetProps {
  /** The extensions the tool takes, each with its dot. */
  accept: readonly string[];
  /** What the veil says while files are held over the page: "Drop files to add them". */
  label: string;
  onFiles: FilesHandler;
}

/**
 * Makes the whole page a drop target for as long as it is mounted, which is while a workspace is
 * showing. While files are held anywhere over the window a veil covers the page, and a drop lands.
 */
export function PageDropTarget({ accept, label, onFiles }: PageDropTargetProps) {
  const { over, handlers } = useFileDrop(({ files, unreadable }: DroppedFiles) => {
    if (files.length > 0 || unreadable.length > 0) onFiles(markAccepted(files, accept), unreadable);
  });

  // As it is drawn, so that no drop falls between this target and the one it takes over from.
  useLayoutEffect(() => {
    document.addEventListener('dragenter', handlers.enter);
    document.addEventListener('dragover', handlers.over);
    document.addEventListener('dragleave', handlers.leave);
    document.addEventListener('drop', handlers.drop);
    return () => {
      document.removeEventListener('dragenter', handlers.enter);
      document.removeEventListener('dragover', handlers.over);
      document.removeEventListener('dragleave', handlers.leave);
      document.removeEventListener('drop', handlers.drop);
    };
  }, [handlers]);

  // Under the body, so that nothing around the tool can clip the veil or stack above it.
  return over ? createPortal(<div class="drop-veil">{label}</div>, document.body) : null;
}
