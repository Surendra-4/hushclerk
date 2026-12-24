/**
 * The PDF object model, kept as close to the bytes as encrypting allows: only strings are ever
 * rewritten, so everything else is carried as the token the file spelled.
 */

/** A number, name, boolean, null or unrecognised keyword, exactly as written (one char per byte). */
export interface PdfRaw {
  kind: 'raw';
  text: string;
}

export interface PdfString {
  kind: 'string';
  /** The string's value, with escapes and hex digits decoded. */
  bytes: Uint8Array;
}

export interface PdfRef {
  kind: 'ref';
  number: number;
  generation: number;
}

export interface PdfArray {
  kind: 'array';
  items: PdfObject[];
}

/** Keys and values alternate in `items`, in file order, so a malformed dictionary is carried as it stands. */
export interface PdfDict {
  kind: 'dict';
  items: PdfObject[];
}

export type PdfObject = PdfRaw | PdfString | PdfRef | PdfArray | PdfDict;

const raw = (text: string): PdfRaw => ({ kind: 'raw', text });

export const NULL = raw('null');

/** An absent entry and one whose value is `null` mean the same (ISO 32000-1 7.3.7). */
export const isNull = (object: PdfObject | undefined): boolean =>
  object === undefined || (object.kind === 'raw' && object.text === 'null');

/** A name whose characters need no escaping. */
export const name = (text: string): PdfRaw => raw(`/${text}`);

export const integer = (value: number): PdfRaw => raw(String(value));

export const string = (bytes: Uint8Array): PdfString => ({ kind: 'string', bytes });

export const array = (items: PdfObject[]): PdfArray => ({ kind: 'array', items });

export function ref(number: number, generation = 0): PdfRef {
  return { kind: 'ref', number, generation };
}

/** A dictionary from plain names (without the slash) to values. */
export function dict(entries: Record<string, PdfObject>): PdfDict {
  return { kind: 'dict', items: Object.entries(entries).flatMap(([key, value]) => [raw(`/${key}`), value]) };
}

/** The name an object spells, without its slash and with #xx escapes decoded; undefined for anything else. */
export function nameOf(object: PdfObject | undefined): string | undefined {
  if (object?.kind !== 'raw' || !object.text.startsWith('/')) return undefined;
  const name = object.text.slice(1);
  if (!name.includes('#')) return name;
  return name.replace(/#([0-9a-fA-F]{2})/g, (_, hex: string) => String.fromCharCode(parseInt(hex, 16)));
}

/** The value of a non-negative integer token; undefined for anything else. */
export function integerOf(object: PdfObject | undefined): number | undefined {
  return object?.kind === 'raw' && /^\+?\d+$/.test(object.text) ? Number(object.text) : undefined;
}

/** The highest object number that `object` refers to anywhere inside it; 0 when it refers to none. */
export function highestReference(object: PdfObject): number {
  if (object.kind === 'ref') return object.number;
  if (object.kind !== 'array' && object.kind !== 'dict') return 0;
  return object.items.reduce((highest, item) => Math.max(highest, highestReference(item)), 0);
}

/** The value stored under `key`. Where a key repeats the last one counts, as in most readers. */
export function lookup(dictionary: PdfDict, key: string): PdfObject | undefined {
  const { items } = dictionary;
  for (let i = items.length - (items.length % 2) - 2; i >= 0; i -= 2) {
    if (nameOf(items[i]) === key) return items[i + 1];
  }
  return undefined;
}

/**
 * A copy of `dictionary` without the `remove` keys and with `add` appended. A trailing key that
 * has no value is dropped, or it would swallow the first appended key as its value.
 */
export function replaceEntries(dictionary: PdfDict, remove: readonly string[], add: Record<string, PdfObject>): PdfDict {
  const items: PdfObject[] = [];
  for (let i = 0; i + 1 < dictionary.items.length; i += 2) {
    const key = nameOf(dictionary.items[i]);
    if (key === undefined || !remove.includes(key)) items.push(dictionary.items[i], dictionary.items[i + 1]);
  }
  return { kind: 'dict', items: [...items, ...dict(add).items] };
}
