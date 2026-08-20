import { chromium } from 'playwright';
import type { Browser, Page } from 'playwright';
import { pathToFileURL } from 'node:url';
import { mkdirSync } from 'node:fs';
import path from 'node:path';

export interface RenderIssue {
  kind: string;
  severity: 'high' | 'medium' | 'low';
  detail: string;
}

export interface RenderOutput {
  htmlPath: string;
  screenshotPath: string;
  issues: RenderIssue[];
  pageCount: number;
  contentHeightPx: number;
}

export interface RenderOptions {
  overlayBoundaries?: boolean;
}

const A4_WIDTH_PX = 794;
const A4_HEIGHT_PX = 1123;

const PAGE_CHECKS = () => {
  const issues: { kind: string; severity: string; detail: string }[] = [];
  const doc = document.scrollingElement as HTMLElement;

  if (doc.scrollWidth > doc.clientWidth + 1) {
    issues.push({
      kind: 'horizontal-overflow',
      severity: 'high',
      detail: `page is ${doc.scrollWidth}px wide but viewport is ${doc.clientWidth}px`,
    });
  }

  let clipped = 0;
  const els = document.querySelectorAll('body *');
  for (let i = 0; i < els.length; i++) {
    const el = els[i] as HTMLElement;
    const cs = getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden') continue;
    if (el.clientWidth > 0 && el.scrollWidth > el.clientWidth + 2 && cs.overflowX !== 'visible') clipped++;
    else if (cs.textOverflow === 'ellipsis' && el.scrollWidth > el.clientWidth + 2) clipped++;
  }
  if (clipped > 0) {
    issues.push({ kind: 'clipped-text', severity: 'medium', detail: `${clipped} element(s) clip or ellipsize their content` });
  }

  const headings = document.querySelectorAll('h1, h2, h3, h4');
  let orphanHeadings = 0;
  const sampleOrphans: string[] = [];
  for (let i = 0; i < headings.length; i++) {
    const h = headings[i] as HTMLElement;
    const cs = getComputedStyle(h);
    if (cs.display === 'none' || cs.visibility === 'hidden') continue;
    const rect = h.getBoundingClientRect();
    const docTop = rect.top + window.scrollY;
    const docBottom = rect.bottom + window.scrollY;
    if (docBottom <= 0) continue;
    const pageIdx = Math.floor(docTop / 1123);
    const pageBottom = (pageIdx + 1) * 1123;
    if (docTop < pageBottom && pageBottom - docBottom < 80 && pageBottom - docBottom >= 0 && doc.scrollHeight > pageBottom) {
      orphanHeadings++;
      sampleOrphans.push(h.textContent?.trim().slice(0, 25) || h.tagName);
    }
  }
  if (orphanHeadings > 0) {
    issues.push({
      kind: 'orphan-heading',
      severity: 'medium',
      detail: `${orphanHeadings} heading(s) placed at bottom of page before break (e.g. "${sampleOrphans[0]}")`,
    });
  }

  function parseRgb(colorStr: string): { r: number; g: number; b: number; a: number } | null {
    const m = colorStr.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)/);
    if (m) {
      return { r: parseInt(m[1]), g: parseInt(m[2]), b: parseInt(m[3]), a: m[4] !== undefined ? parseFloat(m[4]) : 1 };
    }
    return null;
  }

  function lum(r: number, g: number, b: number): number {
    const a = [r, g, b].map((v) => {
      const c = v / 255;
      return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
    });
    return 0.2126 * a[0] + 0.7152 * a[1] + 0.0722 * a[2];
  }

  function contrast(rgb1: { r: number; g: number; b: number }, rgb2: { r: number; g: number; b: number }): number {
    const l1 = lum(rgb1.r, rgb1.g, rgb1.b);
    const l2 = lum(rgb2.r, rgb2.g, rgb2.b);
    return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
  }

  function getEffectiveBg(el: HTMLElement): { r: number; g: number; b: number; a: number } {
    let cur: HTMLElement | null = el;
    while (cur && cur !== document.documentElement) {
      const cs = getComputedStyle(cur);
      const bg = parseRgb(cs.backgroundColor);
      if (bg && bg.a > 0.2) return bg;
      cur = cur.parentElement;
    }
    return { r: 255, g: 255, b: 255, a: 1 };
  }

  let lowContrastCount = 0;
  let sampleLowContrast = '';
  for (let i = 0; i < els.length; i++) {
    const el = els[i] as HTMLElement;
    if (!el.textContent?.trim() || el.children.length > 0) continue;
    const cs = getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden') continue;
    const fg = parseRgb(cs.color);
    if (!fg || fg.a < 0.2) continue;
    const bg = getEffectiveBg(el);
    const ratio = contrast(fg, bg);
    const fontSizePx = parseFloat(cs.fontSize) || 14;
    const isBold = parseInt(cs.fontWeight) >= 700 || cs.fontWeight === 'bold';
    const threshold = (fontSizePx >= 24 || (fontSizePx >= 18.5 && isBold)) ? 3.0 : 4.5;
    if (ratio < threshold && ratio > 1.01) {
      lowContrastCount++;
      if (!sampleLowContrast) sampleLowContrast = `"${el.textContent.trim().slice(0, 20)}" (${ratio.toFixed(1)}:1 < ${threshold}:1)`;
    }
  }
  if (lowContrastCount > 0) {
    issues.push({
      kind: 'low-contrast',
      severity: 'medium',
      detail: `${lowContrastCount} text element(s) have low contrast against background: ${sampleLowContrast}`,
    });
  }

  const h = doc.scrollHeight;
  const pages = Math.max(1, Math.ceil(h / 1123));
  if (pages > 2) {
    issues.push({ kind: 'page-count', severity: 'low', detail: `${pages} A4 pages (artifact should ideally be 1-2)` });
  }

  return { issues, height: h, pages };
};

export class Renderer {
  private browser?: Browser;

  private async browser_(): Promise<Browser> {
    if (!this.browser) {
      this.browser = await chromium.launch({ headless: true });
    }
    return this.browser;
  }

  private async newPage(): Promise<Page> {
    const page = await (await this.browser_()).newPage({
      viewport: { width: A4_WIDTH_PX, height: A4_HEIGHT_PX },
      deviceScaleFactor: 2,
    });
    await page.emulateMedia({ media: 'print' });
    return page;
  }

  async render(htmlPath: string, screenshotPath: string, opts: RenderOptions = {}): Promise<RenderOutput> {
    const page = await this.newPage();
    try {
      await page.goto(pathToFileURL(htmlPath).href, { waitUntil: 'networkidle' });
      await page.evaluate(() => (document as any).fonts?.ready);
      await page.waitForTimeout(150);
      const checks = await page.evaluate(PAGE_CHECKS);
      mkdirSync(path.dirname(screenshotPath), { recursive: true });

      if (opts.overlayBoundaries && checks.pages > 1) {
        await page.evaluate((pageCount) => {
          for (let p = 1; p < pageCount; p++) {
            const div = document.createElement('div');
            div.style.position = 'absolute';
            div.style.left = '0';
            div.style.right = '0';
            div.style.top = `${p * 1123}px`;
            div.style.height = '0';
            div.style.borderTop = '2px dashed rgba(220, 50, 50, 0.75)';
            div.style.pointerEvents = 'none';
            div.style.zIndex = '999999';
            const label = document.createElement('span');
            label.innerText = `--- A4 Page ${p} / ${p + 1} Break Line ---`;
            label.style.position = 'absolute';
            label.style.right = '12px';
            label.style.top = '-16px';
            label.style.fontSize = '10px';
            label.style.fontFamily = 'sans-serif';
            label.style.color = '#dc3232';
            label.style.background = '#ffffff';
            label.style.padding = '1px 5px';
            label.style.border = '1px solid #dc3232';
            div.appendChild(label);
            document.body.appendChild(div);
          }
        }, checks.pages);
      }

      await page.screenshot({ path: screenshotPath, fullPage: true, type: 'jpeg', quality: 85 });
      return {
        htmlPath,
        screenshotPath,
        issues: checks.issues as RenderIssue[],
        pageCount: checks.pages,
        contentHeightPx: checks.height,
      };
    } finally {
      await page.close();
    }
  }

  async exportPdf(htmlPath: string, pdfPath: string): Promise<string> {
    const page = await this.newPage();
    try {
      await page.goto(pathToFileURL(htmlPath).href, { waitUntil: 'networkidle' });
      await page.evaluate(() => (document as any).fonts?.ready);
      await page.waitForTimeout(150);
      mkdirSync(path.dirname(pdfPath), { recursive: true });
      await page.pdf({ path: pdfPath, format: 'A4', printBackground: true });
      return pdfPath;
    } finally {
      await page.close();
    }
  }

  async close(): Promise<void> {
    if (this.browser) {
      await this.browser.close();
      this.browser = undefined;
    }
  }
}
