import type { ComponentChildren } from 'preact';
import { useEffect, useRef } from 'preact/hooks';
import { Button } from './button';
import { bringIntoView } from './into-view';
import { LiveArea } from './live-area';
import { Notice } from './notice';

export interface OutcomeAreaProps {
  /** An Outcome that holds no alert, or nothing while no job has ended well. */
  children: ComponentChildren;
}

/**
 * The end of the settings, where it is said how the last job ended. Always drawn, so that it is heard as
 * well as seen. A job that failed is not in it: that Outcome is an alert, and stands beside the area.
 */
export function OutcomeArea({ children }: OutcomeAreaProps) {
  return <LiveArea class="side-outcomes">{children}</LiveArea>;
}

export interface OutcomeProps {
  /** One notice. */
  children: ComponentChildren;
}

/** How the last job ended, at the end of the settings. It is brought into view when it appears. */
export function Outcome({ children }: OutcomeProps) {
  const outcome = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (outcome.current !== null) bringIntoView(outcome.current);
  }, []);
  return (
    <div ref={outcome} class="side-outcome">
      {children}
    </div>
  );
}

export interface DownloadedNoticeProps {
  /** The name the file was saved under. */
  fileName: string;
  /** False when the file holds less than was asked for, which the notice then says in yellow. True unless given. */
  whole?: boolean;
  /** What the file holds, in a sentence, and one more for each thing that is missing from it. */
  text: string;
  onAgain: () => void;
  /** True while the file is being put together anew, and there is none to hand over. */
  rebuilding?: boolean;
  /** Another way to have the same files: a small button. */
  children?: ComponentChildren;
}

/** The end of every job that hands over a file: which file, what it holds, and the file once more. */
export function DownloadedNotice({
  fileName,
  whole = true,
  text,
  onAgain,
  rebuilding = false,
  children,
}: DownloadedNoticeProps) {
  return (
    <Notice tone={whole ? 'success' : 'warning'} title={`${fileName} was downloaded`}>
      <p>{text}</p>
      <div class="notice-actions">
        <Button size="sm" icon="download" disabled={rebuilding} onClick={onAgain}>
          Download again
        </Button>
        {children}
      </div>
    </Notice>
  );
}
