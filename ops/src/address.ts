/** Where the live site is. On the day it gets a domain of its own, this is the one line of `ops/` to change. */
export const LIVE = new URL(process.env.LIVE_URL || 'https://hushclerk.vercel.app');

/**
 * The owner's admin page: a Vercel project of its own, behind Vercel's sign-in. The site's /admin leads to it
 * (site/vercel.json). See admin/ and the README's "The admin page".
 */
export const ADMIN = 'https://hushclerk-admin-surendras-projects-33d37bc6.vercel.app/';
/**
 * The project's one domain, a short name that is kept only so that nobody else can take it. It stands behind the
 * sign-in like the address above.
 */
export const ADMIN_DOMAIN = 'https://hushclerk-admin.vercel.app/';
