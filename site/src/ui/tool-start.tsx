import type { ComponentChildren } from 'preact';
import { useEffect, useRef } from 'preact/hooks';

export interface ToolStartProps {
  /** True while the drop panel waits for a file; false while one is read or asks for something. */
  waiting: boolean;
  /** True when it takes the place of a workspace that the visitor left with "Start over". */
  returning?: boolean;
  /** Why the last file did not open, where there is something to say, and under it the panel. */
  children: ComponentChildren;
}

/** A tool before a file is open. */
export function ToolStart({ waiting, returning = false, children }: ToolStartProps) {
  const start = useRef<HTMLDivElement>(null);
  const before = useRef(waiting && !returning);

  // Back at the start after a file was given up or did not open, or the work was: the button that adds one is where to go on.
  useEffect(() => {
    if (waiting && !before.current) start.current?.querySelector<HTMLElement>('.dropzone button')?.focus();
    before.current = waiting;
  }, [waiting]);

  return (
    <div ref={start} class="tool-start">
      {children}
    </div>
  );
}
