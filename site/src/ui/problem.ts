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

/** For a file with nothing in it, whatever its name says it is: most often one whose download or copy never finished. */
export const emptyFile = (name: string): Problem => ({
  message: `${name} is empty.`,
  advice: 'There is nothing in it to read. If it was downloaded or copied, check that the copy finished.',
});

/** For a browser that runs no scripts, which every tool is made of. */
export const NO_SCRIPTS: Problem = {
  message: 'This tool needs JavaScript, which is switched off in your browser.',
  advice: 'Switch it on for this site and reload the page. The tool works on your computer, and your files stay on it.',
};

/** For a tool that is still on its way long after it should have been here. */
export const NOT_ARRIVED: Problem = {
  message: 'The tool has not arrived yet.',
  advice: 'Check your internet connection and reload this page. If the tool still comes, it opens here by itself.',
};

/** The same for a button that stands outside a tool, such as the one for the licence key, in one sentence. */
export const BUTTON_NOT_ARRIVED =
  'The part of the page behind this button has not arrived yet: check your internet connection and reload this page.';

/**
 * For a press on a button that opens the file dialog, made so long before the tool came that the browser no
 * longer opens one for it. The name of the button follows the advice.
 */
export const TOOL_READY: Problem = {
  message: 'The tool is ready now.',
  advice: 'It took so long to arrive that your browser wants a new press before it lets you choose a file. Press',
};

/** For a tool that did not load, or whose worker did not. */
export const NOT_STARTED: Problem = {
  message: 'The tool could not start.',
  advice: 'Check your internet connection, reload this page and add your files again.',
};
