import type { ComponentChildren } from 'preact';
import { FileTypeTag } from '../../ui/file-type-tag';
import { Progress } from '../../ui/progress';
import type { ProgressProps } from '../../ui/progress';

export interface StepFileProps {
  /** The file's name, or how many files there are. */
  title: string;
  /** The name of the file, or of any of them, whose type stands before the title. */
  fileName: string;
  /** What is known of the file or the files, in a few words. */
  facts: string;
  /** More of it, which goes under the first where the bar is short of room. */
  moreFacts?: string;
  /** How far the reading has come, in place of the facts, so that nothing moves when it begins or ends. Null while nothing is read. */
  reading?: ProgressProps | null;
  /** The way to other files: a small button. */
  children: ComponentChildren;
}

/** The file or the files a step has, in the arrangement of the bar over a workspace. */
export function StepFile({ title, fileName, facts, moreFacts, reading, children }: StepFileProps) {
  return (
    <div class="workspace-bar payslip-file" data-facts={moreFacts === undefined ? undefined : 'long'} data-reads={reading === undefined ? undefined : ''}>
      <div class="workspace-title">
        <FileTypeTag fileName={fileName} />
        <span class="file-name" title={title}>
          {title}
        </span>
      </div>
      <div class="workspace-facts" aria-live="polite">
        {reading === undefined || reading === null ? (
          <>
            <div>
              {facts}
              {moreFacts !== undefined && ','}
            </div>
            {moreFacts !== undefined && (
              <>
                {' '}
                <div>{moreFacts}</div>
              </>
            )}
          </>
        ) : (
          <Progress {...reading} />
        )}
      </div>
      <div class="workspace-actions">{children}</div>
    </div>
  );
}
