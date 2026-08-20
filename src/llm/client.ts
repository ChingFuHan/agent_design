export interface ImageInput {
  data: string;
  mediaType: string;
}

export interface ChatTurn {
  role: 'user' | 'assistant';
  content: string;
  images?: ImageInput[];
}

export interface ChatOptions {
  system?: string;
  maxTokens?: number;
}

export interface LLMResult {
  text: string;
  usage: { input: number; output: number };
  model: string;
}

export interface LLMClient {
  readonly model: string;
  chat(turns: ChatTurn[], opts?: ChatOptions): Promise<LLMResult>;
}

export type WireFormat = 'openai-chat' | 'openai-responses' | 'anthropic-messages';

export interface ProviderEndpoint {
  endpoint: string;
  apiKey: string;
  model: string;
  wireFormat: WireFormat;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function postJson(
  url: string,
  headers: Record<string, string>,
  body: unknown,
  { timeoutMs = 240000, retries = 3 }: { timeoutMs?: number; retries?: number } = {},
): Promise<any> {
  let lastErr: unknown = null;
  for (let attempt = 0; attempt <= retries; attempt++) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...headers },
        body: JSON.stringify(body),
        signal: ctrl.signal,
      });
      const text = await res.text();
      if (!res.ok) {
        const err = new Error(`HTTP ${res.status}: ${text.slice(0, 300)}`);
        const isTransient = res.status === 408 || res.status === 429 || res.status >= 500;
        if (isTransient && attempt < retries) {
          lastErr = err;
          const delay = Math.min(1000 * Math.pow(2, attempt) + Math.floor(Math.random() * 500), 10000);
          await sleep(delay);
          continue;
        }
        throw err;
      }
      return JSON.parse(text);
    } catch (e: any) {
      if (e?.name === 'AbortError' || e instanceof TypeError || e?.code === 'ECONNRESET' || e?.code === 'ETIMEDOUT') {
        lastErr = e;
        if (attempt < retries) {
          const delay = Math.min(1000 * Math.pow(2, attempt) + Math.floor(Math.random() * 500), 10000);
          await sleep(delay);
          continue;
        }
        throw new Error(`network error after retries: ${String(lastErr)}`);
      }
      throw e;
    } finally {
      clearTimeout(timer);
    }
  }
  throw lastErr ?? new Error('unreachable');
}
