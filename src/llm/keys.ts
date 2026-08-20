import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { homedir } from 'node:os';

export interface KeyInfo {
  key: string;
  source: string;
}

export function resolveApiKey(): KeyInfo {
  if (process.env.AGENT_DESIGN_KEY) return { key: process.env.AGENT_DESIGN_KEY, source: 'env:AGENT_DESIGN_KEY' };
  if (process.env.OPENCODE_GO_KEY) return { key: process.env.OPENCODE_GO_KEY, source: 'env:OPENCODE_GO_KEY' };
  const authPath = path.join(homedir(), '.local', 'share', 'opencode', 'auth.json');
  if (existsSync(authPath)) {
    try {
      const auth = JSON.parse(readFileSync(authPath, 'utf8'));
      for (const name of ['opencode-go', 'opencode-zen']) {
        if (auth[name]?.key) return { key: auth[name].key, source: `auth.json:${name}` };
      }
    } catch {}
  }
  throw new Error(
    'no API key found. Set AGENT_DESIGN_KEY (or OPENCODE_GO_KEY), or log in via opencode so ~/.local/share/opencode/auth.json exists.',
  );
}
