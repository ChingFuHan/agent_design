export function extractFencedBlocks(text: string, lang: string): string[] {
  const re = new RegExp('```' + lang + '\\s*\\n([\\s\\S]*?)```', 'g');
  const out: string[] = [];
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) out.push(m[1].trim());
  return out;
}

function firstBalancedObject(text: string): string | null {
  const start = text.indexOf('{');
  if (start < 0) return null;
  let depth = 0;
  let inStr = false;
  for (let i = start; i < text.length; i++) {
    const ch = text[i];
    if (inStr) {
      if (ch === '\\') i++;
      else if (ch === '"') inStr = false;
      continue;
    }
    if (ch === '"') inStr = true;
    else if (ch === '{') depth++;
    else if (ch === '}') {
      depth--;
      if (depth === 0) return text.slice(start, i + 1);
    }
  }
  return null;
}

export function extractJson<T = any>(text: string): T | null {
  for (const blk of extractFencedBlocks(text, 'json')) {
    try {
      return JSON.parse(blk) as T;
    } catch {}
  }
  const loose = firstBalancedObject(text);
  if (loose) {
    try {
      return JSON.parse(loose) as T;
    } catch {}
  }
  return null;
}

export function extractHtml(text: string): string | null {
  const blocks = extractFencedBlocks(text, 'html');
  if (blocks.length) return blocks[0];
  const m = text.match(/<!doctype[\s\S]*<\/html>/i) ?? text.match(/<html[\s\S]*<\/html>/i);
  return m ? m[0] : null;
}
