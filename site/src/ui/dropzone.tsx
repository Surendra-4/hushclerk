import { pickFiles } from '@odt/app-kit';
import type { DroppedFiles, PickOptions } from '@odt/app-kit';
import { useRef } from 'preact/hooks';
import { Button } from './button';
import { useFileDrop } from './file-drop';
import { counted } from './format-count';
import { Icon } from './icon';
import { markAccepted } from './intake';
import type { OfferedFile } from './intake';
import { askedNow } from './late-focus';
import { OpeningPanel } from './opening-panel';
import { useSampleFetch } from './sample';
import type { Sample } from './sample';
import { useTellStart } from './tool-start';
import './kit.css';

/**
 * Receives what the visitor added: every file, each marked with whether its type is one the tool
 * takes, and the paths of anything in a drop that the browser could not read.
 */
export type FilesHandler = (files: OfferedFile[], unreadable: string[]) => void;

export interface SampleOffer extends Sample {
  /**
   * Called with the files when they are here, before `onFiles` gets them as it gets the visitor's own:
   * for a tool that has to know the sample from other files later.
   */
  onArrive?: (files: readonly File[]) => void;
}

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
  /**
   * Files for a visitor who has none at hand, under a button of their own. For the panel a tool page
   * opens with, inside a ToolStart, which says so when they do not come. The panel goes on saying that
   * they are on their way until the tool, once `onFiles` has them, takes this Dropzone off the screen:
   * a tool that offers a sample has to do that.
   */
  sample?: SampleOffer;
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
  sample,
  onFiles,
}: DropzoneProps) {
  const tellStart = useTellStart();
  const hand = ({ files, unreadable }: DroppedFiles): void => {
    if (files.length === 0 && unreadable.length === 0) return;
    tellStart('files-in');
    onFiles(markAccepted(files, accept), unreadable);
  };
  const { over, reading, handlers } = useFileDrop(hand);
  const occupied = busy || reading;

  /** Hands the sample on as asked for at the press on its button, however long fetching it took. */
  const asAsked = useRef<ReturnType<typeof askedNow>>((handOver) => handOver());
  const { state, ask, giveUp } = useSampleFetch(
    (files) => {
      asAsked.current(() => {
        sample?.onArrive?.(files);
        hand({ files: files.map((file) => ({ file, path: file.name })), unreadable: [] });
      });
    },
    () => tellStart('failed'),
  );
  /** Whether the sample's button had the focus as it was pressed: Safari gives it none for a click. */
  const pressedInFocus = useRef(false);

  const choose = async (mode: PickOptions['mode']): Promise<void> => {
    hand({ files: await pickFiles({ mode, accept: accept.join(',') }), unreadable: [] });
  };

  if (sample !== undefined && state !== 'idle') {
    const [first, ...others] = sample.files;
    return (
      <OpeningPanel
        icon="files"
        name={others.length === 0 ? first : counted(sample.files.length, 'file')}
        step="Fetching the sample"
        takeFocus={pressedInFocus.current}
        onCancel={
          state === 'here'
            ? undefined
            : () => {
                giveUp();
                tellStart('given-up');
              }
        }
      />
    );
  }

  const hero = layout === 'hero';
  const variant = hero ? 'inverse' : 'secondary';
  const size = hero ? 'xl' : 'md';
  const chooseFiles = (
    <Button
      variant={variant}
      size={size}
      busy={occupied}
      // For a press that is made before the tool has come: config/early-press.ts.
      data-opens-files=""
      onClick={() => void choose(multiple ? 'multiple' : 'single')}
    >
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
            data-opens-files=""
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
      {sample !== undefined && (
        <button
          type="button"
          class="on-accent-link"
          data-sample
          disabled={occupied}
          onClick={(event) => {
            pressedInFocus.current = document.activeElement === event.currentTarget;
            asAsked.current = askedNow();
            tellStart('asked');
            ask(sample.files);
          }}
        >
          {sample.label}
        </button>
      )}
    </div>
  );
}
