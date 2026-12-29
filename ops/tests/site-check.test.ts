import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ADMIN, ADMIN_DOMAIN } from '../src/address.ts';
import { checkSite } from '../src/site-check.ts';
import type { Answer, HeaderRule } from '../src/site-check.ts';

/**
 * What the live site answered on 26 December 2026: four of its pages, cut down to what the check reads. The
 * answers of /admin, of the admin page and its function, and of its short name, were written by hand before
 * that page was first published.
 */
const saved = readFileSync(new URL('live-answers.json', import.meta.url), 'utf8');
type Saved = Omit<Answer, 'setsCookie'> & { setsCookie?: boolean };

const origin = 'https://hushclerk.vercel.app';
const rules: HeaderRule[] = [
  { source: '/(.*)', headers: [{ key: 'X-Content-Type-Options', value: 'nosniff' }] },
  { source: '/_astro/(.*)', headers: [{ key: 'Cache-Control', value: 'public, max-age=31536000, immutable' }] },
  { source: '/llms.txt', headers: [{ key: 'Content-Type', value: 'text/plain; charset=utf-8' }] },
  { source: '/samples/(.*)', headers: [{ key: 'X-Robots-Tag', value: 'noindex' }] },
  { source: '/country.txt', has: [], headers: [{ key: 'X-Country', value: ':country' }] },
];
const samples = [
  { name: 'Sample agreement.docx', size: 3838 },
  { name: 'NOTICE.txt', size: 706 },
];

/** The problems found on the site as it was saved, after `change` has been made to its answers. */
async function problemsAfter(change: (answers: Record<string, Saved>) => void): Promise<string[]> {
  const answers = JSON.parse(saved) as Record<string, Saved>;
  change(answers);
  const get = async (path: string): Promise<Answer> => {
    const answer = answers[path];
    if (answer === undefined) return { ...answers['/no-such-page-for-the-live-check/'], setsCookie: false };
    return { setsCookie: false, ...answer };
  };
  return (await checkSite(get, { origin, rules, samples, admin: ADMIN, adminDomain: ADMIN_DOMAIN })).problems;
}

/** A change to the text of one answer. The words it replaces have to be there, or the test would prove nothing. */
const edit = (path: string, from: string | RegExp, to: string) => (answers: Record<string, Saved>) => {
  const { text } = answers[path];
  answers[path].text = text.replace(from, to);
  expect(answers[path].text, `${path} without ${String(from)}`).not.toBe(text);
};

describe('the check of the live site', () => {
  it('finds nothing wrong with the site as it was, and looks at all of it', async () => {
    const answers = JSON.parse(saved) as Record<string, Saved>;
    const asked: string[] = [];
    const get = async (path: string): Promise<Answer> => {
      asked.push(path);
      return { setsCookie: false, ...answers[path] };
    };
    expect(await checkSite(get, { origin, rules, samples, admin: ADMIN, adminDomain: ADMIN_DOMAIN })).toEqual({ pages: 4, answers: Object.keys(answers).length, problems: [] });
    expect(asked.toSorted()).toEqual(Object.keys(answers).toSorted());
  });

  it.each<[what: string, change: (answers: Record<string, Saved>) => void, problem: string]>([
    ['a page that is gone', (a) => delete a['/pricing/'], '/pricing/ answers 404'],
    ['a page that fails', (a) => (a['/'].status = 500), '/ answers 500'],
    ['a page without a title', edit('/pricing/', /<title>[^<]*/, '<title>'), '/pricing/ has no title'],
    ['a page without a description', edit('/pricing/', /<meta name="description"[^>]*>/, ''), '/pricing/ has no description'],
    [
      'the title of another page',
      (a) => (a['/pricing/'].text = a['/pricing/'].text.replaceAll('Hushclerk pricing: what is free and what is paid', 'Office file tools that upload nothing | Hushclerk')),
      '/ and /pricing/ have the same title',
    ],
    ['the address of another site', edit('/', `rel="canonical" href="${origin}/"`, 'rel="canonical" href="https://hushclerk.example/"'), `/ names https://hushclerk.example/ as its own, not ${origin}/`],
    ['a page without an address of its own', edit('/', /<link rel="canonical"[^>]*>/, ''), `/ names no address as its own, not ${origin}/`],
    ['a page kept out of search results by its text', edit('/', '</head>', '<meta name="robots" content="noindex"></head>'), '/ is kept out of search results'],
    ['a page kept out of search results by a header', (a) => (a['/'].headers['x-robots-tag'] = 'noindex'), '/ is kept out of search results'],
    ['a page that browsers keep', (a) => (a['/'].headers['cache-control'] = 'public, max-age=86400'), '/ may be shown from a cache after a deployment: public, max-age=86400'],
    ['structured data that is cut off', edit('/pricing/', '</script>', ',</script>'), '/pricing/ has structured data that does not parse'],
    ['a tool that does not say it is one', edit('/batch-replace/', '"@type":"WebApplication"', '"@type":"Thing"'), '/batch-replace/ has no structured data of the type WebApplication'],
    ['a home page that does not say whose it is', edit('/', '"@type":"Organization"', '"@type":"Thing"'), '/ has no structured data of the type Organization'],
    ['questions that are not in the data', edit('/pricing/', '"@type":"FAQPage"', '"@type":"WebPage"'), '/pricing/ has no structured data of the type FAQPage'],
    ['a script that is missing', (a) => delete a['/_astro/client.B--7L37k.js'], '/_astro/client.B--7L37k.js answers 404'],
    ['a script served as a page', (a) => (a['/_astro/client.B--7L37k.js'].headers['content-type'] = 'text/html'), '/_astro/client.B--7L37k.js is served as text/html'],
    [
      'a style that is fetched anew each time',
      (a) => (a['/_astro/pricing.B7NW4clE.css'].headers['cache-control'] = 'public, max-age=0'),
      '/_astro/pricing.B7NW4clE.css says cache-control: public, max-age=0, where vercel.json has public, max-age=31536000, immutable',
    ],
    ['a sharing picture that is missing', (a) => delete a['/og/pricing.png'], '/og/pricing.png answers 404'],
    ['a security header that is gone', (a) => delete a['/pricing/'].headers['content-security-policy'], '/pricing/ comes without the header content-security-policy'],
    ['a security header that is gone, and in vercel.json', (a) => delete a['/pricing/'].headers['x-content-type-options'], '/pricing/ comes without the header x-content-type-options'],
    ['a cookie', (a) => (a['/pricing/'].setsCookie = true), '/pricing/ sets a cookie'],
    ['a sample that search engines may show', (a) => delete a['/samples/NOTICE.txt'].headers['x-robots-tag'], '/samples/NOTICE.txt may turn up in search results'],
    ['a sample cut short', (a) => (a['/samples/NOTICE.txt'].size = 700), '/samples/NOTICE.txt has 700 bytes, where the repository has 706'],
    ['a visitor whose country is not known', (a) => delete a['/country.txt'].headers['x-country'], '/country.txt says x-country: nothing, where vercel.json has :country'],
    ['robots turned away', edit('/robots.txt', 'Allow: /', 'Disallow: /'), '/robots.txt turns every robot away'],
    ['robots not told of the sitemap', edit('/robots.txt', /Sitemap:.*/, ''), '/robots.txt does not name the sitemap'],
    ['a sitemap that lost a page', edit('/sitemap-0.xml', /<url><loc>[^<]*\/pricing\/<.*?<\/url>/, ''), 'the sitemap does not list /pricing/, which /llms.txt leads to'],
    ['a sitemap of another site', edit('/sitemap-0.xml', `${origin}/pricing/`, 'https://hushclerk.example/pricing/'), 'the sitemap leads to https://hushclerk.example/pricing/, which is not on this site'],
    ['an empty sitemap', edit('/sitemap-0.xml', /<url>.*<\/url>/, ''), 'the sitemap does not list the home page'],
    ['a link in llms.txt that leads nowhere', edit('/llms.txt', `${origin}/pricing.md`, `${origin}/prices.md`), '/prices.md answers 404'],
    ['an unknown address answered as if there were a page', (a) => (a['/no-such-page-for-the-live-check/'].status = 200), '/no-such-page-for-the-live-check/ answers 200, not 404'],
    ['an error page that search engines may show', edit('/no-such-page-for-the-live-check/', 'noindex', 'all'), 'the page for an unknown address may turn up in search results'],
    [
      'an admin page that anyone can read',
      (a) => (a[ADMIN] = { status: 200, headers: { 'content-type': 'text/html; charset=utf-8' }, size: 34, text: '<title>Hushclerk admin</title>' }),
      `${ADMIN} answers 200 to somebody who has not signed in: it may be open to anyone`,
    ],
    ['an admin page that is not there', (a) => delete a[ADMIN], `${ADMIN} answers 404 to somebody who has not signed in: it may be open to anyone`],
    [
      'an admin page that sends visitors elsewhere than to sign in',
      (a) => (a[ADMIN].headers.location = 'https://vercel.com.example.com/sso-api?url=x'),
      `${ADMIN} sends somebody who has not signed in to https://vercel.com.example.com/sso-api?url=x, not to Vercel's sign-in`,
    ],
    [
      'an address of the sign-in that only starts like it',
      (a) => (a[ADMIN].headers.location = 'https://vercel.com/sso-api-of-somebody-else'),
      `${ADMIN} sends somebody who has not signed in to https://vercel.com/sso-api-of-somebody-else, not to Vercel's sign-in`,
    ],
    ['/admin/ that is not sent on', (a) => (a['/admin/'] = { status: 404, headers: {}, size: 0, text: '' }), '/admin/ answers 404 and does not lead to the admin page'],
    ['/admin that is not sent on', (a) => delete a['/admin'], '/admin answers 404 and does not lead to the admin page'],
    [
      'a function of the admin page that anyone can call',
      (a) => (a[`${ADMIN}api/stats`] = { status: 200, headers: { 'content-type': 'application/json' }, size: 2, text: '{}' }),
      `${ADMIN}api/stats answers 200 to somebody who has not signed in: it may be open to anyone`,
    ],
    [
      'a short name that answers without a sign-in',
      (a) => (a[ADMIN_DOMAIN] = { status: 200, headers: { 'content-type': 'text/html' }, size: 2, text: 'ok' }),
      `${ADMIN_DOMAIN}: the admin page's short name answers without a sign-in: open the project's Settings, Deployment Protection, and set Vercel Authentication to All Deployments, or take the domain off`,
    ],
    [
      'a short name that the project has let go of',
      (a) => delete a[ADMIN_DOMAIN],
      `${ADMIN_DOMAIN}: the short name is no longer the project's: somebody else can take it; add it back under Settings, Domains`,
    ],
    [
      'a short name that sends to somebody else',
      (a) => (a[ADMIN_DOMAIN].headers.location = 'https://vercel.com.example.com/sso-api?url=x'),
      `${ADMIN_DOMAIN} sends somebody who has not signed in to https://vercel.com.example.com/sso-api?url=x, not the way to Vercel's sign-in: look at the project's Settings, Domains`,
    ],
    [
      'a short name that answers something else',
      (a) => (a[ADMIN_DOMAIN] = { status: 403, headers: {}, size: 0, text: '' }),
      `${ADMIN_DOMAIN} answers 403, not the way to Vercel's sign-in: look at the project's Settings, Domains`,
    ],
    [
      '/admin that leads to another address',
      (a) => (a['/admin/'].headers.location = 'https://hushclerk-admin.vercel.app/'),
      '/admin leads to https://hushclerk-admin.vercel.app/, not to the admin page',
    ],
  ])('notices %s', async (_what, change, problem) => {
    expect(await problemsAfter((answers) => void change(answers))).toContain(problem);
  });

  it('says of a site that is down that it does not answer, and does not break off', async () => {
    const down = (): Promise<Answer> => Promise.reject(new Error('fetch failed'));
    const { problems } = await checkSite(down, { origin, rules, samples, admin: ADMIN, adminDomain: ADMIN_DOMAIN });
    expect(problems).toContain('/robots.txt does not answer: fetch failed');
    expect(problems).toContain('the sitemap does not list the home page');
  });

  it('understands every rule of vercel.json: a whole path, or the start of one', () => {
    const { headers } = JSON.parse(readFileSync(new URL('../../site/vercel.json', import.meta.url), 'utf8')) as { headers: HeaderRule[] };
    for (const { source } of headers) expect(source).toMatch(/^\/(?:[\w./-]*\/)?(?:[\w.-]+|\(\.\*\))$/);
  });
});
