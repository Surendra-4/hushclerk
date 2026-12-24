import type { AccessCell, AccessColumnType } from '@odt/access';

const NUMBER_TYPES: ReadonlySet<AccessColumnType> = new Set<AccessColumnType>([
  'byte',
  'integer',
  'long-integer',
  'big-integer',
  'single',
  'double',
  'decimal',
  'currency',
  'auto-number',
]);

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MS_PER_DAY = 86_400_000;
/**
 * The most characters of a text that a cell is given. A cell shows a few dozen and its tooltip a
 * few hundred, while a long text field can hold a million; the export writes all of it.
 */
const MAX_SHOWN = 1000;

/** Money as Access shows it: thousands grouped and two decimals, with the third and fourth kept when they are stored. */
const money = new Intl.NumberFormat('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 4 });

/** Whether a column holds numbers, which a table sets against the right edge so that their digits line up. */
export function isNumberColumn(type: AccessColumnType): boolean {
  return NUMBER_TYPES.has(type);
}

const twoDigits = (value: number): string => (value < 10 ? `0${value}` : String(value));

/**
 * A date that reads the same in every country: "04 Jul 1996", with "14:30:05" after it when the
 * value has a time of day. The engine puts the stored wall-clock time in the UTC fields.
 */
function dateText(date: Date): string {
  if (Number.isNaN(date.getTime())) return '';
  const day = `${twoDigits(date.getUTCDate())} ${MONTHS[date.getUTCMonth()]} ${date.getUTCFullYear()}`;
  if (date.getTime() % MS_PER_DAY === 0) return day;
  const time = [date.getUTCHours(), date.getUTCMinutes(), date.getUTCSeconds()].map(twoDigits).join(':');
  return `${day} ${time}`;
}

/** The start of a long text, ending in an ellipsis and never in half of a character that takes two units. */
function shortened(text: string): string {
  if (text.length <= MAX_SHOWN) return text;
  const last = text.charCodeAt(MAX_SHOWN - 1);
  const splitsPair = last >= 0xd800 && last <= 0xdbff;
  return `${text.slice(0, splitsPair ? MAX_SHOWN - 1 : MAX_SHOWN)}…`;
}

/**
 * A cell as the table shows it. An empty field is blank. Whole numbers are left ungrouped, as
 * Access shows them: most are ids, years and phone numbers, which commas would misstate.
 */
export function cellText(cell: AccessCell, type: AccessColumnType): string {
  if (cell === null) return '';
  if (typeof cell === 'string') return shortened(cell);
  if (typeof cell === 'boolean') return cell ? 'Yes' : 'No';
  if (typeof cell === 'number') return type === 'currency' ? money.format(cell) : String(cell);
  return dateText(cell);
}
