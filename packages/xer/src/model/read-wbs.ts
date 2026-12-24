import type { RowReader } from '../parse/table-scanner';
import type { Ids } from './ids';
import type { Issues } from './issues';
import { orderTree } from './tree-order';
import type { WbsNode } from './types';

/** A PROJWBS row, with what is needed to put the tree in order but is not part of the node. */
export interface WbsRow {
  node: WbsNode;
  /**
   * The parent as the file names it. For a project's root that is a node of the enterprise
   * structure, which is not in the file.
   */
  parentUid: number | null;
  sequence: number;
  isProjectNode: boolean;
}

export function readWbsRows(rows: RowReader, nodes: WbsRow[], ids: Ids, issues: Issues): void {
  const uidColumn = rows.column('wbs_id');
  const projectColumn = rows.column('proj_id');
  const parentColumn = rows.column('parent_wbs_id');
  const sequenceColumn = rows.column('seq_num');
  const projectNodeColumn = rows.column('proj_node_flag');
  const shortCodeColumn = rows.column('wbs_short_name');
  const nameColumn = rows.column('wbs_name');

  while (rows.next()) {
    const uid = ids.read(rows, uidColumn, 'wbs');
    const projectUid = ids.read(rows, projectColumn, 'project');
    if (uid === null || projectUid === null) {
      issues.add('bad-rows', 'PROJWBS');
      continue;
    }
    const shortCode = rows.text(shortCodeColumn);
    nodes.push({
      node: { uid, projectUid, parentUid: null, level: 0, shortCode, code: shortCode, name: rows.text(nameColumn) },
      parentUid: ids.read(rows, parentColumn, 'wbs'),
      sequence: rows.number(sequenceColumn) ?? 0,
      isProjectNode: rows.flag(projectNodeColumn),
    });
  }
}

/**
 * Puts one project's WBS rows in tree order: the root first, parents before children, siblings by
 * P6's sort order. Sets each node's parent, level and full code.
 */
export function orderWbs(rows: readonly WbsRow[], separator: string): WbsNode[] {
  const sorted = [...rows].sort(
    (a, b) => Number(b.isProjectNode) - Number(a.isProjectNode) || a.sequence - b.sequence,
  );
  return orderTree(
    sorted,
    (row) => row.node.uid,
    (row) => (row.isProjectNode ? null : row.parentUid),
    ({ node }, parent) => {
      node.parentUid = parent === null ? null : parent.node.uid;
      node.level = parent === null ? 0 : parent.node.level + 1;
      node.code = parent === null ? node.shortCode : `${parent.node.code}${separator}${node.shortCode}`;
    },
  ).map((row) => row.node);
}
