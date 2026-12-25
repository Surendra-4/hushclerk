/**
 * The code by which Google Search Console knows that whoever asks about the site owns it: the
 * `content` of the tag it gives out, from PUBLIC_GOOGLE_SITE_VERIFICATION at build time. Google reads
 * it on the home page, so no other page carries it. An empty setting counts as not set.
 */
export function siteVerification(path: string): string | undefined {
  const code: unknown = import.meta.env.PUBLIC_GOOGLE_SITE_VERIFICATION;
  return path === '/' && typeof code === 'string' && code !== '' ? code : undefined;
}

/** Stops the build when the code is no code, such as the whole tag it came in. */
export function checkSiteVerification(settings: Readonly<Record<string, unknown>>): void {
  const code = settings.PUBLIC_GOOGLE_SITE_VERIFICATION;
  if (typeof code !== 'string' || /^[A-Za-z0-9_-]*$/.test(code)) return;
  throw new Error(
    'PUBLIC_GOOGLE_SITE_VERIFICATION may hold only letters, digits, "-" and "_". ' +
      'Set it to the text between the quotation marks after "content=" in the tag from Search Console.',
  );
}
