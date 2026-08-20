import type { AppConfig } from '../config.js';
import { getEntry, visionChain, type RegistryEntry } from './registry.js';
import { resolveApiKey } from './keys.js';
import { createProviderClient } from './providers.js';
import type { LLMClient, ChatTurn, ChatOptions, LLMResult } from './client.js';

export type LLMFactory = (phase: string, opts?: { vision?: boolean }) => LLMClient;

function entryToClient(e: RegistryEntry, key: string): LLMClient {
  return createProviderClient({ endpoint: e.endpoint, apiKey: key, model: e.model, wireFormat: e.wireFormat });
}

function chainClient(entries: RegistryEntry[], key: string): LLMClient {
  return {
    get model() {
      return entries[0]?.model ?? 'none';
    },
    async chat(turns: ChatTurn[], opts: ChatOptions = {}): Promise<LLMResult> {
      if (!entries.length) throw new Error('no vision-capable models in registry');
      let lastErr: unknown = null;
      for (const e of entries) {
        try {
          return await entryToClient(e, key).chat(turns, opts);
        } catch (err) {
          lastErr = err;
        }
      }
      throw new Error(`all vision models failed; last error: ${lastErr instanceof Error ? lastErr.message : String(lastErr)}`);
    },
  };
}

export function createLLMFactory(config: AppConfig): LLMFactory {
  const { key } = resolveApiKey();
  return (phase: string, opts?: { vision?: boolean }) => {
    if (opts?.vision) {
      return chainClient(visionChain(config.visionModel, config.provider), key);
    }
    const entry = getEntry(config.textModel, config.provider);
    if (!entry) {
      throw new Error(
        `text model "${config.textModel}" not found in models/registry.json — run node models/probe.mjs --report to see available models`,
      );
    }
    return entryToClient(entry, key);
  };
}
