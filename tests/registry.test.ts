import { describe, it, expect } from 'vitest';
import { loadRegistry, getEntry, visionChain, visionCapable } from '../src/llm/registry.js';

describe('model registry', () => {
  it('loads the seed registry', () => {
    const reg = loadRegistry();
    expect(reg.version).toBe(1);
    expect(reg.entries.length).toBeGreaterThan(20);
  });

  it('finds entries by model and provider', () => {
    const e = getEntry('kimi-k2.6', 'opencode-go');
    expect(e?.wireFormat).toBe('openai-chat');
    expect(visionCapable(e!)).toBe(true);
  });

  it('records glm as text-only', () => {
    const e = getEntry('glm-5.3', 'opencode-go');
    expect(e?.vision).toBe('unsupported');
    expect(e?.failReason).toBe('rejected-by-provider');
  });

  it('records failures honestly (broken fake-vision models)', () => {
    for (const m of ['minimax-m3', 'hy3']) {
      const e = getEntry(m, 'opencode-go');
      expect(e?.vision).toBe('broken');
    }
  });

  it('builds a vision chain with the preferred model first', () => {
    const chain = visionChain('kimi-k2.6', 'opencode-go');
    expect(chain[0].model).toBe('kimi-k2.6');
    expect(chain.length).toBeGreaterThan(3);
    for (const e of chain) expect(visionCapable(e)).toBe(true);
  });

  it('puts zero-retention supported models before data-collected ones in the chain tail', () => {
    const chain = visionChain('kimi-k2.6', 'opencode-go');
    const last = chain[chain.length - 1];
    expect(last.privacy).toBe('data-collected');
  });
});
