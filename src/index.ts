import { readFileSync } from 'node:fs';
import { loadConfig } from './config.js';
import { createLLMFactory } from './llm/factory.js';
import { Renderer } from './render/renderer.js';
import { Agent } from './agent/loop.js';
import { runRepl } from './cli/repl.js';
import { createProject, latestProjectId, loadProject } from './state/project.js';
import { examplesDir } from './paths.js';
import path from 'node:path';

const BANNER = `agent_design — CLI-native design agent
closed loop: conversation -> understanding -> creation -> visual inspection -> refinement`;

function usage(): string {
  return `usage:
  npm start                      resume latest project (or start a new one)
  npm start -- new               start a new project
  npm start -- resume <id>       resume a specific project
  npm start -- new --seed <file> start a new project seeded with a content file
  npm start -- list              list saved projects
  options:
    --strict                     enable strict provenance mode
    --open                       automatically open exported PDF/HTML`;
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  if (args.includes('--help') || args.includes('-h')) {
    console.log(usage());
    return;
  }
  const config = loadConfig();
  const strictCli = args.includes('--strict');
  const strictProvenance = strictCli || config.strictProvenance || false;
  const renderer = new Renderer();
  let state;
  const seedIdx = args.indexOf('--seed');
  const seedFile = seedIdx >= 0 ? args[seedIdx + 1] : undefined;

  if (args[0] === 'list') {
    const { listProjects } = await import('./state/project.js');
    const list = listProjects();
    console.log(list.length ? list.join('\n') : '(no saved projects)');
    return;
  }

  if (args[0] === 'new') {
    state = createProject({ strictProvenance });
  } else if (args[0] === 'resume' && args[1]) {
    state = loadProject(args[1]);
    if (strictCli) state.strictProvenance = true;
  } else {
    const latest = latestProjectId();
    state = latest ? loadProject(latest) : createProject({ strictProvenance });
    if (strictCli) state.strictProvenance = true;
  }

  const llmFor = createLLMFactory(config);
  const agent = new Agent(
    {
      llmFor,
      renderer,
      onProgress: (m) => console.log(`  · ${m}`),
      maxAutoRefineRounds: config.maxAutoRefineRounds,
      strictProvenance,
    },
    state,
  );

  console.log(BANNER);
  console.log(`project: ${state.id} | state: ${state.workflowState} | text: ${config.textModel} | vision: ${config.visionModel} | strict: ${agent.isStrictProvenance() ? 'on' : 'off'}`);
  console.log('');

  if (seedFile) {
    const seedPath = path.isAbsolute(seedFile) ? seedFile : path.resolve(process.cwd(), seedFile);
    const content = readFileSync(seedPath, 'utf8');
    console.log(`(seeding from ${seedPath})\n`);
    const reply = await agent.handle(`${content}\n\n(以上是我提供的內容，請直接開始)`);
    console.log(reply + '\n');
  }

  await runRepl(agent, renderer);
  await renderer.close();
}

main().catch((err) => {
  console.error(String(err?.message ?? err));
  process.exitCode = 1;
});
