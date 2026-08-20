import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { getDirectionBriefs, CV_BRIEFS, COVER_LETTER_BRIEFS, PORTFOLIO_BRIEFS, CV_AUTOBIOGRAPHY_BRIEFS } from '../src/agent/directions.js';
import { createProject, undoIteration, exportContentJson, saveProject } from '../src/state/project.js';
import { Agent } from '../src/agent/loop.js';
import { Renderer } from '../src/render/renderer.js';
import { createFakeLLM } from './fake-llm.js';
import { mkdtempSync, rmSync, existsSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

describe('multi-artifact support and direction briefs', () => {
  it('returns appropriate direction briefs per artifact type', () => {
    expect(getDirectionBriefs('cv')).toEqual(CV_BRIEFS);
    expect(getDirectionBriefs('resume')).toEqual(CV_BRIEFS);
    expect(getDirectionBriefs('cv-autobiography')).toEqual(CV_AUTOBIOGRAPHY_BRIEFS);
    expect(getDirectionBriefs('autobiography')).toEqual(CV_AUTOBIOGRAPHY_BRIEFS);
    expect(getDirectionBriefs('cover-letter')).toEqual(COVER_LETTER_BRIEFS);
    expect(getDirectionBriefs('cover_letter')).toEqual(COVER_LETTER_BRIEFS);
    expect(getDirectionBriefs('portfolio')).toEqual(PORTFOLIO_BRIEFS);
    expect(getDirectionBriefs('portfolio-one-pager')).toEqual(PORTFOLIO_BRIEFS);
  });
});

describe('iteration history and undo rollback', () => {
  let tmp: string;
  let renderer: Renderer;

  beforeAll(() => {
    tmp = mkdtempSync(path.join(tmpdir(), 'agent-design-artifacts-'));
    process.env.AGENT_DESIGN_RUNTIME = tmp;
    renderer = new Renderer();
  });

  afterAll(async () => {
    await renderer.close();
    delete process.env.AGENT_DESIGN_RUNTIME;
    rmSync(tmp, { recursive: true, force: true });
  });

  it('manages undo iteration and JSON export', async () => {
    const project = createProject();
    project.artifactType = 'cover-letter';
    project.chosenDirection = 'd1';
    project.designDirections = [
      {
        id: 'd1',
        name: 'Executive Letterhead',
        description: 'Formal',
        traits: {},
        htmlPath: path.join(tmp, 'projects', project.id, 'directions', 'd1.html'),
        screenshotPath: path.join(tmp, 'projects', project.id, 'directions', 'd1.png'),
        renderIssues: [],
      },
    ];
    saveProject(project);

    const dirHtml = path.join(tmp, 'projects', project.id, 'directions', 'd1.html');
    const iterDir = path.join(tmp, 'projects', project.id, 'iterations');
    const iter1Html = path.join(iterDir, 'r1-d1.html');
    const { mkdirSync: mkdir, writeFileSync: writeFile } = await import('node:fs');
    mkdir(path.dirname(dirHtml), { recursive: true });
    mkdir(iterDir, { recursive: true });
    writeFile(dirHtml, '<html>initial</html>');
    writeFile(iter1Html, '<html>refined r1</html>');

    project.iterations = [
      {
        round: 1,
        trigger: 'auto-critique',
        issuesFound: ['[medium] page: header spacing'],
        changes: ['increased padding'],
        issuesRemaining: [],
        htmlPath: iter1Html,
        screenshotPath: path.join(tmp, 'projects', project.id, 'directions', 'd1.png'),
      },
    ];

    const agent = new Agent(
      {
        llmFor: createFakeLLM({}),
        renderer,
        onProgress: () => {},
        maxAutoRefineRounds: 3,
      },
      project,
    );

    const hist = agent.historyReport();
    expect(hist).toContain('Round 1');
    expect(hist).toContain('increased padding');

    const undoRes = await agent.undo();
    expect(undoRes).toContain('reverted to round 0');
    expect(agent.state.iterations).toHaveLength(0);

    const jsonExportMsg = await agent.exportJson();
    expect(jsonExportMsg).toContain('exported JSON');
    expect(agent.state.deliverables.json).toBeDefined();
    expect(existsSync(agent.state.deliverables.json!)).toBe(true);
    const jsonContent = JSON.parse(readFileSync(agent.state.deliverables.json!, 'utf8'));
    expect(jsonContent.artifactType).toBe('cover-letter');
  });
});
