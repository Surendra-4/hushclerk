import type { ComponentChildren } from 'preact';
import { Spinner } from './progress';

export interface WaitingProps {
  /** What is under way: "Reading the list". */
  children: ComponentChildren;
  /** True where something else has it read out. */
  quiet?: boolean;
}

/** Work whose length is not known: a spinner beside what is under way, which is read out. */
export function Waiting({ children, quiet = false }: WaitingProps) {
  return (
    <p class="waiting" role={quiet ? undefined : 'status'}>
      <Spinner />
      {children}
    </p>
  );
}
