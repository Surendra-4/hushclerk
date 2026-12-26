import { useId } from 'preact/hooks';
import './kit.css';

export interface ProgressProps {
  /** What is under way: "Reading files". It is shown above the bar and names it for screen readers. */
  label: string;
  value: number;
  /** The value at which the work is done. 1 unless given. */
  max?: number;
  /** How far along, in words: "12 of 97 files". Shown beside the label. */
  count?: string;
  /** An id for the label, where something else is described by it. */
  labelId?: string;
}

/** A bar for work whose length is known. */
export function Progress({ label, value, max = 1, count, labelId: givenId }: ProgressProps) {
  const ownId = useId();
  const labelId = givenId ?? ownId;
  return (
    <div class="progress-block">
      <div class="progress-text">
        <span id={labelId}>{label}</span>
        {count !== undefined && <span class="progress-count">{count}</span>}
      </div>
      <progress class="progress" aria-labelledby={labelId} value={value} max={max} />
    </div>
  );
}

export interface SpinnerProps {
  /** Says what is happening, for screen readers. Leave it out beside text that already says so. */
  label?: string;
}

/** A sign of work whose length is not known. */
export function Spinner({ label }: SpinnerProps) {
  return label === undefined ? (
    <span class="spinner" aria-hidden="true" />
  ) : (
    <span class="spinner" role="status" aria-label={label} />
  );
}
