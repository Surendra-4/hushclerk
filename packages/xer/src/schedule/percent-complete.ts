import type { ActivityStatus, PercentCompleteType } from '../model/types';

export interface ProgressFigures {
  type: PercentCompleteType;
  status: ActivityStatus;
  /** Physical % Complete as entered, 0 to 100. */
  physicalPercent: number;
  originalDurationHours: number;
  remainingDurationHours: number;
  /** Labor and nonlabor units together. */
  actualUnits: number;
  remainingUnits: number;
}

function clampPercent(value: number): number {
  return value < 0 ? 0 : value > 100 ? 100 : value;
}

/**
 * Activity % Complete as P6 derives it from the activity's percent-complete type.
 *
 * Physical is what the planner entered. Duration is the share of the original duration that no
 * longer remains, and 0 while the remaining duration exceeds the original. Units is actual units
 * over at-completion units. For the two calculated types P6 shows 0 until the activity starts
 * and 100 once it is complete, whatever the figures say.
 */
export function percentComplete(figures: ProgressFigures): number {
  if (figures.type === 'physical') return clampPercent(figures.physicalPercent);
  if (figures.status === 'completed') return 100;
  if (figures.status === 'notStarted') return 0;
  if (figures.type === 'duration') {
    const original = figures.originalDurationHours;
    if (original <= 0) return 0;
    return clampPercent(((original - figures.remainingDurationHours) / original) * 100);
  }
  const atCompletion = figures.actualUnits + figures.remainingUnits;
  return atCompletion <= 0 ? 0 : clampPercent((figures.actualUnits / atCompletion) * 100);
}
