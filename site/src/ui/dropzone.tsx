import { pickFiles } from '@odt/app-kit';
import type { DroppedFiles, PickOptions } from '@odt/app-kit';
import { Button } from './button';
import { useFileDrop } from './file-drop';
import { Icon } from './icon';
import { markAccepted } from './intake';
import type { OfferedFile } from './intake';
import './kit.css';

/**
 * Receives what the visitor added: every file, each marked with whether its type is one the tool
 * takes, and the paths of anything in a drop that the browser could not read.
 */
export type FilesHandler = (files: OfferedFile[], unreadable: string[]) => void;

export interface DropzoneProps {
  /** 'hero' is the panel a tool page opens with; 'compact' adds more from inside a workspace. */
  layout: 'hero' | 'compact';
  /** The extensions the tool takes, each with its dot: ['.docx', '.pptx']. */
  accept: readonly string[];
  /**
   * Whether the file dialog lets the visitor pick several files. A drop can carry several either
   * way, so a tool that takes one file decides what happens to the others.
   */
  multiple?: boolean;
  /** Offer a second button that takes a whole folder. */
  folders?: boolean;
  /** One line saying what to add. */
  prompt: string;
  /** "Choose files", or "Choose a file" without `multiple`, unless given. */
  buttonLabel?: string;
  /** True while the tool reads what was added: the zone then takes nothing more. */
  busy?: boolean;
  onFiles: FilesHandler;
}

function dropHint(multiple: boolean, folders: boolean): string {
  if (folders) return 'or drop files or a folder here';
  return multiple ? 'or drop files here' : 'or drop a file here';
}

/** Where files come in: a button that opens the file dialog, and a target to drop them on. */
export function Dropzone({
  layout,
  accept,
  multiple = false,
  folders = false,
  prompt,
  buttonLabel,
  busy = false,
  onFiles,
}: DropzoneProps) {
  const hand = ({ files, unreadable }: DroppedFiles): void => {
    if (files.length > 0 || unreadable.length > 0) onFiles(markAccepted(files, accept), unreadable);
  };
  const { over, reading, handlers } = useFileDrop(hand);
  const occupied = busy || reading;

  const choose = async (mode: PickOptions['mode']): Promise<void> => {
    hand({ files: await pickFiles({ mode, accept: accept.join(',') }), unreadable: [] });
  };

  const hero = layout === 'hero';
  const variant = hero ? 'inverse' : 'secondary';
  const size = hero ? 'xl' : 'md';
  const chooseFiles = (
    <Button variant={variant} size={size} busy={occupied} onClick={() => void choose(multiple ? 'multiple' : 'single')}>
      {buttonLabel ?? (multiple ? 'Choose files' : 'Choose a file')}
    </Button>
  );

  return (
    <div
      class="dropzone"
      data-layout={layout}
      data-state={occupied ? 'busy' : over ? 'over' : 'idle'}
      aria-busy={occupied ? 'true' : undefined}
      onDragEnter={handlers.enter}
      onDragOver={handlers.over}
      onDragLeave={handlers.leave}
      onDrop={handlers.drop}
    >
      {hero && <Icon name="files" size={32} />}
      {folders ? (
        <div class="dropzone-actions">
          {chooseFiles}
          <Button
            variant={hero ? 'inverse-outline' : variant}
            size={size}
            disabled={occupied}
            onClick={() => void choose('folder')}
          >
            Choose a folder
          </Button>
        </div>
      ) : (
        chooseFiles
      )}
      <p class="dropzone-hint">{dropHint(multiple, folders)}</p>
      <p class="dropzone-types">{prompt}</p>
    </div>
  );
}
