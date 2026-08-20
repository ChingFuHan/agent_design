import * as readline from 'node:readline/promises';
import type { Agent } from '../agent/loop.js';
import type { Renderer } from '../render/renderer.js';
import { listProjects } from '../state/project.js';

const HELP = `commands:
  /help            show this help
  /status          project state summary
  /drafts          list unconfirmed agent-drafted/polished items
  /confirm-drafts  confirm all drafts (or /confirm-drafts <id>)
  /strict          view or toggle strict provenance mode (/strict on|off)
  /directions      list design directions and file paths
  /render          re-render current design and report issues
  /export          export PDF/HTML/screenshot now
  /projects        list saved projects
  /quit            exit
anything else is sent to the agent as a message.`;

export async function runRepl(agent: Agent, renderer: Renderer): Promise<void> {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout, prompt: 'you> ' });
  rl.on('SIGINT', () => {
    rl.close();
    process.stdout.write('\nbye\n');
    process.exit(0);
  });
  console.log(HELP);
  console.log('');
  rl.prompt();
  rl.on('line', async (line: string) => {
    const cmd = line.trim();
    if (!cmd) {
      rl.prompt();
      return;
    }
    try {
      if (cmd === '/quit' || cmd === '/exit') {
        rl.close();
        await renderer.close();
        console.log('bye');
        process.exit(0);
      } else if (cmd === '/help') {
        console.log(HELP);
      } else if (cmd === '/status') {
        console.log(agent.statusReport());
      } else if (cmd === '/drafts' || cmd === '/review-drafts') {
        const drafts = agent.listDrafts();
        if (!drafts.length) {
          console.log('no unconfirmed drafts (all content is user-provided or confirmed)');
        } else {
          console.log(`unconfirmed drafts (${drafts.length}):`);
          for (const d of drafts) {
            console.log(`  - [${d.id}] (${d.source}) ${d.sectionTitle}: ${d.summary}`);
          }
        }
      } else if (cmd.startsWith('/confirm-drafts') || cmd.startsWith('/confirm-draft')) {
        const parts = cmd.split(/\s+/);
        const id = parts[1];
        const res = agent.confirmDrafts(id);
        if (id) {
          console.log(res.count ? `confirmed draft: ${id}` : `draft not found: ${id}`);
        } else {
          console.log(`confirmed all ${res.count} draft item(s)`);
        }
      } else if (cmd.startsWith('/strict')) {
        const parts = cmd.split(/\s+/);
        const arg = parts[1]?.toLowerCase();
        if (arg === 'on' || arg === 'true' || arg === '1') {
          agent.setStrictProvenance(true);
          console.log('strict provenance mode enabled');
        } else if (arg === 'off' || arg === 'false' || arg === '0') {
          agent.setStrictProvenance(false);
          console.log('strict provenance mode disabled');
        } else {
          console.log(`strict provenance is currently ${agent.isStrictProvenance() ? 'enabled' : 'disabled'} (use /strict on or /strict off)`);
        }
      } else if (cmd === '/directions') {
        for (const d of agent.state.designDirections) {
          const mark = d.id === agent.state.chosenDirection ? '*' : ' ';
          console.log(`${mark} ${d.id} ${d.name}\n    html: ${d.htmlPath}\n    screenshot: ${d.screenshotPath}`);
        }
        if (!agent.state.designDirections.length) console.log('no directions yet');
      } else if (cmd === '/render') {
        console.log(await agent.renderCurrent());
      } else if (cmd === '/export') {
        console.log(await agent.exportCurrent());
      } else if (cmd === '/projects') {
        const list = listProjects();
        console.log(list.length ? list.join('\n') : '(no saved projects)');
      } else if (cmd.startsWith('/')) {
        console.log(`unknown command: ${cmd}\n${HELP}`);
      } else {
        console.log('');
        const reply = await agent.handle(cmd);
        console.log(reply + '\n');
      }
    } catch (err: any) {
      console.error(`error: ${err?.message ?? err}`);
    }
    rl.prompt();
  });
  await new Promise<void>((resolve) => rl.on('close', () => resolve()));
}
