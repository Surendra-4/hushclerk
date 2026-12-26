import { useEffect, useRef, useState } from 'preact/hooks';
import type { Problem } from './problem';

/** Files for a visitor who has none at hand to see a tool work on. All that is in them is made up. */
export interface Sample {
  /** What the button that offers them says: "Try a sample schedule". */
  label: string;
  /** Their names, which the tool shows. The files lie in public/samples, where scripts/samples.ts makes them. */
  files: readonly string[];
}

/** For a sample that did not arrive: the visitor is offline, or something between them and the site is in the way. */
export const SAMPLE_NOT_FETCHED: Problem = {
  message: 'The sample could not be fetched.',
  advice:
    'It comes from this site, so it needs a connection. A file of your own does not: choose one, or go online and try again.',
};

/** The address of a sample file, on the site's own origin. */
export function sampleUrl(fileName: string): string {
  return `/samples/${encodeURIComponent(fileName)}`;
}

/** Fetches one sample file. Rejects when what comes back is not that file. */
export async function fetchSample(name: string, signal: AbortSignal): Promise<File> {
  const response = await fetch(sampleUrl(name), { signal });
  if (!response.ok) throw new Error(`${name} was answered with ${response.status}`);
  // The sign-in page of a public network, or a company's filter, answers in the file's place, and says all is well.
  if (response.headers.get('content-type')?.toLowerCase().includes('text/html')) {
    throw new Error(`${name} was answered with a web page`);
  }
  return new File([await response.blob()], name);
}

export interface SampleFetch {
  /** 'here' from the moment `take` has the files, when there is nothing left to give up. */
  state: 'idle' | 'fetching' | 'here';
  ask: (names: readonly string[]) => void;
  giveUp: () => void;
}

/**
 * Fetches sample files from this site, at the visitor's press and never before. `take` gets them all
 * together; `fail` is called when any of them did not arrive.
 */
export function useSampleFetch(take: (files: File[]) => void, fail: () => void): SampleFetch {
  const [state, setState] = useState<SampleFetch['state']>('idle');
  const request = useRef<AbortController | undefined>(undefined);
  useEffect(() => () => request.current?.abort(), []);

  const ask = async (names: readonly string[]): Promise<void> => {
    request.current?.abort();
    const asked = new AbortController();
    request.current = asked;
    setState('fetching');
    let files: File[];
    try {
      files = await Promise.all(names.map((name) => fetchSample(name, asked.signal)));
    } catch {
      if (asked.signal.aborted) return;
      // One file short, the others are of no use.
      asked.abort();
      setState('idle');
      fail();
      return;
    }
    if (asked.signal.aborted) return;
    setState('here');
    take(files);
  };

  return {
    state,
    ask: (names) => void ask(names),
    giveUp: () => {
      request.current?.abort();
      setState('idle');
    },
  };
}
