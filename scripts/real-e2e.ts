import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadConfig } from '../src/config.js';
import { createLLMFactory } from '../src/llm/factory.js';
import { Renderer } from '../src/render/renderer.js';
import { Agent } from '../src/agent/loop.js';
import { createProject } from '../src/state/project.js';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

async function main() {
  const args = process.argv.slice(2);
  const strict = args.includes('--strict');
  const config = loadConfig();
  const renderer = new Renderer();
  const llmFor = createLLMFactory(config);
  const project = createProject({ strictProvenance: strict || config.strictProvenance });
  const startTs = Date.now();
  const elapsed = () => `[+${((Date.now() - startTs) / 1000).toFixed(1)}s]`;

  const agent = new Agent(
    {
      llmFor,
      renderer,
      onProgress: (m) => console.log(`  ${elapsed()} · ${m}`),
      maxAutoRefineRounds: config.maxAutoRefineRounds,
      strictProvenance: strict || config.strictProvenance,
    },
    project,
  );

  const seedPath = path.join(repoRoot, 'examples', 'seed-cv.md');
  const seed = readFileSync(seedPath, 'utf8');

  console.log(`${elapsed()} === Real E2E Test ===`);
  console.log(`project: ${project.id} | text: ${config.textModel} | vision: ${config.visionModel} | strict: ${agent.isStrictProvenance() ? 'on' : 'off'}\n`);

  console.log(`${elapsed()} --- Turn 1: Seed Content ---`);
  const reply1 = await agent.handle(`${seed}\n\n(以上是我提供的內容，請直接開始)`);
  console.log(reply1);

  if (reply1.startsWith('[error]')) {
    console.error(`\n${elapsed()} [FAIL] Turn 1 encountered an error: ${reply1}`);
    await renderer.close();
    process.exitCode = 1;
    return;
  }

  if (agent.state.workflowState !== 'REVIEW' || !agent.state.designDirections.length) {
    console.log(`\n${elapsed()} [WARN] Project is in state "${agent.state.workflowState}", not REVIEW. Current state:\n${agent.statusReport()}`);
  }

  console.log(`\n${elapsed()} --- Turn 2: Pick Direction 1 ---`);
  const reply2 = await agent.handle('第一版好了');
  console.log(reply2);

  if (agent.isStrictProvenance() && agent.hasUnconfirmedDrafts() && agent.state.workflowState === 'REVIEW') {
    console.log(`\n${elapsed()} --- Turn 3: Confirm Drafts (Strict Mode Gate) ---`);
    const reply3 = await agent.handle('確認草稿');
    console.log(reply3);
  }

  console.log(`\n${elapsed()} --- Final State Report ---`);
  console.log(agent.statusReport());

  const dv = agent.state.deliverables;
  if (dv.pdf && dv.html && dv.screenshot) {
    console.log(`\n${elapsed()} [PASS] E2E completed successfully. Deliverables generated.`);
  } else {
    console.log(`\n${elapsed()} [INFO] E2E finished without final export (state: ${agent.state.workflowState}).`);
  }

  await renderer.close();
}

main().catch((e) => {
  console.error(String(e?.message ?? e));
  process.exitCode = 1;
});
