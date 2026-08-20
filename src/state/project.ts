import { readFileSync, writeFileSync, existsSync, mkdirSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { projectsRootPath } from '../paths.js';
import { transition, type WorkflowState } from '../agent/workflow.js';

export type Provenance = 'user' | 'agent-draft' | 'agent-polished';

export interface ContentEntry {
  id: string;
  fields: Record<string, string | string[]>;
  bullets?: string[];
  source: Provenance;
}

export interface ContentSection {
  id: string;
  kind: string;
  title?: string;
  entries: ContentEntry[];
  source: Provenance;
}

export interface CvContent {
  sections: ContentSection[];
}

export interface RenderIssueSummary {
  kind: string;
  severity: string;
  detail: string;
}

export interface DesignDirection {
  id: string;
  name: string;
  description: string;
  traits: Record<string, string>;
  htmlPath: string;
  screenshotPath: string;
  renderIssues: RenderIssueSummary[];
}

export interface IterationRecord {
  round: number;
  trigger: 'auto-critique' | 'user-feedback';
  issuesFound: string[];
  changes: string[];
  issuesRemaining: string[];
  htmlPath: string;
  screenshotPath: string;
}

export interface TokenUsage {
  input: number;
  output: number;
}

export interface ProjectState {
  version: 1;
  id: string;
  createdAt: string;
  updatedAt: string;
  workflowState: WorkflowState;
  intent: string | null;
  artifactType: string;
  language: string;
  known: Record<string, unknown>;
  missing: string[];
  content: CvContent | null;
  designDirections: DesignDirection[];
  chosenDirection: string | null;
  iterations: IterationRecord[];
  tokensUsed: { total: TokenUsage; byPhase: Record<string, TokenUsage> };
  deliverables: { html?: string; pdf?: string; screenshot?: string; json?: string };
  stateLog: { state: WorkflowState; at: string }[];
  strictProvenance?: boolean;
}

function ensureDirs() {
  mkdirSync(projectsRootPath(), { recursive: true });
}

export function newProjectId(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `cv-${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
}

export function projectDir(id: string): string {
  return path.join(projectsRootPath(), id);
}

export function createProject(opts: { strictProvenance?: boolean } = {}): ProjectState {
  ensureDirs();
  const now = new Date().toISOString();
  const id = newProjectId();
  mkdirSync(projectDir(id), { recursive: true });
  return {
    version: 1,
    id,
    createdAt: now,
    updatedAt: now,
    workflowState: 'DISCOVER',
    intent: null,
    artifactType: 'cv',
    language: 'zh-TW',
    known: {},
    missing: [],
    content: null,
    designDirections: [],
    chosenDirection: null,
    iterations: [],
    tokensUsed: { total: { input: 0, output: 0 }, byPhase: {} },
    deliverables: {},
    stateLog: [{ state: 'DISCOVER', at: now }],
    strictProvenance: opts.strictProvenance ?? false,
  };
}

export function saveProject(state: ProjectState): void {
  const dir = projectDir(state.id);
  mkdirSync(dir, { recursive: true });
  writeFileSync(path.join(dir, 'state.json'), JSON.stringify(state, null, 2));
}

export function loadProject(id: string): ProjectState {
  const file = path.join(projectDir(id), 'state.json');
  if (!existsSync(file)) throw new Error(`project not found: ${id}`);
  return JSON.parse(readFileSync(file, 'utf8')) as ProjectState;
}

export function listProjects(): string[] {
  if (!existsSync(projectsRootPath())) return [];
  return readdirSync(projectsRootPath(), { withFileTypes: true })
    .filter((e) => e.isDirectory())
    .map((e) => e.name)
    .sort()
    .reverse();
}

export function latestProjectId(): string | null {
  const list = listProjects();
  return list[0] ?? null;
}

export function setState(state: ProjectState, next: WorkflowState): void {
  state.workflowState = transition(state.workflowState, next);
  if (state.stateLog[state.stateLog.length - 1]?.state !== state.workflowState) {
    state.stateLog.push({ state: state.workflowState, at: new Date().toISOString() });
  }
}

export function mergeKnown(state: ProjectState, extracted: Record<string, unknown> | undefined): void {
  if (!extracted || typeof extracted !== 'object') return;
  for (const [k, v] of Object.entries(extracted)) {
    if (v === null || v === undefined || v === '') continue;
    state.known[k] = v;
  }
}

export function trackTokens(state: ProjectState, phase: string, usage: { input: number; output: number }): void {
  state.tokensUsed.total.input += usage.input;
  state.tokensUsed.total.output += usage.output;
  const cur = state.tokensUsed.byPhase[phase] ?? { input: 0, output: 0 };
  cur.input += usage.input;
  cur.output += usage.output;
  state.tokensUsed.byPhase[phase] = cur;
}

export function appendTranscript(id: string, entry: { role: 'user' | 'assistant'; text: string }): void {
  const dir = projectDir(id);
  mkdirSync(dir, { recursive: true });
  const line = JSON.stringify({ ts: new Date().toISOString(), ...entry }) + '\n';
  writeFileSync(path.join(dir, 'transcript.jsonl'), line, { flag: 'a' });
}

export function transcriptTail(id: string, n: number): { role: string; text: string }[] {
  const file = path.join(projectDir(id), 'transcript.jsonl');
  if (!existsSync(file)) return [];
  const lines = readFileSync(file, 'utf8').trim().split('\n').filter(Boolean);
  return lines.slice(-n).map((l) => {
    const j = JSON.parse(l);
    return { role: j.role, text: j.text };
  });
}

export interface DraftItem {
  id: string;
  sectionId: string;
  sectionTitle: string;
  kind: string;
  source: Provenance;
  summary: string;
}

export function countDrafts(content: CvContent | null): number {
  if (!content) return 0;
  let n = 0;
  for (const s of content.sections ?? []) {
    if (s.source && s.source !== 'user') n++;
    for (const e of s.entries ?? []) if (e.source && e.source !== 'user') n++;
  }
  return n;
}

export function listDrafts(content: CvContent | null): DraftItem[] {
  if (!content?.sections) return [];
  const items: DraftItem[] = [];
  for (const s of content.sections) {
    if (s.source && s.source !== 'user') {
      items.push({
        id: s.id,
        sectionId: s.id,
        sectionTitle: s.title ?? s.kind,
        kind: s.kind,
        source: s.source,
        summary: `Section [${s.title ?? s.kind}]`,
      });
    }
    for (const e of s.entries ?? []) {
      if (e.source && e.source !== 'user') {
        const fieldSummary = Object.entries(e.fields ?? {})
          .map(([k, v]) => `${k}: ${Array.isArray(v) ? v.join(', ') : String(v)}`)
          .join('; ');
        const bulletSummary = e.bullets?.length ? ` | bullets: ${e.bullets.join('; ')}` : '';
        items.push({
          id: e.id,
          sectionId: s.id,
          sectionTitle: s.title ?? s.kind,
          kind: s.kind,
          source: e.source,
          summary: `${fieldSummary}${bulletSummary}`.trim() || e.id,
        });
      }
    }
  }
  return items;
}

export function confirmAllDrafts(content: CvContent | null): number {
  if (!content?.sections) return 0;
  let count = 0;
  for (const s of content.sections) {
    if (s.source && s.source !== 'user') {
      s.source = 'user';
      count++;
    }
    for (const e of s.entries ?? []) {
      if (e.source && e.source !== 'user') {
        e.source = 'user';
        count++;
      }
    }
  }
  return count;
}

export function confirmDraftById(content: CvContent | null, id: string): boolean {
  if (!content?.sections) return false;
  for (const s of content.sections) {
    if (s.id === id) {
      if (s.source !== 'user') {
        s.source = 'user';
        return true;
      }
      return false;
    }
    for (const e of s.entries ?? []) {
      if (e.id === id) {
        if (e.source !== 'user') {
          e.source = 'user';
          return true;
        }
        return false;
      }
    }
  }
  return false;
}

export function rejectDraftById(content: CvContent | null, id: string): boolean {
  if (!content?.sections) return false;
  for (let i = 0; i < content.sections.length; i++) {
    const s = content.sections[i];
    if (s.id === id) {
      content.sections.splice(i, 1);
      return true;
    }
    if (s.entries) {
      const idx = s.entries.findIndex((e) => e.id === id);
      if (idx !== -1) {
        s.entries.splice(idx, 1);
        return true;
      }
    }
  }
  return false;
}

export function undoIteration(state: ProjectState): { success: boolean; revertedToRound: number; htmlPath?: string } {
  if (!state.iterations.length || !state.chosenDirection) {
    return { success: false, revertedToRound: 0 };
  }
  const removed = state.iterations.pop();
  if (!removed) return { success: false, revertedToRound: 0 };

  const chosen = state.designDirections.find((d) => d.id === state.chosenDirection);
  if (!chosen) return { success: false, revertedToRound: 0 };

  let targetHtmlPath: string;
  let targetScreenshotPath: string;
  let revertedRound = 0;

  if (state.iterations.length > 0) {
    const prev = state.iterations[state.iterations.length - 1];
    targetHtmlPath = prev.htmlPath;
    targetScreenshotPath = prev.screenshotPath;
    revertedRound = prev.round;
  } else {
    targetHtmlPath = path.join(projectDir(state.id), 'directions', `${chosen.id}.html`);
    targetScreenshotPath = path.join(projectDir(state.id), 'directions', `${chosen.id}.png`);
  }

  if (existsSync(targetHtmlPath)) {
    const content = readFileSync(targetHtmlPath, 'utf8');
    writeFileSync(chosen.htmlPath, content, 'utf8');
    chosen.screenshotPath = targetScreenshotPath;
  }

  state.updatedAt = new Date().toISOString();
  saveProject(state);
  return { success: true, revertedToRound: revertedRound, htmlPath: chosen.htmlPath };
}

export function exportContentJson(state: ProjectState, targetPath: string): void {
  mkdirSync(path.dirname(targetPath), { recursive: true });
  const data = {
    id: state.id,
    artifactType: state.artifactType,
    language: state.language,
    intent: state.intent,
    known: state.known,
    content: state.content,
    exportedAt: new Date().toISOString(),
  };
  writeFileSync(targetPath, JSON.stringify(data, null, 2), 'utf8');
}
