/**
 * How often figures are asked for, and when the asking stops: the numbers of the page and of the function, in one
 * place. Each question costs a share of the team's daily allowance, whose size Vercel does not say, so the page
 * asks seldom, and only while somebody is there.
 */

export const MINUTE = 60_000;
/** "Live now" and the last hour. */
export const LIVE_EVERY = MINUTE;
/** Everything else that is about visitors. */
export const WHOLE_EVERY = 10 * MINUTE;
/** With no sign of the owner for this long (pointer, key, scroll, focus), nothing more is asked until there is one. */
export const IDLE_AFTER = 10 * MINUTE;
/** A window that has lost focus is asked for no longer than this. */
export const BLURRED_AFTER = MINUTE;
/** The health of the public site, which costs none of the allowance. */
export const HEALTH_EVERY = 5 * MINUTE;
/** After Vercel refuses the token, it is not asked again for this long. */
export const REFUSED_WAIT = 10 * MINUTE;
