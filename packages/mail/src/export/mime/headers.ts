import type { MailAddress } from '../../model';
import { encodedWords } from './encoded-words';

const CRLF = '\r\n';

/**
 * RFC 2047 section 2 limits a line that carries an encoded word to 76 characters, and RFC 5322
 * asks for 78 at most; every header is folded to the stricter of the two.
 */
const LINE_LIMIT = 76;

/** RFC 5322 2.1.1: no line may be longer than this however it is folded. */
const HARD_LIMIT = 998;

/** A quoted display name longer than this is written as encoded words instead, which can be folded. */
const QUOTED_NAME_LIMIT = 60;

const PRINTABLE_ASCII = /^[\x20-\x7e]*$/;
const ATEXT = "A-Za-z0-9!#$%&'*+\\-/=?^_`{|}~";
const ATOMS_AND_SPACES = new RegExp(`^[${ATEXT} ]*$`);
/** RFC 6532 lets an address carry any non-ASCII character where RFC 5322 allows atom text. */
const ATOM = `[${ATEXT}\\u{80}-\\u{10ffff}]+`;
const DOT_ATOM = new RegExp(`^${ATOM}(?:\\.${ATOM})*$`, 'u');
const DOMAIN_LITERAL = /^\[[\x21-\x5a\x5e-\x7e]*\]$/;
/** RFC 2231 section 7: what an extended parameter value may carry without percent-encoding. */
const ATTRIBUTE_CHAR = /^[A-Za-z0-9!#$&+\-.^_`|~]$/;

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const utf8 = new TextEncoder();

/**
 * Text fit for a header value: a line break or control character would end the header or start
 * another one, so each run of them becomes a single space.
 */
function headerText(value: string): string {
  return value.replace(/[\u0000-\u001f\u007f]+/g, ' ').trim();
}

/** A reader takes "=?" in plain text for the start of an encoded word, so such text must be encoded itself. */
function isPlain(text: string): boolean {
  return PRINTABLE_ASCII.test(text) && !text.includes('=?');
}

function quoted(text: string): string {
  return `"${text.replace(/[\\"]/g, '\\$&')}"`;
}

/** One header from tokens that single spaces separate, folded between tokens. */
export function foldTokens(name: string, tokens: readonly string[]): string {
  let out = `${name}:`;
  let length = out.length;
  for (const token of tokens) {
    if (length + 1 + token.length > LINE_LIMIT && length > name.length + 1) {
      out += `${CRLF} ${token}`;
      length = 1 + token.length;
    } else {
      out += ` ${token}`;
      length += 1 + token.length;
    }
  }
  return out + CRLF;
}

/** Folds ASCII text at its own white space, so that unfolding gives back every space exactly. */
function foldPlain(name: string, text: string): string {
  let out = `${name}:`;
  let length = out.length;
  for (const [, gap, word] of text.matchAll(/( *)([^ ]+)/g)) {
    const space = gap === '' ? ' ' : gap;
    if (length + space.length + word.length > LINE_LIMIT && gap !== '') {
      out += CRLF + space + word;
      length = space.length + word.length;
    } else {
      out += space + word;
      length += space.length + word.length;
    }
  }
  return out + CRLF;
}

/** An unstructured header such as Subject: plain when it is short printable ASCII, encoded words otherwise. */
export function unstructuredHeader(name: string, value: string): string {
  const text = headerText(value);
  // A word with nowhere to fold would push its line past the hard limit; encoded words can break anywhere.
  if (isPlain(text) && !/[^ ]{900}/.test(text)) return foldPlain(name, text);
  return foldTokens(name, encodedWords(text, LINE_LIMIT - name.length - 2));
}

function displayName(name: string, room: number): string[] {
  const text = headerText(name).replace(/ {2,}/g, ' ');
  if (text === '') return [];
  if (isPlain(text)) {
    if (ATOMS_AND_SPACES.test(text)) return text.split(' ');
    const whole = quoted(text);
    if (whole.length <= QUOTED_NAME_LIMIT) return [whole];
  }
  return encodedWords(text, room);
}

function localPart(local: string): string {
  return DOT_ATOM.test(local) ? local : quoted(local);
}

/**
 * An internationalized domain in its ASCII form ("xn--..."), which is the same domain to every
 * mail program and keeps the header readable by those that expect ASCII. The URL parser does the
 * IDNA mapping: the address is only parsed, never requested. A domain it rejects stays as written.
 */
function asciiDomain(domain: string): string {
  if (PRINTABLE_ASCII.test(domain)) return domain;
  try {
    return new URL(`http://${domain}`).hostname || domain;
  } catch {
    return domain;
  }
}

/**
 * The address as an addr-spec. Sources also hold things that are not Internet addresses, such as
 * an Exchange directory name: those are kept whole as a local part, with no domain invented.
 */
function addrSpec(address: string): { spec: string; qualified: boolean } {
  const text = headerText(address).replace(/^<(.*)>$/, '$1');
  const at = text.lastIndexOf('@');
  const domain = text.slice(at + 1);
  if (at > 0 && (DOT_ATOM.test(domain) || DOMAIN_LITERAL.test(domain))) {
    return { spec: `${localPart(text.slice(0, at))}@${asciiDomain(domain)}`, qualified: true };
  }
  return { spec: text === '' ? '' : localPart(text), qualified: false };
}

function mailboxTokens(mailbox: MailAddress, room: number): string[] {
  const { spec, qualified } = addrSpec(mailbox.address);
  const name = displayName(mailbox.name, room);
  if (name.length === 0) {
    if (spec === '') return [];
    return [qualified ? spec : `<${spec}>`];
  }
  // A name without an address is written "Name <>", the form mail software agrees on for it.
  return [...name, `<${spec}>`];
}

/** An address header such as To; null when no entry has a name or an address. */
export function addressHeader(name: string, mailboxes: readonly MailAddress[]): string | null {
  const room = LINE_LIMIT - name.length - 2;
  const entries = mailboxes.map((mailbox) => mailboxTokens(mailbox, room)).filter((tokens) => tokens.length > 0);
  if (entries.length === 0) return null;
  const tokens = entries.flatMap((entry, index) =>
    index < entries.length - 1 ? [...entry.slice(0, -1), `${entry[entry.length - 1]},`] : entry,
  );
  return foldTokens(name, tokens);
}

/** The message ids in `text`, each in angle brackets whichever way the source kept them. */
export function messageIds(text: string): string[] {
  const clean = headerText(text);
  const bracketed = Array.from(clean.matchAll(/<([^<>]*)>/g), (match) => match[1]);
  const ids = bracketed.length > 0 ? bracketed : clean.split(' ');
  return ids.map((id) => id.replace(/ +/g, '')).filter((id) => id !== '').map((id) => `<${id}>`);
}

/** A header of message ids such as References; null when there are none. */
export function messageIdHeader(name: string, values: readonly string[]): string | null {
  const ids = values.flatMap(messageIds);
  return ids.length > 0 ? foldTokens(name, ids) : null;
}

/** The Date header for an instant, in UTC. */
export function dateHeader(date: Date): string {
  const two = (value: number): string => String(value).padStart(2, '0');
  const day = `${DAYS[date.getUTCDay()]}, ${date.getUTCDate()} ${MONTHS[date.getUTCMonth()]}`;
  const year = String(date.getUTCFullYear()).padStart(4, '0');
  const time = `${two(date.getUTCHours())}:${two(date.getUTCMinutes())}:${two(date.getUTCSeconds())}`;
  return `Date: ${day} ${year} ${time} +0000${CRLF}`;
}

/** One parameter of a MIME header: the tokens that make it up, which may be folded apart. */
export type Parameter = string[];

/** A MIME header such as Content-Type, with its parameters separated by semicolons. */
export function parameterHeader(name: string, value: string, parameters: readonly Parameter[]): string {
  const parts: Parameter[] = [[value], ...parameters];
  const tokens = parts.flatMap((part, index) =>
    index < parts.length - 1 ? [...part.slice(0, -1), `${part[part.length - 1]};`] : part,
  );
  return foldTokens(name, tokens);
}

export function parameter(name: string, value: string): Parameter {
  return [`${name}=${quoted(value)}`];
}

function percentEncoded(char: string): string {
  let out = '';
  for (const byte of utf8.encode(char)) {
    const literal = String.fromCharCode(byte);
    if (byte < 0x80 && ATTRIBUTE_CHAR.test(literal)) out += literal;
    else out += `%${byte.toString(16).toUpperCase().padStart(2, '0')}`;
  }
  return out;
}

/** RFC 2231: a value in UTF-8, percent-encoded, split into numbered sections when one line cannot hold it. */
function extendedParameter(name: string, text: string): Parameter[] {
  const room = LINE_LIMIT - 2;
  const chars = Array.from(text, percentEncoded);
  const whole = `${name}*=UTF-8''${chars.join('')}`;
  if (whole.length <= room) return [[whole]];
  const sections: Parameter[] = [];
  let section = `${name}*0*=UTF-8''`;
  let filled = false;
  for (const char of chars) {
    if (filled && section.length + char.length > room) {
      sections.push([section]);
      section = `${name}*${sections.length}*=`;
    }
    section += char;
    filled = true;
  }
  sections.push([section]);
  return sections;
}

/**
 * A file name for both places mail programs look for one. Plain names are quoted strings. Other
 * names go into Content-Disposition the standard way (RFC 2231), which Apple Mail, Thunderbird
 * and Gmail read, and into Content-Type's `name` as RFC 2047 encoded words, which the standard
 * forbids there but Outlook writes and expects.
 */
export function fileNameParameters(fileName: string): { name: Parameter[]; filename: Parameter[] } {
  const text = headerText(fileName);
  if (text === '') return { name: [], filename: [] };
  if (isPlain(text) && text.length < HARD_LIMIT - 100) {
    return { name: [parameter('name', text)], filename: [parameter('filename', text)] };
  }
  const words = encodedWords(text, LINE_LIMIT - 'name="";'.length - 1);
  words[0] = `name="${words[0]}`;
  words[words.length - 1] += '"';
  return { name: [words], filename: extendedParameter('filename', text) };
}
