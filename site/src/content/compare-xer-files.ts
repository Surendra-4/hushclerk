import type { GuidePageCopy } from './types';

/** Copy for /compare-xer-files/. */
export const compareXerFiles: GuidePageCopy = {
  meta: {
    title: 'Compare two .xer files: finish slip and changed activities',
    description:
      'See how far the finish moved between two versions of a P6 schedule, and which activities slipped. No P6 licence, no upload. Comparing needs a paid plan.',
  },
  headline: 'Compare two .xer files of the same schedule',
  support:
    'Schedule Viewer compares two versions of a P6 schedule in your browser: how far the finish moved, and which activities slipped.',
  plan: ['Comparing needs a paid plan.', 'Opening a schedule and reading it is free.'],
  stepsHeading: 'How to compare two .xer files',
  steps: [
    {
      title: 'Open one version',
      text: 'Add either of the two files to Schedule Viewer, which tells the later version from the earlier one by their data dates.',
    },
    {
      title: 'Add the other version',
      text: 'In the tool’s panel, under Compare, add the second .xer file.',
    },
    {
      title: 'Read what moved',
      text: 'The panel says how far the finish moved and lists the activities whose finish changed, with the largest slip first.',
    },
    {
      title: 'Keep the result',
      text: 'Download the Excel workbook, which holds the schedule and three sheets on the comparison.',
    },
  ],
  results: {
    heading: 'What the comparison shows',
    items: [
      'How far the finish of the project moved, in calendar days and in working days',
      'Every activity whose finish moved, with both dates and the largest slip first',
      'The activities that were added or deleted',
      'The earlier version in the Gantt chart, as a pale bar under each bar',
      'In the Excel workbook, what else changed in an activity: its start, durations, float, percent complete, status, calendar, constraints, name, WBS and type, and whether it is critical',
      'In the Excel workbook, the changes of logic: relationships that were added or removed, and those with a new type or lag',
    ],
  },
  limits: [
    'The schedules are not recalculated: the comparison uses the dates and float that P6 stored in each file.',
    'An activity that was given a new Activity ID shows as one activity deleted and another added.',
    'Resources and costs are not compared.',
    'It compares two files at a time and reads .xer only, so P6 XML exports and Microsoft Project files do not open.',
    'The PDF export leaves the comparison out: the Excel workbook is the one that holds it.',
  ],
  questions: [
    {
      question: 'How does it know which version is the later one?',
      answer:
        'It goes by the data date in each file, so you can add the two in either order. If the data dates are the same, or a file has none, the schedule you opened first is taken as the later one, and the tool says so.',
    },
    {
      question: 'How are the activities matched?',
      answer:
        'By their Activity ID. An activity with the same ID in both files is compared, and an ID that is in one file only is listed as added or deleted.',
    },
    {
      question: 'Is the slip counted in calendar days or working days?',
      answer:
        'The list of activities on screen counts calendar days, and the Excel workbook gives both. Working days are counted on the calendar the activity has in the later file, with its holidays and exceptions.',
    },
    {
      question: 'What if a file holds several projects?',
      answer:
        'The project you have open is compared with the project in the other file that has the most Activity IDs in common with it. The result names both projects, so you can see which two were compared.',
    },
    {
      question: 'Is it free?',
      answer:
        'Opening a schedule and reading its activities, Gantt chart, dates and float is free. Comparing two versions needs a paid plan, and so does the Excel workbook.',
    },
    {
      question: 'Are the schedules uploaded?',
      answer: 'No. Your browser reads both files on your own computer, and no part of them is sent to a server.',
    },
  ],
};
