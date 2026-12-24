import { errorCode } from '@odt/app-kit';
import { hasEnding } from '../../ui/file-type';

/** Something that went wrong, as the visitor is told about it. */
export interface Problem {
  /** What happened, in one sentence. */
  message: string;
  /** What to do next, in a sentence or two. */
  advice: string;
  /** True when the file is cut off and the part of it that is there can still be opened. */
  partReadable?: boolean;
}

function notXer(fileName: string): Problem {
  if (hasEnding(fileName, '.zip')) {
    return {
      message: `${fileName} is a ZIP file.`,
      advice: 'Unzip it first, then choose the .xer file that was inside.',
    };
  }
  if (hasEnding(fileName, '.mpp', '.mpx', '.mpt')) {
    return {
      message: `${fileName} is a Microsoft Project file.`,
      advice: 'This tool reads schedules exported from Primavera P6 as .xer files.',
    };
  }
  return {
    message: `${fileName} is not a P6 schedule export.`,
    advice: 'Choose the .xer file that was exported from Primavera P6.',
  };
}

/** Why the schedule in a file did not open, and what to do about it. `error` is what the worker's `open` rejected with. */
export function openProblem(error: unknown, fileName: string): Problem {
  switch (errorCode(error)) {
    case 'not-xer':
      return notXer(fileName);
    case 'p6-xml':
      return {
        message: `${fileName} is a P6 XML export, which this tool does not read.`,
        advice: 'Ask whoever sent it to export the project from P6 again as an XER file.',
      };
    case 'truncated':
      return {
        message: `${fileName} is cut off before its end.`,
        advice:
          'A download or an attachment that did not finish looks like this. Ask for the file again, or open the part that is here: its last row is left out, as it is probably cut short too.',
        partReadable: true,
      };
    case 'no-project':
      return {
        message: `${fileName} has no project in it.`,
        advice:
          'P6 can export resources, calendars or codes on their own, and this is such a file. Ask for an export of the project.',
      };
    case 'worker-crashed':
      return {
        message: `The tool stopped before ${fileName} was open.`,
        advice: 'Reload the page and try again. A very large schedule can need more memory than the browser has free.',
      };
  }
  // The browser names the failure to read a file that was moved, deleted, or is still arriving.
  if (error instanceof Error && (error.name === 'NotReadableError' || error.name === 'NotFoundError')) {
    return unreadable(fileName);
  }
  return { message: `${fileName} could not be opened.`, advice: 'Reload the page and try again.' };
}

/** For something the browser could not read at all: a file that has moved, or is still being downloaded. */
export function unreadable(path: string): Problem {
  return {
    message: `${path} could not be read from your computer.`,
    advice: 'Check that it has finished downloading or copying and has not been moved, then choose it again.',
  };
}

/**
 * Why the other version of a schedule could not be compared. A file that is cut off is turned
 * away here: read in part, the activities it lost would be counted as deleted.
 */
export function compareProblem(error: unknown, fileName: string): Problem {
  if (errorCode(error) === 'truncated') {
    return {
      message: `${fileName} is cut off before its end.`,
      advice: 'A download or an attachment that did not finish looks like this. Ask for the file again.',
    };
  }
  return openProblem(error, fileName);
}

/** For a worker that died while a schedule was open, taking the schedule with it. */
export function lostProblem(): Problem {
  return {
    message: 'The tool has stopped.',
    advice: 'Reload the page and open the schedule again. A very large schedule can need more memory than the browser has free.',
  };
}

/** Why an export stopped. `error` is what the worker rejected with. */
export function exportProblem(error: unknown): Problem {
  const code = errorCode(error);
  if (code === 'worker-crashed') {
    return {
      message: 'The tool stopped before the file was ready.',
      advice: 'Nothing was downloaded. Reload the page and open the schedule again.',
    };
  }
  if (code === 'fonts-unavailable') {
    return {
      message: 'The fonts for the PDF could not be fetched.',
      advice: 'They come from this site when the page opens. Check your connection, reload the page and try again.',
    };
  }
  return {
    message: 'The export stopped before the file was ready.',
    advice: 'Nothing was downloaded. Try again.',
  };
}
