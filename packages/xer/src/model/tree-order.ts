/**
 * Lists the items of a forest depth first, so that each comes after its parent and before its
 * parent's next sibling; siblings keep the order they have in `items`. `visit` is called for each
 * item with the parent it was placed under.
 *
 * An item whose parent is not among the items is a root. So is one item of each loop of parents,
 * so that nothing is lost to a file that contradicts itself.
 */
export function orderTree<T>(
  items: readonly T[],
  uidOf: (item: T) => number,
  parentUidOf: (item: T) => number | null,
  visit: (item: T, parent: T | null) => void,
): T[] {
  const byUid = new Map<number, T>();
  for (const item of items) byUid.set(uidOf(item), item);

  const children = new Map<T, T[]>();
  const roots: T[] = [];
  for (const item of items) {
    const parentUid = parentUidOf(item);
    const parent = parentUid === null ? undefined : byUid.get(parentUid);
    if (parent === undefined || parent === item) {
      roots.push(item);
      continue;
    }
    const siblings = children.get(parent);
    if (siblings === undefined) children.set(parent, [item]);
    else siblings.push(item);
  }

  const ordered: T[] = [];
  const placed = new Set<T>();
  const place = (root: T): void => {
    // Not recursive: a tree in a file can be deeper than the call stack is safe for.
    const pending: { item: T; parent: T | null }[] = [{ item: root, parent: null }];
    for (let entry = pending.pop(); entry !== undefined; entry = pending.pop()) {
      const { item, parent } = entry;
      if (placed.has(item)) continue;
      placed.add(item);
      visit(item, parent);
      ordered.push(item);
      const below = children.get(item);
      if (below !== undefined) {
        for (let i = below.length - 1; i >= 0; i--) pending.push({ item: below[i], parent: item });
      }
    }
  };
  for (const root of roots) place(root);
  for (const item of items) place(item);
  return ordered;
}
