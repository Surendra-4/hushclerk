import type { ComponentChildren, PartialInputHTMLAttributes } from 'preact';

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
  return (
    <label class="switch">
      <input type="checkbox" role="switch" {...rest} />
      {hint === undefined ? (
        children
      ) : (
        <span class="switch-text">
          {children}
          <small>{hint}</small>
        </span>
      )}
    </label>
  );
}
