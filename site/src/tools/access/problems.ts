import { errorCode } from '@odt/app-kit';
import { hasEnding } from '../../ui/file-type';

/** Something that went wrong, as the visitor is told about it. */
export interface Problem {
  /** What happened, in one sentence. */
  message: string;
  /** What to do next, in a sentence or two. */
  advice: string;
}

/** The size Access itself stops at. */
const MAX_ACCESS_BYTES = 2 * 1024 ** 3;

function notAccess(fileName: string): Problem {
  if (hasEnding(fileName, '.laccdb', '.ldb')) {
    return {
      message: `${fileName} is a lock file, not the database itself.`,
      advice: 'Access keeps it beside a database that is open. Choose the file with the same name that ends in .accdb or .mdb.',
    };
  }
  if (hasEnding(fileName, '.zip')) {
    return {
      message: `${fileName} is a ZIP file.`,
      advice: 'Unzip it first, then choose the .accdb or .mdb file that was inside.',
    };
  }
  return {
    message: `${fileName} is not an Access database.`,
    advice: 'Choose a file whose name ends in .accdb or .mdb.',
  };
}

/** Why the database in `file` did not open, and what to do about it. `error` is what the worker's `open` rejected with. */
export function openProblem(error: unknown, file: { name: string; size: number }): Problem {
  const { name } = file;
  switch (errorCode(error)) {
    case 'not-access':
      return notAccess(name);
    case 'unsupported-version':
      return {
        message: `${name} was saved in a newer Access format than this tool reads.`,
        advice: 'Ask whoever sent it to save a copy as an Access 2007 to 2016 database (.accdb).',
      };
    case 'unsupported-encryption':
      return {
        message: `${name} is encrypted in a way this tool cannot open.`,
        advice: 'Ask whoever sent it for a copy without a password.',
      };
    case 'damaged':
      return {
        message: `${name} is damaged and cannot be read.`,
        advice: 'Ask for it to be sent again. A file that was cut short while it was copied or downloaded looks like this.',
      };
    case 'too-large':
      if (file.size > MAX_ACCESS_BYTES) {
        return {
          message: `${name} is larger than an Access database can be, which is 2 GB.`,
          advice: 'Check that it is the right file.',
        };
      }
      return {
        message: `${name} is too large for this browser to hold in memory.`,
        advice: 'Close other tabs and programs and try again, or open it on a computer with more memory.',
      };
    case 'worker-crashed':
      return {
        message: `The tool stopped before ${name} was open.`,
        advice: 'Reload the page and try again. A very large database can need more memory than the browser has free.',
      };
  }
  // The browser names the failure to read a file that was moved, deleted, or is still arriving.
  if (error instanceof Error && (error.name === 'NotReadableError' || error.name === 'NotFoundError')) {
    return unreadable(name);
  }
  return { message: `${name} could not be opened.`, advice: 'Reload the page and try again.' };
}

/** For something the browser could not read at all: a file that has moved, or is still being downloaded. */
export function unreadable(path: string): Problem {
  return {
    message: `${path} could not be read from your computer.`,
    advice: 'Check that it has finished downloading or copying and has not been moved, then choose it again.',
  };
}

/** Said above a table that has lost rows: what became of them, and that what is shown is what is left. */
export function missingRows(table: string): Problem {
  return {
    message: `Some rows of ${table} are missing from this file.`,
    advice:
      'The file ends before them or is damaged where they were, as a download or a copy that did not finish leaves it. The rows that remain are shown, and they are what an export holds.',
  };
}

/**
 * Why rows of `table` are missing from the screen. Damage in the file does not do this, since the
 * engine reads around it: the worker that held the database has stopped.
 */
export function rowsProblem(table: string): Problem {
  return {
    message: `Some rows of ${table} could not be fetched.`,
    advice: 'Open the database again to carry on.',
  };
}

/** Why an export stopped. `error` is what the worker's `exportTables` rejected with. */
export function exportProblem(error: unknown): Problem {
  if (errorCode(error) === 'worker-crashed') {
    return {
      message: 'The tool stopped before the file was ready.',
      advice:
        'Nothing was downloaded. Open the database again and export fewer tables at a time: a very large export can need more memory than the browser has free.',
    };
  }
  return {
    message: 'The export stopped before the file was ready.',
    advice: 'Nothing was downloaded. Try again.',
  };
}
