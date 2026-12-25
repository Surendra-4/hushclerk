import type { ComponentChildren } from 'preact';

export interface SegmentedProps<Value extends string> {
  /** Names the choice for screen readers. */
  label: string;
  value: Value;
  options: readonly { value: Value; label: string }[];
  onChange: (value: Value) => void;
}

/** A choice between two or three options that are all in view, such as the way a result is shown. */
export function Segmented<Value extends string>({ label, value, options, onChange }: SegmentedProps<Value>) {
  return (
    <div class="segmented" role="group" aria-label={label}>
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          aria-pressed={option.value === value}
          onClick={() => onChange(option.value)}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

export interface SegmentedFieldProps<Value extends string> extends SegmentedProps<Value> {
  /** The short name over the choice. `label`, which only screen readers get, may say more. */
  caption: string;
  /** Help that stays in view under the choice, or what it comes to as things stand. */
  hint?: ComponentChildren;
}

/** A Segmented as a field: its name above it, and room for a hint below. */
export function SegmentedField<Value extends string>({ caption, hint, ...choice }: SegmentedFieldProps<Value>) {
  return (
    <div class="field">
      <span class="field-label">{caption}</span>
      <Segmented {...choice} />
      {hint !== undefined && <p class="field-hint">{hint}</p>}
    </div>
  );
}
