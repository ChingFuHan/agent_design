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
body { margin: 0; width: 210mm; font-family: "Microsoft JhengHei", "PingFang TC", Arial, sans-serif; color: #222 }
header { padding: 18mm 15mm 8mm }
h1 { margin: 0; font-size: 24pt }
.role { font-size: 12pt; color: #555; margin: 2mm 0 0 }
section { padding: 4mm 15mm }
h2 { font-size: 13pt; border-bottom: 0.5pt solid #999; padding-bottom: 1.5mm; margin: 0 0 2mm }
.entry { margin-bottom: 3mm }
.entry h3 { font-size: 11pt; margin: 0 }
.entry p { font-size: 10.5pt; line-height: 1.5; margin: 1mm 0 0 }
</style>
</head>
<body>
<header>
<h1>王小明</h1>
<p class="role">前端工程師 · 5 年經驗</p>
<p class="role">ming@example.com · 0912-345-678</p>
</header>
<section>
<h2>工作經歷</h2>
<div class="entry">
<h3>資深前端工程師 — ABC 科技（2021–2026）</h3>
<p>主導設計系統重建，元件庫覆蓋率提升至九成。</p>
</div>
<div class="entry">
<h3>前端工程師 — 新創公司（2019–2021）</h3>
<p>開發 B 端後台與官網，改善 LCP 由 4 秒降至 1.5 秒。</p>
</div>
</section>
<section>
<h2>技能</h2>
<p>TypeScript、React、CSS 架構、設計系統、無障礙</p>
</section>
<section>
<h2>教育</h2>
<div class="entry">
<h3>資訊工程學士 — 某大學（2015–2019）</h3>
</div>
</section>
</body>
</html>`;

const CV_HTML_V2 = CV_HTML.replace('padding: 18mm 15mm 8mm', 'padding: 22mm 16mm 10mm').replace(
  'font-size: 24pt',
  'font-size: 22pt',
);

const scripts = {
  discover: [
    '```json\n{"intent":"做一份前端工程師履歷","artifactType":"cv","language":"zh-TW","known":{},"missing":["name","target_role","experience"],"notes":""}\n```',
  ],
  interview: [
    '```json\n{"extracted":{},"missing":["name","target_role","experience"],"action":"ask","reply":"好的！先問一個最重要的問題：你想應徵什麼職位？","reason":"target role shapes everything"}\n```',
    '```json\n{"extracted":{"name":"王小明","target_role":"前端工程師","years_experience":"5","experience":"ABC 科技資深前端 2021-2026；新創前端 2019-2021","skills":"TypeScript React CSS","education":"資訊工程學士"},"missing":[],"action":"ready","reply":"資訊足夠了，我來規劃結構。","reason":"enough for a first draft"}\n```',
  ],
  structure: [
    '```json\n{"content":{"sections":[{"id":"exp","kind":"experience","title":"工作經歷","source":"user","entries":[{"id":"e1","fields":{"role":"資深前端工程師","company":"ABC 科技","period":"2021–2026"},"bullets":["主導設計系統重建"],"source":"user"}]}]},"missing":[],"proceed":true,"reply":"結構：經歷 + 技能 + 教育，三個區塊。開始設計三個方向。"}\n```',
  ],
  create: [
    '```json\n{"description":"單欄經典排版，襯線標題，資訊密度高，適合保守產業。"}\n```\n```html\n' + CV_HTML + '\n```',
  ],
  'review-pick': [
    '```json\n{"action":"choose","direction":2,"feedback":"","reply":"好，選定 Modern Sidebar，接下來我會實際看畫面並修正問題。"}\n```',
  ],
  critique: [
    '```json\n{"verdict":"refine","issues":[{"severity":"medium","area":"header","problem":"標題與聯絡資訊間距過近，呼吸感不足","fix":"增加 header 上下 padding"}],"summary":"整體結構清楚，但頁首稍嫌擁擠。"}\n```',
    '```json\n{"verdict":"pass","issues":[],"summary":"層級清楚、間距一致，可交付。"}\n```',
  ],
  refine: [
    '```json\n{"summary":"放寬頁首 padding 並微調標題尺寸，改善呼吸感。","changes":["header padding 18mm->22mm","h1 24pt->22pt"]}\n```\n```html\n' + CV_HTML_V2 + '\n```',
  ],
  deliver: [
    '```json\n{"action":"done","feedback":"","reply":"完成！很高興幫上忙。"}\n```',
  ],
};

let tmp: string;
let renderer: Renderer;
let agent: Agent;

beforeAll(() => {
  tmp = mkdtempSync(path.join(tmpdir(), 'agent-design-smoke-'));
  process.env.AGENT_DESIGN_RUNTIME = tmp;
  renderer = new Renderer();
  agent = new Agent(
    {
      llmFor: createFakeLLM(scripts),
      renderer,
      onProgress: () => {},
      maxAutoRefineRounds: 3,
    },
    createProject(),
  );
});

afterAll(async () => {
  await renderer.close();
  delete process.env.AGENT_DESIGN_RUNTIME;
  rmSync(tmp, { recursive: true, force: true });
});

describe('smoke: full closed loop with fake LLM + real renderer', () => {
  it('turn 1 — vague request triggers adaptive interview', async () => {
    const reply = await agent.handle('幫我做一份履歷');
    expect(agent.state.workflowState).toBe('INTERVIEW');
    expect(reply).toContain('職位');
    expect(agent.state.artifactType).toBe('cv');
  });

  it('turn 2 — answers complete the interview, 3 directions get generated and rendered', async () => {
    const reply = await agent.handle('我叫王小明，想應徵前端工程師，5 年經驗。在 ABC 科技當資深前端（2021-2026）主導設計系統重建；之前在新創做前端（2019-2021）。技能：TypeScript、React、CSS。學歷：資訊工程學士。');
    expect(agent.state.workflowState).toBe('REVIEW');
    expect(agent.state.designDirections).toHaveLength(3);
    for (const d of agent.state.designDirections) {
      expect(existsSync(d.htmlPath)).toBe(true);
      expect(existsSync(d.screenshotPath)).toBe(true);
    }
    expect(reply).toMatch(/[123]/);
  });

  it('turn 3 — user picks direction 2, agent runs visual loop and delivers', async () => {
    const reply = await agent.handle('第二版比較好');
    expect(agent.state.chosenDirection).toBe('d2');
    expect(agent.state.workflowState).toBe('DELIVER');
    expect(agent.state.iterations.length).toBeGreaterThanOrEqual(1);
    expect(agent.state.deliverables.pdf).toBeTruthy();
    expect(existsSync(agent.state.deliverables.pdf!)).toBe(true);
    expect(existsSync(agent.state.deliverables.html!)).toBe(true);
    expect(existsSync(agent.state.deliverables.screenshot!)).toBe(true);
    expect(reply).toContain('PDF');
  });

  it('turn 4 — user confirms, agent wraps up', async () => {
    const reply = await agent.handle('可以，謝謝');
    expect(reply).toContain(agent.state.deliverables.pdf!);
    expect(agent.state.tokensUsed.total.input).toBeGreaterThan(0);
    expect(agent.state.tokensUsed.byPhase.critique).toBeTruthy();
  });
});
