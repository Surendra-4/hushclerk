/** The entities Access writes in rich text besides numeric references. */
const ENTITIES: Readonly<Record<string, string>> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  // Access writes a no-break space wherever plain HTML would swallow a space; as text it is just a space.
  nbsp: ' ',
};

/** A line break in the markup, with the tag ends around it: between tags it is layout, inside text it is a space. */
const SOURCE_LINE_BREAK = /(>?)[ \t]*[\r\n][ \t\r\n]*(<?)/g;
const TAG_OR_ENTITY = /<(\/?)([a-zA-Z][a-zA-Z0-9]*)[^>]*>|&(#x[0-9a-fA-F]+|#[0-9]+|[a-zA-Z]+);/g;
/** Elements that end a line when they close. */
const BLOCKS = new Set(['div', 'p', 'li', 'blockquote', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'tr']);

function entity(name: string, written: string): string {
  if (name[0] !== '#') return ENTITIES[name] ?? written;
  const code = name[1] === 'x' || name[1] === 'X' ? Number.parseInt(name.slice(2), 16) : Number(name.slice(1));
  return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : written;
}

/**
 * The text of a rich-text field without its markup. Access stores such a field as an HTML
 * fragment: divs for paragraphs, font and b/i/u tags, lists, and entities for &, < and >.
 * Paragraphs and list items become lines; list items are marked "• " or numbered.
 */
export function plainText(stored: string): string {
  if (!stored.includes('<') && !stored.includes('&')) return stored;
  const html = stored.replace(SOURCE_LINE_BREAK, (_, before: string, after: string) =>
    before === '' && after === '' ? ' ' : before + after,
  );
  const counters: (number | undefined)[] = [];
  let text = '';
  let last = 0;
  const endLine = (): void => {
    if (text !== '' && !text.endsWith('\n')) text += '\n';
  };

  for (const match of html.matchAll(TAG_OR_ENTITY)) {
    text += html.slice(last, match.index);
    last = match.index + match[0].length;
    const [written, closing, tag, reference] = match;
    if (reference !== undefined) {
      text += entity(reference, written);
      continue;
    }
    const name = tag.toLowerCase();
    if (name === 'br') {
      text += '\n';
    } else if (name === 'ol' || name === 'ul') {
      endLine();
      if (closing) counters.pop();
      else counters.push(name === 'ol' ? 0 : undefined);
    } else if (BLOCKS.has(name)) {
      endLine();
      if (!closing && name === 'li') {
        const count = counters.at(-1);
        if (count === undefined) {
          text += '• ';
        } else {
          counters[counters.length - 1] = count + 1;
          text += `${count + 1}. `;
        }
      }
    }
  }
  return (text + html.slice(last)).replace(/\n+$/, '');
}
