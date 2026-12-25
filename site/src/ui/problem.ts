import { formatCount } from './format-count';

/** Something that went wrong, as the visitor is told about it. */
export interface Problem {
  /** What happened, in one sentence. It names the file it is about, where there is one. */
  message: string;
  /** What to do next, in a sentence or two. */
  advice: string;
}

/** For files and folders the browser could not read at all: they have moved, or are still being downloaded. `paths` is not empty. */
export function unreadable(paths: readonly string[]): Problem {
  const [first, ...others] = paths;
  if (others.length === 0) {
    return {
      message: `${first} could not be read from your computer.`,
      advice: 'Check that it has finished downloading or copying and has not been moved, then choose it again.',
    };
  }
  return {
    message: `${first} and ${formatCount(others.length)} more could not be read from your computer.`,
    advice: 'Check that they have finished downloading or copying and have not been moved, then choose them again.',
  };
}

/** For a tool whose worker did not load. */
export const NOT_STARTED: Problem = {
  message: 'The tool could not start.',
  advice: 'Check your internet connection, reload this page and add your files again.',
};
