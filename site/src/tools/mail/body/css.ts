/**
 * The CSS of a message, cut down to what cannot load anything. A message's styles reach its frame
 * through the CSSOM, never as text in the page, so nothing here has to survive an HTML parser:
 * only a CSS one.
 *
 * What is kept is written out again in a form that leaves a browser no room to read it another
 * way: one line, no comments, no backslash escapes (which can spell "url(" without those
 * letters), every quote and bracket closed, and every url() rewritten in quotes around an address
 * that was looked up or checked. Anything that does not fit is dropped, never repaired.
 */
import { LINK_ADDRESS_ATTRIBUTE } from './attributes';
import type { ImageJudge } from './urls';

/** One declaration of a style attribute or of a rule. */
export interface Declaration {
  name: string;
  value: string;
  important: boolean;
}

export interface CleanDeclarations {
  declarations: Declaration[];
  /** How many references to something on the internet were left out. */
  remote: number;
}

export interface CleanStyleSheet {
  css: string;
  remote: number;
}

const PROPERTY_NAME = /^(?:--[\w-]+|-?[a-z_][\w-]*)$/i;
const IMPORTANT = /!\s*important\s*$/i;

/** A backslash, a brace, an angle bracket, a comment mark or a stray "!" has no place in a value that is kept. */
const UNSAFE_IN_VALUE = /[\\{}<>!]|\/\*|\*\//;

/** The same for a selector or the condition of an @media rule, where "url(" has no business either. */
const UNSAFE_IN_PRELUDE = /[\\<]|\/\*|\*\/|url\(/i;

/**
 * How a selector names links: ":link", ":any-link" and "[href", which would match nothing in the
 * frame, where links have no href. Quoted text comes first, so that what stands in it is passed over.
 */
const LINK_IN_SELECTOR = /"[^"]*"|'[^']*'|:(?:(?:-webkit-|-moz-)?any-)?link(?![\w-])|(\[\s*)href(?=\s*[\]~|^$*=])/gi;

/**
 * The functions a value may call besides url(): colours, arithmetic, gradients, transforms,
 * filters and shapes. None of them fetches anything. A value that calls any other function goes,
 * which takes image-set(), image(), cross-fade(), element(), paint() and Internet Explorer's
 * expression() with it, along with whatever CSS adds later.
 */
const SAFE_FUNCTIONS = new Set(
  (
    'rgb rgba hsl hsla hwb lab lch oklab oklch color color-mix light-dark calc min max clamp var env attr ' +
    'linear-gradient radial-gradient conic-gradient repeating-linear-gradient repeating-radial-gradient ' +
    'repeating-conic-gradient gradient translate translatex translatey translatez translate3d scale scalex scaley ' +
    'scalez scale3d rotate rotatex rotatey rotatez rotate3d skew skewx skewy matrix matrix3d perspective ' +
    'cubic-bezier steps counter counters minmax repeat fit-content blur brightness contrast drop-shadow grayscale ' +
    'hue-rotate invert opacity saturate sepia rect inset circle ellipse polygon'
  ).split(' '),
);

const QUOTED = /"[^"]*"|'[^']*'/g;
const FUNCTION_NAME = /([\w-]+)\(/g;
const VENDOR_PREFIX = /^-[a-z]+-/;

const URL_CALL = /(^|[^\w-])url\(\s*(?:"([^"]*)"|'([^']*)'|([^"'()\s]*))\s*\)/gi;
const URL_START = /(?:^|[^\w-])url\(/gi;

/** An address that can stand between the quotes of a url() as it is. */
const QUOTABLE = /^[^"\\()\s]+$/;

const LOOKS_REMOTE = /https?:|\/\//i;

/** The rules a message may group its own rules under. Fonts, imports, pages and animations are left out. */
const GROUP_RULE = /^@(?:media|supports)\b/i;

/** Rules nested deeper than any mail program writes are not followed. */
const MAX_NESTING = 4;

/**
 * `css` on one line and without its comments. What follows a comment that never ends is dropped,
 * as a browser drops it.
 */
function plain(css: string): string {
  const text = css.replace(/\0/g, '').replace(/[\t\n\f\r]+/g, ' ');
  const kept: string[] = [];
  let from = 0;
  for (let at = 0; at < text.length; at++) {
    const char = text[at];
    if (char === '"' || char === "'") {
      const close = text.indexOf(char, at + 1);
      if (close < 0) break;
      at = close;
    } else if (char === '/' && text[at + 1] === '*') {
      kept.push(text.slice(from, at), ' ');
      const close = text.indexOf('*/', at + 2);
      if (close < 0) return kept.join('');
      at = close + 1;
      from = close + 2;
    }
  }
  kept.push(text.slice(from));
  return kept.join('');
}

/**
 * Where the first of `stops` stands outside quotes and round or square brackets, from `from` on:
 * the length of the text when none does, -1 when a quote or a bracket does not pair up.
 */
function nextOutside(css: string, from: number, stops: string): number {
  let depth = 0;
  for (let at = from; at < css.length; at++) {
    const char = css[at];
    if (char === '"' || char === "'") {
      at = css.indexOf(char, at + 1);
      if (at < 0) return -1;
    } else if (depth === 0 && stops.includes(char)) {
      return at;
    } else if (char === '(' || char === '[') {
      depth++;
    } else if (char === ')' || char === ']') {
      if (depth === 0) return -1;
      depth--;
    }
  }
  return depth === 0 ? css.length : -1;
}

/** Where the block opened at `open` closes. A block still open at the end closes there, as it does for a browser. */
function blockEnd(css: string, open: number): number {
  let depth = 0;
  for (let at = open; at < css.length; at++) {
    const char = css[at];
    if (char === '"' || char === "'") {
      at = css.indexOf(char, at + 1);
      if (at < 0) return css.length;
    } else if (char === '{') {
      depth++;
    } else if (char === '}' && --depth === 0) {
      return at;
    }
  }
  return css.length;
}

/** The declarations in `text`, split and named but not yet judged. `text` is on one line and has no comments. */
function split(text: string): Declaration[] {
  const declarations: Declaration[] = [];
  for (let at = 0; at < text.length; ) {
    const end = nextOutside(text, at, ';');
    // After a quote or bracket left open, where one declaration ends and the next begins is anyone's guess.
    if (end < 0) break;
    const piece = text.slice(at, end);
    at = end + 1;
    const colon = piece.indexOf(':');
    if (colon < 0) continue;
    const name = piece.slice(0, colon).trim();
    const written = piece.slice(colon + 1).trim();
    const important = IMPORTANT.test(written);
    const value = important ? written.replace(IMPORTANT, '').trim() : written;
    if (PROPERTY_NAME.test(name) && value !== '') {
      declarations.push({ name: name.startsWith('--') ? name : name.toLowerCase(), value, important });
    }
  }
  return declarations;
}

/** Whether every function the value calls, quoted text aside, is url() or one that fetches nothing. */
function callsOnlySafeFunctions(value: string): boolean {
  for (const [, name] of value.replace(QUOTED, '""').matchAll(FUNCTION_NAME)) {
    const plainName = name.toLowerCase().replace(VENDOR_PREFIX, '');
    if (plainName !== 'url' && !SAFE_FUNCTIONS.has(plainName)) return false;
  }
  return true;
}

/** A value with its pictures pointed at where the judge says, or null when it has to go. */
function judged(value: string, judge: ImageJudge): { value: string | null; remote: number } {
  if (UNSAFE_IN_VALUE.test(value)) return { value: null, remote: 0 };
  if (!callsOnlySafeFunctions(value)) return { value: null, remote: LOOKS_REMOTE.test(value) ? 1 : 0 };

  let remote = 0;
  let usable = true;
  let calls = 0;
  const rewritten = value.replace(URL_CALL, (_call, before: string, double?: string, single?: string, bare?: string) => {
    calls++;
    const verdict = judge(double ?? single ?? bare ?? '');
    if (verdict.kind === 'inline' && QUOTABLE.test(verdict.url)) return `${before}url("${verdict.url}")`;
    if (verdict.kind === 'remote') remote++;
    usable = false;
    return '';
  });
  // A url( that is not a whole, well-formed call is not one this code can vouch for.
  if (calls !== (value.match(URL_START)?.length ?? 0)) return { value: null, remote };
  return { value: usable ? rewritten : null, remote };
}

function judgedDeclarations(text: string, judge: ImageJudge): CleanDeclarations {
  const declarations: Declaration[] = [];
  let remote = 0;
  for (const declaration of split(text)) {
    const result = judged(declaration.value, judge);
    remote += result.remote;
    if (result.value !== null) declarations.push({ ...declaration, value: result.value });
  }
  return { declarations, remote };
}

/**
 * The declarations of a style attribute that are safe to apply. A picture is kept when `judge`
 * knows where to show it from; a declaration that would load anything else is left out.
 */
export function cleanDeclarations(css: string, judge: ImageJudge): CleanDeclarations {
  return judgedDeclarations(plain(css), judge);
}

/** Declarations as text, in the form `parseDeclarationText` reads back. */
export function declarationText(declarations: readonly Declaration[]): string {
  return declarations.map(({ name, value, important }) => `${name}: ${value}${important ? ' !important' : ''}`).join('; ');
}

/** Reads back what `declarationText` wrote. */
export function parseDeclarationText(text: string): Declaration[] {
  return split(text);
}

/** A selector with every mention of a link pointed at where the frame keeps its address. */
function linksRenamed(selector: string): string {
  return selector.replace(LINK_IN_SELECTOR, (found: string, bracket?: string) => {
    if (bracket !== undefined) return `${bracket}${LINK_ADDRESS_ATTRIBUTE}`;
    return found.startsWith(':') ? `[${LINK_ADDRESS_ATTRIBUTE}]` : found;
  });
}

function judgedRules(text: string, judge: ImageJudge, nesting: number): CleanStyleSheet {
  const rules: string[] = [];
  let remote = 0;
  for (let at = 0; at < text.length; ) {
    const stop = nextOutside(text, at, '{};');
    if (stop < 0 || stop === text.length) break;
    if (text[stop] !== '{') {
      // A rule without a block (@import, @charset, @namespace), or a stray "}" or ";".
      at = stop + 1;
      continue;
    }
    const close = blockEnd(text, stop);
    const prelude = text.slice(at, stop).trim();
    const body = text.slice(stop + 1, close);
    at = close + 1;
    if (prelude === '' || UNSAFE_IN_PRELUDE.test(prelude)) continue;

    if (prelude.startsWith('@')) {
      if (!GROUP_RULE.test(prelude) || nesting >= MAX_NESTING) continue;
      const inner = judgedRules(body, judge, nesting + 1);
      remote += inner.remote;
      if (inner.css !== '') rules.push(`${prelude} { ${inner.css} }`);
    } else {
      const inner = judgedDeclarations(body, judge);
      remote += inner.remote;
      if (inner.declarations.length > 0) rules.push(`${linksRenamed(prelude)} { ${declarationText(inner.declarations)} }`);
    }
  }
  return { css: rules.join(' '), remote };
}

/**
 * The rules of a style block that are safe to apply: style rules, alone or under @media and
 * @supports, with their declarations cleaned as `cleanDeclarations` cleans them. @import,
 * @font-face and every other at-rule are left out.
 */
export function cleanStyleSheet(css: string, judge: ImageJudge): CleanStyleSheet {
  // Mail programs wrap a style block in an HTML comment, which CSS skips at the top level.
  return judgedRules(plain(css).replace(/<!--|-->/g, ' '), judge, 0);
}
