import type { ComponentChildren } from 'preact';
import { Notice } from './notice';
import type { Problem } from './problem';

export interface ProblemNoticeProps {
  problem: Problem;
  /** 'warning' when the work goes on without what this is about. 'danger' unless given. */
  tone?: 'danger' | 'warning';
  /** As a Notice has it: the same is said somewhere else. */
  quiet?: boolean;
  /** What can be done about it on the spot. */
  children?: ComponentChildren;
}

/** What went wrong, as the title, and what to do about it. */
export function ProblemNotice({ problem, tone = 'danger', quiet, children }: ProblemNoticeProps) {
  return (
    <Notice tone={tone} title={problem.message} quiet={quiet}>
      <p>{problem.advice}</p>
      {children}
    </Notice>
  );
}
