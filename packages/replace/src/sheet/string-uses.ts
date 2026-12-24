import { cellName } from './cell-ref';
import type { FixedRole } from './fixed-rows';

/** Cells remembered for each string: enough to name every cell of a string that few cells show. */
const PLACES = 3;
/** A place is sheet * SHEET_SPAN + cell, and a cell number stays below 2^34 (see cellAt). */
const SHEET_SPAN = 2 ** 34;
const ROLES: readonly (FixedRole | undefined)[] = [undefined, 'header', 'total', 'field'];

/**
 * Which cells show each shared string. A workbook can hold a million strings and several million
 * cells that point at them, so everything is kept in typed arrays indexed by the string's
 * position in the table.
 */
export class StringUses {
  private counts = new Uint32Array(256);
  private roles = new Uint8Array(256);
  private places = new Float64Array(256 * PLACES);

  /**
   * `limit` is the most strings the table can hold. A cell that points past it is ignored, so
   * that a damaged index cannot make the arrays grow without bound.
   */
  constructor(private readonly limit: number) {}

  /** Records that a cell (see cellAt) of the sheet at position `sheet` shows string `index`. */
  add(index: number, sheet: number, cell: number, role: FixedRole | undefined): void {
    if (index >= this.limit) return;
    if (index >= this.counts.length) this.grow(index + 1);
    const count = this.counts[index]++;
    const place = sheet * SHEET_SPAN + cell;
    const first = index * PLACES;
    if (role !== undefined && this.roles[index] === 0) {
      // The cell that keeps the string from being changed goes first: it is the one a reader must find.
      this.roles[index] = ROLES.indexOf(role);
      this.places.copyWithin(first + 1, first, first + PLACES - 1);
      this.places[first] = place;
    } else if (count < PLACES) {
      this.places[first + count] = place;
    }
  }

  /** How many cells show the string. */
  count(index: number): number {
    return index < this.counts.length ? this.counts[index] : 0;
  }

  /** Set when one of those cells is fixed, which fixes the string for every cell that shows it. */
  role(index: number): FixedRole | undefined {
    return index < this.roles.length ? ROLES[this.roles[index]] : undefined;
  }

  /**
   * The cells remembered for the string, named like "Summary!B7": all of them when no more than
   * three show it. A fixed cell among them comes first.
   */
  cells(index: number, sheetNames: readonly string[]): string[] {
    const first = index * PLACES;
    const remembered = this.places.subarray(first, first + Math.min(this.count(index), PLACES));
    return Array.from(
      remembered,
      (place) => `${sheetNames[Math.floor(place / SHEET_SPAN)]}!${cellName(place % SHEET_SPAN)}`,
    );
  }

  private grow(needed: number): void {
    const size = Math.min(Math.max(needed, this.counts.length * 2), this.limit);
    const counts = new Uint32Array(size);
    counts.set(this.counts);
    this.counts = counts;
    const roles = new Uint8Array(size);
    roles.set(this.roles);
    this.roles = roles;
    const places = new Float64Array(size * PLACES);
    places.set(this.places);
    this.places = places;
  }
}
