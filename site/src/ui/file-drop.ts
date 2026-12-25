import { filesFromDataTransfer } from '@odt/app-kit';
import type { DroppedFiles } from '@odt/app-kit';
import { useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';

/**
 * A drag that moves from an element onto one of its children leaves the first and at once enters
 * the second, and not every browser says where a drag that leaves is going. Waiting this long
 * before believing a leave, in milliseconds, keeps the target from flickering.
 */
const LEAVE_DELAY = 120;

/** Whether a drag carries files, as opposed to selected text or a link. */
function carriesFiles(event: DragEvent): boolean {
  return event.dataTransfer?.types.includes('Files') ?? false;
}

function refuse(event: DragEvent): void {
  if (event.defaultPrevented || !carriesFiles(event)) return;
  event.preventDefault();
  if (event.dataTransfer !== null) event.dataTransfer.dropEffect = 'none';
}

let guards = 0;

/**
 * A file dropped beside a drop target would otherwise make the browser open it, taking the visitor
 * away from the tool and their work. While at least one guard is held, the window turns such drops
 * down. Returns the function that releases the guard.
 *
 * The listeners sit on the window so that they run after every target has had its say.
 */
function refuseStrayDrops(): () => void {
  if (guards++ === 0) {
    addEventListener('dragover', refuse);
    addEventListener('drop', refuse);
  }
  return () => {
    if (--guards === 0) {
      removeEventListener('dragover', refuse);
      removeEventListener('drop', refuse);
    }
  };
}

export interface FileDrop {
  /** True while files are held over the target. */
  over: boolean;
  /** True from a drop until everything in it, folders included, has been read. */
  reading: boolean;
  /** Listeners for the target's dragenter, dragover, dragleave and drop events. */
  handlers: {
    enter: (event: DragEvent) => void;
    over: (event: DragEvent) => void;
    leave: (event: DragEvent) => void;
    drop: (event: DragEvent) => void;
  };
}

/**
 * The state of one drop target for files. Attach `handlers` to the target; `take` is called with
 * each drop once it has been read. A drop that an inner target has already taken is left alone.
 */
export function useFileDrop(take: (dropped: DroppedFiles) => void): FileDrop {
  const [over, setOver] = useState(false);
  const [reading, setReading] = useState(false);
  const leaving = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const latestTake = useRef(take);
  latestTake.current = take;

  // As the target is drawn, not after the next paint: one target often takes the place of another, and
  // in between the browser would open a file that is dropped.
  useLayoutEffect(() => {
    const release = refuseStrayDrops();
    return () => {
      release();
      clearTimeout(leaving.current);
    };
  }, []);

  const handlers = useMemo(() => {
    const stay = (event: DragEvent): void => {
      if (event.defaultPrevented || !carriesFiles(event)) return;
      event.preventDefault();
      if (event.dataTransfer !== null) event.dataTransfer.dropEffect = 'copy';
      clearTimeout(leaving.current);
      setOver(true);
    };
    const leave = ({ currentTarget, relatedTarget }: DragEvent): void => {
      // The drag has only moved onto another element inside the target.
      if (currentTarget instanceof Node && relatedTarget instanceof Node && currentTarget.contains(relatedTarget)) {
        return;
      }
      clearTimeout(leaving.current);
      leaving.current = setTimeout(() => setOver(false), LEAVE_DELAY);
    };
    const drop = (event: DragEvent): void => {
      if (event.defaultPrevented || !carriesFiles(event)) return;
      event.preventDefault();
      clearTimeout(leaving.current);
      setOver(false);
      setReading(true);
      // Read it here, in the handler: the browser empties the DataTransfer once the handler returns.
      void filesFromDataTransfer(event.dataTransfer).then((dropped) => {
        setReading(false);
        latestTake.current(dropped);
      });
    };
    return { enter: stay, over: stay, leave, drop };
  }, []);

  return { over, reading, handlers };
}
