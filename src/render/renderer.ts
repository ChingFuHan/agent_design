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
  const h = doc.scrollHeight;
  const pages = Math.max(1, Math.ceil(h / 1123));
  if (pages > 2) {
    issues.push({ kind: 'page-count', severity: 'low', detail: `${pages} A4 pages (a CV should be 1-2)` });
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

  async render(htmlPath: string, screenshotPath: string): Promise<RenderOutput> {
    const page = await this.newPage();
    try {
      await page.goto(pathToFileURL(htmlPath).href, { waitUntil: 'networkidle' });
      await page.evaluate(() => (document as any).fonts?.ready);
      await page.waitForTimeout(150);
      const checks = await page.evaluate(PAGE_CHECKS);
      mkdirSync(path.dirname(screenshotPath), { recursive: true });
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
