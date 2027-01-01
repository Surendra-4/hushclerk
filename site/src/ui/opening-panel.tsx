import { formatBytes } from '@odt/app-kit';
import { useEffect, useRef } from 'preact/hooks';
import { Icon } from './icon';
import type { IconName } from './icons';
import { focusForTool, focusIsNowhere } from './late-focus';
import { pressedByKey } from './pressed-by-key';
import { Progress } from './progress';
import { useSayAtStart } from './tool-start';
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
  /**
   * True where the button that was pressed for this had the focus and is gone: "Cancel" has it next.
   * It has it also, without being told, where the button was pressed with a key.
   */
  takeFocus?: boolean;
}

/** The drop panel while a file is read: which file, how large, how far along, and a way out. It stands in a ToolStart. */
export function OpeningPanel({ icon, name, size, step, progress, onCancel, takeFocus = false }: OpeningPanelProps) {
  const cancel = useRef<HTMLButtonElement>(null);
  const say = useSayAtStart();
  // The panel is drawn a moment before this: whoever has put the focus somewhere by then keeps it, and whoever
  // has clicked somewhere by then is still there for what comes later.
  useEffect(() => {
    if ((takeFocus || pressedByKey()) && focusIsNowhere()) focusForTool(cancel.current, { preventScroll: true });
  }, []);

  // Read out once, not on every step.
  useEffect(() => say(`Opening ${name}`), [say, name]);

  return (
    <div class="dropzone" data-layout="hero" aria-busy="true">
      <Icon name={icon} size={32} />
      <h2 class="dropzone-title">{name}</h2>
      {size !== undefined && <p class="dropzone-size">{formatBytes(size)}</p>}
      {progress === undefined ? <Waiting quiet>{step}</Waiting> : <Progress label={step} {...progress} />}
      <button ref={cancel} type="button" class="on-accent-link" disabled={onCancel === undefined} onClick={onCancel}>
        Cancel
      </button>
    </div>
  );
}
