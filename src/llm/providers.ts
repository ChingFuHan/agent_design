import { postJson, type ChatTurn, type ChatOptions, type LLMResult, type LLMClient, type ProviderEndpoint } from './client.js';

function dataUrl(img: { data: string; mediaType: string }): string {
  return `data:${img.mediaType};base64,${img.data}`;
}

async function callOpenAIChat(cfg: ProviderEndpoint, turns: ChatTurn[], opts: ChatOptions): Promise<LLMResult> {
  const messages: any[] = [];
  if (opts.system) messages.push({ role: 'system', content: opts.system });
  for (const t of turns) {
    if (t.images?.length) {
      messages.push({
        role: t.role,
        content: [
          ...t.images.map((img) => ({ type: 'image_url', image_url: { url: dataUrl(img) } })),
          { type: 'text', text: t.content },
        ],
      });
    } else {
      messages.push({ role: t.role, content: t.content });
    }
  }
  const data = await postJson(`${cfg.endpoint}/chat/completions`, { Authorization: `Bearer ${cfg.apiKey}` }, {
    model: cfg.model,
    max_tokens: opts.maxTokens ?? 8192,
    messages,
  });
  const c = data.choices?.[0]?.message?.content;
  return {
    text: typeof c === 'string' ? c : JSON.stringify(c ?? ''),
    usage: { input: data.usage?.prompt_tokens ?? 0, output: data.usage?.completion_tokens ?? 0 },
    model: cfg.model,
  };
}

async function callOpenAIResponses(cfg: ProviderEndpoint, turns: ChatTurn[], opts: ChatOptions): Promise<LLMResult> {
  const input: any[] = [];
  for (const t of turns) {
    if (t.images?.length) {
      input.push({
        role: t.role,
        content: [
          ...t.images.map((img) => ({ type: 'input_image', image_url: dataUrl(img) })),
          { type: 'input_text', text: t.content },
        ],
      });
    } else {
      input.push({ role: t.role, content: [{ type: 'input_text', text: t.content }] });
    }
  }
  const data = await postJson(`${cfg.endpoint}/responses`, { Authorization: `Bearer ${cfg.apiKey}` }, {
    model: cfg.model,
    max_output_tokens: opts.maxTokens ?? 8192,
    instructions: opts.system ?? undefined,
    input,
  });
  const text = (data.output ?? [])
    .filter((o: any) => o.type === 'message')
    .flatMap((o: any) => o.content ?? [])
    .map((c: any) => c.text ?? '')
    .join(' ');
  return {
    text: text.trim(),
    usage: { input: data.usage?.input_tokens ?? 0, output: data.usage?.output_tokens ?? 0 },
    model: cfg.model,
  };
}

async function callAnthropicMessages(cfg: ProviderEndpoint, turns: ChatTurn[], opts: ChatOptions): Promise<LLMResult> {
  const messages: any[] = turns.map((t) => ({
    role: t.role,
    content: t.images?.length
      ? [
          ...t.images.map((img) => ({ type: 'image', source: { type: 'base64', media_type: img.mediaType, data: img.data } })),
          { type: 'text', text: t.content },
        ]
      : t.content,
  }));
  const data = await postJson(
    `${cfg.endpoint}/messages`,
    { 'x-api-key': cfg.apiKey, 'anthropic-version': '2023-06-01' },
    {
      model: cfg.model,
      max_tokens: opts.maxTokens ?? 8192,
      system: opts.system ?? undefined,
      messages,
    },
  );
  const text = (data.content ?? []).map((c: any) => (c.type === 'text' ? c.text : '')).join(' ');
  return {
    text: text.trim(),
    usage: { input: data.usage?.input_tokens ?? 0, output: data.usage?.output_tokens ?? 0 },
    model: cfg.model,
  };
}

export function createProviderClient(cfg: ProviderEndpoint): LLMClient {
  return {
    get model() {
      return cfg.model;
    },
    async chat(turns: ChatTurn[], opts: ChatOptions = {}): Promise<LLMResult> {
      if (cfg.wireFormat === 'openai-chat') return callOpenAIChat(cfg, turns, opts);
      if (cfg.wireFormat === 'openai-responses') return callOpenAIResponses(cfg, turns, opts);
      if (cfg.wireFormat === 'anthropic-messages') return callAnthropicMessages(cfg, turns, opts);
      throw new Error(`unknown wire format: ${cfg.wireFormat}`);
    },
  };
}
