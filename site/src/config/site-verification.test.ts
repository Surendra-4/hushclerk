import { afterEach, describe, expect, it, vi } from 'vitest';
import { routes } from './routes';
import { checkSiteVerification, siteVerification } from './site-verification';

const CODE = 'aB3-_dEf0123456789';

describe('the code for Search Console', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('is on the home page and on no other when it is set', () => {
    vi.stubEnv('PUBLIC_GOOGLE_SITE_VERIFICATION', CODE);
    expect(siteVerification('/')).toBe(CODE);
    expect([...routes, '/404/'].filter((path) => siteVerification(path) !== undefined)).toEqual(['/']);
  });

  it.each([undefined, ''])('is nowhere when the setting is %j', (value) => {
    vi.stubEnv('PUBLIC_GOOGLE_SITE_VERIFICATION', value);
    expect(siteVerification('/')).toBeUndefined();
  });

  it('stops the build when it holds anything but letters, digits, - and _', () => {
    const build = (value?: string) => (): void => checkSiteVerification({ PUBLIC_GOOGLE_SITE_VERIFICATION: value });
    for (const wrong of [`<meta name="google-site-verification" content="${CODE}" />`, `google-site-verification=${CODE}`, `${CODE} `, `${CODE}\n`, 'é']) {
      expect(build(wrong), wrong).toThrow('PUBLIC_GOOGLE_SITE_VERIFICATION may hold only');
    }
    for (const right of [CODE, '', undefined]) expect(build(right), right).not.toThrow();
  });
});
