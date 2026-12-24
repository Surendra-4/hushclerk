import type { RowReader } from '../parse/table-scanner';

/** The kinds of thing a row key can name. Keys of different kinds never meet, so each kind numbers its own. */
export type IdKind =
  | 'project'
  | 'wbs'
  | 'activity'
  | 'relationship'
  | 'calendar'
  | 'resource'
  | 'unit'
  | 'role'
  | 'assignment'
  | 'activityCode'
  | 'activityCodeValue'
  | 'userField'
  | 'noteTopic';

/**
 * Turns row keys into the numeric uids of the model. P6's keys are whole numbers and are used as
 * they are. Files written by other tools sometimes use text ("W1", "CAL-01"), and some rows have
 * no key at all; those get negative uids, which P6's never are, the same one for the same text
 * of the same kind wherever it is referred to.
 */
export interface Ids {
  /** The uid for the key in a column of the current row, or null when it is empty. */
  read(rows: RowReader, column: number, kind: IdKind): number | null;
  /** A uid for a row that came without a key. */
  fresh(kind: IdKind): number;
  /** The uid for a key that was read as text, or as a number, somewhere else. */
  of(kind: IdKind, key: number | string): number;
}

export function createIds(): Ids {
  const textUids = new Map<IdKind, Map<string, number>>();
  const lastGiven = new Map<IdKind, number>();

  const fresh = (kind: IdKind): number => {
    const uid = (lastGiven.get(kind) ?? 0) - 1;
    lastGiven.set(kind, uid);
    return uid;
  };

  const of = (kind: IdKind, key: number | string): number => {
    if (typeof key === 'number') return key;
    let uids = textUids.get(kind);
    if (uids === undefined) {
      uids = new Map();
      textUids.set(kind, uids);
    }
    let uid = uids.get(key);
    if (uid === undefined) {
      uid = fresh(kind);
      uids.set(key, uid);
    }
    return uid;
  };

  return {
    read(rows, column, kind) {
      const key = rows.key(column);
      return key === null ? null : of(kind, key);
    },
    fresh,
    of,
  };
}
