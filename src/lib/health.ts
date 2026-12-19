/** Optional, opt-in link check. All requests go from the user's browser. */

export type LinkStatus = 'checking' | 'ok' | 'unreachable' | 'skipped';

export interface CheckTarget {
  id: string;
  url: string;
}

export interface CheckOptions {
  /** Milliseconds before one request is given up. */
  timeoutMs?: number;
  /** Injectable for tests. Defaults to the browser's fetch. */
  fetchImpl?: typeof fetch;
  /** Stops the run when aborted. */
  signal?: AbortSignal;
}

/** Only http and https links can be checked. */
export function isCheckableUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

/**
 * Checks one link with an opaque GET request. The browser hides the status
 * code in this mode, so "ok" only means the request completed. A network or
 * DNS failure counts as "unreachable".
 */
export async function checkLink(url: string, options: CheckOptions = {}): Promise<'ok' | 'unreachable'> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const timeoutMs = options.timeoutMs ?? 9000;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const onOuterAbort = () => controller.abort();
  options.signal?.addEventListener('abort', onOuterAbort);
  try {
    await fetchImpl(url, {
      method: 'GET',
      mode: 'no-cors',
      cache: 'no-store',
      redirect: 'follow',
      signal: controller.signal,
    });
    return 'ok';
  } catch {
    return 'unreachable';
  } finally {
    clearTimeout(timer);
    options.signal?.removeEventListener('abort', onOuterAbort);
  }
}

/** Checks many links with a small pool of parallel requests. */
export async function checkLinks(
  targets: CheckTarget[],
  onResult: (id: string, status: 'ok' | 'unreachable') => void,
  options: CheckOptions & { concurrency?: number } = {},
): Promise<void> {
  if (targets.length === 0) return;
  const concurrency = Math.max(1, Math.min(options.concurrency ?? 6, targets.length));
  let next = 0;
  const worker = async () => {
    while (next < targets.length) {
      if (options.signal?.aborted) return;
      const target = targets[next];
      next += 1;
      const status = await checkLink(target.url, options);
      if (options.signal?.aborted) return;
      onResult(target.id, status);
    }
  };
  await Promise.all(Array.from({ length: concurrency }, () => worker()));
}
