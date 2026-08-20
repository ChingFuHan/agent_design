import { readFileSync } from 'node:fs';
import { registryPath } from '../paths.js';
import type { WireFormat } from './client.js';

export interface RegistryEntry {
  model: string;
  provider: string;
  endpoint: string;
  wireFormat: WireFormat;
  vision: string;
  visionDetail?: { tier1: string; tier2: string };
  failReason?: string | null;
  privacy?: string;
  evidence?: string;
  testedAt?: string;
  testedBy?: string;
  notes?: string;
  history?: { status: string; testedAt: string; note?: string }[];
}

export interface Registry {
  version: number;
  entries: RegistryEntry[];
}

let cached: Registry | null = null;

export function loadRegistry(): Registry {
  if (!cached) {
    cached = JSON.parse(readFileSync(registryPath, 'utf8')) as Registry;
  }
  return cached;
}

export function getEntry(model: string, provider?: string): RegistryEntry | undefined {
  return loadRegistry().entries.find((e) => e.model === model && (provider ? e.provider === provider : true));
}

export function visionCapable(e: RegistryEntry): boolean {
  return e.vision === 'supported' || e.vision === 'vision-basic';
}

export function visionChain(preferred: string, provider?: string): RegistryEntry[] {
  const all = loadRegistry().entries.filter((e) => visionCapable(e));
  const pool = provider ? all.filter((e) => e.provider === provider).concat(all.filter((e) => e.provider !== provider)) : all;
  const chain: RegistryEntry[] = [];
  const pref = pool.find((e) => e.model === preferred);
  if (pref) chain.push(pref);
  for (const e of pool) {
    if (!chain.includes(e)) chain.push(e);
  }
  chain.sort((a, b) => {
    const sa = (a.vision === 'supported' ? 0 : 1) + (a.privacy === 'zero-retention' ? 0 : 2);
    const sb = (b.vision === 'supported' ? 0 : 1) + (b.privacy === 'zero-retention' ? 0 : 2);
    return sa - sb;
  });
  const preferredFirst = [...chain];
  preferredFirst.sort((a, b) => (a.model === preferred ? -1 : b.model === preferred ? 1 : 0));
  return preferredFirst;
}
