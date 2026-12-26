/**
 * What the live site is held to: one page of each kind, on the slow phone and slow network that
 * Lighthouse plays by default.
 *
 * On 26 December 2026 every page scored 100 throughout, three times out of three, except that the tool
 * page had 95 for accessibility and that one of the three runs of the home page had 88 for speed. The
 * pages weighed 116,022, 451,895, 116,377 and 120,874 bytes.
 */
export const pages = [
  { name: 'home', path: '/', bytes: 135_000 },
  { name: 'tool', path: '/batch-replace/', bytes: 500_000 },
  { name: 'guide', path: '/compare-xer-files/', bytes: 135_000 },
  { name: 'pricing', path: '/pricing/', bytes: 140_000 },
] as const;

/** The lowest score that passes, out of 100. Speed gets the widest margin: it is the one score that chance moves. */
export const lowest = {
  performance: 90,
  accessibility: 95,
  'best-practices': 95,
  seo: 95,
} as const;

export type Category = keyof typeof lowest;
