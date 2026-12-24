/**
 * Which rows of a project's outline are on show: all of them, less what a collapsed WBS band
 * hides and what the filter leaves out. Kept free of the engine's model, so it works on any
 * outline of bands and activities.
 */

/** A row of an outline, as far as showing and hiding it is concerned. */
export type OutlineEntry =
  | {
      kind: 'wbs';
      /** Depth of the band: 0 for the outermost. */
      level: number;
      wbsIndex: number;
    }
  | {
      kind: 'activity';
      /** One more than the level of the band the activity is under. */
      level: number;
      activityIndex: number;
    };

export interface VisibleRows {
  /** Positions in the outline of the rows on show, top to bottom. */
  rows: Int32Array;
  /** Activities that pass the filter, whether or not a collapsed band hides them. */
  matchCount: number;
}

/**
 * The rows on show. An outline lists each band before everything under it, and everything under
 * it is at a deeper level, so a collapsed band hides the rows that follow it down to the next
 * row at its own level or above.
 *
 * With a filter, an activity shows only if it passes, and a band only if some activity under it
 * does, at any depth; a collapsed band still hides what is under it.
 *
 * @param collapsed the `wbsIndex` of every collapsed band
 * @param passes the filter, by `activityIndex`; null to show every activity
 */
export function visibleRows(
  outline: readonly OutlineEntry[],
  collapsed: ReadonlySet<number>,
  passes: ((activityIndex: number) => boolean) | null,
): VisibleRows {
  const shown = passes === null ? null : rowsThatPass(outline, passes);
  const rows = new Int32Array(shown === null ? outline.length : shown.count);
  let count = 0;
  // The level of the collapsed band whose rows are being passed over; none while it is infinite.
  let hiddenBelow = Number.POSITIVE_INFINITY;
  for (let i = 0; i < outline.length; i++) {
    const entry = outline[i];
    if (entry.level <= hiddenBelow) hiddenBelow = Number.POSITIVE_INFINITY;
    if (hiddenBelow !== Number.POSITIVE_INFINITY) continue;
    if (shown !== null && shown.flags[i] === 0) continue;
    rows[count++] = i;
    if (entry.kind === 'wbs' && collapsed.has(entry.wbsIndex)) hiddenBelow = entry.level;
  }
  return {
    rows: rows.subarray(0, count),
    matchCount: shown === null ? countActivities(outline) : shown.matchCount,
  };
}

function countActivities(outline: readonly OutlineEntry[]): number {
  let count = 0;
  for (const entry of outline) if (entry.kind === 'activity') count++;
  return count;
}

/**
 * Marks the activities that pass and the bands that have such an activity somewhere under them.
 *
 * Walking the outline backwards meets everything under a band before the band itself. `below[n]`
 * says whether a passing row at level n has been met since the last band above level n, so a
 * band at level n has something to show exactly when some deeper `below` is set.
 */
function rowsThatPass(
  outline: readonly OutlineEntry[],
  passes: (activityIndex: number) => boolean,
): { flags: Uint8Array; count: number; matchCount: number } {
  const flags = new Uint8Array(outline.length);
  const below: boolean[] = [];
  let count = 0;
  let matchCount = 0;
  for (let i = outline.length - 1; i >= 0; i--) {
    const entry = outline[i];
    if (entry.kind === 'activity') {
      if (!passes(entry.activityIndex)) continue;
      matchCount++;
      below[entry.level] = true;
    } else {
      let any = false;
      for (let level = entry.level + 1; level < below.length; level++) {
        any ||= below[level] === true;
        below[level] = false;
      }
      if (!any) continue;
      below[entry.level] = true;
    }
    flags[i] = 1;
    count++;
  }
  return { flags, count, matchCount };
}

/** The row at which outline position `outlineIndex` shows in `rows`, or -1 when it is hidden. */
export function rowOf(rows: Int32Array, outlineIndex: number): number {
  let low = 0;
  let high = rows.length - 1;
  while (low <= high) {
    const middle = (low + high) >>> 1;
    const value = rows[middle];
    if (value === outlineIndex) return middle;
    if (value < outlineIndex) low = middle + 1;
    else high = middle - 1;
  }
  return -1;
}

/** The `wbsIndex` of every band a row is under, innermost first. */
export function bandsAbove(outline: readonly OutlineEntry[], outlineIndex: number): number[] {
  const bands: number[] = [];
  let level = outline[outlineIndex].level - 1;
  for (let i = outlineIndex - 1; i >= 0 && level >= 0; i--) {
    const entry = outline[i];
    if (entry.kind === 'wbs' && entry.level === level) {
      bands.push(entry.wbsIndex);
      level--;
    }
  }
  return bands;
}
