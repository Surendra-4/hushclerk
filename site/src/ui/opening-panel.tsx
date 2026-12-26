import { formatBytes } from '@odt/app-kit';
import { useEffect, useRef } from 'preact/hooks';
import { Icon } from './icon';
import type { IconName } from './icons';
import { Progress } from './progress';
import { Waiting } from './waiting';

export interface OpeningPanelProps {
  /** The tool's own glyph. */
  icon: IconName;
  /** The name of the file, or "3 files" for several. */
  name: string;
  /** In bytes, all files together. Left out when that is not known. */
  size?: number;
  /** What is under way: "Reading the database". */
  step: string;
  /** How far along the step is. Left out when that is not known. */
  progress?: { value: number; max: number; count?: string };
  /** Left out once there is nothing left to give up: the button then keeps its place and cannot be pressed. */
  onCancel?: () => void;
  /** True where the button that was pressed for this had the focus and is gone: "Cancel" has it next. */
  takeFocus?: boolean;
}

/** The drop panel while a file is read: which file, how large, how far along, and a way out. */
export function OpeningPanel({ icon, name, size, step, progress, onCancel, takeFocus = false }: OpeningPanelProps) {
  const cancel = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (takeFocus) cancel.current?.focus({ preventScroll: true });
  }, []);

  return (
    <div class="dropzone" data-layout="hero" aria-busy="true">
      <Icon name={icon} size={32} />
      <h2 class="dropzone-title">{name}</h2>
      {size !== undefined && <p class="dropzone-size">{formatBytes(size)}</p>}
      {/* Read out once, not on every step. */}
      <p class="sr-only" role="status">
        Opening {name}
      </p>
      {progress === undefined ? <Waiting>{step}</Waiting> : <Progress label={step} {...progress} />}
      <button ref={cancel} type="button" class="on-accent-link" disabled={onCancel === undefined} onClick={onCancel}>
        Cancel
      </button>
    </div>
  );
}
