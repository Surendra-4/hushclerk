import type { ComponentChildren } from 'preact';
import { useId } from 'preact/hooks';
import { Icon } from '../../ui/icon';

export interface StepProps {
  number: 1 | 2 | 3;
  title: string;
  /** 'waiting': the step before is not done yet. 'open': this is the step to do. 'done': done, and still open to change. */
  state: 'waiting' | 'open' | 'done';
  /** Said in place of the step's content while it waits. Only a LiveArea is there with it, for what it will have to say. */
  waiting?: string;
  /** An id for the step, where something has to scroll to it. */
  anchor?: string;
  children?: ComponentChildren;
}

/** One of the three steps of the split. They stand one under the other and all stay in view. */
export function Step({ number, title, state, waiting, anchor, children }: StepProps) {
  const id = useId();
  return (
    <section class="payslip-step" id={anchor} data-state={state} aria-labelledby={id}>
      <div class="payslip-step-head">
        <span class="payslip-step-mark" aria-hidden="true">
          {state === 'done' ? <Icon name="check" size={16} /> : number}
        </span>
        <h3 id={id}>
          {title}
          {state === 'done' && <span class="sr-only"> (done)</span>}
        </h3>
      </div>
      <div class="payslip-step-body">
        {state === 'waiting' && <p class="payslip-step-wait">{waiting}</p>}
        {children}
      </div>
    </section>
  );
}
