import { offers } from './pricing';
import type { ToolPageCopy } from './types';

/** Copy for /xer-viewer/. */
export const xerViewer: ToolPageCopy = {
  meta: {
    title: 'XER viewer: open a Primavera P6 schedule without P6',
    description:
      'Open a .xer file in your browser: activities by WBS, a Gantt chart, dates, durations and float. No P6 licence, nothing to install, and no upload.',
  },
  headline: 'Read a P6 schedule without a P6 licence',
  support:
    'Open the .xer file you were sent and see the activities under their WBS, a Gantt chart, and the dates, duration and float of every activity.',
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
      text: 'With a licence you can export to Excel or PDF, show the critical path, and compare two versions of the schedule.',
    },
  ],
  handles: [
    '.xer files exported from Primavera P6',
    'The activity table, grouped by WBS',
    'A Gantt chart of the schedule',
    'Start and finish dates, durations and float for every activity',
    'With a licence: export to Excel or PDF, the critical path, and a comparison of two versions',
  ],
  limits: [
    'It is a viewer: it cannot edit the schedule or save a new .xer file.',
    'The schedule is not recalculated: you see the dates and float that P6 stored in the file.',
    'It reads .xer only, so P6 XML exports and Microsoft Project files do not open.',
    'The chart does not draw the relationship lines between activities.',
    'A PDF prints names in Latin, Greek, Cyrillic, Vietnamese and Devanagari letters. Names in other scripts come out as placeholder marks in the PDF, while the screen and the Excel export show them as written.',
  ],
  audience: [
    'A contractor has sent you a schedule as a .xer file, and you have no P6 licence.',
    'You are a site engineer and need to check the dates and float of the activities you are building.',
    'You are a client or a subcontractor reviewing the schedule a contractor has submitted.',
    'You are a claims consultant comparing an updated schedule with an earlier one.',
  ],
  questions: [
    {
      question: 'Do I need Primavera P6?',
      answer:
        'No. The tool reads the .xer file itself, in your browser, so you need neither P6 nor a P6 licence.',
    },
    {
      question: 'Is the schedule uploaded?',
      answer:
        'No. Your browser reads the file on your own computer, and nothing is sent to a server. To check, load this page, switch off your internet connection and open the file, which still works.',
    },
    {
      question: 'What is a .xer file?',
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
        'With a licence, yes, by the definition of critical that the project itself uses in P6. The free view already shows the float of every activity.',
    },
    {
      question: 'Can I export or print the schedule?',
      answer: 'With a licence you can export it to Excel or to PDF. Viewing on screen is free.',
    },
    {
      question: 'How does the comparison of two versions work?',
      answer:
        'Open two exports of the same schedule, such as last month’s and this month’s. Activities are matched by their Activity ID, and the tool shows what changed between the two.',
    },
    {
      question: 'Can I edit the schedule?',
      answer:
        'No. It is a viewer, and it never changes the file. Editing a schedule takes P6 or another scheduling program.',
    },
  ],
  free: {
    summary: 'Viewing',
    text: 'Open any .xer file and read the activity table, the Gantt chart, and the dates, durations and float.',
  },
  paid: {
    summary: 'Export, critical path and comparison',
    text: 'A one-time licence adds export to Excel or PDF, the critical path, and a comparison of two versions of a schedule.',
    offers: offers.xer,
  },
  labels: {
    privacy: 'Your schedule stays on this computer. Nothing is uploaded.',
    emptyState: 'A Primavera P6 schedule: a .xer file',
    unlockPrompt: 'Viewing is free. Export, the critical path and comparison need a licence.',
  },
};
