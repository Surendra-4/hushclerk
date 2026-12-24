import type { CreateNsScanner, NsScanner } from './api';
import { decodeAttribute } from './entities';
import { XmlSyntaxError } from './error';
import { prefixEnd } from './name-table';
import { NamespaceScope } from './namespace-scope';
import { Scanner } from './scanner';

const COLON = 58;
const LOWER_X = 120;

class NamespaceScanner extends Scanner implements NsScanner {
  ns = '';
  local = '';
  depth = 0;

  /** Number of elements currently open. */
  private openCount = 0;
  /** Name of each open element, outermost first. */
  private readonly openNames: string[] = [];
  /** For each open element, the size of `scope` before its own declarations. */
  private readonly scopeSizes: number[] = [];
  private readonly scope = new NamespaceScope();
  /**
   * Namespace of each name in the name table, worked out when `scope` was at the version in
   * `resolvedAt`. Tags mostly repeat names under unchanged bindings, so this spares a lookup per tag.
   */
  private readonly resolved: string[] = [];
  private readonly resolvedAt: number[] = [];
  /**
   * Set after an empty tag that declared namespaces: the scope size to return to before the next
   * token. Until then the declarations stay in scope, for attrNs().
   */
  private pendingScopeSize = -1;

  override next(): boolean {
    if (this.pendingScopeSize >= 0) {
      this.scope.restore(this.pendingScopeSize);
      this.pendingScopeSize = -1;
    }
    if (!super.next()) {
      if (this.openCount > 0) {
        const name = this.openNames[this.openCount - 1];
        throw new XmlSyntaxError(`Unexpected end of input: <${name}> is not closed`, this.src.length);
      }
      return false;
    }

    const kind = this.kind;
    if (kind === 'open') {
      const level = this.openCount++;
      this.depth = level + 1;
      this.scopeSizes[level] = this.scope.size;
      if (this.attrFill > 0) this.declareNamespaces();
      this.resolveName();
      this.openNames[level] = this.name;
    } else if (kind === 'close') {
      const level = this.openCount - 1;
      if (level < 0) {
        throw new XmlSyntaxError(`Closing tag </${this.name}> has no opening tag`, this.start);
      }
      if (this.name !== this.openNames[level]) {
        throw new XmlSyntaxError(
          `Closing tag </${this.name}> does not match <${this.openNames[level]}>`,
          this.start,
        );
      }
      this.depth = level + 1;
      // The element's own declarations are still in scope, so its name resolves as it did when it opened.
      this.resolveName();
      this.openCount = level;
      this.scope.restore(this.scopeSizes[level]);
    } else if (kind === 'empty') {
      this.depth = this.openCount + 1;
      if (this.attrFill > 0) {
        const size = this.scope.size;
        this.declareNamespaces();
        if (this.scope.size > size) this.pendingScopeSize = size;
      }
      this.resolveName();
    } else {
      this.depth = this.openCount;
      this.ns = '';
      this.local = '';
    }
    return true;
  }

  attrNs(ns: string, local: string): string | undefined {
    const src = this.src;
    const offsets = this.attrOffsets;
    for (let a = 0; a < this.attrFill; a += 4) {
      const nameStart = offsets[a];
      const nameEnd = offsets[a + 1];
      // As in the name table, a colon in first position does not end a prefix.
      let colon = nameStart + 1;
      while (colon < nameEnd && src.charCodeAt(colon) !== COLON) colon++;
      const localStart = colon < nameEnd ? colon + 1 : nameStart;
      if (nameEnd - localStart !== local.length || !src.startsWith(local, localStart)) continue;
      // An attribute without a prefix is in no namespace, whatever the default namespace is.
      const attrNs = localStart === nameStart ? '' : this.scope.resolve(src.slice(nameStart, colon));
      if (attrNs === ns) return decodeAttribute(src, offsets[a + 2], offsets[a + 3]);
    }
    return undefined;
  }

  /** Puts the xmlns and xmlns:prefix attributes of the current tag in scope. */
  private declareNamespaces(): void {
    const src = this.src;
    const offsets = this.attrOffsets;
    for (let a = 0; a < this.attrFill; a += 4) {
      const nameStart = offsets[a];
      if (src.charCodeAt(nameStart) !== LOWER_X || !src.startsWith('xmlns', nameStart)) continue;
      const nameEnd = offsets[a + 1];
      let prefix = '';
      if (nameEnd > nameStart + 5) {
        if (src.charCodeAt(nameStart + 5) !== COLON || nameEnd === nameStart + 6) continue;
        prefix = src.slice(nameStart + 6, nameEnd);
      }
      this.scope.declare(prefix, decodeAttribute(src, offsets[a + 2], offsets[a + 3]));
    }
  }

  /** Sets `ns` and `local` for the element name the base scanner has just read. */
  private resolveName(): void {
    const id = this.nameId;
    if (id < 0) {
      const name = this.name;
      const colon = prefixEnd(name);
      this.local = colon === 0 ? name : name.slice(colon + 1);
      this.ns = this.scope.resolve(name.slice(0, colon));
      return;
    }
    const resolvedAt = this.resolvedAt;
    while (resolvedAt.length <= id) {
      resolvedAt.push(-1);
      this.resolved.push('');
    }
    const version = this.scope.version;
    if (resolvedAt[id] !== version) {
      this.resolved[id] = this.scope.resolve(this.names.prefixes[id]);
      resolvedAt[id] = version;
    }
    this.ns = this.resolved[id];
    this.local = this.names.locals[id];
  }
}

/**
 * Creates a scanner that resolves namespaces and tracks nesting. Besides what createScanner
 * checks, it throws when a closing tag does not match the element it closes and when the input
 * ends with elements still open.
 *
 * On tokens other than tags, `ns` and `local` are '' and `depth` is that of the enclosing element.
 * A prefix that is not bound gives the namespace ''.
 */
export const createNsScanner: CreateNsScanner = (src) => new NamespaceScanner(src);
