import { readPage, typesOf } from './page.ts';
import type { PageFacts } from './page.ts';

/** What the site answered to one request. */
export interface Answer {
  status: number;
  /** Names in lower case. */
  headers: Record<string, string>;
  setsCookie: boolean;
  /** Bytes, once unpacked. */
  size: number;
  /** Empty for anything that is not text. */
  text: string;
}

/** A rule of `site/vercel.json`: the headers that go out with every address that `source` matches. */
export interface HeaderRule {
  source: string;
  has?: unknown;
  headers: { key: string; value: string }[];
}

export interface Expected {
  /** The origin of the live site, without a slash at the end. */
  origin: string;
  rules: readonly HeaderRule[];
  /** The sample files in the repository, with their size in bytes. */
  samples: readonly { name: string; size: number }[];
  /** The address of the admin page, where the site's /admin leads. */
  admin: string;
  /** The short name of the admin project, which it keeps so that nobody else can take it. */
  adminDomain: string;
}

/** Without these the site is open to being framed, sniffed or read over plain HTTP, whatever vercel.json says. */
const SECURITY_HEADERS = [
  'content-security-policy',
  'permissions-policy',
  'referrer-policy',
  'strict-transport-security',
  'x-content-type-options',
];

/** Where Vercel sends somebody who has not signed in, from an address that its sign-in covers. */
const SIGN_IN = 'https://vercel.com/sso-api';
const REDIRECTS = new Set([301, 302, 303, 307, 308]);

/** An address that no page has, and none will. */
const NO_SUCH_PAGE = '/no-such-page-for-the-live-check/';

/** What vercel.json says goes out with `path`. Where two rules name the same header, the later one counts, as on Vercel. */
function headersFor(path: string, rules: readonly HeaderRule[]): Map<string, string> {
  const matching = rules.filter(({ source }) => new RegExp(`^${source.replaceAll('.', '\\.').replaceAll('(\\.*)', '(.*)')}$`).test(path));
  return new Map(matching.flatMap(({ headers }) => headers.map(({ key, value }): [string, string] => [key.toLowerCase(), value])));
}

function headerProblems(path: string, { headers, setsCookie }: Answer, rules: readonly HeaderRule[]): string[] {
  const problems = SECURITY_HEADERS.filter((name) => !headers[name]).map((name) => `${path} comes without the header ${name}`);
  for (const [name, value] of headersFor(path, rules)) {
    const sent = headers[name];
    // ":country" stands for what Vercel puts there: the two letters of a country.
    const right = value === ':country' ? /^[A-Z]{2}$/.test(sent ?? '') : sent === value;
    if (!right && !problems.some((problem) => problem.endsWith(` ${name}`))) {
      problems.push(`${path} says ${name}: ${sent ?? 'nothing'}, where vercel.json has ${value}`);
    }
  }
  if (setsCookie) problems.push(`${path} sets a cookie`);
  return problems;
}

/** The addresses in a sitemap or in a list of sitemaps. */
const locations = (xml: string): string[] => [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map(([, address]) => address);

/** The addresses of a Markdown text's links, by the heading (##) they stand under. */
function linksByHeading(markdown: string): Map<string, string[]> {
  const sections = markdown.split(/^## /m).map((section): [string, string[]] => [
    section.slice(0, section.indexOf('\n')).trim(),
    [...section.matchAll(/\]\((https?:[^)\s]+)\)/g)].map(([, address]) => address),
  ]);
  return new Map(sections);
}

/** What the structured data has to say for the page at `path`, going by what the page is and shows. */
function expectedTypes(path: string, page: PageFacts, toolPaths: ReadonlySet<string>): string[] {
  return [
    ...(path === '/' ? ['WebSite', 'Organization'] : []),
    ...(toolPaths.has(path) ? ['WebApplication'] : []),
    ...(page.hasQuestions ? ['FAQPage'] : []),
  ];
}

function dataProblems(path: string, address: string, page: PageFacts, toolPaths: ReadonlySet<string>): string[] {
  if (page.data.includes(null)) return [`${path} has structured data that does not parse`];
  const types = typesOf(page.data);
  const problems = expectedTypes(path, page, toolPaths)
    .filter((type) => !types.includes(type))
    .map((type) => `${path} has no structured data of the type ${type}`);
  for (const block of page.data) {
    if (block?.['@context'] !== 'https://schema.org') problems.push(`${path} has structured data that is not in the terms of schema.org`);
    if (block?.['@type'] === 'WebApplication' && block.url !== address) problems.push(`${path} describes the tool at ${String(block.url)}`);
    if (block?.['@type'] === 'FAQPage' && !(Array.isArray(block.mainEntity) && block.mainEntity.length > 0)) {
      problems.push(`${path} has an FAQPage without questions`);
    }
  }
  return problems;
}

function pageProblems(path: string, address: string, page: PageFacts, answer: Answer): string[] {
  const problems: string[] = [];
  if (page.title === '') problems.push(`${path} has no title`);
  if (page.description === '') problems.push(`${path} has no description`);
  if (page.shared.title !== page.title) problems.push(`${path} is shared under another title than its own`);
  if (page.shared.description !== page.description) problems.push(`${path} is shared under another description than its own`);
  if (page.canonicals.length !== 1 || page.canonicals[0] !== address) {
    problems.push(`${path} names ${page.canonicals.join(' and ') || 'no address'} as its own, not ${address}`);
  }
  if (/noindex/i.test(`${page.robots} ${answer.headers['x-robots-tag'] ?? ''}`)) problems.push(`${path} is kept out of search results`);
  if (!/max-age=0\b.*must-revalidate/.test(answer.headers['cache-control'] ?? '')) {
    problems.push(`${path} may be shown from a cache after a deployment: ${answer.headers['cache-control'] ?? 'no cache-control'}`);
  }
  return problems;
}

/** The pages that share a title or a description with another. */
function repeated(what: string, texts: readonly (readonly [path: string, text: string])[]): string[] {
  const byText = Map.groupBy(texts, ([, text]) => text);
  return [...byText].filter(([text, pages]) => text !== '' && pages.length > 1)
    .map(([, pages]) => `${pages.map(([path]) => path).join(' and ')} have the same ${what}`);
}

/**
 * Asks the live site for everything it publishes and says what is not as it should be. `get` fetches
 * one path of the site, or a whole address, without following a redirect, and rejects when there is no
 * answer at all.
 */
export async function checkSite(get: (path: string) => Promise<Answer>, { origin, rules, samples, admin, adminDomain }: Expected) {
  const problems: string[] = [];
  const asked = new Map<string, Promise<Answer | null>>();

  /** The answer of `path`, with its headers looked over the first time. Null when it is not the one wanted, which is then noted. */
  const ask = (path: string, type: RegExp, status = 200): Promise<Answer | null> => {
    const before = asked.get(path);
    if (before) return before;
    const answer = get(path).then(
      (given) => {
        if (given.status !== status) {
          problems.push(`${path} answers ${given.status}${status === 200 ? '' : `, not ${status}`}`);
          return null;
        }
        problems.push(...headerProblems(path, given, rules));
        if (!type.test(given.headers['content-type'] ?? '')) {
          problems.push(`${path} is served as ${given.headers['content-type'] ?? 'nothing in particular'}`);
        }
        return given;
      },
      (error: unknown) => {
        problems.push(`${path} does not answer: ${error instanceof Error ? error.message : String(error)}`);
        return null;
      },
    );
    asked.set(path, answer);
    return answer;
  };
  /** The answer of an address that is to send whoever asks somewhere else: no page, so its headers are not looked over. */
  const hop = (address: string): Promise<Answer | null> => {
    const before = asked.get(address);
    if (before) return before;
    const answer = get(address).catch((error: unknown) => {
      problems.push(`${address} does not answer: ${error instanceof Error ? error.message : String(error)}`);
      return null;
    });
    asked.set(address, answer);
    return answer;
  };
  /** That /admin, with or without its slash, leads to the admin page. */
  const leadsToAdmin = async (path: string): Promise<void> => {
    let answer = await hop(path);
    // The site ends its addresses with a slash, so Vercel sends /admin to /admin/ with a 308 before the redirect
    // to the admin page: two hops today, and one would do as well.
    if (answer && path === '/admin' && REDIRECTS.has(answer.status) && answer.headers.location === '/admin/') answer = await hop('/admin/');
    if (answer === null) return;
    if (!REDIRECTS.has(answer.status)) problems.push(`${path} answers ${answer.status} and does not lead to the admin page`);
    else if (answer.headers.location !== admin) problems.push(`${path} leads to ${answer.headers.location ?? 'nowhere'}, not to the admin page`);
  };
  const toSignIn = (to: string): boolean => to === SIGN_IN || to.startsWith(`${SIGN_IN}?`);
  /**
   * That an address of the admin page is closed to whoever has not signed in. This asks without signing in, so
   * anything but a way to Vercel's sign-in means that it may be open to the world.
   */
  const isClosed = async (address: string): Promise<void> => {
    const answer = await hop(address);
    if (answer === null) return;
    const to = answer.headers.location ?? '';
    if (!REDIRECTS.has(answer.status)) {
      problems.push(`${address} answers ${answer.status} to somebody who has not signed in: it may be open to anyone`);
    } else if (!toSignIn(to)) {
      problems.push(`${address} sends somebody who has not signed in to ${to || 'nowhere'}, not to Vercel's sign-in`);
    }
  };
  /**
   * That the short name is still the admin project's and closed: the same answer as at the long address. A name
   * that the project has let go of is free for somebody else to take, and one that answers may show the page, or
   * a stranger's.
   */
  const shortNameIsClosed = async (): Promise<void> => {
    const answer = await hop(adminDomain);
    if (answer === null) return;
    const to = answer.headers.location ?? '';
    const redirected = REDIRECTS.has(answer.status);
    if (redirected && toSignIn(to)) return;
    if (answer.status >= 200 && answer.status < 300) {
      problems.push(
        `${adminDomain}: the admin page's short name answers without a sign-in: open the project's Settings, Deployment Protection, and set Vercel Authentication to All Deployments, or take the domain off`,
      );
    } else if (answer.status === 404) {
      problems.push(`${adminDomain}: the short name is no longer the project's: somebody else can take it; add it back under Settings, Domains`);
    } else {
      const said = redirected ? `sends somebody who has not signed in to ${to || 'nowhere'}` : `answers ${answer.status}`;
      problems.push(`${adminDomain} ${said}, not the way to Vercel's sign-in: look at the project's Settings, Domains`);
    }
  };
  /** The path of an address on the site itself. Undefined, and noted, for one that leads elsewhere. */
  const ownPath = (address: string, where: string): string | undefined => {
    const url = URL.parse(address);
    if (url?.origin === origin) return url.pathname;
    problems.push(`${where} leads to ${address}, which is not on this site`);
    return undefined;
  };
  const ownPaths = (addresses: readonly string[], where: string): string[] =>
    addresses.flatMap((address) => ownPath(address, where) ?? []);

  const robots = await ask('/robots.txt', /^text\/plain/);
  if (robots && !robots.text.includes(`Sitemap: ${origin}/sitemap-index.xml`)) problems.push('/robots.txt does not name the sitemap');
  if (robots && /^Disallow:\s*\/\s*$/im.test(robots.text)) problems.push('/robots.txt turns every robot away');

  const index = await ask('/sitemap-index.xml', /xml/);
  const maps = await Promise.all(ownPaths(locations(index?.text ?? ''), '/sitemap-index.xml').map((path) => ask(path, /xml/)));
  const paths = ownPaths(locations(maps.map((map) => map?.text ?? '').join('')), 'the sitemap');
  if (!paths.includes('/')) problems.push('the sitemap does not list the home page');

  const forAssistants = await ask('/llms.txt', /^text\/plain/);
  const links = linksByHeading(forAssistants?.text ?? '');
  const toolPaths = new Set(ownPaths(links.get('Tools') ?? [], '/llms.txt'));
  if (forAssistants && toolPaths.size === 0) problems.push('/llms.txt lists no tools');
  const linked = ownPaths([...links.values()].flat(), '/llms.txt');
  await Promise.all(linked.map((path) => ask(path, /^text\//)));
  for (const path of linked) {
    // What ends in a slash is a page, and the sitemap has every page: this is what notices one that it lost.
    if (path.endsWith('/') && !paths.includes(path)) problems.push(`the sitemap does not list ${path}, which /llms.txt leads to`);
  }

  const pages = await Promise.all(
    paths.map(async (path) => {
      const answer = await ask(path, /^text\/html/);
      if (answer === null) return [];
      const page = readPage(answer.text);
      const address = `${origin}${path}`;
      problems.push(...pageProblems(path, address, page, answer), ...dataProblems(path, address, page, toolPaths));
      if (page.assets.length === 0) problems.push(`${path} asks for no script, style or font at all`);
      const picture = ownPath(page.shared.picture, `the picture of ${path}`);
      await Promise.all([
        picture && ask(picture, /^image\//),
        ...page.assets.map((asset) => ask(asset, asset.endsWith('.js') ? /javascript/ : asset.endsWith('.css') ? /^text\/css/ : /font/)),
      ]);
      return [{ path, page }];
    }),
  );
  const read = pages.flat();
  problems.push(...repeated('title', read.map(({ path, page }) => [path, page.title])));
  problems.push(...repeated('description', read.map(({ path, page }) => [path, page.description])));

  await Promise.all(
    samples.map(async ({ name, size }) => {
      const path = `/samples/${encodeURIComponent(name)}`;
      const answer = await ask(path, /./);
      if (answer === null) return;
      if (!/noindex/.test(answer.headers['x-robots-tag'] ?? '')) problems.push(`${path} may turn up in search results`);
      if (answer.size !== size) problems.push(`${path} has ${answer.size} bytes, where the repository has ${size}`);
    }),
  );
  await ask('/country.txt', /^text\/plain/);
  // The page, and one of its functions: a protection that lets one through is as bad as none.
  await Promise.all([leadsToAdmin('/admin'), leadsToAdmin('/admin/'), isClosed(admin), isClosed(`${admin}api/stats`), shortNameIsClosed()]);

  const missing = await ask(NO_SUCH_PAGE, /^text\/html/, 404);
  if (missing && !/noindex/.test(readPage(missing.text).robots)) problems.push('the page for an unknown address may turn up in search results');

  return { pages: paths.length, answers: asked.size, problems: [...new Set(problems)] };
}
