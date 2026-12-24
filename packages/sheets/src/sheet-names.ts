import { truncate } from './truncate';

const MAX_LENGTH = 31;
/** Control characters, line breaks among them, and what XML cannot carry: each becomes a space. */
const UNPRINTABLE = /[\u0000-\u001F\uD800-\uDFFF\uFFFE\uFFFF]/gu;
const FORBIDDEN = /[[\]:*?/\\]/g;
/** Excel refuses a name that starts or ends with an apostrophe; spaces there only confuse. */
const EDGES = /^[\s']+|[\s']+$/g;

/** Hands out sheet names that Excel accepts and that differ from each other without regard to case. */
export class SheetNames {
  private readonly taken = new Set<string>();

  /**
   * The legal name closest to `wanted` that no earlier call returned. Asking for a name again
   * gives "Name (2)", then "Name (3)".
   */
  claim(wanted: string): string {
    const base = legalName(wanted);
    let name = base;
    for (let copy = 2; this.taken.has(name.toLowerCase()); copy++) {
      const suffix = ` (${copy})`;
      name = truncate(base, MAX_LENGTH - suffix.length).replace(EDGES, '') + suffix;
    }
    this.taken.add(name.toLowerCase());
    return name;
  }
}

function legalName(wanted: string): string {
  const cleaned = wanted.replace(UNPRINTABLE, ' ').replace(FORBIDDEN, '_').replace(EDGES, '');
  const name = truncate(cleaned, MAX_LENGTH).replace(EDGES, '');
  if (name === '') return 'Sheet';
  // Excel keeps "History" for the sheet of its own change tracking.
  return name.toLowerCase() === 'history' ? `${name}_` : name;
}
