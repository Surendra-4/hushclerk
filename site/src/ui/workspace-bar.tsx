import type { ComponentChildren } from 'preact';
import { FileTypeTag } from './file-type-tag';

export interface WorkspaceBarProps {
  /** What is open: a file's name, or how many files there are. */
  title: string;
  /** The name of the file whose type stands before the title. Left out where no one file is open. */
  fileName?: string;
  /** Whether the title is read out when it changes, as a count of files is. */
  live?: boolean;
  /** Takes the title's place on screen, for a file that holds several things to choose from. */
  picker?: ComponentChildren;
  /** What is known of what is open, in a few words. They stay on one line. */
  facts?: ComponentChildren;
  /** The rest, for facts that need two lines beside the title. Where the bar is short of room, both parts share a line under it. */
  moreFacts?: ComponentChildren;
  /** The ways to change what is open: small buttons. */
  children: ComponentChildren;
}

/** The top of a workspace: what is open, what is known of it, and the way to something else. */
export function WorkspaceBar({ title, fileName, live = false, picker, facts, moreFacts, children }: WorkspaceBarProps) {
  return (
    <div class="workspace-bar" data-facts={moreFacts === undefined ? undefined : 'long'}>
      <div class="workspace-title">
        {fileName !== undefined && <FileTypeTag fileName={fileName} />}
        {/* A tool may send the focus here once its workspace is drawn. */}
        <h2
          class={picker === undefined ? undefined : 'sr-only'}
          title={fileName === undefined ? undefined : title}
          tabIndex={-1}
          aria-live={live ? 'polite' : undefined}
        >
          {title}
        </h2>
        {picker}
      </div>
      {facts !== undefined && (
        <div class="workspace-facts">
          {/* Each part in a box of its own, in which its words run on as text does. */}
          <div>{facts}</div>
          {moreFacts !== undefined && (
            <>
              {' '}
              <div>{moreFacts}</div>
            </>
          )}
        </div>
      )}
      <div class="workspace-actions">{children}</div>
    </div>
  );
}
