type TokenStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

const KEY = 'pr-palace:github-token';

/**
 * Keeps the access token for this tab only. Pass `sessionStorage`, never `localStorage`.
 * Without storage the token lives in memory until the page is left.
 */
export class TokenStore {
  readonly #storage: TokenStorage | null;
  #token: string | null = null;

  constructor(storage: TokenStorage | null) {
    this.#storage = storage;
    try {
      this.#token = storage?.getItem(KEY) ?? null;
    } catch {
      // Blocked storage: start without a token.
    }
  }

  readonly get = (): string | null => this.#token;

  /** Returns false, without keeping anything, if this can't be a token. */
  set(input: string): boolean {
    const token = input.trim();
    // Other characters are not allowed in a header, and `fetch` would throw.
    if (!/^[\x21-\x7e]{20,}$/.test(token)) return false;
    this.#token = token;
    try {
      this.#storage?.setItem(KEY, token);
    } catch {
      // Kept in memory instead.
    }
    return true;
  }

  clear(): void {
    this.#token = null;
    try {
      this.#storage?.removeItem(KEY);
    } catch {
      // Nothing was stored.
    }
  }
}
