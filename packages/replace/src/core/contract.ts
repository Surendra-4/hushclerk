/**
 * Contract between the format walkers (Word, PowerPoint, Excel) and the matching core.
 *
 * A walker reads one XML part and describes its text to a PartSession as scopes: stretches of text
 * that a match may not leave (a paragraph, a spreadsheet string, a property value). The core finds
 * the matches in each scope and turns the accepted ones into edits of the part's source. A walker
 * never edits the source itself, and the core never needs to know the format.
 */
import type { ZipArchive } from '@odt/zip';
import type { EngineOptions, FileIssue, MatchLocation } from '../types';

/** A range of the part's source that holds text and can be overwritten. */
export interface TextSlot {
  /** Half-open source range of the text: an element's character data, or an attribute value without its quotes. */
  start: number;
  end: number;
  /** The decoded text currently stored in that range. */
  text: string;
  /** Turns new text back into source. Default: XML character-data escaping. */
  encode?: (text: string) => string;
  /**
   * Source range of the owning element's start tag, given when the format needs
   * xml:space="preserve" for text with leading or trailing whitespace (w:t, spreadsheet t).
   * The core adds the attribute when an edit makes it necessary.
   */
  spaceTag?: { start: number; end: number };
  /**
   * Names the formatting this text is shown in: slots with equal keys look the same. With it the
   * core can tell a match that runs across differently formatted pieces from one whose pieces are
   * only stored apart, as when a spelling mark or a revision id splits a run. A slot without a
   * key is taken to differ from every other slot.
   */
  format?: string;
}

export interface ScopeBuilder {
  /** Append a piece of text. Pieces from different runs are separate slots, in reading order. */
  text(slot: TextSlot): void;
  /**
   * Append an element that stands for a single character (tab, line break, no-break hyphen).
   * [start, end) covers the whole element; it is deleted when a match covers its character.
   * `char` may be '' for an element that shows nothing (a soft hyphen): it never takes part in
   * matching and is deleted when a match extends across its position.
   */
  char(start: number, end: number, char: string): void;
  /** Append something no match may cross: an inline picture, a footnote mark, an equation. */
  boundary(): void;
  /** Finish the scope and hand it to the core. */
  close(): void;
}

/** A limit a format puts on the length of a text. */
export interface TextLimit {
  /** The most the scope's text may measure. In that text a boundary counts as one character. */
  length: number;
  /** Why a longer text cannot be written, worded to complete "… was left unchanged:". */
  reason: string;
  /**
   * What a stretch of text measures, where that is not its number of characters: an Excel page
   * header writes "&" as "&&". It has to add up: a text measures the sum of its parts.
   */
  measure?(text: string): number;
}

export interface ScopeOptions {
  /** Visible places that show this text. Default 1. */
  occurrences?: number;
  /** Names a group of scopes that cached copies elsewhere in the file may echo. */
  group?: string;
  /**
   * This scope is a cached copy of text in the named group (a chart's cached labels, a diagram's
   * pre-rendered drawing). It is paired with a scope of that group that was closed earlier and holds
   * the same text, preferring one no other echo has taken. Paired, it is replaced in step with that
   * scope and not reported. With no such scope it is an ordinary scope.
   */
  echoes?: string;
  /**
   * A limit on this text (a spreadsheet cell holds 32,767 characters). A match that would take
   * the text past it is neither offered nor written, and is reported as a 'left-unchanged' issue
   * with the limit's reason. The text stays within the limit whichever of the offered matches are
   * written.
   */
  limit?: TextLimit;
  /**
   * This text must stay as it is; the value says why, worded to complete "… was left unchanged:".
   * What a rule matches in it is neither offered nor written, and is reported as a
   * 'left-unchanged' issue. Unlike leftUnchanged(), the scope takes its place in its group, so
   * that a cached copy that echoes it stays unchanged with it.
   */
  fixed?: string;
}

export interface PartSession {
  /** Zip entry name of the part. */
  readonly part: string;
  /** The part's XML source. */
  readonly src: string;
  readonly options: EngineOptions;
  /** Start a scope. Scopes may nest (a text box inside a paragraph); each is matched on its own. */
  scope(where: MatchLocation, options?: ScopeOptions): ScopeBuilder;
  /**
   * Markup-compatibility alternates (mc:AlternateContent) store the same content twice, once for
   * newer and once for older readers. Bracket them so that a fallback whose text equals the
   * preferred branch is replaced in step with it and reported once: beginAlternates() at
   * mc:AlternateContent, fallbackBranch() at mc:Fallback, endAlternates() at the end tag.
   * Calls nest.
   */
  beginAlternates(): void;
  fallbackBranch(): void;
  endAlternates(): void;
  /**
   * Report text the tool deliberately does not change (an Excel table header, say, whose name is
   * referenced elsewhere). It surfaces as a 'left-unchanged' issue only when a rule matches it.
   */
  leftUnchanged(where: MatchLocation, text: string, reason: string): void;
}

/** One part to process. Jobs run in plan order, and match ids follow that order. */
export interface PartJob {
  part: string;
  run(session: PartSession): void;
}

export interface Relationship {
  id: string;
  /** Relationship type URI. */
  type: string;
  /** Internal targets: the resolved part name, no leading slash. External targets: as written. */
  target: string;
  external: boolean;
}

/** Read access to an OPC package: the zip behind a .docx, .pptx or .xlsx. */
export interface PackageReader {
  readonly archive: ZipArchive;
  /** Names of all parts, without leading slashes. */
  readonly parts: readonly string[];
  /** Content type from [Content_Types].xml: the part's Override, else the Default for its extension. */
  contentType(part: string): string | undefined;
  /** Decoded XML source of a part; undefined when it does not exist. */
  xml(part: string): Promise<string | undefined>;
  /** Relationships declared for a part ('' for the package itself). Empty when it has none. */
  relationships(part: string): Promise<Relationship[]>;
}

/** A change to a whole part that does not come from a match. */
export interface PartRewrite {
  part: string;
  /** The part's new source, given its source as the jobs left it. Returning that source changes nothing. */
  rewrite(src: string): string;
}

export interface FormatPlan {
  jobs: PartJob[];
  issues: FileIssue[];
  /**
   * What the format has to adjust because the file was changed: a workbook, say, must ask to be
   * recalculated when it is opened. Called once, after the jobs, and only when at least one match
   * was written. The parts it rewrites count as changed.
   */
  finish?(): PartRewrite[];
}

/** Decides which parts of a package to process, and how. */
export type FormatPlanner = (pkg: PackageReader, options: EngineOptions) => Promise<FormatPlan>;

/** The planners the engine runs: one per office format, plus the parts every format shares. */
export interface EnginePlanners {
  word: FormatPlanner;
  powerpoint: FormatPlanner;
  excel: FormatPlanner;
  /** Document properties, bound custom XML and hyperlink targets; its jobs run after the format's own. */
  common: FormatPlanner;
}
