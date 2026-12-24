import { htmlToText, restoreLineBreaks } from '../parse/note-text';
import type { RowReader } from '../parse/table-scanner';
import type { IdKind, Ids } from './ids';
import type { Note } from './types';

/** A TASKMEMO or WBSMEMO row; its topic is named by uid until the MEMOTYPE table is known. */
export interface NoteRow {
  note: Note;
  topicUid: number | null;
}

/** Reads MEMOTYPE rows into topic names by uid. */
export function readNoteTopicRows(rows: RowReader, topics: Map<number, string>, ids: Ids): void {
  const uidColumn = rows.column('memo_type_id');
  const nameColumn = rows.column('memo_type');
  while (rows.next()) {
    const uid = ids.read(rows, uidColumn, 'noteTopic');
    if (uid !== null) topics.set(uid, rows.text(nameColumn));
  }
}

function readNoteRows(
  rows: RowReader,
  notes: NoteRow[],
  ids: Ids,
  subject: Note['subject'],
  subjectKind: IdKind,
  subjectField: string,
  memoField: string,
): void {
  const subjectColumn = rows.column(subjectField);
  const topicColumn = rows.column('memo_type_id');
  const memoColumn = rows.column(memoField);
  while (rows.next()) {
    const subjectUid = ids.read(rows, subjectColumn, subjectKind);
    if (subjectUid === null) continue;
    const html = restoreLineBreaks(rows.text(memoColumn));
    const text = htmlToText(html);
    // P6 keeps a row for a notebook topic that was opened and left empty: no value at all, or
    // markup with nothing in it.
    if (text === '') continue;
    notes.push({
      note: { subject, subjectUid, topic: '', html, text },
      topicUid: ids.read(rows, topicColumn, 'noteTopic'),
    });
  }
}

/** Reads TASKMEMO rows: the notebook entries of activities. */
export function readActivityNoteRows(rows: RowReader, notes: NoteRow[], ids: Ids): void {
  readNoteRows(rows, notes, ids, 'activity', 'activity', 'task_id', 'task_memo');
}

/** Reads WBSMEMO rows: the notebook entries of WBS nodes, the project's own among them on its root node. */
export function readWbsNoteRows(rows: RowReader, notes: NoteRow[], ids: Ids): void {
  readNoteRows(rows, notes, ids, 'wbs', 'wbs', 'wbs_id', 'wbs_memo');
}
