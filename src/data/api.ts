import type { Account } from './store';

export type ListPage = { items: unknown[]; next_cursor: string | null; sync_token: string };

export class HttpError extends Error {
  constructor(readonly status: number) { super(`HTTP ${status}`); }
}
/** No usable answer: offline, timed out, or cut off halfway. */
export class NetworkError extends Error {}

export type ApiOptions = {
  fetch?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
  timeoutMs?: number;
};

const PAGE = 100;
const ATTEMPTS = 5;
const NETWORK_ATTEMPTS = 2;
const LONGEST_WAIT_MS = 30_000;

export function createApi(baseUrl: string, options: ApiOptions = {}) {
  const doFetch = options.fetch ?? fetch;
  const sleep = options.sleep ?? ((ms) => new Promise<void>((done) => setTimeout(done, ms)));
  // Some pages honestly take over four seconds, so the limit is well above that.
  const timeoutMs = options.timeoutMs ?? 15_000;

  async function once(path: string): Promise<any> {
    const abort = new AbortController();
    const timer = setTimeout(() => abort.abort(), timeoutMs);
    try {
      const response = await doFetch(baseUrl + path, { signal: abort.signal });
      if (!response.ok) {
        throw Object.assign(new HttpError(response.status), {
          retryAfter: response.headers.get('Retry-After'),
        });
      }
      return await response.json();
    } catch (error) {
      throw error instanceof HttpError ? error : new NetworkError(String(error));
    } finally {
      clearTimeout(timer);
    }
  }

  async function get(path: string): Promise<any> {
    for (let attempt = 1; ; attempt++) {
      try {
        return await once(path);
      } catch (error) {
        const http = error instanceof HttpError ? error : null;
        const retryable = !http || http.status === 429 || http.status >= 500;
        // Offline should say so quickly; a struggling server deserves more patience.
        if (!retryable || attempt >= (http ? ATTEMPTS : NETWORK_ATTEMPTS)) throw error;
        const wait = retryAfterMs((error as any).retryAfter) ?? 500 * 2 ** (attempt - 1);
        if (wait > LONGEST_WAIT_MS) throw error;
        await sleep(wait);
      }
    }
  }

  async function page(path: string): Promise<ListPage> {
    const body = await get(path);
    if (!Array.isArray(body?.items)) throw new NetworkError('Unexpected response');
    return { ...body, next_cursor: body.next_cursor ?? null };
  }

  const query = (params: Record<string, string | number | null>) =>
    Object.entries(params)
      .filter(([, v]) => v !== null)
      .map(([k, v]) => `${k}=${encodeURIComponent(String(v))}`)
      .join('&');

  return {
    accounts: async (): Promise<Account[]> => (await page('/v1/accounts')).items as Account[],
    list: (cursor: string | null) => page(`/v1/transactions?${query({ limit: PAGE, cursor })}`),
    changes: (since: string, cursor: string | null) =>
      page(`/v1/transactions/changes?${query({ since, limit: PAGE, cursor })}`),
  };
}

export type Api = ReturnType<typeof createApi>;

function retryAfterMs(header: string | null | undefined): number | null {
  if (!header) return null;
  const seconds = Number(header);
  const ms = Number.isFinite(seconds) ? seconds * 1000 : Date.parse(header) - Date.now();
  return Number.isNaN(ms) ? null : Math.max(0, ms);
}
