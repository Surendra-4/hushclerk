/**
 * Stops the build when PUBLIC_ANALYTICS holds a word the site does not know. A slip of the hand would
 * otherwise leave the page views uncounted, and nothing would say so.
 */
export function checkPageViews(settings: Readonly<Record<string, unknown>>): void {
  const value = settings.PUBLIC_ANALYTICS;
  if (value === undefined || value === '' || value === 'vercel') return;
  throw new Error(
    `PUBLIC_ANALYTICS is ${JSON.stringify(value)}, which means nothing here. ` +
      'Set it to vercel to have Vercel Web Analytics count the page views, or leave it out to have none counted.',
  );
}
