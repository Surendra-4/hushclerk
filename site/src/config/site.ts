/** Facts about the site as a whole. Pages and components read them here and nowhere else. */
export const site = {
  name: 'Hushclerk',
  /**
   * Canonical origin, from the `site` option in astro.config.ts: the SITE_URL environment variable
   * at build time, or a placeholder until a domain is chosen.
   */
  url: import.meta.env.SITE,
  /**
   * Base64 SPKI key that license keys are verified against, from PUBLIC_LICENSE_PUBLIC_KEY at build
   * time. Empty when unset: paid unlocks are then unavailable, and no other key stands in for it.
   */
  licensePublicKey: import.meta.env.PUBLIC_LICENSE_PUBLIC_KEY ?? '',
} as const;

/** The whole address of a page or a file of the site, for what is read away from it. */
export function absoluteUrl(path: string): string {
  return new URL(path, site.url).href;
}
