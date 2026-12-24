import type { ButtonHTMLAttributes } from 'preact';

export type ChipProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'class' | 'className' | 'role' | 'type'> & {
  pressed: boolean;
};

/** A small toggle that stays pressed, for an option or a filter: "Match case". */
export function Chip({ pressed, children, ...rest }: ChipProps) {
  return (
    <button type="button" {...rest} class="chip" aria-pressed={pressed}>
      {children}
    </button>
  );
}
