/** Where the live site is. On the day it gets a domain of its own, this is the one line of `ops/` to change. */
export const LIVE = new URL(process.env.LIVE_URL || 'https://hushclerk.vercel.app');

/**
 * The owner's admin page: a Vercel project of its own without a public domain, behind Vercel's sign-in. The
 * site's /admin leads to it (site/vercel.json). See admin/ and the README's "The admin page".
 */
export const ADMIN = 'https://hushclerk-admin-surendras-projects-33d37bc6.vercel.app/';
/**
 * The public address that Vercel would give the admin project by itself. Nothing may answer there: were it the
 * project's, it would be a domain of it.
 */
export const ADMIN_DOMAIN = 'https://hushclerk-admin.vercel.app/';
