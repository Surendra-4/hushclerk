import type { ComponentChildren } from 'preact';
import { FileTypeTag } from '../../ui/file-type-tag';

export interface StepFileProps {
  /** The file's name, or how many files there are. */
  title: string;
  /** The name of the file, or of any of them, whose type stands before the title. */
  fileName: string;
  /** What is known of the file or the files, in a few words. */
  facts: string;
  /** The way to other files: a small button. */
  children: ComponentChildren;
}

/** The file or the files a step has, in the arrangement of the bar over a workspace. */
export function StepFile({ title, fileName, facts, children }: StepFileProps) {
  return (
    <div class="workspace-bar payslip-file">
      <div class="workspace-title">
        <FileTypeTag fileName={fileName} />
        <span class="file-name" title={title}>
          {title}
        </span>
      </div>
      <div class="workspace-facts">{facts}</div>
      <div class="workspace-actions">{children}</div>
    </div>
  );
}
