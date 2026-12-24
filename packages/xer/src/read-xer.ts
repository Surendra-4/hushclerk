import { assemble } from './model/assemble';
import { createIds } from './model/ids';
import { createIssues } from './model/issues';
import { createRawTables, tableHandlers } from './model/raw-tables';
import type { Activity, Project, XerEncoding, XerFile, XerHeader } from './model/types';
import { chooseEncoding } from './parse/encoding';
import { scanTables } from './parse/table-scanner';
import { deriveActivityValues } from './schedule/activity-values';
import { createCalendarSet } from './schedule/calendar-set';
import { deriveRelationshipValues } from './schedule/relationship-float';
import { XerError } from './xer-error';

export interface ReadXerOptions {
  /**
   * The encoding to read the text with. Leave it out to have UTF-8 detected and Windows-1252
   * assumed otherwise; name the code page of the exporting machine when names come out wrong,
   * as they do for a schedule written in Arabic, Cyrillic, Greek or an East Asian script.
   */
  encoding?: XerEncoding;
  /**
   * Read a file that stops before its end marker as far as it goes, with a 'truncated' warning,
   * instead of throwing. The last row of such a file is dropped, as it is probably cut short.
   */
  allowTruncated?: boolean;
}

const SIGNATURE = 'ERMHDR';

function isWhitespace(byte: number): boolean {
  return byte === 0x20 || (byte >= 0x09 && byte <= 0x0d);
}

/** Tells a person what they dropped instead of an XER file, where that can be told from its first bytes. */
function rejectOtherFormats(bytes: Uint8Array, start: number): never {
  const opening = new TextDecoder('latin1').decode(bytes.subarray(start, start + 4096));
  if (opening.includes('<APIBusinessObjects')) {
    throw new XerError('p6-xml', 'This is a P6 XML export. Only the XER format can be read: export the project again as XER.');
  }
  throw new XerError('not-xer', 'This is not a Primavera P6 XER file: it does not start with ERMHDR.');
}

function parseHeader(values: readonly string[]): XerHeader {
  const exported = /^(\d{4})-(\d{2})-(\d{2})/.exec(values[1] ?? '');
  return {
    version: values[0] ?? '',
    exportDate:
      exported === null ? null : new Date(Date.UTC(Number(exported[1]), Number(exported[2]) - 1, Number(exported[3]))),
    userName: values[3] ?? '',
    userFullName: values[4] ?? '',
    database: values[5] ?? '',
    currency: values[7] ?? '',
  };
}

/**
 * Reads a Primavera P6 .xer export into the schedule model.
 *
 * Tables and fields this reader does not know are passed over, tables a schedule may lack are
 * treated as empty, and rows with too few or too many values are read as far as they go; what
 * was left out or guessed is listed in `warnings`.
 *
 * @throws XerError with code 'not-xer', 'p6-xml', 'truncated' or 'no-project'.
 */
export function readXer(bytes: Uint8Array, options: ReadXerOptions = {}): XerFile {
  const { encoding, start: afterMark } = chooseEncoding(bytes, options.encoding);
  let start = afterMark;
  while (start < bytes.length && isWhitespace(bytes[start])) start++;
  for (let i = 0; i < SIGNATURE.length; i++) {
    if (bytes[start + i] !== SIGNATURE.charCodeAt(i)) rejectOtherFormats(bytes, start);
  }

  const issues = createIssues();
  const raw = createRawTables();
  const ids = createIds();
  const scanned = scanTables(bytes, start, new TextDecoder(encoding), tableHandlers(raw, ids, issues));
  if (!scanned.complete) {
    const lastTable = scanned.tables.at(-1)?.name ?? null;
    if (options.allowTruncated !== true) {
      throw new XerError(
        'truncated',
        lastTable === null
          ? 'The file is incomplete: it stops before its end marker, right after the header.'
          : `The file is incomplete: it stops before its end marker, in or after table ${lastTable}.`,
      );
    }
    issues.add('truncated', lastTable);
  }
  for (const [table, count] of scanned.raggedRows) issues.add('ragged-rows', table, count);
  for (const [table, count] of scanned.unreadableValues) issues.add('unreadable-values', table, count);
  // Windows-1252 was only an assumption, and non-Latin text decoded with it is unreadable.
  if (options.encoding === undefined && encoding === 'windows-1252') issues.add('suspect-encoding', null, scanned.highByteValues);

  const assembled = assemble(raw, ids, issues);
  const everyProject = [...assembled.projects, ...assembled.externalProjects];
  const calendars = createCalendarSet(assembled.calendars);
  const projects = new Map<number, Project>();
  const activities = new Map<number, Activity>();
  for (const project of everyProject) {
    projects.set(project.uid, project);
    deriveActivityValues(project, calendars);
    for (const activity of project.activities) activities.set(activity.uid, activity);
  }
  for (const project of everyProject) {
    deriveRelationshipValues(project, { activities, projects, calendars, earlyFinish: assembled.relationshipEarlyFinish });
  }

  return {
    header: parseHeader(scanned.header),
    encoding,
    projects: assembled.projects,
    externalProjects: assembled.externalProjects,
    calendars: assembled.calendars,
    resources: assembled.resources,
    roles: assembled.roles,
    activityCodes: assembled.activityCodes,
    userFields: assembled.userFields,
    tables: scanned.tables,
    warnings: issues.warnings(),
  };
}
