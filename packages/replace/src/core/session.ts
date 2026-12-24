import { escapeText } from '@odt/xml';
import type { EngineOptions, FileIssue, Match, MatchLocation } from '../types';
import type { PartSession, ScopeBuilder, ScopeOptions, TextSlot } from './contract';
import { applyEdits, type SourceEdit } from './edits';
import { MOST_MATCHES, leftUnchanged as leftUnchangedIssue } from './issues';
import { BOUNDARY, findMatches, type CompiledRules, type TextMatch } from './matcher';

/** Characters of context a reported match carries on each side. */
const CONTEXT = 60;

/** A slot's text within a scope. */
interface TextPiece {
  /** Offset of its first character in the scope's text. */
  at: number;
  length: number;
  slot: TextSlot;
}

/** An element that stands for one character of a scope's text, or for none. */
interface CharPiece {
  at: number;
  length: number;
  slot: null;
  /** Source range of the whole element. */
  start: number;
  end: number;
}

type Piece = TextPiece | CharPiece;

interface Hit {
  match: TextMatch;
  /** False for a match that would change nothing, or has no slot to be written into: it is neither reported nor applied. */
  usable: boolean;
  /** The match takes characters from slots that are not known to look the same. */
  mixed: boolean;
  applied: boolean;
}

/** A closed scope in which some rule matched. */
interface Scope {
  where: MatchLocation;
  occurrences: number;
  text: string;
  pieces: Piece[];
  /** Every match in the text, so that scopes with equal text have equal lists. */
  hits: Hit[];
  /** The scope this one copies. Its hits are then not reported; each is applied when the same hit there is. */
  follows: Scope | null;
}

/** The scopes of one group that hold the same text, in the order they were closed. */
interface Echoed {
  scopes: Scope[];
  /** How many of them an echo has taken; the next echo gets the first that is free. */
  taken: number;
}

/** What one branch of an alternate contributed: every scope's text, and the scope itself where a rule matched. */
interface BranchScope {
  text: string;
  scope: Scope | null;
}

interface Alternates {
  preferred: BranchScope[];
  fallback: BranchScope[] | null;
}

/** A removal of [from, to) from a slot's text, with `insert` written in its place. */
interface Cut {
  from: number;
  to: number;
  insert: string;
}

interface FileState {
  rules: CompiledRules;
  options: EngineOptions;
  included: (id: number) => boolean;
  nextId: number;
  /** Matches found so far in the file, counted as scopes close. */
  found: number;
  /** Scopes that later ones may echo, by group name and then by text. */
  groups: Map<string, Map<string, Echoed>>;
}

/** Thrown by a scope's close() when the file has more matches than MOST_MATCHES. */
export class TooManyMatches extends Error {}

/** What a part's session produced. */
export interface PartResult {
  /** The reported matches, in id order. */
  matches: Match[];
  issues: FileIssue[];
  /** How many of `matches` were written. */
  applied: number;
  /** The part's source with the included matches written; the input string itself when nothing was. */
  src: string;
}

/** A part's session, with the step that ends it. */
interface OpenPart extends PartSession {
  /**
   * Numbers the part's matches and writes the included ones. Call it once the walker has
   * returned; a part whose walker threw is simply never finished, and then counts for nothing.
   */
  finish(): PartResult;
}

/** The matching state of one file: match ids and echo groups run across its parts. */
export interface FileSession {
  /** Starts the session of one part. Open and finish the parts one after another, in plan order. */
  open(part: string, src: string): OpenPart;
}

/**
 * Starts matching a file. `included` says whether the match with a given id is to be written:
 * always false to scan, true for everything outside an excluded set to apply.
 */
export function createFileSession(
  rules: CompiledRules,
  options: EngineOptions,
  included: (id: number) => boolean,
): FileSession {
  const file: FileState = { rules, options, included, nextId: 0, found: 0, groups: new Map() };
  return { open: (part, src) => new Session(file, part, src) };
}

class Session implements OpenPart {
  readonly options: EngineOptions;
  /** Scopes with hits, in the order they were closed. */
  private readonly scopes: Scope[] = [];
  private readonly alternates: Alternates[] = [];
  private readonly issues: FileIssue[] = [];

  constructor(
    private readonly file: FileState,
    readonly part: string,
    readonly src: string,
  ) {
    this.options = file.options;
  }

  scope(where: MatchLocation, options: ScopeOptions = {}): ScopeBuilder {
    return new Builder((text, pieces) => this.closeScope(where, options, text, pieces));
  }

  beginAlternates(): void {
    this.alternates.push({ preferred: [], fallback: null });
  }

  fallbackBranch(): void {
    this.innermost().fallback = [];
  }

  endAlternates(): void {
    const { preferred, fallback } = this.innermost();
    this.alternates.pop();
    const mirrored =
      fallback !== null &&
      fallback.length === preferred.length &&
      fallback.every((entry, index) => entry.text === preferred[index].text);
    if (fallback !== null && mirrored) {
      // Older readers show the fallback in place of the preferred branch, so it follows that branch
      // even where the walker also called it an echo of something else.
      fallback.forEach(({ scope }, index) => {
        if (scope !== null) scope.follows = preferred[index].scope;
      });
    }
    // To an enclosing alternate, a fallback that mirrors its preferred branch is not content of its own.
    const outer = this.branch();
    if (outer === undefined) return;
    for (const entry of preferred) outer.push(entry);
    if (fallback !== null && !mirrored) for (const entry of fallback) outer.push(entry);
  }

  leftUnchanged(where: MatchLocation, text: string, reason: string): void {
    const change = findMatches(this.file.rules, text).find(
      (match) => text.slice(match.start, match.end) !== match.replacement,
    );
    if (change === undefined) return;
    const found = text.slice(change.start, change.end);
    this.issues.push(leftUnchangedIssue(this.part, where.label, found, reason));
  }

  finish(): PartResult {
    const { file } = this;
    const matches: Match[] = [];
    const changed: Scope[] = [];
    let applied = 0;
    for (const scope of this.scopes) {
      const leader = scope.follows;
      let changes = false;
      for (let index = 0; index < scope.hits.length; index++) {
        const hit = scope.hits[index];
        if (!hit.usable) continue;
        if (leader !== null) {
          hit.applied = leader.hits[index].applied;
        } else {
          const id = file.nextId++;
          matches.push(report(this.part, scope, hit, id));
          hit.applied = file.included(id);
          if (hit.applied) applied += 1;
        }
        changes ||= hit.applied;
      }
      if (changes) changed.push(scope);
    }
    try {
      const src = changed.length === 0 ? this.src : this.rewrite(changed);
      return { matches, issues: this.issues, applied, src };
    } catch (error) {
      // The part stays as it was, so the scopes that echo it from later parts must stay too.
      for (const scope of this.scopes) for (const hit of scope.hits) hit.applied = false;
      throw error;
    } finally {
      // Later parts may still echo these scopes, but only their text and decisions.
      for (const scope of this.scopes) scope.pieces = [];
    }
  }

  private closeScope(where: MatchLocation, options: ScopeOptions, text: string, pieces: Piece[]): void {
    const found = findMatches(this.file.rules, text);
    this.file.found += found.length;
    if (this.file.found > MOST_MATCHES) throw new TooManyMatches();
    let scope: Scope | null = null;
    if (found.length > 0) {
      scope = {
        where: { kind: where.kind, label: where.label },
        occurrences: options.occurrences ?? 1,
        text,
        pieces,
        hits: weigh(text, pieces, found),
        follows: options.echoes === undefined ? null : this.partner(options.echoes, text),
      };
      const held = withhold(scope, options);
      if (held !== undefined) {
        const kept = text.slice(held.match.start, held.match.end);
        this.issues.push(leftUnchangedIssue(this.part, scope.where.label, kept, held.reason));
      }
      if (options.group !== undefined) this.enrol(options.group, scope);
      this.scopes.push(scope);
    }
    this.branch()?.push({ text, scope });
  }

  /** The scope of `group` that an echo holding `text` copies. */
  private partner(group: string, text: string): Scope | null {
    const echoed = this.file.groups.get(group)?.get(text);
    if (echoed === undefined) return null;
    // Equal texts cannot be told apart, so echoes pair off with them in order. An echo too many
    // shares the first, which is right when one text is cached in several places.
    if (echoed.taken === echoed.scopes.length) return echoed.scopes[0];
    return echoed.scopes[echoed.taken++];
  }

  private enrol(group: string, scope: Scope): void {
    let byText = this.file.groups.get(group);
    if (byText === undefined) {
      byText = new Map();
      this.file.groups.set(group, byText);
    }
    const echoed = byText.get(scope.text);
    if (echoed === undefined) byText.set(scope.text, { scopes: [scope], taken: 0 });
    else echoed.scopes.push(scope);
  }

  private innermost(): Alternates {
    const alternates = this.alternates.at(-1);
    if (alternates === undefined) throw new Error('No alternates are open.');
    return alternates;
  }

  /** Where a scope closed now is counted: the current branch of the innermost alternate. */
  private branch(): BranchScope[] | undefined {
    const alternates = this.alternates.at(-1);
    return alternates && (alternates.fallback ?? alternates.preferred);
  }

  private rewrite(scopes: readonly Scope[]): string {
    const edits: SourceEdit[] = [];
    const spaced = new Set<number>();
    for (const scope of scopes) {
      for (const [piece, cuts] of cutsOf(scope, edits)) {
        const { slot } = piece;
        let text = '';
        let kept = 0;
        for (const cut of cuts) {
          text += slot.text.slice(kept, cut.from) + cut.insert;
          kept = cut.to;
        }
        text += slot.text.slice(kept);
        edits.push({ start: slot.start, end: slot.end, text: (slot.encode ?? escapeText)(text) });
        // Without xml:space="preserve" a reader drops the white space at either end of the text.
        const tag = slot.spaceTag;
        if (tag !== undefined && /^[ \t\r\n]|[ \t\r\n]$/.test(text) && !spaced.has(tag.start)) {
          spaced.add(tag.start);
          const attribute = spaceAttribute(this.src, tag);
          if (attribute !== null) edits.push(attribute);
        }
      }
    }
    return applyEdits(this.src, edits);
  }
}

class Builder implements ScopeBuilder {
  private readonly chunks: string[] = [];
  private readonly pieces: Piece[] = [];
  private length = 0;
  private closed = false;

  constructor(private readonly hand: (text: string, pieces: Piece[]) => void) {}

  text(slot: TextSlot): void {
    this.add(slot.text, { at: this.length, length: slot.text.length, slot });
  }

  char(start: number, end: number, char: string): void {
    this.add(char, { at: this.length, length: char.length, slot: null, start, end });
  }

  boundary(): void {
    this.add(BOUNDARY);
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.hand(this.chunks.join(''), this.pieces);
  }

  private add(text: string, piece?: Piece): void {
    if (this.closed) throw new Error('The scope is already closed.');
    if (piece !== undefined) this.pieces.push(piece);
    this.chunks.push(text);
    this.length += text.length;
  }
}

/** Index of the first piece, from `from` on, that has a character past `offset`. */
function seek(pieces: readonly Piece[], from: number, offset: number): number {
  let index = from;
  while (index < pieces.length && pieces[index].at + pieces[index].length <= offset) index += 1;
  return index;
}

function weigh(text: string, pieces: readonly Piece[], found: readonly TextMatch[]): Hit[] {
  let first = 0;
  return found.map((match) => {
    first = seek(pieces, first, match.start);
    let slots = 0;
    const formats = new Set<string | undefined>();
    for (let index = first; index < pieces.length && pieces[index].at < match.end; index++) {
      const { slot, length } = pieces[index];
      if (slot === null || length === 0) continue;
      slots += 1;
      formats.add(slot.format);
    }
    const changes = text.slice(match.start, match.end) !== match.replacement;
    // Several slots look the same only when each says how it looks and all say the same.
    const mixed = slots > 1 && (formats.size > 1 || formats.has(undefined));
    return { match, usable: changes && slots > 0, mixed, applied: false };
  });
}

/**
 * Takes out of play the hits that may not be written: all of them in a fixed scope, and under a
 * limit those that would take the text past it. Returns the first of them with the reason, for
 * the issue that reports it.
 *
 * The limit is applied as if every match before that makes the text longer were written and none
 * that makes it shorter, so the text stays within it whichever of the offered matches are kept.
 */
function withhold(scope: Scope, options: ScopeOptions): { match: TextMatch; reason: string } | undefined {
  const { fixed, limit } = options;
  const reason = fixed ?? limit?.reason;
  if (reason === undefined) return undefined;
  const measure = limit?.measure ?? ((text: string): number => text.length);
  let room = limit === undefined ? 0 : limit.length - measure(scope.text);
  let first: TextMatch | undefined;
  for (const hit of scope.hits) {
    if (!hit.usable) continue;
    const { match } = hit;
    const growth = measure(match.replacement) - measure(scope.text.slice(match.start, match.end));
    if (fixed === undefined && growth <= Math.max(room, 0)) {
      room -= Math.max(growth, 0);
    } else {
      hit.usable = false;
      first ??= match;
    }
  }
  return first === undefined ? undefined : { match: first, reason };
}

/**
 * Works out what the scope's applied hits take from each slot, and adds the removal of the
 * elements they cover to `edits`. A replacement goes where its match's first slot character was.
 */
function cutsOf(scope: Scope, edits: SourceEdit[]): Map<TextPiece, Cut[]> {
  const { pieces } = scope;
  const cuts = new Map<TextPiece, Cut[]>();
  let first = 0;
  for (const hit of scope.hits) {
    if (!hit.applied) continue;
    const { start, end } = hit.match;
    let insert = hit.match.replacement;
    first = seek(pieces, first, start);
    // Past `first`, every piece that begins before the match ends lies inside it, including the
    // ones of no width: those at either edge are not reached.
    for (let index = first; index < pieces.length && pieces[index].at < end; index++) {
      const piece = pieces[index];
      if (piece.slot === null) {
        edits.push({ start: piece.start, end: piece.end, text: '' });
      } else if (piece.length > 0) {
        const cut = { from: Math.max(start - piece.at, 0), to: Math.min(end - piece.at, piece.length), insert };
        const earlier = cuts.get(piece);
        if (earlier === undefined) cuts.set(piece, [cut]);
        else earlier.push(cut);
        insert = '';
      }
    }
  }
  return cuts;
}

/** The edit that adds xml:space="preserve" to a start tag, or null when the tag already says how to treat space. */
function spaceAttribute(src: string, tag: { start: number; end: number }): SourceEdit | null {
  const markup = src.slice(tag.start, tag.end);
  if (/\sxml:space\s*=/.test(markup)) return null;
  const name = /^<[^\s/>]+/.exec(markup);
  if (name === null) throw new Error(`There is no start tag at offset ${tag.start}.`);
  const at = tag.start + name[0].length;
  return { start: at, end: at, text: ' xml:space="preserve"' };
}

function report(part: string, scope: Scope, hit: Hit, id: number): Match {
  const { text } = scope;
  const { start, end, rule, replacement } = hit.match;
  // Context stops at a boundary, and never opens or closes on half of a surrogate pair.
  let from = Math.max(start - CONTEXT, text.lastIndexOf(BOUNDARY, start) + 1);
  if (isLowSurrogate(text.charCodeAt(from))) from += 1;
  const wall = text.indexOf(BOUNDARY, end);
  let to = Math.min(end + CONTEXT, wall < 0 ? text.length : wall);
  if (to > end && isHighSurrogate(text.charCodeAt(to - 1))) to -= 1;
  return {
    id,
    rule,
    part,
    where: scope.where,
    before: flatten(text.slice(from, start)),
    found: text.slice(start, end),
    after: flatten(text.slice(end, to)),
    replacement,
    mixedFormatting: hit.mixed,
    occurrences: scope.occurrences,
  };
}

function isHighSurrogate(code: number): boolean {
  return code >= 0xd800 && code <= 0xdbff;
}

function isLowSurrogate(code: number): boolean {
  return code >= 0xdc00 && code <= 0xdfff;
}

/** Shows tabs and line breaks as single spaces. */
function flatten(text: string): string {
  return text.replace(/\r\n?|[\t\n\v\f\u2028\u2029]/g, ' ');
}
