import { describe, it, expect, vi } from 'vitest';
import { postJson } from '../src/llm/client.js';

describe('llm client postJson retry handling', () => {
  it('retries on 500 status and succeeds when upstream recovers', async () => {
    let calls = 0;
    const originalFetch = globalThis.fetch;
    globalThis.fetch = vi.fn().mockImplementation(async () => {
      calls++;
      if (calls === 1) {
        return {
          ok: false,
          status: 500,
          text: async () => 'Internal Server Error',
        };
      }
      return {
        ok: true,
        status: 200,
        text: async () => JSON.stringify({ result: 'success' }),
      };
    }) as any;

    try {
      const data = await postJson('http://localhost:9999/test', {}, { q: 1 }, { retries: 2, timeoutMs: 5000 });
      expect(data).toEqual({ result: 'success' });
      expect(calls).toBe(2);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it('retries on network Abort/TypeError and throws after exhausting retries', async () => {
    let calls = 0;
    const originalFetch = globalThis.fetch;
    globalThis.fetch = vi.fn().mockImplementation(async () => {
      calls++;
      throw new TypeError('fetch failed: network error');
    }) as any;

    try {
      await expect(
        postJson('http://localhost:9999/test', {}, { q: 1 }, { retries: 1, timeoutMs: 5000 }),
      ).rejects.toThrow(/network error after retries/);
      expect(calls).toBe(2);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});
