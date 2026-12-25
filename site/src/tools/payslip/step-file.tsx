import type { ComponentChildren } from 'preact';
import { FileTypeTag } from '../../ui/file-type-tag';

export interface StepFileProps {
  name: string;
  /** What is known of the file, in a few words. */
  facts: string;
  /** The way to another file: a small button. */
  children: ComponentChildren;
}

/** The file a step has, in the arrangement of the bar over a workspace. */
export function StepFile({ name, facts, children }: StepFileProps) {
  return (
    <div class="workspace-bar payslip-file">
      <div class="workspace-title">
        <FileTypeTag fileName={name} />
        <span class="file-name" title={name}>
          {name}
        </span>
      </div>
      <div class="workspace-facts">{facts}</div>
      <div class="workspace-actions">{children}</div>
    </div>
  );
}
