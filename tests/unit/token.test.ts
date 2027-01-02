import { describe, expect, it } from 'vitest';
import { TokenStore } from '../../src/providers/github/token';

const TOKEN = 'github_pat_0123456789abcdef';

function storage() {
  const values = new Map<string, string>();
  return {
    values,
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => void values.set(key, value),
    removeItem: (key: string) => void values.delete(key),
  };
}

describe('TokenStore', () => {
  it('survives a reload of the tab and can be cleared', () => {
    const session = storage();
    const tokens = new TokenStore(session);
    expect(tokens.get()).toBeNull();
    expect(tokens.set(`  ${TOKEN}\n`)).toBe(true);
    expect(new TokenStore(session).get()).toBe(TOKEN);

    tokens.clear();
    expect(tokens.get()).toBeNull();
    expect(session.values.size).toBe(0);
    expect(new TokenStore(session).get()).toBeNull();
  });

  it.each(['', 'short', 'two words that are long enough', 'github_pat_ünïcödé_0123456789'])(
    'rejects %j and keeps the current token',
    (input) => {
      const tokens = new TokenStore(storage());
      tokens.set(TOKEN);
      expect(tokens.set(input)).toBe(false);
      expect(tokens.get()).toBe(TOKEN);
    },
  );

  it('works from memory when storage is missing or blocked', () => {
    const blocked = () => {
      throw new Error('blocked');
    };
    for (const session of [null, { getItem: blocked, setItem: blocked, removeItem: blocked }]) {
      const tokens = new TokenStore(session);
      expect(tokens.set(TOKEN)).toBe(true);
      expect(tokens.get()).toBe(TOKEN);
      tokens.clear();
      expect(tokens.get()).toBeNull();
    }
  });
});
