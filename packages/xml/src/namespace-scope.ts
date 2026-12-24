/**
 * The namespace bindings in scope. An element adds its declarations and its end takes them away
 * again, so they are kept as a stack; a map from each prefix to its innermost binding makes a
 * lookup cost the same however many prefixes a document declares.
 */
export class NamespaceScope {
  /** Declared prefixes, innermost last. '' stands for the default namespace. */
  private readonly prefixes: string[] = [];
  private readonly uris: string[] = [];
  /** For each binding, the index of the outer binding of the same prefix that it hides, or -1. */
  private readonly hidden: number[] = [];
  private readonly innermost = new Map<string, number>();

  /** Changes whenever the bindings do, so that callers can tell a cached lookup is stale. */
  version = 0;

  constructor() {
    // These two are bound by definition and never declared (Namespaces in XML §3).
    this.declare('xml', 'http://www.w3.org/XML/1998/namespace');
    this.declare('xmlns', 'http://www.w3.org/2000/xmlns/');
  }

  /** How many bindings are in scope. Hand it to `restore` later to drop the ones added since. */
  get size(): number {
    return this.prefixes.length;
  }

  declare(prefix: string, uri: string): void {
    this.hidden.push(this.innermost.get(prefix) ?? -1);
    this.innermost.set(prefix, this.prefixes.length);
    this.prefixes.push(prefix);
    this.uris.push(uri);
    this.version++;
  }

  restore(size: number): void {
    if (this.prefixes.length === size) return;
    for (let index = this.prefixes.length - 1; index >= size; index--) {
      const outer = this.hidden[index];
      if (outer < 0) this.innermost.delete(this.prefixes[index]);
      else this.innermost.set(this.prefixes[index], outer);
    }
    this.prefixes.length = size;
    this.uris.length = size;
    this.hidden.length = size;
    this.version++;
  }

  /** The namespace bound to `prefix`; '' when it is not bound. */
  resolve(prefix: string): string {
    const index = this.innermost.get(prefix);
    return index === undefined ? '' : this.uris[index];
  }
}
