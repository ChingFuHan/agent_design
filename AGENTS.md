# AGENTS.md

Guidance for coding agents working on this repo.

## What this project is

A CLI-native design agent. The product IS the closed loop:
`conversation -> understanding -> creation -> visual inspection -> refinement`.
If a change reduces the loop to `prompt -> generate -> done`, it is wrong.

## Commands

```bash
npm run typecheck        # tsc --noEmit — must pass
npm test                 # vitest run — must pass (includes Playwright-based renderer & smoke tests)
npm start                # run the agent REPL
npm start -- new --seed examples/seed-cv.md
node models/probe.mjs --report
```

## Invariants — do not break these

1. **No fabrication.** Content in the CV must trace to user-provided text. Provenance tags (`user` / `agent-draft` / `agent-polished`) live in `ProjectState.content`; keep them flowing through structure/create/refine.
2. **Visual review is mandatory.** Never declare a design done from source code alone. The loop in `src/agent/loop.ts` (`autoVisualLoop`) renders, screenshots, critiques (vision LLM + programmatic checks), fixes, re-renders.
3. **Registry is append-only.** `models/registry.json` entries are never deleted. Status changes must append to `history` (use `probe.mjs --save`). Failures are valuable: they are the future-retest list. Do not run multiple `--save` probes concurrently (no file locking).
4. **`[PHASE:x]` markers in `prompts/*.md` are load-bearing** — `tests/fake-llm.ts` dispatches on them. Do not remove or rename markers.
5. **State machine back-edges**: any state may transition to INTERVIEW (`src/agent/workflow.ts`). Keep this.
6. **runtime/ is disposable** — never write anything required for correctness there except project data. It is gitignored.
7. **KISS**: no database, no server, no plugin system, no new dependency unless genuinely needed. LLM calls are raw `fetch` against three wire formats.

## Conventions

- TypeScript strict, ESM with NodeNext — relative imports in `src/` use `.js` extensions.
- No comments in code; self-documenting names. Documentation lives in README/docs/prompts.
- Prompts are contracts: they specify exact fenced-block output (`\`\`\`json` then optional `\`\`\`html`); parsing lives in `src/agent/parse.ts` and is defensive (fenced first, loose JSON fallback).
- LLM providers: `openai-chat` / `openai-responses` / `anthropic-messages` (see `src/llm/`). Vision calls go through a fallback chain built from the registry (`visionChain`), zero-retention models first.
- Renderer: print media emulation, A4 viewport 794x1123 @2x, JPEG screenshots, `page.pdf()` for export. System fonts only (prompts enforce this) — no external resources in generated HTML.
- Tests: FakeLLM (scripted by phase marker, array = sequential responses) + real Playwright renderer for smoke. Set `AGENT_DESIGN_RUNTIME` env to redirect project storage (used by tests).

## Environment notes

- Windows (pwsh). Repo path contains non-ASCII characters — always use `pathToFileURL` for file:// navigation (already done in renderer).
- API key resolution: `AGENT_DESIGN_KEY` > `OPENCODE_GO_KEY` > `~/.local/share/opencode/auth.json`.
- Default models: text `glm-5.3` (text-only — never send it images), vision `kimi-k2.6` (registry: supported, zero-retention).

## Adding a model / provider

1. Probe it: `node models/probe.mjs --provider opencode-go --model <id> --save`
2. If a new provider (different endpoint/auth), add it to `PROVIDERS` in `models/probe.mjs`.
3. Update `config.json` defaults if it should become a default, and `docs/models.md` if the results table changed materially.
