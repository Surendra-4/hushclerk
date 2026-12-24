/**
 * Builds the document a message's HTML body is shown from, inside a sandboxed frame.
 *
 * The HTML arrives here already cleaned by DOMPurify, which parses it as a browser does. This
 * module does not trust that: it reads the markup again as plain text and writes out only what it
 * recognises. A tag is copied when its name is on the list below, an attribute when its name is,
 * and an address only after `ImageJudge` has turned it into one that is already in the browser.
 * Everything else is dropped or shown as text. So the document can hold no script, no form and
 * nothing that loads from the internet, whatever came in, and that can be checked without a
 * browser. The frame's sandbox and the policy written into the document are there for the case
 * that this reasoning has a hole.
 */
import { cleanDeclarations, cleanStyleSheet, declarationText } from './css';
import { LINK_ADDRESS_ATTRIBUTE, imageJudge } from './urls';
import type { ImageJudge } from './urls';

/** The frame's `sandbox` value: no scripts, no forms, no pop-ups, no navigating the page around it. */
export const FRAME_SANDBOX = 'allow-same-origin';

/**
 * The policy of the frame's document. Pictures may come from data: and blob: addresses, which name
 * bytes already in the browser; nothing else may load at all. Styles are not let in either: the
 * page applies them through the CSSOM (see message-body.tsx), which no policy governs.
 */
export const FRAME_POLICY = "default-src 'none'; img-src data: blob:; form-action 'none'; base-uri 'none'";

/** Elements a message body is made of. All are plain HTML: text, lists, tables, pictures. */
export const BODY_ELEMENTS: readonly string[] = [
  'a', 'abbr', 'acronym', 'address', 'article', 'aside', 'b', 'bdi', 'bdo', 'big', 'blockquote', 'br', 'caption',
  'center', 'cite', 'code', 'col', 'colgroup', 'dd', 'del', 'dfn', 'dir', 'div', 'dl', 'dt', 'em', 'figcaption',
  'figure', 'font', 'footer', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'header', 'hgroup', 'hr', 'i', 'img', 'ins', 'kbd',
  'li', 'main', 'mark', 'menu', 'nav', 'nobr', 'ol', 'p', 'pre', 'q', 'rp', 'rt', 'ruby', 's', 'samp', 'section',
  'small', 'span', 'strike', 'strong', 'sub', 'sup', 'table', 'tbody', 'td', 'tfoot', 'th', 'thead', 'time', 'tr',
  'tt', 'u', 'ul', 'var', 'wbr',
];

/**
 * Elements that go together with everything inside them: what they hold is code, a control's
 * choices, or a fallback for something that is not shown. Of any other unlisted element only the
 * tags go and the text inside stays.
 */
export const REMOVED_WITH_CONTENT: readonly string[] = [
  'applet', 'audio', 'canvas', 'datalist', 'frameset', 'iframe', 'math', 'noembed', 'noframes', 'noscript', 'object',
  'plaintext', 'script', 'select', 'style', 'svg', 'template', 'textarea', 'title', 'video', 'xmp',
];

/** Attributes that only describe or lay out what is shown, and are copied as they are. */
export const PLAIN_ATTRIBUTES: readonly string[] = [
  'abbr', 'align', 'alt', 'bgcolor', 'border', 'cellpadding', 'cellspacing', 'char', 'charoff', 'class', 'clear',
  'color', 'colspan', 'datetime', 'dir', 'face', 'headers', 'height', 'hspace', 'id', 'lang', 'noshade', 'nowrap',
  'reversed', 'rowspan', 'scope', 'size', 'span', 'start', 'summary', 'title', 'type', 'valign', 'value', 'vspace',
  'width',
];

/** Attributes that are rewritten or checked before they are let through; see `attributeText`. */
export const JUDGED_ATTRIBUTES: readonly string[] = ['background', 'href', 'name', 'src', 'style'];

/** Where an element's cleaned style is kept until the page applies it. */
export const STYLE_ATTRIBUTE = 'data-style';

/** Addresses a link may carry: web pages, mail and phone links, and places in the message itself. */
const LINK_ADDRESS = /^(?:https?:|mailto:|tel:|#)/i;

/** Attributes whose address, when it points at the internet, counts as a picture that was not loaded. */
const PICTURE_ATTRIBUTES = new Set(['background', 'lowsrc', 'poster', 'src', 'srcset']);

/**
 * A tag as a browser writes one out: attributes in double quotes or bare, nothing unquoted.
 * Markup that is looser than this did not come from a browser's serialiser and is shown as text.
 */
const TAG = /<(\/?)([a-z][a-z0-9:._-]*)((?:\s+[^\s"'<>/=]+(?:="[^"]*")?)*)\s*\/?>/iy;
const ATTRIBUTE = /([^\s"'<>/=]+)(?:="([^"]*)")?/g;

const bodyElements = new Set(BODY_ELEMENTS);
const removedWithContent = new Set(REMOVED_WITH_CONTENT);
const plainAttributes = new Set(PLAIN_ATTRIBUTES);

export interface BodyInput {
  /** The message's HTML after DOMPurify: one whole document, as text. */
  html: string;
  /** The text of the message's style blocks, which DOMPurify was asked to hand over separately. */
  styleSheets: readonly string[];
  /** For the content id of each picture the message carries, the address it can be shown from. */
  inlineImages: ReadonlyMap<string, string>;
}

export interface BodyDocument {
  /** The whole document, for the frame's `srcdoc`. */
  srcdoc: string;
  /** The message's style sheets, cleaned, for the page to give the frame through the CSSOM. */
  styleSheets: string[];
  /** How many references to pictures on the internet were taken out. */
  remoteImages: number;
}

/** The characters a serialiser escapes in an attribute, read back. Other references stay as written. */
function unescaped(value: string): string {
  return value
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, '\u00a0')
    .replace(/&amp;/g, '&');
}

function escaped(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function attribute(name: string, value: string): string {
  return ` ${name}="${escaped(value)}"`;
}

class BodyWriter {
  remoteImages = 0;
  private readonly parts: string[] = [];
  private bodyAttributes: string | null = null;

  constructor(private readonly judge: ImageJudge) {}

  /** The attributes of one tag that may stay, written out again. */
  private attributeText(element: string, source: string): string {
    let text = '';
    for (const [, rawName, rawValue = ''] of source.matchAll(ATTRIBUTE)) {
      const name = rawName.toLowerCase();
      const value = unescaped(rawValue);
      if (plainAttributes.has(name)) {
        text += attribute(name, value);
      } else if (name === 'style') {
        const { declarations, remote } = cleanDeclarations(value, this.judge);
        this.remoteImages += remote;
        if (declarations.length > 0) text += attribute(STYLE_ATTRIBUTE, declarationText(declarations));
      } else if (name === 'href' && element === 'a') {
        // No href, not even "#": in this frame that is the address of the page around it, and a browser
        // that followed it would put the site in the place of the message.
        if (LINK_ADDRESS.test(value.trim())) text += attribute(LINK_ADDRESS_ATTRIBUTE, value.trim());
      } else if (name === 'name' && element === 'a') {
        // Only an anchor may be named: a named picture or form would shadow the document's own properties.
        text += attribute(name, value);
      } else if ((name === 'src' && element === 'img') || name === 'background') {
        const verdict = this.judge(value);
        if (verdict.kind === 'inline') text += attribute(name, verdict.url);
        else if (verdict.kind === 'remote') this.remoteImages++;
      } else if (PICTURE_ATTRIBUTES.has(name) && this.judge(value).kind === 'remote') {
        this.remoteImages++;
      }
    }
    return text;
  }

  private tag(closing: boolean, name: string, attributes: string): void {
    if (name === 'body') {
      if (!closing) this.bodyAttributes ??= this.attributeText(name, attributes);
    } else if (bodyElements.has(name)) {
      this.parts.push(closing ? `</${name}>` : `<${name}${this.attributeText(name, attributes)}>`);
    }
  }

  /** Reads `html` from start to end and keeps what is recognised. */
  read(html: string): void {
    let at = 0;
    while (at < html.length) {
      const open = html.indexOf('<', at);
      if (open < 0) break;
      this.parts.push(html.slice(at, open));
      TAG.lastIndex = open;
      const tag = TAG.exec(html);
      if (tag === null) {
        at = this.skipNonTag(html, open);
        continue;
      }
      const name = tag[2].toLowerCase();
      at = TAG.lastIndex;
      if (tag[1] === '' && removedWithContent.has(name)) {
        const end = new RegExp(`</${name}\\b[^>]*>`, 'ig');
        end.lastIndex = at;
        // Without its end tag the element runs to the end of the document, and so does what is removed.
        at = end.exec(html) === null ? html.length : end.lastIndex;
      } else {
        this.tag(tag[1] === '/', name, tag[3]);
      }
    }
    this.parts.push(html.slice(at));
  }

  /** Steps over a "<" that starts no tag: a comment and a doctype go, anything else is shown as the character it is. */
  private skipNonTag(html: string, open: number): number {
    if (html.startsWith('<!--', open)) {
      const close = html.indexOf('-->', open + 4);
      return close < 0 ? html.length : close + 3;
    }
    if (html.startsWith('<!', open) || html.startsWith('<?', open)) {
      const close = html.indexOf('>', open);
      return close < 0 ? html.length : close + 1;
    }
    this.parts.push('&lt;');
    return open + 1;
  }

  document(): string {
    // The frame's document is this text, so it is Unicode whatever charset the message once claimed:
    // its own meta tags are gone with every other one, and this one says what is true.
    return (
      '<!doctype html><html><head><meta charset="utf-8">' +
      `<meta http-equiv="Content-Security-Policy" content="${FRAME_POLICY}"></head>` +
      `<body${this.bodyAttributes ?? ''}>${this.parts.join('')}</body></html>`
    );
  }
}

/**
 * The frame document for one message body, its style sheets, and the number of pictures on the
 * internet that it would have loaded.
 */
export function assembleBody({ html, styleSheets, inlineImages }: BodyInput): BodyDocument {
  const judge = imageJudge(inlineImages);
  const writer = new BodyWriter(judge);
  writer.read(html);
  let remoteImages = writer.remoteImages;
  const sheets: string[] = [];
  for (const sheet of styleSheets) {
    const { css, remote } = cleanStyleSheet(sheet, judge);
    remoteImages += remote;
    if (css !== '') sheets.push(css);
  }
  return { srcdoc: writer.document(), styleSheets: sheets, remoteImages };
}
