import { readFileSync, existsSync } from 'node:fs';
import { configPath } from './paths.js';

export interface AppConfig {
  provider: string;
  textModel: string;
  visionModel: string;
  maxAutoRefineRounds: number;
  strictProvenance?: boolean;
}

const DEFAULTS: AppConfig = {
  provider: 'opencode-go',
  textModel: 'glm-5.3',
  visionModel: 'kimi-k2.6',
  maxAutoRefineRounds: 3,
  strictProvenance: false,
};

export function loadConfig(): AppConfig {
  if (!existsSync(configPath)) return { ...DEFAULTS };
  try {
    const raw = JSON.parse(readFileSync(configPath, 'utf8'));
    return { ...DEFAULTS, ...raw };
  } catch {
    return { ...DEFAULTS };
  }
}
