import type { ComponentChildren, PartialInputHTMLAttributes } from 'preact';
import { useId } from 'preact/hooks';

export type CheckProps = Omit<
  PartialInputHTMLAttributes<HTMLInputElement>,
  'children' | 'role' | 'size' | 'type'
> & {
  /** The label beside the box. */
  children: ComponentChildren;
};

/** The browser's own checkbox, with its label. */
export function Check({ children, ...rest }: CheckProps) {
  return (
    <label class="check">
      <input type="checkbox" {...rest} />
      {children}
    </label>
  );
}

export type SwitchProps = CheckProps & {
  /** What the setting does, on a quieter line under its label. */
  hint?: string;
};

/** A switch with its label: a checkbox in function, for a setting that takes effect at once. */
export function Switch({ hint, children, ...rest }: SwitchProps) {
  const id = useId();
  if (hint === undefined) {
    return (
      <label class="switch">
        <input type="checkbox" role="switch" {...rest} />
        {children}
      </label>
    );
  }
  // A press on either line switches it. Its name is the first line only, and the second describes it.
  return (
    <label class="switch">
      <input type="checkbox" role="switch" aria-labelledby={`${id}-name`} aria-describedby={`${id}-hint`} {...rest} />
      <span class="switch-text">
        <span id={`${id}-name`}>{children}</span>
        <small id={`${id}-hint`}>{hint}</small>
      </span>
    </label>
  );
}
