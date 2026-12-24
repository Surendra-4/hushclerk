import type { RowReader } from '../parse/table-scanner';
import type { Ids } from './ids';
import type { Issues } from './issues';
import { USER_FIELD_SUBJECTS, USER_FIELD_TYPES, readCode } from './p6-codes';
import type { UserField, UserFieldValue } from './types';

/**
 * UDFVALUE rows as parallel lists. A row fills one of its date, number and text columns,
 * according to the type of its field, and names what it belongs to by a key whose kind depends
 * on that field too. The field may be defined later in the file than the row, so the key is kept
 * as written until then.
 */
export interface UserFieldValueRows {
  fieldUids: number[];
  subjectKeys: (number | string)[];
  values: UserFieldValue[];
}

export function readUserFieldRows(rows: RowReader, fields: UserField[], ids: Ids, issues: Issues): void {
  const uidColumn = rows.column('udf_type_id');
  const tableColumn = rows.column('table_name');
  const labelColumn = rows.column('udf_type_label');
  const typeColumn = rows.column('logical_data_type');

  while (rows.next()) {
    const uid = ids.read(rows, uidColumn, 'userField');
    if (uid === null) {
      issues.add('bad-rows', 'UDFTYPE');
      continue;
    }
    // Fields of things the model does not carry (expenses, issues, risks, documents) are left out.
    const subject = USER_FIELD_SUBJECTS.get(rows.text(tableColumn).toLowerCase());
    if (subject === undefined) continue;
    fields.push({
      uid,
      subject,
      label: rows.text(labelColumn),
      type: readCode(rows, typeColumn, USER_FIELD_TYPES, 'text'),
      values: new Map(),
    });
  }
}

export function readUserFieldValueRows(rows: RowReader, values: UserFieldValueRows, ids: Ids, issues: Issues): void {
  const fieldColumn = rows.column('udf_type_id');
  const subjectColumn = rows.column('fk_id');
  const dateColumn = rows.column('udf_date');
  const numberColumn = rows.column('udf_number');
  const textColumn = rows.column('udf_text');

  while (rows.next()) {
    const fieldUid = ids.read(rows, fieldColumn, 'userField');
    const subjectKey = rows.key(subjectColumn);
    if (fieldUid === null || subjectKey === null) {
      issues.add('bad-rows', 'UDFVALUE');
      continue;
    }
    const value: UserFieldValue | null =
      rows.text(textColumn) || (rows.date(dateColumn) ?? rows.number(numberColumn));
    if (value === null) continue;
    values.fieldUids.push(fieldUid);
    values.subjectKeys.push(subjectKey);
    values.values.push(value);
  }
}
