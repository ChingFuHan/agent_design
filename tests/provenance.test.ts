import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { Agent } from '../src/agent/loop.js';
import { Renderer } from '../src/render/renderer.js';
import { createFakeLLM } from './fake-llm.js';
import { createProject } from '../src/state/project.js';
import { mkdtempSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const CV_HTML = `<!doctype html>
<html lang="zh-TW">
<head>
<meta charset="utf-8">
<title>王小明 — 前端工程師</title>
<style>
@page { size: A4; margin: 0 }
body { margin: 0; width: 210mm; font-family: sans-serif; color: #222 }
header { padding: 20mm 15mm }
h1 { margin: 0; font-size: 20pt }
</style>
</head>
<body>
<header>
<h1>王小明</h1>
<p>前端工程師</p>
</header>
</body>
</html>`;

const scripts = {
  discover: [
    '```json\n{"intent":"履歷","artifactType":"cv","language":"zh-TW","known":{},"missing":[]}\n```',
  ],
  interview: [
    '```json\n{"extracted":{"name":"王小明"},"missing":[],"action":"ready","reply":"收到"}\n```',
  ],
  structure: [
    '```json\n{"content":{"sections":[{"id":"summary","kind":"summary","title":"個人簡介","source":"agent-draft","entries":[]},{"id":"exp","kind":"experience","title":"經歷","source":"user","entries":[{"id":"e1","fields":{"role":"前端工程師"},"bullets":["開發功能"],"source":"agent-polished"}]}]},"missing":[],"proceed":true,"reply":"結構完成"}\n```',
  ],
  create: [
    '```json\n{"description":"極簡風格"}\n```\n```html\n' + CV_HTML + '\n```',
  ],
  'review-pick': [
    '```json\n{"action":"choose","direction":1,"feedback":"","reply":"選定方向 1"}\n```',
  ],
  critique: [
    '```json\n{"verdict":"pass","issues":[],"summary":"版面正常。"}\n```',
  ],
  refine: [
    '```json\n{"summary":"無修改","changes":[]}\n```\n```html\n' + CV_HTML + '\n```',
  ],
  deliver: [
    '```json\n{"action":"done","feedback":"","reply":"完成！"}\n```',
  ],
};

let tmp: string;
let renderer: Renderer;

beforeAll(() => {
  tmp = mkdtempSync(path.join(tmpdir(), 'agent-design-provenance-'));
  process.env.AGENT_DESIGN_RUNTIME = tmp;
  renderer = new Renderer();
});

afterAll(async () => {
  await renderer.close();
  delete process.env.AGENT_DESIGN_RUNTIME;
  rmSync(tmp, { recursive: true, force: true });
});

describe('strict provenance gate', () => {
  it('blocks delivery when unconfirmed drafts exist and strict mode is active', async () => {
    const project = createProject({ strictProvenance: true });
    const agent = new Agent(
      {
        llmFor: createFakeLLM(scripts),
        renderer,
        onProgress: () => {},
        maxAutoRefineRounds: 3,
        strictProvenance: true,
      },
      project,
    );

    await agent.handle('幫我做履歷');
    await agent.handle('我叫王小明，做前端。');

    expect(agent.state.workflowState).toBe('REVIEW');
    expect(agent.state.designDirections).toHaveLength(3);
    expect(agent.hasUnconfirmedDrafts()).toBe(true);

    const pickReply = await agent.handle('選第 1 版');
    expect(pickReply).toContain('Strict Provenance');
    expect(pickReply).toContain('未');
    expect(agent.state.workflowState).toBe('REVIEW');
    expect(agent.state.deliverables.pdf).toBeUndefined();

    const confirmReply = await agent.handle('確認全部草稿');
    expect(confirmReply).toContain('已確認');
    expect(confirmReply).toContain('PDF');
    expect(agent.state.workflowState).toBe('DELIVER');
    expect(agent.state.deliverables.pdf).toBeDefined();
    expect(existsSync(agent.state.deliverables.pdf!)).toBe(true);
    expect(agent.hasUnconfirmedDrafts()).toBe(false);
  });

  it('allows immediate delivery when strict mode is disabled (lenient mode)', async () => {
    const project = createProject({ strictProvenance: false });
    const agent = new Agent(
      {
        llmFor: createFakeLLM(scripts),
        renderer,
        onProgress: () => {},
        maxAutoRefineRounds: 3,
        strictProvenance: false,
      },
      project,
    );

    await agent.handle('幫我做履歷');
    await agent.handle('我叫王小明，做前端。');
    const pickReply = await agent.handle('選第 1 版');

    expect(agent.state.workflowState).toBe('DELIVER');
    expect(pickReply).toContain('PDF');
    expect(agent.state.deliverables.pdf).toBeDefined();
    expect(existsSync(agent.state.deliverables.pdf!)).toBe(true);
  });
});
