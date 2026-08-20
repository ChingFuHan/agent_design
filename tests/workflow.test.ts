import { describe, it, expect } from 'vitest';
import { canTransition, transition, WORKFLOW_STATES, type WorkflowState } from '../src/agent/workflow.js';

describe('workflow state machine', () => {
  it('allows the forward chain', () => {
    const chain: WorkflowState[] = ['DISCOVER', 'INTERVIEW', 'STRUCTURE', 'CREATE', 'RENDER', 'REVIEW', 'REFINE', 'RENDER', 'REVIEW', 'DELIVER'];
    let s: WorkflowState = 'DISCOVER';
    for (const next of chain.slice(1)) {
      s = transition(s, next);
    }
    expect(s).toBe('DELIVER');
  });

  it('allows back-edges to INTERVIEW from anywhere', () => {
    for (const from of WORKFLOW_STATES) {
      expect(canTransition(from, 'INTERVIEW')).toBe(true);
    }
  });

  it('allows self-transitions', () => {
    for (const s of WORKFLOW_STATES) {
      expect(canTransition(s, s)).toBe(true);
    }
  });

  it('rejects illegal jumps', () => {
    expect(canTransition('DISCOVER', 'DELIVER')).toBe(false);
    expect(canTransition('INTERVIEW', 'CREATE')).toBe(false);
    expect(canTransition('REVIEW', 'STRUCTURE')).toBe(false);
  });

  it('throws on illegal transition', () => {
    expect(() => transition('DISCOVER', 'CREATE')).toThrow(/illegal workflow transition/);
  });
});
