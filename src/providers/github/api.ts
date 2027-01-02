import { LoadError } from '../provider';

const API = 'https://api.github.com';
/** GitHub returns at most 3,000 files for a pull request. */
const MAX_PAGES = 30;

export interface GitHubApi {
  get<T>(path: string, signal?: AbortSignal): Promise<T>;
  /** Loads every page of a list, up to 3,000 items. */
  getAll<T, Item>(
    path: string,
    items: (page: T) => Item[],
    signal?: AbortSignal,
  ): Promise<{ items: Item[]; complete: boolean }>;
}

function rateLimitReset(response: Response): Date | null {
  const retryAfter = Number(response.headers.get('retry-after'));
  if (retryAfter > 0) return new Date(Date.now() + retryAfter * 1000);
  const reset = Number(response.headers.get('x-ratelimit-reset'));
  // The reset time belongs to the hourly limit, so it says nothing about other limits.
  return reset > 0 && response.headers.get('x-ratelimit-remaining') === '0'
    ? new Date(reset * 1000)
    : null;
}

async function toError(response: Response): Promise<LoadError> {
  const { status, headers } = response;
  if (status === 401) return new LoadError('bad-token');
  if (status === 404) return new LoadError('not-found');
  if (status === 403 || status === 429) {
    const limited =
      status === 429 ||
      headers.get('x-ratelimit-remaining') === '0' ||
      headers.has('retry-after') ||
      /rate limit/i.test(await response.text().catch(() => ''));
    return limited
      ? new LoadError('rate-limit', rateLimitReset(response))
      : new LoadError('forbidden');
  }
  return new LoadError('server');
}

const lastPage = (response: Response): number =>
  Number(/[?&]page=(\d+)[^>]*>; rel="last"/.exec(response.headers.get('link') ?? '')?.[1] ?? 1);

export function createGitHubApi(
  getToken: () => string | null,
  fetchFn: typeof fetch = (...args) => fetch(...args),
): GitHubApi {
  async function request<T>(
    path: string,
    signal?: AbortSignal,
  ): Promise<{ body: T; response: Response }> {
    const headers: Record<string, string> = {
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
    };
    const token = getToken();
    if (token) headers.Authorization = `Bearer ${token}`;
    let response: Response;
    try {
      response = await fetchFn(`${API}${path}`, {
        headers,
        signal: signal ?? null,
        credentials: 'omit',
        referrerPolicy: 'no-referrer',
        // Keeps private code out of the disk cache, and shows new pushes at once.
        cache: 'no-store',
      });
    } catch {
      signal?.throwIfAborted();
      throw new LoadError('network');
    }
    if (!response.ok) throw await toError(response);
    try {
      return { body: (await response.json()) as T, response };
    } catch {
      signal?.throwIfAborted();
      throw new LoadError('network');
    }
  }

  return {
    get: async <T>(path: string, signal?: AbortSignal) => (await request<T>(path, signal)).body,
    async getAll<T, Item>(path: string, items: (page: T) => Item[], signal?: AbortSignal) {
      const query = `${path.includes('?') ? '&' : '?'}per_page=100`;
      const page = (number: number) => request<T>(`${path}${query}&page=${number}`, signal);
      const first = await page(1);
      const last = lastPage(first.response);
      const rest = await Promise.all(
        Array.from({ length: Math.min(last, MAX_PAGES) - 1 }, (_, index) => page(index + 2)),
      );
      return {
        items: [first, ...rest].flatMap(({ body }) => items(body)),
        complete: last <= MAX_PAGES,
      };
    },
  };
}
