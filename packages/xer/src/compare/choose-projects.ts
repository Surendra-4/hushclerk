import type { Project, XerFile } from '../model/types';
import type { CompareOptions } from './types';

/**
 * The project of each file to compare. A project the caller names is taken as it is. Otherwise
 * the choice is the pair that shares the most Activity IDs, which finds the same project again
 * after its Project ID changed, as it usually does from one update to the next; among equal
 * pairs, one with the same Project ID wins, then the first in file order.
 */
export function chooseProjects(
  earlier: XerFile,
  later: XerFile,
  options: CompareOptions,
): { earlier: Project; later: Project } {
  const earlierCandidates = options.earlierProject === undefined ? earlier.projects : [options.earlierProject];
  const laterCandidates = options.laterProject === undefined ? later.projects : [options.laterProject];
  let best = { earlier: earlierCandidates[0], later: laterCandidates[0] };
  if (earlierCandidates.length === 1 && laterCandidates.length === 1) return best;

  const laterIds = laterCandidates.map((project) => new Set(project.activities.map((activity) => activity.activityId)));
  let bestShared = -1;
  let bestSameId = false;
  for (const earlierProject of earlierCandidates) {
    for (let i = 0; i < laterCandidates.length; i++) {
      let shared = 0;
      for (const activity of earlierProject.activities) {
        if (laterIds[i].has(activity.activityId)) shared++;
      }
      const sameId = earlierProject.projectId === laterCandidates[i].projectId;
      if (shared > bestShared || (shared === bestShared && sameId && !bestSameId)) {
        best = { earlier: earlierProject, later: laterCandidates[i] };
        bestShared = shared;
        bestSameId = sameId;
      }
    }
  }
  return best;
}
