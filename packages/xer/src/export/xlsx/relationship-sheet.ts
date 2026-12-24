import type { CellValue, SheetColumn, SheetInput } from '@odt/sheets';
import type { XerIndex } from '../../model/file-index';
import type { Activity, Project, Relationship } from '../../model/types';

const COLUMNS: SheetColumn[] = [
  { header: 'Predecessor ID', type: 'text' },
  { header: 'Predecessor Name', type: 'text' },
  { header: 'Predecessor Project', type: 'text' },
  { header: 'Successor ID', type: 'text' },
  { header: 'Successor Name', type: 'text' },
  { header: 'Relationship Type', type: 'text' },
  { header: 'Lag (days)', type: 'number' },
  { header: 'Driving', type: 'boolean' },
];

interface Link {
  relationship: Relationship;
  predecessor: Activity;
  successor: Activity;
}

function compareText(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/**
 * One row for each relationship into an activity of the project, by predecessor, then successor.
 * The predecessor's Project ID is given only when it is in another project of the file. Lag is in
 * days of the predecessor's calendar; Driving is the reader's own finding, as P6 does not export it.
 */
export function relationshipSheet(project: Project, index: XerIndex): SheetInput {
  const links: Link[] = [];
  for (const relationship of project.relationships) {
    const predecessor = index.activities.get(relationship.predecessorUid);
    const successor = index.activities.get(relationship.successorUid);
    if (predecessor !== undefined && successor !== undefined) links.push({ relationship, predecessor, successor });
  }
  links.sort(
    (a, b) =>
      compareText(a.predecessor.activityId, b.predecessor.activityId) ||
      compareText(a.successor.activityId, b.successor.activityId) ||
      compareText(a.relationship.type, b.relationship.type),
  );

  const rows = links.map(({ relationship, predecessor, successor }): CellValue[] => [
    predecessor.activityId,
    predecessor.name,
    predecessor.projectUid === project.uid ? null : index.projects.get(predecessor.projectUid)?.projectId,
    successor.activityId,
    successor.name,
    relationship.type,
    relationship.lagDays,
    relationship.driving,
  ]);
  return { name: 'Relationships', columns: COLUMNS, rows };
}
