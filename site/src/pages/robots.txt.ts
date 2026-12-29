import type { APIRoute } from 'astro';
import { absoluteUrl } from '../config/site';

/**
 * Tells search engines that every page may be read, and where the sitemap is. /admin is not a page: it leads to
 * the owner's admin page, which asks for a sign-in, and no search engine is to follow it there.
 */
export const GET: APIRoute = () =>
  new Response(`User-agent: *\nAllow: /\nDisallow: /admin\n\nSitemap: ${absoluteUrl('/sitemap-index.xml')}\n`, {
    headers: { 'Content-Type': 'text/plain; charset=utf-8' },
  });
