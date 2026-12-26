import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { checkPageViews } from './page-views-check';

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
    expect(privacy.counting?.items.join(' ')).toContain('Web Analytics');
  });

  it.each([undefined, ''])('leaves both out when it is %j', async (value) => {
    const { countsPageViews, privacy } = await builtWith(value);
    expect(countsPageViews).toBe(false);
    expect(JSON.stringify(privacy)).not.toMatch(/Web Analytics|counted|page view/);
  });

  it.each([undefined, 'vercel'])('leaves the page saying whose server answers when it is %j', async (value) => {
    const { privacy } = await builtWith(value);
    expect(privacy.boundary.items[0]).toContain('belongs to Vercel');
  });

  it('stops the build when it holds anything else, so that a slip does not pass for a no', () => {
    const build = (value?: string) => (): void => checkPageViews({ PUBLIC_ANALYTICS: value });
    for (const wrong of ['1', 'true', 'Vercel', 'vercel ', 'off']) {
      expect(build(wrong), wrong).toThrow(`PUBLIC_ANALYTICS is ${JSON.stringify(wrong)}`);
    }
    for (const right of ['vercel', '', undefined]) expect(build(right), right).not.toThrow();
  });
});
