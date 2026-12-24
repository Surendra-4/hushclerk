import { WESTERN_CODE_PAGE, codePageOfFontCharset, decodeCodePage } from './code-pages';

/*
 * Recovers the HTML that Outlook wrapped in RTF ([MS-OXRTFEX]). When a message's body is HTML,
 * Outlook often keeps only an RTF rendering of it, with the original markup carried along:
 *
 *   {\rtf1\ansi\ansicpg1252\fromhtml1 ...
 *   {\*\htmltag64 <p>}\htmlrtf {\f0 \htmlrtf0 Hello &amp; welcome\htmlrtf }\htmlrtf0
 *
 * Markup sits in \htmltag groups, the text between tags is plain RTF text, and everything
 * between \htmlrtf and \htmlrtf0 is RTF's own formatting, to be left out. Read that way, the
 * document gives back the HTML it was made from.
 */

const BACKSLASH = 0x5c;
const OPEN = 0x7b;
const CLOSE = 0x7d;
const QUOTE = 0x27;
const SPACE = 0x20;
const MINUS = 0x2d;
const CR = 0x0d;
const LF = 0x0a;

/** Groups whose content is never part of the HTML. Any group that starts with \* is another. */
const SKIPPED_DESTINATIONS = new Set(['fonttbl', 'colortbl', 'stylesheet', 'info', 'pict']);

/** Characters RTF writes as control words; the HTML gets them as entities ([MS-OXRTFEX] 2.1.3.1.5). */
const CHARACTER_WORDS = new Map([
  ['par', '\r\n'],
  ['line', '\r\n'],
  ['tab', '\t'],
  ['lquote', '&lsquo;'],
  ['rquote', '&rsquo;'],
  ['ldblquote', '&ldquo;'],
  ['rdblquote', '&rdquo;'],
  ['bullet', '&bull;'],
  ['endash', '&ndash;'],
  ['emdash', '&mdash;'],
]);

const ascii = new TextDecoder('latin1');

interface Group {
  /** Inside a destination that is not content: the font table, a picture, anything behind \*. */
  skipped: boolean;
  /** Inside an \htmltag group: its text is markup. */
  inTag: boolean;
  /** Between \htmlrtf and \htmlrtf0. */
  suppressed: boolean;
  inFontTable: boolean;
  font: number;
  /** How many fallback characters follow each \u, to be passed over (\uc). */
  unicodeSkip: number;
}

function isLetter(byte: number): boolean {
  return (byte >= 0x61 && byte <= 0x7a) || (byte >= 0x41 && byte <= 0x5a);
}

function isDigit(byte: number): boolean {
  return byte >= 0x30 && byte <= 0x39;
}

/** The HTML an RTF document encapsulates; null when the RTF is not a wrapper around HTML. */
export function htmlFromRtf(rtf: Uint8Array): string | null {
  // \fromhtml1 is among the control words that open the document, before its first group.
  if (!/^\s*\{\\rtf[^{}]*\\fromhtml1(?![a-z0-9])/.test(ascii.decode(rtf.subarray(0, 512)))) return null;

  const out: string[] = [];
  const stack: Group[] = [];
  let group: Group = { skipped: false, inTag: false, suppressed: false, inFontTable: false, font: -1, unicodeSkip: 1 };
  /** The group opened last has not said yet what it is. */
  let atGroupStart = false;
  let starred = false;
  let defaultCodePage = WESTERN_CODE_PAGE;
  let defaultFont = -1;
  let tableFont = -1;
  const fontCodePages = new Map<number, number>();
  /** Bytes of text not yet decoded: a character of a double-byte code page spans two of them. */
  let pending: number[] = [];
  let pendingCodePage = defaultCodePage;
  let fallbackToSkip = 0;

  const flush = (): void => {
    if (pending.length === 0) return;
    out.push(decodeCodePage(Uint8Array.from(pending), pendingCodePage));
    pending = [];
  };
  const visible = (): boolean => !group.skipped && (group.inTag || !group.suppressed);
  const write = (text: string): void => {
    if (!visible()) return;
    flush();
    out.push(text);
  };
  const writeByte = (byte: number): void => {
    if (fallbackToSkip > 0) {
      fallbackToSkip--;
      return;
    }
    if (!visible()) return;
    // Markup is in the document's code page; text between tags is in its font's.
    const codePage = group.inTag ? defaultCodePage : (fontCodePages.get(group.font) ?? defaultCodePage);
    if (codePage !== pendingCodePage) {
      flush();
      pendingCodePage = codePage;
    }
    pending.push(byte);
  };

  const word = (name: string, parameter: number | null): void => {
    // A control word ends the run of fallback characters after a \u, whatever \uc promised.
    fallbackToSkip = 0;
    if (atGroupStart) {
      // The first control word of a group says what the group is.
      atGroupStart = false;
      const ignorable = starred;
      starred = false;
      if (name === 'htmltag') {
        group.inTag = true;
        return;
      }
      if (name === 'fonttbl') group.inFontTable = true;
      if (ignorable || SKIPPED_DESTINATIONS.has(name)) {
        group.skipped = true;
        return;
      }
    }
    const character = CHARACTER_WORDS.get(name);
    if (character !== undefined) write(character);
    else if (name === 'u' && parameter !== null) {
      // \u takes a signed 16-bit number: UTF-16 code units above 0x7fff come out negative.
      write(String.fromCharCode(parameter < 0 ? parameter + 0x10000 : parameter));
      fallbackToSkip = group.unicodeSkip;
    } else if (name === 'htmlrtf') group.suppressed = parameter !== 0;
    else if (name === 'uc' && parameter !== null) group.unicodeSkip = parameter;
    else if (name === 'ansicpg' && parameter !== null) defaultCodePage = parameter;
    else if (name === 'deff' && parameter !== null) defaultFont = parameter;
    else if (name === 'plain') group.font = defaultFont;
    else if (name === 'f' && parameter !== null) {
      if (group.inFontTable) tableFont = parameter;
      else group.font = parameter;
    } else if (group.inFontTable && parameter !== null) {
      const codePage = name === 'cpg' ? parameter : name === 'fcharset' ? codePageOfFontCharset(parameter) : null;
      if (codePage !== null) fontCodePages.set(tableFont, codePage);
    }
  };

  let at = 0;
  while (at < rtf.length) {
    const byte = rtf[at];
    if (byte === OPEN) {
      stack.push(group);
      group = { ...group };
      atGroupStart = true;
      starred = false;
      fallbackToSkip = 0;
      at++;
    } else if (byte === CLOSE) {
      flush();
      group = stack.pop() ?? group;
      atGroupStart = false;
      fallbackToSkip = 0;
      at++;
    } else if (byte === CR || byte === LF) {
      at++;
    } else if (byte !== BACKSLASH) {
      atGroupStart = false;
      writeByte(byte);
      at++;
    } else if (isLetter(rtf[at + 1])) {
      let end = at + 1;
      while (isLetter(rtf[end])) end++;
      const name = ascii.decode(rtf.subarray(at + 1, end));
      let digits = rtf[end] === MINUS ? end + 1 : end;
      while (isDigit(rtf[digits])) digits++;
      const hasParameter = digits > end && isDigit(rtf[digits - 1]);
      const parameter = hasParameter ? Number(ascii.decode(rtf.subarray(end, digits))) : null;
      at = hasParameter ? digits : end;
      // One space after a control word only ends it.
      if (rtf[at] === SPACE) at++;
      // \binN is followed by N bytes of raw data, braces and all.
      if (name === 'bin' && parameter !== null) at += Math.max(0, parameter);
      else word(name, parameter);
    } else if (rtf[at + 1] === QUOTE) {
      atGroupStart = false;
      const value = Number.parseInt(ascii.decode(rtf.subarray(at + 2, at + 4)), 16);
      if (!Number.isNaN(value)) writeByte(value);
      at += 4;
    } else {
      const symbol = rtf[at + 1];
      at += 2;
      if (symbol === 0x2a /* * */ && atGroupStart) {
        starred = true;
        continue;
      }
      atGroupStart = false;
      if (symbol === BACKSLASH || symbol === OPEN || symbol === CLOSE) writeByte(symbol);
      else if (symbol === 0x7e /* ~ */) write('&nbsp;');
      else if (symbol === 0x5f /* _ */) write('&shy;');
      else if (symbol === CR || symbol === LF) write('\r\n');
    }
  }
  flush();

  const html = out.join('');
  return html === '' ? null : html;
}
