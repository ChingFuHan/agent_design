#!/usr/bin/env node
import { readFileSync, writeFileSync, existsSync, openSync, closeSync, unlinkSync, statSync } from 'node:fs';
import { argv, env } from 'node:process';
import { homedir } from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath, pathToFileURL } from 'node:url';

const PROVIDERS = {
  'opencode-go': { endpoint: 'https://opencode.ai/zen/go/v1' },
  'opencode-zen': { endpoint: 'https://opencode.ai/zen/v1' },
};

const REGISTRY_PATH = path.join(path.dirname(fileURLToPath(import.meta.url)), 'registry.json');
const LOCK_PATH = REGISTRY_PATH + '.lock';
const TODAY = new Date().toISOString().slice(0, 10);

function crc32(buf) {
  let c;
  const table = crc32.table ??= (() => {
    const t = new Int32Array(256);
    for (let n = 0; n < 256; n++) {
      c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      t[n] = c;
    }
    return t;
  })();
  let crc = 0 ^ -1;
  for (let i = 0; i < buf.length; i++) crc = (crc >>> 8) ^ table[(crc ^ buf[i]) & 0xff];
  return (crc ^ -1) >>> 0;
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crc]);
}

export function encodePng(width, height, pixel) {
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  const raw = Buffer.alloc(height * (1 + width * 3));
  for (let y = 0; y < height; y++) {
    const rowStart = y * (1 + width * 3);
    raw[rowStart] = 0;
    for (let x = 0; x < width; x++) {
      const [r, g, b] = pixel(x, y);
      const o = rowStart + 1 + x * 3;
      raw[o] = r;
      raw[o + 1] = g;
      raw[o + 2] = b;
    }
  }
  const idat = zlib.deflateSync(raw, { level: 6 });
  return Buffer.concat([sig, pngChunk('IHDR', ihdr), pngChunk('IDAT', idat), pngChunk('IEND', Buffer.alloc(0))]);
}

export function tier1Image() {
  return encodePng(64, 64, () => [255, 0, 0]);
}

export function tier2Image() {
  return encodePng(1000, 1400, (x, y) => {
    if (y < 160) return [30, 30, 50];
    if (x >= 40 && x < 100 && y >= 200 && y < 260) return [220, 30, 30];
    if (y >= 300 && y < 1330 && (y - 300) % 26 < 10) {
      if (x >= 40 && x < 580) return [60, 60, 60];
      if (x >= 640 && x < 960) return [60, 60, 60];
    }
    return [255, 255, 255];
  });
}

export function resolveKey(keyEnv) {
  if (keyEnv && env[keyEnv]) return { key: env[keyEnv], source: `env:${keyEnv}` };
  if (env.AGENT_DESIGN_KEY) return { key: env.AGENT_DESIGN_KEY, source: 'env:AGENT_DESIGN_KEY' };
  if (env.OPENCODE_GO_KEY) return { key: env.OPENCODE_GO_KEY, source: 'env:OPENCODE_GO_KEY' };
  const authPath = path.join(homedir(), '.local', 'share', 'opencode', 'auth.json');
  if (existsSync(authPath)) {
    try {
      const auth = JSON.parse(readFileSync(authPath, 'utf8'));
      for (const name of ['opencode-go', 'opencode-zen']) {
        if (auth[name]?.key) return { key: auth[name].key, source: `auth.json:${name}` };
      }
    } catch {}
  }
  return null;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function callOnce(cfg, payload) {
  const headers = { 'Content-Type': 'application/json' };
  if (cfg.format === 'anthropic-messages') {
    headers['x-api-key'] = cfg.key;
    headers['anthropic-version'] = '2023-06-01';
  } else {
    headers['Authorization'] = `Bearer ${cfg.key}`;
  }
  const url = cfg.endpoint + payload.path;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 90000);
  try {
    const res = await fetch(url, { method: 'POST', headers, body: JSON.stringify(payload.body), signal: ctrl.signal });
    const text = await res.text();
    let data = null;
    try { data = JSON.parse(text); } catch {}
    return { status: res.status, data, raw: text };
  } finally {
    clearTimeout(timer);
  }
}

export async function callModel(cfg, { question, imageB64, maxTokens = 600 }) {
  let last;
  for (let attempt = 0; attempt < 3; attempt++) {
    let result;
    try {
      if (cfg.format === 'openai-chat') {
        result = await callOnce(cfg, {
          path: '/chat/completions',
          body: {
            model: cfg.model,
            max_tokens: maxTokens,
            messages: [{
              role: 'user',
              content: [
                { type: 'text', text: question },
                { type: 'image_url', image_url: { url: `data:image/png;base64,${imageB64}` } },
              ],
            }],
          },
        });
        if (result.status === 200 && result.data) {
          const c = result.data.choices?.[0]?.message?.content;
          return { ok: true, text: typeof c === 'string' ? c : JSON.stringify(c) };
        }
      } else if (cfg.format === 'openai-responses') {
        result = await callOnce(cfg, {
          path: '/responses',
          body: {
            model: cfg.model,
            max_output_tokens: maxTokens,
            input: [{
              role: 'user',
              content: [
                { type: 'input_text', text: question },
                { type: 'input_image', image_url: `data:image/png;base64,${imageB64}` },
              ],
            }],
          },
        });
        if (result.status === 200 && result.data) {
          const t = (result.data.output ?? [])
            .filter((o) => o.type === 'message')
            .flatMap((o) => o.content ?? [])
            .map((c) => c.text ?? '')
            .join(' ');
          return { ok: true, text: t.trim() };
        }
      } else if (cfg.format === 'anthropic-messages') {
        result = await callOnce(cfg, {
          path: '/messages',
          body: {
            model: cfg.model,
            max_tokens: maxTokens,
            messages: [{
              role: 'user',
              content: [
                { type: 'image', source: { type: 'base64', media_type: 'image/png', data: imageB64 } },
                { type: 'text', text: question },
              ],
            }],
          },
        });
        if (result.status === 200 && result.data) {
          const t = (result.data.content ?? []).map((c) => c.text ?? '').join(' ');
          return { ok: true, text: t.trim() };
        }
      } else {
        return { ok: false, error: `unknown format ${cfg.format}` };
      }
    } catch (e) {
      last = { status: 0, raw: String(e?.message ?? e) };
      await sleep(1000 * (attempt + 1));
      continue;
    }
    const errText = result.data?.error?.message ?? result.raw ?? '';
    last = { status: result.status, raw: String(errText).slice(0, 220) };
    if (result.status >= 500 || result.status === 429) {
      await sleep(1000 * (attempt + 1));
      continue;
    }
    return { ok: false, rejected: result.status < 500 && result.status !== 429, error: last.raw };
  }
  return { ok: false, error: `retries exhausted: ${last?.raw ?? 'unknown'} (last status ${last?.status})`, transport: true };
}

function extractJsonLoose(text) {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const candidates = [];
  if (fenced) candidates.push(fenced[1]);
  const start = text.indexOf('{');
  if (start >= 0) {
    let depth = 0;
    let inStr = false;
    for (let i = start; i < text.length; i++) {
      const ch = text[i];
      if (inStr) { if (ch === '\\') i++; else if (ch === '"') inStr = false; continue; }
      if (ch === '"') inStr = true;
      else if (ch === '{') depth++;
      else if (ch === '}') { depth--; if (depth === 0) { candidates.push(text.slice(start, i + 1)); break; } }
    }
  }
  for (const c of candidates) {
    try { return JSON.parse(c); } catch {}
  }
  return null;
}

export async function runTier1(cfg) {
  const r = await callModel(cfg, { question: 'What color is this image? Answer with one word in English.', imageB64: tier1Image().toString('base64') });
  if (!r.ok) {
    return { outcome: r.transport ? 'error' : 'rejected', detail: r.error ?? '', answer: '' };
  }
  const pass = /\bred\b/i.test(r.text);
  return { outcome: pass ? 'pass' : 'silent-failure', detail: pass ? 'answered "Red"' : `answered "${r.text.slice(0, 80)}"`, answer: r.text.slice(0, 120) };
}

export async function runTier2(cfg) {
  const q = 'Look at this image carefully. It shows a page layout mock. Answer in English with ONLY a JSON object, no other text: {"header": "top" or "bottom", "columns": "one" or "two", "square": "<color word>"}';
  const r = await callModel(cfg, { question: q, imageB64: tier2Image().toString('base64'), maxTokens: 800 });
  if (!r.ok) {
    return { outcome: r.transport ? 'error' : 'rejected', detail: r.error ?? '', answer: '' };
  }
  const j = extractJsonLoose(r.text);
  if (!j) return { outcome: 'silent-failure', detail: `unparseable answer: ${r.text.slice(0, 100)}`, answer: r.text.slice(0, 120) };
  const headerOk = String(j.header ?? '').toLowerCase() === 'top';
  const colsOk = /two|^2$/i.test(String(j.columns ?? ''));
  const squareOk = /red/i.test(String(j.square ?? ''));
  const pass = headerOk && colsOk && squareOk;
  return {
    outcome: pass ? 'pass' : 'silent-failure',
    detail: pass ? 'correct layout reading' : `wrong layout reading: header=${j.header} columns=${j.columns} square=${j.square}`,
    answer: r.text.slice(0, 120),
  };
}

export function judge(t1, t2) {
  if (t1.outcome === 'rejected') return { vision: 'unsupported', failReason: 'rejected-by-provider', tiers: { tier1: 'fail', tier2: 'untested' } };
  if (t1.outcome === 'error') return { vision: 'flaky', failReason: 'endpoint-issue', tiers: { tier1: 'untested', tier2: 'untested' } };
  if (t1.outcome === 'silent-failure') return { vision: 'broken', failReason: 'silent-failure', tiers: { tier1: 'fail', tier2: 'untested' } };
  if (t2.outcome === 'pass') return { vision: 'supported', failReason: null, tiers: { tier1: 'pass', tier2: 'pass' } };
  if (t2.outcome === 'error') return { vision: 'vision-basic', failReason: null, tiers: { tier1: 'pass', tier2: 'untested' } };
  if (t2.outcome === 'rejected') return { vision: 'vision-basic', failReason: 'tier2-rejected', tiers: { tier1: 'pass', tier2: 'fail' } };
  return { vision: 'vision-basic', failReason: null, tiers: { tier1: 'pass', tier2: 'fail' } };
}

function inferFormat(model) {
  if (/^(gpt|grok|muse)/i.test(model)) return 'openai-responses';
  if (/^(qwen|minimax)/i.test(model)) return 'anthropic-messages';
  return 'openai-chat';
}

export function upsertEntry(registry, entry) {
  const existing = registry.entries.find((e) => e.model === entry.model && e.provider === entry.provider);
  if (existing) {
    existing.history ??= [];
    existing.history.push({ status: existing.vision, testedAt: existing.testedAt, note: existing.notes ?? '' });
    const history = existing.history;
    Object.assign(existing, entry);
    existing.history = history;
  } else {
    registry.entries.push({ ...entry, history: [] });
  }
  registry.entries.sort((a, b) => a.provider.localeCompare(b.provider) || a.model.localeCompare(b.model));
}

export function acquireRegistryLock(maxRetries = 30, retryDelayMs = 100) {
  for (let attempt = 0; attempt < maxRetries; attempt++) {
    try {
      const fd = openSync(LOCK_PATH, 'wx');
      closeSync(fd);
      return true;
    } catch (e) {
      if (existsSync(LOCK_PATH)) {
        try {
          const stats = statSync(LOCK_PATH);
          if (Date.now() - stats.mtimeMs > 30000) {
            unlinkSync(LOCK_PATH);
            continue;
          }
        } catch {}
      }
      const delay = retryDelayMs + Math.floor(Math.random() * 50);
      const start = Date.now();
      while (Date.now() - start < delay) {}
    }
  }
  return false;
}

export function releaseRegistryLock() {
  try {
    if (existsSync(LOCK_PATH)) unlinkSync(LOCK_PATH);
  } catch {}
}

function loadRegistry() {
  if (!existsSync(REGISTRY_PATH)) return { version: 1, entries: [] };
  return JSON.parse(readFileSync(REGISTRY_PATH, 'utf8'));
}

function saveRegistry(registry) {
  acquireRegistryLock();
  try {
    writeFileSync(REGISTRY_PATH, JSON.stringify(registry, null, 2) + '\n');
  } finally {
    releaseRegistryLock();
  }
}

async function probeModel({ provider, model, format, key, tier }) {
  const endpoint = PROVIDERS[provider].endpoint;
  const cfg = { endpoint, model, format, key };
  const t1 = tier === '2' ? { outcome: 'pass', detail: 'skipped', answer: '' } : await runTier1(cfg);
  const t2 = tier === '1' ? { outcome: 'untested', detail: 'skipped', answer: '' } : await runTier2(cfg);
  const verdict = judge(t1, t2);
  const evidence = [`tier1: ${t1.outcome} (${t1.detail})`, `tier2: ${t2.outcome} (${t2.detail})`].join(' | ');
  return {
    model,
    provider,
    endpoint,
    wireFormat: format,
    vision: verdict.vision,
    visionDetail: { tier1: verdict.tiers.tier1, tier2: verdict.tiers.tier2 },
    failReason: verdict.failReason,
    evidence: evidence.slice(0, 400),
    testedAt: TODAY,
    testedBy: 'probe.mjs v1',
  };
}

function parseArgs(list) {
  const out = { _: [] };
  for (let i = 0; i < list.length; i++) {
    const a = list[i];
    if (a === '--provider') out.provider = list[++i];
    else if (a === '--model') out.model = list[++i];
    else if (a === '--format') out.format = list[++i];
    else if (a === '--tier') out.tier = list[++i];
    else if (a === '--key-env') out.keyEnv = list[++i];
    else if (a === '--only') out.only = list[++i];
    else if (a === '--save') out.save = true;
    else if (a === '--retest') out.retest = true;
    else if (a === '--discover') out.discover = true;
    else if (a === '--report') out.report = true;
    else if (a === '--help' || a === '-h') out.help = true;
    else out._.push(a);
  }
  return out;
}

const HELP = `usage:
  node models/probe.mjs --provider <opencode-go|opencode-zen> --model <id> [--format <openai-chat|openai-responses|anthropic-messages>] [--tier 1|2|both] [--save] [--key-env VAR]
  node models/probe.mjs --retest --provider <name> [--only failed|all] [--save]
  node models/probe.mjs --discover --provider <name> [--save]
  node models/probe.mjs --report

key resolution: --key-env VAR > env AGENT_DESIGN_KEY > env OPENCODE_GO_KEY > ~/.local/share/opencode/auth.json
wire format is inferred from model name if not given and not in registry.
NOTE: registry.json has no file locking — do not run multiple --save probes concurrently.`;

function printReport(registry) {
  const rows = registry.entries.map((e) => `| ${e.model} | ${e.provider} | ${e.wireFormat ?? ''} | ${e.vision} | ${e.visionDetail?.tier1 ?? '-'} | ${e.visionDetail?.tier2 ?? '-'} | ${e.privacy ?? 'unknown'} | ${String(e.evidence ?? e.notes ?? '').split(' |')[0].slice(0, 80)} | ${e.testedAt} |`);
  console.log(['| model | provider | wire format | vision | tier1 | tier2 | privacy | evidence | tested |', '|---|---|---|---|---|---|---|---|---|', ...rows].join('\n'));
}

async function main() {
  const args = parseArgs(argv.slice(2));
  if (args.help || Object.keys(args).length === 1) {
    console.log(HELP);
    return;
  }
  if (args.report) {
    printReport(loadRegistry());
    return;
  }
  const registry = loadRegistry();

  if (args.discover) {
    if (!args.provider || !PROVIDERS[args.provider]) throw new Error('--provider required (one of: ' + Object.keys(PROVIDERS).join(', ') + ')');
    const endpoint = PROVIDERS[args.provider].endpoint;
    const res = await fetch(endpoint + '/models');
    const list = await res.json();
    const known = new Set(registry.entries.filter((e) => e.provider === args.provider).map((e) => e.model));
    const fresh = (list.data ?? []).map((m) => m.id).filter((id) => !known.has(id));
    for (const model of fresh) {
      const entry = {
        model, provider: args.provider, endpoint, wireFormat: inferFormat(model),
        vision: 'untested', visionDetail: { tier1: 'untested', tier2: 'untested' },
        failReason: 'not-yet-probed', notes: 'auto-discovered; wire format inferred',
        testedAt: TODAY, testedBy: 'probe.mjs --discover',
      };
      if (args.save) upsertEntry(registry, entry);
      console.log(`discovered: ${model} (${entry.wireFormat})`);
    }
    if (!fresh.length) console.log('no new models found');
    if (args.save) saveRegistry(registry);
    return;
  }

  if (args.retest) {
    if (!args.provider || !PROVIDERS[args.provider]) throw new Error('--provider required for --retest');
    const keyInfo = resolveKey();
    if (!keyInfo) throw new Error('no API key found (see --help)');
    console.log(`key source: ${keyInfo.source}`);
    const only = args.only ?? 'failed';
    const targets = registry.entries.filter((e) => e.provider === args.provider)
      .filter((e) => (only === 'all' ? true : !['supported'].includes(e.vision)));
    for (const e of targets) {
      console.log(`retesting ${e.model} ...`);
      try {
        const entry = await probeModel({ provider: args.provider, model: e.model, format: e.wireFormat, key: keyInfo.key, tier: 'both' });
        entry.privacy = e.privacy;
        upsertEntry(registry, entry);
        console.log(`  -> ${entry.vision} (${entry.evidence})`);
      } catch (err) {
        console.log(`  -> probe error: ${err.message}`);
      }
    }
    if (args.save ?? true) saveRegistry(registry);
    console.log('registry saved');
    return;
  }

  if (!args.model) throw new Error('--model required');
  if (!args.provider || !PROVIDERS[args.provider]) throw new Error('--provider required (one of: ' + Object.keys(PROVIDERS).join(', ') + ')');
  const keyInfo = resolveKey(args.keyEnv);
  if (!keyInfo) throw new Error('no API key found (see --help)');
  const existing = registry.entries.find((e) => e.model === args.model && e.provider === args.provider);
  const format = args.format ?? existing?.wireFormat ?? inferFormat(args.model);
  console.log(`probing ${args.provider}/${args.model} format=${format} tier=${args.tier ?? 'both'} key=${keyInfo.source}`);
  const entry = await probeModel({ provider: args.provider, model: args.model, format, key: keyInfo.key, tier: args.tier ?? 'both' });
  if (existing?.privacy) entry.privacy = existing.privacy;
  console.log(JSON.stringify(entry, null, 2));
  if (args.save) {
    upsertEntry(registry, entry);
    saveRegistry(registry);
    console.log('registry saved');
  }
}

const isMain = argv[1] && import.meta.url === pathToFileURL(argv[1]).href;
if (isMain) {
  main().catch((e) => {
    console.error(String(e?.message ?? e));
    process.exitCode = 1;
  });
}
