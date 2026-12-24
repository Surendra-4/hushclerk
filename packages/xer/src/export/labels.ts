import type { ActivityStatus, ActivityType, ConstraintType } from '../model/types';

/** The names P6 shows for the values of its enumerated columns. */

export const ACTIVITY_TYPE_LABELS: Record<ActivityType, string> = {
  task: 'Task Dependent',
  resourceDependent: 'Resource Dependent',
  levelOfEffort: 'Level of Effort',
  startMilestone: 'Start Milestone',
  finishMilestone: 'Finish Milestone',
  wbsSummary: 'WBS Summary',
};

export const ACTIVITY_STATUS_LABELS: Record<ActivityStatus, string> = {
  notStarted: 'Not Started',
  inProgress: 'In Progress',
  completed: 'Completed',
};

export const CONSTRAINT_TYPE_LABELS: Record<ConstraintType, string> = {
  startOn: 'Start On',
  startOnOrBefore: 'Start On or Before',
  startOnOrAfter: 'Start On or After',
  finishOn: 'Finish On',
  finishOnOrBefore: 'Finish On or Before',
  finishOnOrAfter: 'Finish On or After',
  mandatoryStart: 'Mandatory Start',
  mandatoryFinish: 'Mandatory Finish',
  asLateAsPossible: 'As Late As Possible',
};
