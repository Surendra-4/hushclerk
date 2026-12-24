import type { CellValue, SheetColumn, SheetInput } from '@odt/sheets';
import type { Project } from '../../model/types';
import type { Outline } from '../../schedule/outline';

const COLUMNS: SheetColumn[] = [
  { header: 'WBS', type: 'text' },
  { header: 'WBS Name', type: 'text' },
  { header: 'Level', type: 'number' },
  { header: 'Parent WBS', type: 'text' },
  { header: 'Activities', type: 'number' },
  { header: 'Start', type: 'date' },
  { header: 'Finish', type: 'date' },
];

/**
 * One row for each WBS node, in tree order, with the number of activities in the node and in
 * every node below it, and the earliest start and latest finish among them.
 */
export function wbsSheet(project: Project, outline: Outline): SheetInput {
  const { wbs } = project;
  const indexOf = new Map<number, number>();
  for (let i = 0; i < wbs.length; i++) indexOf.set(wbs[i].uid, i);

  const activities = wbs.map(() => 0);
  const bands = new Map<number, { start: Date | null; finish: Date | null }>();
  let band = -1;
  for (const row of outline.rows) {
    if (row.kind === 'wbs') {
      band = row.wbsIndex;
      bands.set(band, row);
    } else if (band >= 0) {
      activities[band]++;
    }
  }
  // Nodes are listed parents first, so walking backwards has each node complete before it is
  // added to its parent.
  for (let i = wbs.length - 1; i > 0; i--) {
    const parentUid = wbs[i].parentUid;
    const parent = parentUid === null ? undefined : indexOf.get(parentUid);
    if (parent !== undefined) activities[parent] += activities[i];
  }

  const rows = wbs.map((node, i): CellValue[] => {
    const parent = node.parentUid === null ? undefined : indexOf.get(node.parentUid);
    return [
      node.code,
      node.name,
      node.level,
      parent === undefined ? null : wbs[parent].code,
      activities[i],
      bands.get(i)?.start,
      bands.get(i)?.finish,
    ];
  });
  return { name: 'WBS', columns: COLUMNS, rows };
}
