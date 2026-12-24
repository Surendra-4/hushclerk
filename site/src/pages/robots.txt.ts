import type { APIRoute } from 'astro';
import { site } from '../config/site';

/** Tells search engines that every page may be read, and where the sitemap is. */
export const GET: APIRoute = () =>
  new Response(`User-agent: *\nAllow: /\n\nSitemap: ${new URL('/sitemap-index.xml', site.url).href}\n`, {
    headers: { 'Content-Type': 'text/plain; charset=utf-8' },
  });
