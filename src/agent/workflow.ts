export const WORKFLOW_STATES = [
  'DISCOVER',
  'INTERVIEW',
  'STRUCTURE',
  'CREATE',
  'RENDER',
  'REVIEW',
  'REFINE',
  'DELIVER',
] as const;

export type WorkflowState = (typeof WORKFLOW_STATES)[number];

const FORWARD: Record<WorkflowState, WorkflowState[]> = {
  DISCOVER: ['INTERVIEW'],
  INTERVIEW: ['STRUCTURE'],
  STRUCTURE: ['CREATE'],
  CREATE: ['RENDER'],
  RENDER: ['REVIEW'],
  REVIEW: ['REFINE', 'DELIVER'],
  REFINE: ['RENDER'],
  DELIVER: ['REFINE'],
};

export function canTransition(from: WorkflowState, to: WorkflowState): boolean {
  if (from === to) return true;
  if (to === 'INTERVIEW') return true;
  return FORWARD[from].includes(to);
}

export function transition(from: WorkflowState, to: WorkflowState): WorkflowState {
  if (!canTransition(from, to)) {
    throw new Error(`illegal workflow transition: ${from} -> ${to}`);
  }
  return to;
}
