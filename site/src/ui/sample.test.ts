import { afterEach, describe, expect, it, vi } from 'vitest';
import { fetchSample, sampleUrl } from './sample';

describe('sampleUrl', () => {
  it('is an address on the site itself, whatever is in the name of the file', () => {
    const origin = 'https://hushclerk.example';
    for (const name of ['Sample schedule.xer', 'A & B, 50%?.pdf', '//elsewhere.example/x#y']) {
      const { origin: asked, pathname, search, hash } = new URL(sampleUrl(name), origin);
      expect(asked).toBe(origin);
      expect(decodeURIComponent(pathname)).toBe(`/samples/${name}`);
      expect(search + hash).toBe('');
    }
  });
});

describe('fetchSample', () => {
  const answer = (body: string, init: ResponseInit): void => {
    vi.stubGlobal('fetch', async () => new Response(body, init));
  };
  const fetched = (): Promise<File> => fetchSample('Sample schedule.xer', new AbortController().signal);
  afterEach(() => vi.unstubAllGlobals());

  it('gives the file under its own name, whatever type the host calls it', async () => {
    for (const type of ['application/octet-stream', 'text/plain; charset=utf-8']) {
      answer('ERMHDR', { headers: { 'content-type': type } });
      const file = await fetched();
      expect([file.name, await file.text()]).toEqual(['Sample schedule.xer', 'ERMHDR']);
    }
  });

  it('turns down an answer that is not the file: an error, or a web page that says all is well', async () => {
    answer('Not found', { status: 404 });
    await expect(fetched()).rejects.toThrow('404');
    for (const type of ['text/html', 'Text/HTML; charset=utf-8']) {
      answer('<title>Sign in to the network</title>', { headers: { 'content-type': type } });
      await expect(fetched()).rejects.toThrow('a web page');
    }
  });
});
