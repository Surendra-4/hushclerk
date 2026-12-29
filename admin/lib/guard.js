/**
 * What every function of the admin page does before and around its work.
 *
 * The page is kept private by Vercel's own sign-in, set to cover every address of the project. Should that
 * setting ever leave a domain out, the functions still answer under the generated addresses alone: any other
 * name, the short one the project keeps included, gets a 404 with nothing in it, and no figures.
 */

/** The stable address of the project, and the ones Vercel makes for each deployment and branch. */
const HOSTS = /^hushclerk-admin-(?:[a-z0-9-]+-)?surendras-projects-33d37bc6\.vercel\.app$/;

/** @param {string} host */
export const isAdminHost = (host) => HOSTS.test(host.toLowerCase());

/** Sent with every answer: nothing may keep it, and no search engine may list it. */
const ALWAYS = { 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' };

/**
 * An answer without a body.
 * @param {number} status
 * @param {Record<string, string>} [headers]
 */
export const nothing = (status, headers = {}) => new Response(null, { status, headers: { ...ALWAYS, ...headers } });

/**
 * @param {unknown} body
 * @param {number} [status]
 * @param {Record<string, string>} [headers]
 */
export const json = (body, status = 200, headers = {}) =>
  new Response(JSON.stringify(body), { status, headers: { ...ALWAYS, 'Content-Type': 'application/json; charset=utf-8', ...headers } });

/**
 * The address a request was made to. The base is there for a runtime that hands over the path alone.
 * @param {Request} request
 */
export const addressOf = (request) => new URL(request.url, 'http://unknown.invalid');

/**
 * `answer`, but only for a GET under one of the admin page's own addresses. `allowHost` is there for the test
 * server on a developer's machine (scripts/dev-server.mjs): the functions Vercel runs pass nothing, and no
 * setting of the project can change what they allow.
 *
 * @param {(request: Request) => Promise<Response>} answer
 * @param {(host: string) => boolean} [allowHost]
 * @returns {(request: Request) => Promise<Response>}
 */
export function guarded(answer, allowHost = isAdminHost) {
  return async (request) => {
    // By the Host header alone, which is what Vercel routes a request by. A request without one gets nothing.
    const host = request.headers.get('host');
    if (host === null || !allowHost(host)) return nothing(404);
    if (request.method !== 'GET') return nothing(405, { Allow: 'GET' });
    try {
      return await answer(request);
    } catch {
      // Nothing of the error goes out, and nothing of it is logged: it could hold what was sent upstream.
      return json({ error: { code: 'internal', message: 'The function failed.' } }, 500);
    }
  };
}
