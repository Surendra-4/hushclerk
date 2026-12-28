import { createContext } from 'preact';
import type { ComponentChildren } from 'preact';
import { useContext } from 'preact/hooks';

const InLiveArea = createContext(false);

/** Whether what is drawn here stands in a LiveArea, which has it read out: a second mark would have it read twice. */
export const useInLiveArea = (): boolean => useContext(InLiveArea);

export interface LiveAreaProps {
  class?: string;
  /** The message, or nothing while there is none. */
  children: ComponentChildren;
}

/**
 * A place where messages come and go, each read out once when it comes. It is drawn from the start and
 * empty: a screen reader follows the places it knows, and may pass over one that arrives with its words.
 * No alert goes in it, which is heard by itself: a danger notice stands beside it.
 */
export function LiveArea({ class: extra, children }: LiveAreaProps) {
  return (
    <InLiveArea.Provider value={true}>
      <div class={extra} role="status">
        {children}
      </div>
    </InLiveArea.Provider>
  );
}
