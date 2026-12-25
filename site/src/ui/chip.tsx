import type { ButtonHTMLAttributes } from 'preact';
import { formatCount } from './format-count';

export type ChipProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'class' | 'className' | 'role' | 'type'> & {
  pressed: boolean;
  /** How many there are of what the chip filters for, after its words. */
  count?: number;
};

/** A small toggle that stays pressed, for an option or a filter: "Match case". */
export function Chip({ pressed, count, children, ...rest }: ChipProps) {
  return (
    <button type="button" {...rest} class="chip" aria-pressed={pressed}>
      {children}
      {count !== undefined && (
        <>
          {' '}
          <span class="chip-count">{formatCount(count)}</span>
        </>
      )}
    </button>
  );
}
