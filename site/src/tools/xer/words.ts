/** The sentences the Schedule Viewer says about a schedule, kept apart from the screen so that they can be tested. */
import type { ActivityStatus } from '@odt/xer';
import { counted, formatCount } from '../../ui/format-count';
import type { Sample } from '../../ui/sample';
import { daysInWords, formatDate, formatDays, formatSpan } from './format';
import type { ChangeRow, ComparedVersion, ComparisonSummary, CriticalRule, ProjectSummary } from './protocol';

/** For a visitor without a schedule at hand. */
export const SAMPLE: Sample = { label: 'Try a sample schedule', files: ['Sample schedule.xer'] };

const activities = (count: number): string => counted(count, 'activity', 'activities');

/** The statuses as P6 names them, in the order work goes through them. */
export const STATUS_NAMES: Readonly<Record<ActivityStatus, string>> = {
  notStarted: 'Not started',
  inProgress: 'In progress',
  completed: 'Completed',
};

/**
 * What the bar says of a project, in the two parts that each stay on one line: "Data date 16-Mar-26,
 * 13 activities," and then "02-Mar-26 to 07-Apr-26", for a project that has dates. `withId` puts its
 * Project ID first, for a bar that shows only the project's name.
 */
export function projectFacts(
  { projectId, dataDate, activityCount, start, finish }: ProjectSummary,
  withId: boolean,
): { facts: string; dates: string | undefined } {
  const parts = [
    withId ? projectId : '',
    dataDate === null ? '' : `${withId ? 'data' : 'Data'} date ${formatDate(dataDate)}`,
    activities(activityCount),
  ];
  const facts = parts.filter((part) => part !== '').join(', ');
  const span = formatSpan(start, finish);
  return span === '' ? { facts, dates: undefined } : { facts: `${facts},`, dates: span };
}

/** How many activities the table lists: "9 activities", or "3 of 9 activities" under a filter. */
export function listedSentence(matchCount: number, activityCount: number): string {
  return matchCount === activityCount
    ? activities(activityCount)
    : `${formatCount(matchCount)} of ${activities(activityCount)}`;
}

/**
 * Why the table lists nothing: each thing that was asked of an activity, so that the visitor sees
 * what to take off. `search` is what was typed, `statusCount` how many statuses are chosen.
 */
export function noMatchSentence(search: string, statusCount: number, criticalOnly: boolean): string {
  const asked: string[] = [];
  if (search.trim() !== '') asked.push('has those words in its Activity ID or name');
  if (statusCount > 0) asked.push(statusCount === 1 ? 'has the status you chose' : 'has one of the statuses you chose');
  if (criticalOnly) asked.push('is critical');
  const last = asked.pop();
  if (last === undefined) return 'This project has no activities.';
  return `No activity in this project ${asked.length === 0 ? last : `${asked.join(', ')} and ${last}`}.`;
}

/** Over the list of what drives an activity, or in its place when nothing does. */
export function chainSentence({ target, links }: { target: { activityId: string; name: string }; links: readonly { isTarget: boolean }[] }): string {
  const activity = `${target.activityId} ${target.name}`;
  return links.every((link) => link.isTarget)
    ? `Nothing in this file drives ${activity}: it starts at the data date, is held by a constraint, or is already under way.`
    : `What drives ${activity}, earliest first:`;
}

/** The rule by which P6 calls an activity of the project critical. */
export function criticalRuleSentence(rule: CriticalRule): string {
  return rule.by === 'longestPath'
    ? 'In this project P6 counts an activity as critical when it is on the longest path.'
    : `In this project P6 counts an activity as critical when its total float is ${formatDays(rule.thresholdDays)} or less.`;
}

/**
 * How many of the project's activities are critical. Nothing is rescheduled here: the count goes
 * by the float and the flags P6 stored, and says so.
 */
export function criticalCountSentence({ criticalCount, activityCount }: ProjectSummary): string {
  if (activityCount === 0) return 'This project has no activities.';
  if (criticalCount === 0) return `None of the ${activities(activityCount)} is critical, as stored in the file.`;
  return `${formatCount(criticalCount)} of ${activities(activityCount)} ${criticalCount === 1 ? 'is' : 'are'} critical, as stored in the file.`;
}

/**
 * One of the two versions that are compared, with the project of its file that was matched:
 * "Earlier version: february.xer, project DEPOT, data date 16-Feb-26."
 */
export function versionSentence(which: 'Earlier' | 'Later', fileName: string, { projectId, dataDate }: ComparedVersion): string {
  const dated = dataDate === null ? 'no data date' : `data date ${formatDate(dataDate)}`;
  return `${which} version: ${fileName}, project ${projectId}, ${dated}.`;
}

/**
 * What to say when the data dates cannot tell which version is the later one: the schedule that
 * was open is then taken for it. Null when they can.
 */
export function orderSentence({ earlier, later }: ComparisonSummary): string | null {
  if (earlier.dataDate === null || later.dataDate === null) {
    return 'A version has no data date to say which is the later one, so the schedule that was open is taken as the later.';
  }
  return earlier.dataDate === later.dataDate
    ? 'Both versions have the same data date, so the schedule that was open is taken as the later one.'
    : null;
}

/** What to say when the two files share no activity at all. Null when they share some. */
export function unrelatedSentence({ matched }: ComparisonSummary): string | null {
  return matched === 0 ? 'No Activity ID is in both files, so these may not be two versions of the same schedule.' : null;
}

/** How far the project's finish moved between the two versions. */
export function finishSentence({ earlier, later, finishSlip, workingDaysApproximate }: ComparisonSummary): string {
  if (finishSlip === null || earlier.finish === null || later.finish === null) {
    return 'The finish cannot be compared: one of the versions has no activity with a finish date.';
  }
  const { calendarDays, workingDays } = finishSlip;
  if (calendarDays === 0) return `The finish has not moved: ${formatDate(later.finish)}.`;
  // Working days say the same thing as calendar days when the two agree, so they are left out
  // then. They are an estimate when a calendar of the later file could not be read.
  const working =
    workingDays === null || Math.abs(workingDays) === Math.abs(calendarDays)
      ? ''
      : `, ${workingDaysApproximate ? 'about ' : ''}${daysInWords(workingDays).replace(' ', ' working ')}`;
  const direction = calendarDays > 0 ? 'later' : 'earlier';
  return `The finish moved ${daysInWords(calendarDays)} ${direction}${working}: from ${formatDate(earlier.finish)} to ${formatDate(later.finish)}.`;
}

/** How many activities finish later or earlier than they did. */
export function slippedSentence({ finishLater, finishEarlier }: ComparisonSummary): string {
  if (finishLater === 0 && finishEarlier === 0) return 'No activity finishes on a different date than before.';
  const finishes = (count: number): string => (count === 1 ? 'finishes' : 'finish');
  if (finishEarlier === 0) return `${activities(finishLater)} ${finishes(finishLater)} later than before, and none earlier.`;
  if (finishLater === 0) return `${activities(finishEarlier)} ${finishes(finishEarlier)} earlier than before, and none later.`;
  return `${activities(finishLater)} ${finishes(finishLater)} later than before, and ${formatCount(finishEarlier)} earlier.`;
}

/** How many activities are in one version only. */
export function addedDeletedSentence({ added, deleted }: ComparisonSummary): string {
  if (added === 0 && deleted === 0) return 'No activities were added or deleted.';
  const were = (count: number): string => (count === 1 ? 'was' : 'were');
  if (deleted === 0) return `${activities(added)} ${were(added)} added, and none deleted.`;
  if (added === 0) return `${activities(deleted)} ${were(deleted)} deleted, and none added.`;
  return `${activities(added)} ${were(added)} added and ${formatCount(deleted)} ${were(deleted)} deleted.`;
}

/**
 * What became of one activity's finish, in the two lines its row of the table of changes has: how
 * far it moved, and between which dates. "12d later" over "07-Apr-26 to 19-Apr-26".
 */
export function finishChange({ kind, finishBefore, finishAfter, movedDays }: ChangeRow): { moved: string; dates: string } {
  const was = finishBefore === null ? '' : formatDate(finishBefore);
  const now = finishAfter === null ? '' : formatDate(finishAfter);
  if (kind === 'added') return { moved: 'Added', dates: now };
  if (kind === 'deleted') return { moved: 'Deleted', dates: was === '' ? '' : `was ${was}` };
  if (movedDays === null) {
    // One version gives the activity no finish, so there is nothing to count from.
    return finishAfter === null ? { moved: 'No finish now', dates: `was ${was}` } : { moved: 'No finish before', dates: `now ${now}` };
  }
  const later = finishBefore !== null && finishAfter !== null && finishAfter > finishBefore;
  // A finish that moved within its day shows the same date on both sides, so the date is said once.
  if (movedDays === 0) return { moved: later ? 'Later the same day' : 'Earlier the same day', dates: now };
  return { moved: `${formatDays(Math.abs(movedDays))} ${later ? 'later' : 'earlier'}`, dates: `${was} to ${now}` };
}

/**
 * What a finished export holds: "It holds 13 activities, with their relationships and WBS." for a
 * workbook, and for a PDF what is drawn and on which paper.
 */
export function exportSummary(activityCount: number, kind: { comparing: boolean } | { paper: 'a4' | 'a3' }): string {
  if ('paper' in kind) {
    return `It holds the table and the chart of ${activities(activityCount)}, on ${kind.paper.toUpperCase()} pages.`;
  }
  return kind.comparing
    ? `It holds ${activities(activityCount)}, with their relationships and WBS, and the comparison.`
    : `It holds ${activities(activityCount)}, with their relationships and WBS.`;
}
