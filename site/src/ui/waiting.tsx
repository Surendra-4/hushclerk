import type { ComponentChildren } from 'preact';
import { Spinner } from './progress';

export interface WaitingProps {
  /** What is under way: "Reading the list". */
  children: ComponentChildren;
}

/** Work whose length is not known: a spinner beside what is under way, which is read out. */
export function Waiting({ children }: WaitingProps) {
  return (
    <p class="waiting" role="status">
      <Spinner />
      {children}
    </p>
  );
}
