import type { ToolPageCopy } from './types';

/** Copy for /xer-viewer/. */
export const xerViewer: ToolPageCopy = {
  meta: {
    title: 'XER viewer: open Primavera P6 files free, without P6',
    description:
      'Open an .xer file in your browser: activities by WBS, a Gantt chart, dates, durations and float. No P6 licence and no upload. Viewing is free.',
  },
  headline: 'Open an .xer file without Primavera P6',
  support:
    'Schedule Viewer opens an .xer file in your browser, with no P6 licence, and shows every activity under its WBS, with its dates, duration and float, beside a Gantt chart.',
  stepsHeading: 'How to open an .xer file without P6',
  steps: [
    {
      title: 'Open the .xer file',
      text: 'Add the file you were sent, which your browser reads on your own computer.',
    },
    {
      title: 'Read the schedule',
      text: 'Activities are listed under their WBS with their dates, durations and float, beside a Gantt chart.',
    },
    {
      title: 'Export or compare',
      text: 'With a paid plan you can export to Excel or PDF, show the critical path, and compare two versions of the schedule.',
    },
  ],
  handles: [
    '.xer files exported from Primavera P6',
    'The activity table, grouped by WBS',
    'A Gantt chart of the schedule',
    'Start and finish dates, durations and float for every activity',
    'Activities found by ID or name, or listed by status',
    'Files that hold several projects, one shown at a time',
    'With a paid plan: export to Excel or PDF, the critical path, and a comparison of two versions',
  ],
  limits: [
    'It is a viewer: it cannot edit the schedule or save a new .xer file.',
    'The schedule is not recalculated: you see the dates and float that P6 stored in the file.',
    'It reads .xer only, so P6 XML exports and Microsoft Project files do not open.',
    'The chart does not draw the relationship lines between activities.',
    'A PDF prints names in Latin, Greek, Cyrillic, Vietnamese and Devanagari letters. Names in other scripts come out as placeholder marks in the PDF, while the screen and the Excel export show them as written.',
  ],
  audience: [
    'A contractor has sent you a schedule as an .xer file, and you have no P6 licence.',
    'You are a site engineer and need to check the dates and float of the activities you are building.',
    'You are a client or a subcontractor reviewing the schedule a contractor has submitted.',
    'You are a claims consultant comparing an updated schedule with an earlier one.',
  ],
  questions: [
    {
      question: 'Do I need Primavera P6?',
      answer:
        'No. The tool reads the .xer file itself, in your browser, so you need neither P6 nor a P6 licence. It works the same on Windows, a Mac or a Chromebook.',
    },
    {
      question: 'Is it free?',
      answer:
        'Viewing is free: the activity table, the Gantt chart, and the dates, durations and float of every activity. Export to Excel or PDF, the critical path and the comparison of two versions need a paid plan.',
    },
    {
      question: 'Is the schedule uploaded?',
      answer:
        'No. Your browser reads the file on your own computer, and no part of it is sent to a server. To check, load this page, switch off your internet connection and open the file, which still works.',
    },
    {
      question: 'What is an .xer file?',
      answer:
        'It is the export format of Oracle Primavera P6: one file that holds a project’s activities, WBS, relationships and calendars.',
    },
    {
      question: 'Will the dates match what P6 shows?',
      answer:
        'They are the dates and float that P6 calculated and stored in the file. The tool shows them as they are and does not reschedule anything.',
    },
    {
      question: 'Does it show the critical path?',
      answer:
        'With a paid plan, yes, by the definition of critical that the project itself uses in P6. The free view already shows the float of every activity.',
    },
    {
      question: 'Can I convert an .xer file to Excel or PDF?',
      answer:
        'Yes, with a paid plan. The Excel workbook holds the activities, the relationships and the WBS, each on its own sheet, and the PDF holds the table and the Gantt chart on A4 or A3 pages. Viewing on screen is free.',
    },
    {
      question: 'How do I compare two .xer files?',
      answer:
        'Open one version of the schedule, then add the other. Activities are matched by their Activity ID, and the tool says how far the finish moved, which activities slipped, and how many were added or deleted. The comparison needs a paid plan.',
    },
    {
      question: 'Can I edit the schedule?',
      answer:
        'No. It is a viewer, and it never changes the file. Editing a schedule takes P6 or another scheduling program.',
    },
  ],
  free: {
    summary: 'Read the activities and Gantt chart',
    text: 'Open any .xer file and read the activity table, the Gantt chart, and the dates, durations and float.',
  },
  paid: {
    summary: 'Export, critical path and comparison',
    text: 'A paid plan adds export to Excel or PDF, the critical path, and a comparison of two versions of a schedule.',
  },
  labels: {
    privacy: 'Your schedule stays on this computer. Nothing is uploaded.',
    emptyState: 'A Primavera P6 schedule: an .xer file',
    unlockPrompt: 'Viewing is free. Export, the critical path and comparison need a paid plan.',
  },
};
