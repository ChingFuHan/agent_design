import * as readline from 'node:readline/promises';
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import type { Agent } from '../agent/loop.js';
import type { Renderer } from '../render/renderer.js';
import { listProjects } from '../state/project.js';

export function openFile(targetPath: string): Promise<boolean> {
  return new Promise((resolve) => {
    if (!existsSync(targetPath)) return resolve(false);
    let cmd: string;
    let args: string[];
    if (process.platform === 'win32') {
      cmd = 'cmd.exe';
      args = ['/c', 'start', '""', targetPath];
    } else if (process.platform === 'darwin') {
      cmd = 'open';
      args = [targetPath];
    } else {
      cmd = 'xdg-open';
      args = [targetPath];
    }
    const child = spawn(cmd, args, { stdio: 'ignore', detached: true });
    child.on('error', () => resolve(false));
    child.unref();
    resolve(true);
  });
}

const HELP = `commands:
  /help            show this help
  /status          project state summary
  /drafts          list unconfirmed agent-drafted/polished items
  /confirm-drafts  confirm all drafts (or /confirm-drafts <id>)
  /strict          view or toggle strict provenance mode (/strict on|off)
  /directions      list design directions and file paths
  /render          re-render current design and report issues
  /history         show visual critique and iteration history
  /undo            revert to the previous iteration round
  /open            open current PDF/HTML in default system viewer
  /export [json]   export PDF/HTML/screenshot (or /export json)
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
      } else if (cmd === '/history') {
        console.log(agent.historyReport());
      } else if (cmd === '/undo') {
        console.log(await agent.undo());
      } else if (cmd === '/render') {
        console.log(await agent.renderCurrent());
      } else if (cmd.startsWith('/open')) {
        const parts = cmd.split(/\s+/);
        const targetType = parts[1]?.toLowerCase();
        const dv = agent.state.deliverables;
        const target = targetType === 'html' ? dv.html : (targetType === 'png' ? dv.screenshot : (targetType === 'json' ? dv.json : (dv.pdf ?? dv.html ?? dv.screenshot)));
        if (!target) {
          console.log('no export file to open yet (use /export first)');
        } else {
          console.log(`opening: ${target}`);
          const ok = await openFile(target);
          if (!ok) console.log(`failed to launch viewer for ${target}`);
        }
      } else if (cmd.startsWith('/export')) {
        if (cmd.includes('json')) {
          console.log(await agent.exportJson());
        } else {
          console.log(await agent.exportCurrent());
        }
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
