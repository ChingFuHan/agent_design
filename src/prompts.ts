import { readFileSync } from 'node:fs';
import path from 'node:path';
import { promptsDir } from './paths.js';

const cache = new Map<string, string>();

export function loadPrompt(name: string): string {
  let p = cache.get(name);
  if (!p) {
    p = readFileSync(path.join(promptsDir, `${name}.md`), 'utf8');
    cache.set(name, p);
  }
  return p;
}

export function fill(template: string, vars: Record<string, string>): string {
  return template.replace(/\{\{(\w+)\}\}/g, (_, k: string) => vars[k] ?? '');
}
