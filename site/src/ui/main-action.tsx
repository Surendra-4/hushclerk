import { useId } from 'preact/hooks';
import { Button } from './button';
import type { IconName } from './icons';
import { Progress } from './progress';

export interface MainActionProps {
  icon: IconName;
  /** What a press does. For a download, what is downloaded. */
  label: string;
  /** What will happen, or why the button cannot be pressed yet. Left out, no line is drawn. */
  note?: string;
  disabled?: boolean;
  /** The work is under way and cannot be stopped. */
  busy?: boolean;
  /** Left out where there is nothing to do yet and the button is disabled. */
  onPress?: () => void;
}

/** The one filled button at the foot of the side panel, with a line under it. */
export function MainAction({ icon, label, note, disabled, busy, onPress }: MainActionProps) {
  const noteId = useId();
  return (
    <>
      <Button
        variant="primary"
        size="lg"
        block
        icon={icon}
        busy={busy}
        disabled={disabled}
        aria-describedby={note === undefined ? undefined : noteId}
        onClick={onPress}
      >
        {label}
      </Button>
      {note !== undefined && (
        <p class="side-note" id={noteId} role="status">
          {note}
        </p>
      )}
    </>
  );
}

export interface RunningActionProps {
  /** What is under way: "Replacing". */
  label: string;
  value: number;
  max: number;
  /** How far along, in words: "12 of 97 files". */
  count?: string;
  /** More of what is under way, on a line of its own. */
  note?: string;
  onCancel: () => void;
}

/**
 * What takes the main action's place while its work runs: how far it has got, and a way to stop it.
 * The tool moves the focus from the button that was pressed to "Cancel", which says what is under way.
 * So that is heard once, and no count is read out after it.
 */
export function RunningAction({ label, value, max, count, note, onCancel }: RunningActionProps) {
  const labelId = useId();
  return (
    <>
      {/* A bar cannot be measured against nothing. */}
      <Progress label={label} labelId={labelId} value={value} max={Math.max(max, 1)} count={count} />
      {note !== undefined && <p class="side-note">{note}</p>}
      <Button block aria-describedby={labelId} onClick={onCancel}>
        Cancel
      </Button>
    </>
  );
}
