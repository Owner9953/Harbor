import { describe, expect, it } from 'vitest';
import { checkLink, checkLinks, isCheckableUrl, type CheckTarget } from './health';

function fakeFetch(handler: (url: string, init?: RequestInit) => Promise<Response>): typeof fetch {
  return ((input: RequestInfo | URL, init?: RequestInit) => handler(String(input), init)) as typeof fetch;
}

describe('isCheckableUrl', () => {
  it('accepts http and https links only', () => {
    expect(isCheckableUrl('https://example.com/')).toBe(true);
    expect(isCheckableUrl('http://example.com/a?b=1')).toBe(true);
    expect(isCheckableUrl('javascript:alert(1)')).toBe(false);
    expect(isCheckableUrl('ftp://example.com/')).toBe(false);
    expect(isCheckableUrl('not a url')).toBe(false);
    expect(isCheckableUrl('')).toBe(false);
  });
});

describe('checkLink', () => {
  it('marks a link as ok when the request completes', async () => {
    let seen: RequestInit | undefined;
    const status = await checkLink('https://ok.example/', {
      fetchImpl: fakeFetch(async (_url, init) => {
        seen = init;
        return new Response(null, { status: 200 });
      }),
    });
    expect(status).toBe('ok');
    expect(seen?.method).toBe('GET');
    expect(seen?.mode).toBe('no-cors');
    expect(seen?.cache).toBe('no-store');
  });

  it('marks a link as unreachable when the request fails', async () => {
    const status = await checkLink('https://bad.example/', {
      fetchImpl: fakeFetch(async () => {
        throw new TypeError('Failed to fetch');
      }),
    });
    expect(status).toBe('unreachable');
  });

  it('gives up after the timeout', async () => {
    let aborted = false;
    const status = await checkLink('https://slow.example/', {
      timeoutMs: 10,
      fetchImpl: fakeFetch(
        (_url, init) =>
          new Promise<Response>((_resolve, reject) => {
            init?.signal?.addEventListener('abort', () => {
              aborted = true;
              reject(new Error('aborted'));
            });
          }),
      ),
    });
    expect(status).toBe('unreachable');
    expect(aborted).toBe(true);
  });
});

describe('checkLinks', () => {
  it('reports every result and keeps a small number of requests in flight', async () => {
    const targets: CheckTarget[] = Array.from({ length: 7 }, (_, index) => ({
      id: `b${index}`,
      url: `https://site${index}.example/`,
    }));
    let inFlight = 0;
    let maxInFlight = 0;
    const results = new Map<string, string>();
    await checkLinks(
      targets,
      (id, status) => results.set(id, status),
      {
        concurrency: 2,
        fetchImpl: fakeFetch(async (url) => {
          inFlight += 1;
          maxInFlight = Math.max(maxInFlight, inFlight);
          await new Promise((resolve) => setTimeout(resolve, 2));
          inFlight -= 1;
          if (url.includes('site3')) throw new TypeError('Failed to fetch');
          return new Response(null, { status: 200 });
        }),
      },
    );
    expect(results.size).toBe(7);
    expect(maxInFlight).toBeLessThanOrEqual(2);
    expect(results.get('b0')).toBe('ok');
    expect(results.get('b3')).toBe('unreachable');
    expect(results.get('b6')).toBe('ok');
  });

  it('stops early when the run is cancelled', async () => {
    const controller = new AbortController();
    const targets: CheckTarget[] = Array.from({ length: 5 }, (_, index) => ({
      id: `b${index}`,
      url: `https://site${index}.example/`,
    }));
    const called: string[] = [];
    await checkLinks(
      targets,
      (id) => called.push(id),
      {
        concurrency: 1,
        signal: controller.signal,
        fetchImpl: fakeFetch(async () => {
          controller.abort();
          return new Response(null, { status: 200 });
        }),
      },
    );
    expect(called).toEqual([]);
  });
});
