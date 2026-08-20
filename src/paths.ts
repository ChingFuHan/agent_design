import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const promptsDir = path.join(repoRoot, 'prompts');
export const registryPath = path.join(repoRoot, 'models', 'registry.json');
export const configPath = path.join(repoRoot, 'config.json');
export const examplesDir = path.join(repoRoot, 'examples');

export function runtimeRootPath(): string {
  return process.env.AGENT_DESIGN_RUNTIME
    ? path.resolve(process.env.AGENT_DESIGN_RUNTIME)
    : path.join(repoRoot, 'runtime');
}

export function projectsRootPath(): string {
  return path.join(runtimeRootPath(), 'projects');
}
