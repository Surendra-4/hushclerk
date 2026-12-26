import { describe, expect, it } from 'vitest';
import type { ChangeRow, ComparisonSummary, ProjectSummary } from './protocol';
import {
  addedDeletedSentence,
  chainSentence,
  criticalCountSentence,
  criticalRuleSentence,
  exportSummary,
  finishChange,
  finishSentence,
  listedSentence,
  noMatchSentence,
  orderSentence,
  projectFacts,
  slippedSentence,
  unrelatedSentence,
  versionSentence,
} from './words';

const at = (month: number, day: number, hour = 0): number => Date.UTC(2026, month - 1, day, hour);

const project = (fields: Partial<ProjectSummary>): ProjectSummary => ({
  uid: 1,
  projectId: 'DEPOT',
  name: 'Depot extension',
  dataDate: at(3, 16, 8),
  start: at(3, 2, 8),
  finish: at(5, 1, 16),
  activityCount: 1204,
  criticalCount: 214,
  criticalRule: { by: 'totalFloat', thresholdDays: 0 },
  depth: 3,
  longestId: 5,
  ...fields,
});

const comparison = (fields: Partial<ComparisonSummary>): ComparisonSummary => ({
  earlier: { projectId: 'DEPOT', dataDate: at(3, 16, 8), finish: at(5, 1, 16) },
  later: { projectId: 'DEPOT', dataDate: at(3, 30, 8), finish: at(5, 8, 16) },
  finishSlip: { calendarDays: 7, workingDays: 5 },
  workingDaysApproximate: false,
  matched: 1189,
  finishLater: 37,
  finishEarlier: 4,
  added: 12,
  deleted: 3,
  changeCount: 56,
  earlierStart: at(3, 2, 8),
  earlierFinish: at(5, 1, 16),
  ...fields,
});

describe('projectFacts', () => {
  it('gives the data date, the number of activities and the span', () => {
    const dates = '02-Mar-26 to 01-May-26';
    expect(projectFacts(project({}), false)).toEqual({ facts: 'Data date 16-Mar-26, 1,204 activities,', dates });
    expect(projectFacts(project({}), true)).toEqual({ facts: 'DEPOT, data date 16-Mar-26, 1,204 activities,', dates });
  });

  it('leaves out what the file does not say', () => {
    const empty = project({ dataDate: null, start: null, finish: null, activityCount: 0 });
    expect(projectFacts(empty, false)).toEqual({ facts: '0 activities', dates: undefined });
  });
});

describe('listedSentence', () => {
  it('says how many activities are listed, and of how many under a filter', () => {
    expect(listedSentence(1204, 1204)).toBe('1,204 activities');
    expect(listedSentence(38, 1204)).toBe('38 of 1,204 activities');
    expect(listedSentence(0, 1)).toBe('0 of 1 activity');
  });
});

describe('noMatchSentence', () => {
  it('names what was asked of the activities when none is listed', () => {
    expect(noMatchSentence('béton', 0, false)).toBe('No activity in this project has those words in its Activity ID or name.');
    expect(noMatchSentence('', 1, false)).toBe('No activity in this project has the status you chose.');
    expect(noMatchSentence('', 2, false)).toBe('No activity in this project has one of the statuses you chose.');
    expect(noMatchSentence('', 0, true)).toBe('No activity in this project is critical.');
  });

  it('joins what was asked when more than one filter is on', () => {
    expect(noMatchSentence('béton', 0, true)).toBe(
      'No activity in this project has those words in its Activity ID or name and is critical.',
    );
    expect(noMatchSentence('béton', 1, true)).toBe(
      'No activity in this project has those words in its Activity ID or name, has the status you chose and is critical.',
    );
  });

  it('says the project is empty when nothing was asked', () => {
    expect(noMatchSentence('  ', 0, false)).toBe('This project has no activities.');
  });
});

describe('the critical path in words', () => {
  it('says how many activities are critical, and that the file says so', () => {
    expect(criticalCountSentence(project({}))).toBe('214 of 1,204 activities are critical, as stored in the file.');
    expect(criticalCountSentence(project({ criticalCount: 1 }))).toBe('1 of 1,204 activities is critical, as stored in the file.');
    expect(criticalCountSentence(project({ criticalCount: 0 }))).toBe('None of the 1,204 activities is critical, as stored in the file.');
    expect(criticalCountSentence(project({ criticalCount: 0, activityCount: 0 }))).toBe('This project has no activities.');
  });

  it('gives the rule the project itself uses', () => {
    expect(criticalRuleSentence({ by: 'totalFloat', thresholdDays: 0 })).toBe(
      'In this project P6 counts an activity as critical when its total float is 0d or less.',
    );
    expect(criticalRuleSentence({ by: 'totalFloat', thresholdDays: 2.5 })).toContain('total float is 2.5d or less');
    expect(criticalRuleSentence({ by: 'longestPath' })).toBe(
      'In this project P6 counts an activity as critical when it is on the longest path.',
    );
  });
});

describe('a comparison in sentences', () => {
  it('names each version by its file, the project that was matched in it, and its data date', () => {
    expect(versionSentence('Earlier', 'march.xer', comparison({}).earlier)).toBe(
      'Earlier version: march.xer, project DEPOT, data date 16-Mar-26.',
    );
    expect(versionSentence('Later', 'april.xer', { projectId: 'P', dataDate: null, finish: null })).toBe(
      'Later version: april.xer, project P, no data date.',
    );
  });

  it('says when the data dates cannot tell which version is the later one', () => {
    expect(orderSentence(comparison({}))).toBeNull();
    const same = comparison({}).earlier;
    expect(orderSentence(comparison({ later: same }))).toBe(
      'Both versions have the same data date, so the schedule that was open is taken as the later one.',
    );
    expect(orderSentence(comparison({ earlier: { ...same, dataDate: null } }))).toBe(
      'A version has no data date to say which is the later one, so the schedule that was open is taken as the later.',
    );
  });

  it('says when the two files have no activity in common', () => {
    expect(unrelatedSentence(comparison({}))).toBeNull();
    expect(unrelatedSentence(comparison({ matched: 0 }))).toBe(
      'No Activity ID is in both files, so these may not be two versions of the same schedule.',
    );
  });

  it('says how far the finish moved, in calendar days and in working days where they differ', () => {
    expect(finishSentence(comparison({}))).toBe('The finish moved 7 days later, 5 working days: from 01-May-26 to 08-May-26.');
    expect(finishSentence(comparison({ workingDaysApproximate: true }))).toBe(
      'The finish moved 7 days later, about 5 working days: from 01-May-26 to 08-May-26.',
    );
    expect(finishSentence(comparison({ finishSlip: { calendarDays: 1, workingDays: 1 } }))).toBe(
      'The finish moved 1 day later: from 01-May-26 to 08-May-26.',
    );
    expect(finishSentence(comparison({ finishSlip: { calendarDays: -3, workingDays: -1 } }))).toBe(
      'The finish moved 3 days earlier, 1 working day: from 01-May-26 to 08-May-26.',
    );
    expect(finishSentence(comparison({ finishSlip: { calendarDays: 14, workingDays: null } }))).toBe(
      'The finish moved 14 days later: from 01-May-26 to 08-May-26.',
    );
  });

  it('says when the finish has not moved, or cannot be compared', () => {
    expect(finishSentence(comparison({ finishSlip: { calendarDays: 0, workingDays: 0 } }))).toBe(
      'The finish has not moved: 08-May-26.',
    );
    expect(finishSentence(comparison({ finishSlip: null }))).toBe(
      'The finish cannot be compared: one of the versions has no activity with a finish date.',
    );
  });

  it('counts the activities that finish later and earlier', () => {
    expect(slippedSentence(comparison({}))).toBe('37 activities finish later than before, and 4 earlier.');
    expect(slippedSentence(comparison({ finishLater: 1, finishEarlier: 0 }))).toBe(
      '1 activity finishes later than before, and none earlier.',
    );
    expect(slippedSentence(comparison({ finishLater: 0, finishEarlier: 2 }))).toBe(
      '2 activities finish earlier than before, and none later.',
    );
    expect(slippedSentence(comparison({ finishLater: 0, finishEarlier: 0 }))).toBe(
      'No activity finishes on a different date than before.',
    );
  });

  it('counts the activities that were added and deleted', () => {
    expect(addedDeletedSentence(comparison({}))).toBe('12 activities were added and 3 were deleted.');
    expect(addedDeletedSentence(comparison({ added: 1, deleted: 0 }))).toBe('1 activity was added, and none deleted.');
    expect(addedDeletedSentence(comparison({ added: 0, deleted: 1 }))).toBe('1 activity was deleted, and none added.');
    expect(addedDeletedSentence(comparison({ added: 0, deleted: 0 }))).toBe('No activities were added or deleted.');
  });

});

describe('a row of the table of changes', () => {
  const change = (fields: Partial<ChangeRow>): ChangeRow => ({
    kind: 'moved',
    activityId: 'A3000',
    name: 'Erect steel frame',
    finishBefore: at(5, 1, 16),
    finishAfter: at(5, 13, 16),
    movedDays: 12,
    outlineIndex: 7,
    ...fields,
  });

  it('says how far the finish moved, and from which date to which', () => {
    expect(finishChange(change({}))).toEqual({ moved: '12d later', dates: '01-May-26 to 13-May-26' });
    expect(finishChange(change({ finishAfter: at(4, 28, 16), movedDays: -3 }))).toEqual({
      moved: '3d earlier',
      dates: '01-May-26 to 28-Apr-26',
    });
  });

  it('says the date once when the finish moved within its day', () => {
    expect(finishChange(change({ finishAfter: at(5, 1, 17), movedDays: 0 }))).toEqual({
      moved: 'Later the same day',
      dates: '01-May-26',
    });
    expect(finishChange(change({ finishAfter: at(5, 1, 12), movedDays: 0 }))).toEqual({
      moved: 'Earlier the same day',
      dates: '01-May-26',
    });
  });

  it('says which version has no finish when only one has', () => {
    expect(finishChange(change({ finishBefore: null, movedDays: null }))).toEqual({
      moved: 'No finish before',
      dates: 'now 13-May-26',
    });
    expect(finishChange(change({ finishAfter: null, movedDays: null }))).toEqual({
      moved: 'No finish now',
      dates: 'was 01-May-26',
    });
  });

  it('gives an added activity its finish, and a deleted one the finish it had', () => {
    expect(finishChange(change({ kind: 'added', finishBefore: null, movedDays: null }))).toEqual({
      moved: 'Added',
      dates: '13-May-26',
    });
    expect(finishChange(change({ kind: 'deleted', finishAfter: null, movedDays: null, outlineIndex: null }))).toEqual({
      moved: 'Deleted',
      dates: 'was 01-May-26',
    });
    expect(finishChange(change({ kind: 'deleted', finishBefore: null, finishAfter: null, movedDays: null }))).toEqual({
      moved: 'Deleted',
      dates: '',
    });
  });
});

describe('a finished export in a sentence', () => {
  it('says what a workbook holds, with the comparison when there is one', () => {
    expect(exportSummary(1204, { comparing: false })).toBe('It holds 1,204 activities, with their relationships and WBS.');
    expect(exportSummary(13, { comparing: true })).toBe(
      'It holds 13 activities, with their relationships and WBS, and the comparison.',
    );
  });

  it('says what a PDF holds, and on which paper', () => {
    expect(exportSummary(1, { paper: 'a3' })).toBe('It holds the table and the chart of 1 activity, on A3 pages.');
  });
});

describe('chainSentence', () => {
  const target = { activityId: 'C3000', name: 'Set up site' };

  it('stands over the list of what drives an activity', () => {
    expect(chainSentence({ target, links: [{ isTarget: false }, { isTarget: true }] })).toBe('What drives C3000 Set up site, earliest first:');
  });

  it('says why there is no list when nothing drives it', () => {
    expect(chainSentence({ target, links: [{ isTarget: true }] })).toBe(
      'Nothing in this file drives C3000 Set up site: it starts at the data date, is held by a constraint, or is already under way.',
    );
  });
});
