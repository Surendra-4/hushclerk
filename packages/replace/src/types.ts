/** Public types of the batch find-and-replace engine. */

export interface Rule {
  /** Text to find. A rule with an empty `find` is ignored. */
  find: string;
  replace: string;
  /** False: "acme" also finds "ACME". */
  matchCase: boolean;
  /** Only match when not touching a letter, digit or underscore. */
  wholeWord: boolean;
  /** Treat `find` as a JavaScript regular expression and expand $1, $&, $<name> and $$ in `replace`. */
  regex: boolean;
}

export interface EngineOptions {
  /** When a rule is not case-sensitive and a match is written in ALL CAPS, write its replacement in caps too. */
  keepAllCaps: boolean;
  /**
   * Let a typed space, straight quote or hyphen also find its typographic variants (non-breaking
   * space, curly quotes, non-breaking hyphen, en dash), which look the same on the page. A typed
   * space then also finds a line break inside a paragraph, and replacing the match removes it.
   */
  looseTypography: boolean;
  /** Footnotes, endnotes, comments and speaker notes. */
  notesAndComments: boolean;
  /** Title, author, company and other document properties, including data bound to cover-page fields. */
  documentProperties: boolean;
  /** Addresses of external hyperlinks. The visible link text is always covered. */
  linkTargets: boolean;
}

export type OfficeKind = 'word' | 'powerpoint' | 'excel';

export type LocationKind =
  | 'body'
  | 'header'
  | 'footer'
  | 'footnote'
  | 'endnote'
  | 'comment'
  | 'text-box'
  | 'slide'
  | 'notes'
  | 'layout'
  | 'master'
  | 'cell'
  | 'sheet-header'
  | 'chart'
  | 'diagram'
  | 'property'
  | 'link';

export interface MatchLocation {
  kind: LocationKind;
  /** Short label a person can act on: "Header", "Slide 3", "Summary!B7". */
  label: string;
}

export interface Match {
  /** Stable for the same file, rules and options, so a preview's selection can be replayed when applying. */
  id: number;
  /** Index into the rules array. */
  rule: number;
  /** Zip entry the match lives in. */
  part: string;
  where: MatchLocation;
  /** Surrounding text, up to about 60 characters on each side. */
  before: string;
  found: string;
  after: string;
  /** Exactly what will be written, after case adaptation and group expansion. */
  replacement: string;
  /**
   * The match runs across differently formatted pieces. As in Word, the replacement takes the
   * formatting of the first character it replaces.
   */
  mixedFormatting: boolean;
  /** Visible places this one stored text appears. Above 1 only for a spreadsheet string shared by several cells. */
  occurrences: number;
}

export type IssueCode =
  | 'not-office-file'
  | 'legacy-format'
  | 'password-protected'
  | 'damaged'
  | 'part-unreadable'
  | 'signed'
  | 'left-unchanged'
  | 'too-many-matches';

export interface FileIssue {
  code: IssueCode;
  severity: 'error' | 'warning' | 'info';
  /** One plain sentence a non-technical reader can act on. */
  message: string;
  part?: string;
}

export interface FileReport {
  /** Null when the file is not a Word, PowerPoint or Excel document this engine can process. */
  kind: OfficeKind | null;
  matches: Match[];
  issues: FileIssue[];
}

export interface ApplyResult extends FileReport {
  /** The rewritten document; null when nothing was changed. */
  output: Blob | null;
  /** Matches written, counting each match once regardless of `occurrences`. */
  applied: number;
}
