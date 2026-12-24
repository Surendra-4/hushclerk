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

/**
 * Where a link's address is kept in the frame's document, in place of an href. A link there leads
 * nowhere by itself: the page puts a button of its own over it (see link-areas.ts).
 */
export const LINK_ADDRESS_ATTRIBUTE = 'data-href';

/** An address with a network scheme, or one that borrows the scheme of the page ("//host/x", "\\host\x"). */
const ON_THE_INTERNET = /^(?:(?:https?|ftp):|[\\/]{2})/i;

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
