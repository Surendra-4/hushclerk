/**
 * Whether the site counts its page views, from PUBLIC_ANALYTICS at build time. "vercel" has Vercel Web
 * Analytics count them, which only a site hosted by Vercel can use, and only once it is switched on for the
 * project. With anything else, or nothing, no page has the script, and the privacy page says nothing of it.
 */
export const countsPageViews: boolean = import.meta.env.PUBLIC_ANALYTICS === 'vercel';
