/**
 * What becomes of an address a message wants a picture loaded from: shown from `url` when the
 * picture came with the message, 'remote' when it is somewhere on the internet, 'unusable' for
 * anything else (a picture the message names but does not carry, a path on the sender's disk).
 */
export type ImageVerdict = { kind: 'inline'; url: string } | { kind: 'remote' } | { kind: 'unusable' };

export type ImageJudge = (address: string) => ImageVerdict;

/**
 * A picture written into the message itself as a data: address. Only bitmap formats: an SVG is a
 * document of its own, and nothing here needs to reason about what one may contain.
 */
const EMBEDDED_BITMAP = /^data:image\/(?:png|jpe?g|gif|webp|bmp|avif|x-icon|vnd\.microsoft\.icon);base64,[a-z0-9+/]+=*$/i;

/** An address with a network scheme, or one that borrows the scheme of the page ("//host/x", "\\host\x"). */
const ON_THE_INTERNET = /^(?:(?:https?|ftp):|[\\/]{2})/i;

/** Addresses a link may carry: web pages, mail and phone links, and places in the message itself. */
const LINK_ADDRESS = /^(?:https?:|mailto:|tel:|#)/i;

/**
 * The address a link leads to, or null when it may lead nowhere. It is written as the browser reads
 * it, so that what the visitor is shown is what would open: a browser leaves tabs and line breaks
 * out of an address, and "https://good.example<tab>.evil.example" opens good.example.evil.example.
 */
export function linkAddress(written: string): string | null {
  const address = written.trim();
  if (!LINK_ADDRESS.test(address)) return null;
  if (address.startsWith('#')) return address;
  try {
    return new URL(address).href;
  } catch {
    // Not an address a browser could open either.
    return null;
  }
}

function percentDecoded(text: string): string {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
}

/**
 * A judge for one message. `inlineImages` gives, for the content id of each picture the message
 * carries, the address it can be shown from. Content ids are compared without regard to case:
 * Outlook writes "cid:Image001.png" for a part it names "image001.png".
 */
export function imageJudge(inlineImages: ReadonlyMap<string, string>): ImageJudge {
  const byId = new Map([...inlineImages].map(([id, url]) => [id.toLowerCase(), url]));
  return (address) => {
    // A browser drops tabs and line breaks from an address before it reads it.
    const compact = address.replace(/[\t\n\r]/g, '').trim();
    if (/^cid:/i.test(compact)) {
      const id = compact.slice(4).toLowerCase();
      // Some writers percent-encode the id in the link ("%40" for "@").
      const url = byId.get(id) ?? byId.get(percentDecoded(id));
      return url === undefined ? { kind: 'unusable' } : { kind: 'inline', url };
    }
    if (EMBEDDED_BITMAP.test(compact)) return { kind: 'inline', url: compact };
    return ON_THE_INTERNET.test(compact) ? { kind: 'remote' } : { kind: 'unusable' };
  };
}
