import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/** The setting and the privacy page as a build with `value` has them. */
async function builtWith(value: string | undefined) {
  vi.stubEnv('PUBLIC_ANALYTICS', value);
  const [{ countsPageViews }, { privacy }] = await Promise.all([import('./page-views'), import('../content/privacy')]);
  return { countsPageViews, privacy };
}

describe('the setting that has page views counted', () => {
  beforeEach(() => vi.resetModules());
  afterEach(() => vi.unstubAllEnvs());

  it('switches the counting on together with the words about it', async () => {
    const { countsPageViews, privacy } = await builtWith('vercel');
    expect(countsPageViews).toBe(true);
    expect(privacy.counting?.items.join(' ')).toContain('Vercel');
  });

  it.each([undefined, '', '1', 'Vercel', 'true'])('leaves both out when it is %j', async (value) => {
    const { countsPageViews, privacy } = await builtWith(value);
    expect(countsPageViews).toBe(false);
    expect(JSON.stringify(privacy)).not.toMatch(/Vercel|counted/);
  });
});
