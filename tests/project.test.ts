import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import {
  createProject,
  saveProject,
  loadProject,
  listProjects,
  mergeKnown,
  setState,
  trackTokens,
  appendTranscript,
  transcriptTail,
} from '../src/state/project.js';

let dir: string;

beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), 'agent-design-test-'));
  process.env.AGENT_DESIGN_RUNTIME = dir;
});

afterEach(() => {
  delete process.env.AGENT_DESIGN_RUNTIME;
  rmSync(dir, { recursive: true, force: true });
});

describe('project state', () => {
  it('creates, saves and loads a project', () => {
    const p = createProject();
    p.intent = 'make a cv';
    saveProject(p);
    expect(existsSync(path.join(dir, 'projects', p.id, 'state.json'))).toBe(true);
    const loaded = loadProject(p.id);
    expect(loaded.intent).toBe('make a cv');
    expect(loaded.workflowState).toBe('DISCOVER');
  });

  it('lists projects', () => {
    const a = createProject();
    const b = createProject();
    const list = listProjects();
    expect(list).toContain(a.id);
    expect(list).toContain(b.id);
  });

  it('mergeKnown skips empty values and merges others', () => {
    const p = createProject();
    mergeKnown(p, { name: 'Alice', empty: '', nil: null, role: 'dev' });
    mergeKnown(p, { role: 'senior dev' });
    expect(p.known).toEqual({ name: 'Alice', role: 'senior dev' });
  });

  it('setState records the transition log', () => {
    const p = createProject();
    setState(p, 'INTERVIEW');
    setState(p, 'INTERVIEW');
    setState(p, 'STRUCTURE');
    const states = p.stateLog.map((e) => e.state);
    expect(states).toEqual(['DISCOVER', 'INTERVIEW', 'STRUCTURE']);
  });

  it('setState rejects illegal jumps', () => {
    const p = createProject();
    expect(() => setState(p, 'DELIVER')).toThrow();
  });

  it('tracks token usage per phase', () => {
    const p = createProject();
    trackTokens(p, 'interview', { input: 5, output: 6 });
    trackTokens(p, 'interview', { input: 1, output: 1 });
    trackTokens(p, 'create', { input: 100, output: 200 });
    expect(p.tokensUsed.total).toEqual({ input: 106, output: 207 });
    expect(p.tokensUsed.byPhase.interview).toEqual({ input: 6, output: 7 });
  });

  it('appends and reads transcript tail', () => {
    const p = createProject();
    appendTranscript(p.id, { role: 'user', text: 'one' });
    appendTranscript(p.id, { role: 'assistant', text: 'two' });
    appendTranscript(p.id, { role: 'user', text: 'three' });
    const tail = transcriptTail(p.id, 2);
    expect(tail.map((t) => t.text)).toEqual(['two', 'three']);
  });

  it('manages content provenance and draft confirmation', async () => {
    const { countDrafts, listDrafts, confirmAllDrafts, confirmDraftById, rejectDraftById } = await import(
      '../src/state/project.js'
    );
    const content = {
      sections: [
        {
          id: 'summary',
          kind: 'summary',
          title: '個人簡介',
          source: 'agent-draft' as const,
          entries: [],
        },
        {
          id: 'exp',
          kind: 'experience',
          title: '經歷',
          source: 'user' as const,
          entries: [
            {
              id: 'exp-1',
              fields: { role: 'Frontend Engineer' },
              bullets: ['Built UI'],
              source: 'agent-polished' as const,
            },
            {
              id: 'exp-2',
              fields: { role: 'Junior Dev' },
              bullets: ['Fix bugs'],
              source: 'user' as const,
            },
          ],
        },
      ],
    };

    expect(countDrafts(content)).toBe(2);
    const drafts = listDrafts(content);
    expect(drafts).toHaveLength(2);
    expect(drafts.map((d) => d.id)).toEqual(['summary', 'exp-1']);

    const confirmedSingle = confirmDraftById(content, 'exp-1');
    expect(confirmedSingle).toBe(true);
    expect(countDrafts(content)).toBe(1);

    const confirmedRemaining = confirmAllDrafts(content);
    expect(confirmedRemaining).toBe(1);
    expect(countDrafts(content)).toBe(0);

    const contentForReject = {
      sections: [
        {
          id: 's1',
          kind: 'skills',
          source: 'agent-draft' as const,
          entries: [{ id: 'e1', fields: {}, source: 'agent-draft' as const }],
        },
      ],
    };
    expect(rejectDraftById(contentForReject, 'e1')).toBe(true);
    expect(contentForReject.sections[0].entries).toHaveLength(0);
    expect(rejectDraftById(contentForReject, 's1')).toBe(true);
    expect(contentForReject.sections).toHaveLength(0);
  });
});
