/** What check-live.ts needs to know of a page, read from its HTML without a library. */

export interface PageFacts {
  title: string;
  description: string;
  /** The addresses it names as its own: exactly one, on a page that is as it should be. */
  canonicals: string[];
  /** What it says to search engines' robots. Empty when it says nothing. */
  robots: string;
  /** What it says of itself where a link to it is shared. */
  shared: { title: string; description: string; picture: string };
  /** Its blocks of structured data, parsed. Null stands for one that does not parse. */
  data: (Record<string, unknown> | null)[];
  /** Whether it shows questions and answers. */
  hasQuestions: boolean;
  /** The scripts, styles and fonts it asks for, by path. */
  assets: string[];
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

function plain(text: string): string {
  return text.replace(/&(?:#(\d+)|#x([\da-f]+)|(\w+));/gi, (whole, decimal?: string, hex?: string, name?: string) => {
    if (decimal) return String.fromCodePoint(Number(decimal));
    if (hex) return String.fromCodePoint(Number.parseInt(hex, 16));
    return ENTITIES[name ?? ''] ?? whole;
  });
}

/** Every element `name` of the page, as its attributes. */
function elements(html: string, name: string): Record<string, string>[] {
  return [...html.matchAll(new RegExp(`<${name}\\s([^>]*)>`, 'g'))].map(([, inside]) =>
    Object.fromEntries([...inside.matchAll(/([\w:-]+)(?:="([^"]*)")?/g)].map(([, key, value = '']) => [key, plain(value)])),
  );
}

function parsed(json: string): Record<string, unknown> | null {
  try {
    const value: unknown = JSON.parse(json);
    return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

export function readPage(html: string): PageFacts {
  const metas = elements(html, 'meta');
  const meta = (key: 'name' | 'property', value: string): string => metas.find((tag) => tag[key] === value)?.content?.trim() ?? '';
  return {
    title: plain(/<title>([^<]*)<\/title>/.exec(html)?.[1] ?? '').trim(),
    description: meta('name', 'description'),
    canonicals: elements(html, 'link').filter((tag) => tag.rel === 'canonical').map((tag) => tag.href ?? ''),
    robots: meta('name', 'robots'),
    shared: { title: meta('property', 'og:title'), description: meta('property', 'og:description'), picture: meta('property', 'og:image') },
    data: [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map(([, json]) => parsed(json)),
    hasQuestions: /\sclass="faq[\s"]/.test(html),
    assets: [...new Set([...html.matchAll(/\/_astro\/[\w.@~-]+\.(?:js|css|woff2?)/g)].map(([path]) => path))].toSorted(),
  };
}

/** The types of a page's structured data, the ones in a list of several (`@graph`) included. */
export function typesOf(data: PageFacts['data']): string[] {
  return data.flatMap((block) => {
    const parts = Array.isArray(block?.['@graph']) ? (block['@graph'] as Record<string, unknown>[]) : [block];
    return parts.flatMap((part) => (typeof part?.['@type'] === 'string' ? [part['@type']] : []));
  });
}
