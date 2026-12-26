/** Where the live site is. On the day it gets a domain of its own, this is the one line of `ops/` to change. */
export const LIVE = new URL(process.env.LIVE_URL || 'https://hushclerk.vercel.app');
