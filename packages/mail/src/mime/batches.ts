/**
 * Maps `items` in order with at most `width` calls in flight. A list of a hundred thousand rows
 * must not start a hundred thousand file reads at once.
 */
export async function mapInBatches<T, R>(
  items: ArrayLike<T>,
  width: number,
  map: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  const results: R[] = [];
  for (let start = 0; start < items.length; start += width) {
    const batch: Promise<R>[] = [];
    for (let index = start; index < Math.min(start + width, items.length); index++) {
      batch.push(map(items[index], index));
    }
    results.push(...(await Promise.all(batch)));
  }
  return results;
}
