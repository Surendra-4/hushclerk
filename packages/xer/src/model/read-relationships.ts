import type { RowReader } from '../parse/table-scanner';
import type { Ids } from './ids';
import type { Issues } from './issues';
import { RELATIONSHIP_TYPES, readCode } from './p6-codes';
import type { Relationship } from './types';

/** A TASKPRED row, with what is needed to judge the relationship but is not part of it. */
export interface RelationshipRow {
  relationship: Relationship;
  /**
   * P6's own Relationship Early Finish (`aref`), written by version 8 and later: the earliest
   * moment this relationship lets the successor start (or finish, for FF and SF).
   */
  earlyFinish: Date | null;
}

export function readRelationshipRows(
  rows: RowReader,
  relationships: RelationshipRow[],
  ids: Ids,
  issues: Issues,
): void {
  const uidColumn = rows.column('task_pred_id');
  const successorColumn = rows.column('task_id');
  const predecessorColumn = rows.column('pred_task_id');
  const typeColumn = rows.column('pred_type');
  const lagColumn = rows.column('lag_hr_cnt');
  const earlyFinishColumn = rows.column('aref');

  while (rows.next()) {
    const successorUid = ids.read(rows, successorColumn, 'activity');
    const predecessorUid = ids.read(rows, predecessorColumn, 'activity');
    if (successorUid === null || predecessorUid === null) {
      issues.add('bad-rows', 'TASKPRED');
      continue;
    }
    relationships.push({
      relationship: {
        // Files written by other tools may leave the row key out.
        uid: ids.read(rows, uidColumn, 'relationship') ?? ids.fresh('relationship'),
        predecessorUid,
        successorUid,
        // Set from the predecessor itself once the activities are known.
        predecessorProjectUid: 0,
        type: readCode(rows, typeColumn, RELATIONSHIP_TYPES, 'FS'),
        lagHours: rows.number(lagColumn) ?? 0,
        lagDays: 0,
        driving: false,
        freeFloatHours: null,
      },
      earlyFinish: rows.date(earlyFinishColumn),
    });
  }
}
