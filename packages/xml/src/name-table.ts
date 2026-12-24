/**
 * A document with more distinct element names than this is using names as data. Past the limit
 * names are no longer shared, so a hostile document cannot grow the table without bound.
 */
const MAX_NAMES = 4096;

/**
 * At most half the slots are taken, so a lookup normally ends within a few steps. Names crafted
 * to share one hash would make it walk all of them; past this many steps a name is left unshared.
 */
const MAX_PROBES = 32;

/**
 * The distinct element names of one document. Office XML repeats a few hundred names millions of
 * times, so the scanner hands out one shared string per name instead of slicing one per tag.
 */
export class NameTable {
  /** Qualified names by id. */
  readonly names: string[] = [];
  /** The prefix of each name; '' when it has none. */
  readonly prefixes: string[] = [];
  /** Each name without its prefix. */
  readonly locals: string[] = [];
  private hashes = new Int32Array(32);
  /** Open-addressed index into `names`: id + 1, or 0 for a free slot. Kept at most half full. */
  private slots = new Int32Array(64);

  /**
   * Id of the name at src[start, end), adding it when it is new. -1 when the name is not shared,
   * because the table is full or its place in it is too crowded. `hash` is any 32-bit hash of
   * those characters, the same for every call.
   */
  intern(src: string, start: number, end: number, hash: number): number {
    const names = this.names;
    const hashes = this.hashes;
    const slots = this.slots;
    const mask = slots.length - 1;
    const length = end - start;
    let slot = hash & mask;
    let probes = 0;
    for (let id = slots[slot] - 1; id >= 0; id = slots[slot] - 1) {
      if (hashes[id] === hash) {
        const name = names[id];
        if (name.length === length && sameAt(src, start, name)) return id;
      }
      if (++probes === MAX_PROBES) return -1;
      slot = (slot + 1) & mask;
    }
    if (names.length === MAX_NAMES) return -1;

    const id = names.length;
    const name = src.slice(start, end);
    const colon = prefixEnd(name);
    names.push(name);
    this.prefixes.push(name.slice(0, colon));
    this.locals.push(colon === 0 ? name : name.slice(colon + 1));
    hashes[id] = hash;
    slots[slot] = id + 1;
    if (names.length === hashes.length) this.grow();
    return id;
  }

  private grow(): void {
    const hashes = new Int32Array(this.hashes.length * 2);
    hashes.set(this.hashes);
    const slots = new Int32Array(this.slots.length * 2);
    const mask = slots.length - 1;
    for (let id = 0; id < this.names.length; id++) {
      let slot = hashes[id] & mask;
      while (slots[slot] !== 0) slot = (slot + 1) & mask;
      slots[slot] = id + 1;
    }
    this.hashes = hashes;
    this.slots = slots;
  }
}

/**
 * Length of the prefix of a qualified name: the offset of its first colon, or 0 when it has no
 * prefix. A name that starts with a colon has none either; the colon is part of its local name.
 */
export function prefixEnd(name: string): number {
  const colon = name.indexOf(':');
  return colon < 0 ? 0 : colon;
}

function sameAt(src: string, start: number, name: string): boolean {
  for (let k = 0; k < name.length; k++) {
    if (src.charCodeAt(start + k) !== name.charCodeAt(k)) return false;
  }
  return true;
}
