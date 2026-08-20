import type { LLMClient, LLMResult, ChatTurn, ChatOptions } from '../src/llm/client.js';

type Script = string | (() => string);

export function createFakeLLM(scripts: Record<string, Script[]>): (phase: string, opts?: { vision?: boolean }) => LLMClient {
  const counters = new Map<string, number>();
  return (_phase: string, _opts?: { vision?: boolean }) => ({
    model: 'fake-model',
    async chat(_turns: ChatTurn[], opts: ChatOptions = {}): Promise<LLMResult> {
      const sys = opts.system ?? '';
      for (const [marker, list] of Object.entries(scripts)) {
        if (sys.includes(`[PHASE:${marker}]`)) {
          const idx = counters.get(marker) ?? 0;
          counters.set(marker, idx + 1);
          const script = list[Math.min(idx, list.length - 1)];
          const text = typeof script === 'function' ? script() : script;
          return { text, usage: { input: 10, output: 20 }, model: 'fake-model' };
        }
      }
      throw new Error(`fake LLM: no script matches phase marker in system prompt: ${sys.slice(0, 120)}`);
    },
  });
}
