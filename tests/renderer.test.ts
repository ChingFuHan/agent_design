import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { Renderer } from '../src/render/renderer.js';
import { mkdtempSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const fixtures = path.dirname(fileURLToPath(import.meta.url)) + path.sep + 'fixtures' + path.sep;
let outDir: string;
let renderer: Renderer;

beforeAll(() => {
  outDir = mkdtempSync(path.join(tmpdir(), 'agent-design-render-'));
  renderer = new Renderer();
});

afterAll(async () => {
  await renderer.close();
  rmSync(outDir, { recursive: true, force: true });
});

describe('renderer', () => {
  it('detects horizontal overflow and clipped text', async () => {
    const out = await renderer.render(fixtures + 'overflow.html', path.join(outDir, 'overflow.png'));
    const kinds = out.issues.map((i) => i.kind);
    expect(kinds).toContain('horizontal-overflow');
    expect(kinds).toContain('clipped-text');
    expect(existsSync(out.screenshotPath)).toBe(true);
  });

  it('detects low contrast and orphan headings', async () => {
    const out = await renderer.render(fixtures + 'layout-issues.html', path.join(outDir, 'layout-issues.png'), {
      overlayBoundaries: true,
    });
    const kinds = out.issues.map((i) => i.kind);
    expect(kinds).toContain('low-contrast');
    expect(kinds).toContain('orphan-heading');
    expect(out.pageCount).toBeGreaterThanOrEqual(2);
    expect(existsSync(out.screenshotPath)).toBe(true);
  });

  it('finds no issues on a clean page', async () => {
    const out = await renderer.render(fixtures + 'clean.html', path.join(outDir, 'clean.png'));
    expect(out.issues).toEqual([]);
    expect(out.pageCount).toBe(1);
    expect(existsSync(out.screenshotPath)).toBe(true);
  });

  it('exports a PDF', async () => {
    const pdf = path.join(outDir, 'clean.pdf');
    await renderer.exportPdf(fixtures + 'clean.html', pdf);
    expect(existsSync(pdf)).toBe(true);
    const size = (await import('node:fs')).statSync(pdf).size;
    expect(size).toBeGreaterThan(1000);
  });
});
