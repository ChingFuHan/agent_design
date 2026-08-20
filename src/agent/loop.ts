import { readFileSync, writeFileSync, mkdirSync, copyFileSync } from 'node:fs';
import path from 'node:path';
import { fill, loadPrompt } from '../prompts.js';
import { extractHtml, extractJson } from './parse.js';
import { getDirectionBriefs } from './directions.js';
import type { Renderer } from '../render/renderer.js';
import type { LLMClient, LLMResult, ImageInput } from '../llm/client.js';
import type { LLMFactory } from '../llm/factory.js';
import {
  appendTranscript,
  confirmAllDrafts,
  confirmDraftById,
  countDrafts,
  exportContentJson,
  listDrafts,
  mergeKnown,
  projectDir,
  saveProject,
  setState,
  trackTokens,
  transcriptTail,
  undoIteration,
  type DesignDirection,
  type DraftItem,
  type ProjectState,
  type RenderIssueSummary,
} from '../state/project.js';

export interface AgentDeps {
  llmFor: LLMFactory;
  renderer: Renderer;
  onProgress?: (msg: string) => void;
  maxAutoRefineRounds: number;
  strictProvenance?: boolean;
}

interface CritiqueIssue {
  severity: string;
  area: string;
  problem: string;
  fix: string;
}

interface CritiqueResult {
  verdict: string;
  issues: CritiqueIssue[];
  summary: string;
}

export class Agent {
  constructor(private deps: AgentDeps, public state: ProjectState) {}

  private prog(msg: string): void {
    this.deps.onProgress?.(msg);
  }

  private pdir(): string {
    return projectDir(this.state.id);
  }

  private history(n = 10): string {
    const tail = transcriptTail(this.state.id, n);
    if (!tail.length) return '(none)';
    return tail.map((t) => `${t.role === 'user' ? 'user' : 'agent'}: ${t.text.slice(0, 300)}`).join('\n');
  }

  private async callRaw(phase: string, system: string, userMsg: string, images?: ImageInput[]): Promise<LLMResult> {
    const client = this.deps.llmFor(phase, { vision: !!images?.length });
    const turns = [{ role: 'user' as const, content: userMsg, images }];
    const result = await client.chat(turns, { system, maxTokens: 16000 });
    trackTokens(this.state, phase, result.usage);
    return result;
  }

  private async callJson<T = any>(phase: string, system: string, userMsg: string, images?: ImageInput[]): Promise<T> {
    const res = await this.callRaw(phase, system, userMsg, images);
    const parsed = extractJson<T>(res.text);
    if (!parsed) throw new Error(`${phase}: model output was not parseable JSON`);
    return parsed;
  }

  async handle(raw: string): Promise<string> {
    const msg = raw.trim();
    if (!msg) return '';
    appendTranscript(this.state.id, { role: 'user', text: msg });
    let reply: string;
    try {
      reply = await this.route(msg);
    } catch (err: any) {
      reply = `[error] ${err?.message ?? String(err)}\n(state unchanged — you can retry or rephrase)`;
    }
    appendTranscript(this.state.id, { role: 'assistant', text: reply });
    this.state.updatedAt = new Date().toISOString();
    saveProject(this.state);
    return reply;
  }

  private async route(msg: string): Promise<string> {
    switch (this.state.workflowState) {
      case 'DISCOVER':
        return this.phaseDiscover(msg);
      case 'INTERVIEW':
        return this.phaseInterview(msg);
      case 'STRUCTURE':
        return this.phaseStructure(msg);
      case 'CREATE':
        return this.phaseCreate(msg);
      case 'RENDER':
        return this.phaseRenderPending(msg);
      case 'REVIEW':
        return this.phaseReview(msg);
      case 'REFINE':
        return this.phaseRefine(msg, 'user-feedback');
      case 'DELIVER':
        return this.phaseDeliver(msg);
      default:
        throw new Error(`unknown workflow state: ${this.state.workflowState}`);
    }
  }

  private async phaseDiscover(msg: string): Promise<string> {
    const system = fill(loadPrompt('discover'), { MESSAGE: msg });
    const res = await this.callJson<any>('discover', system, msg);
    this.state.intent = res.intent ?? 'design artifact';
    if (res.artifactType) this.state.artifactType = String(res.artifactType);
    if (res.language) this.state.language = String(res.language);
    mergeKnown(this.state, res.known);
    if (Array.isArray(res.missing)) this.state.missing = res.missing;
    setState(this.state, 'INTERVIEW');
    return this.phaseInterview(msg);
  }

  private async phaseInterview(msg: string): Promise<string> {
    const system = fill(loadPrompt('interview'), {
      ARTIFACT: this.state.artifactType,
      LANGUAGE: this.state.language,
      KNOWN: JSON.stringify(this.state.known, null, 1),
      MISSING: JSON.stringify(this.state.missing),
      CONTENT: JSON.stringify(this.state.content ?? { sections: [] }),
      HISTORY: this.history(),
      MESSAGE: msg,
    });
    const res = await this.callJson<any>('interview', system, msg);
    mergeKnown(this.state, res.extracted);
    if (Array.isArray(res.missing)) this.state.missing = res.missing;
    if (res.action === 'ready') {
      setState(this.state, 'STRUCTURE');
      return this.phaseStructure(msg);
    }
    return res.reply ?? '(no reply)';
  }

  private async phaseStructure(msg: string): Promise<string> {
    const system = fill(loadPrompt('structure'), {
      ARTIFACT: this.state.artifactType,
      LANGUAGE: this.state.language,
      KNOWN: JSON.stringify(this.state.known, null, 1),
      MISSING: JSON.stringify(this.state.missing),
      CONTENT: JSON.stringify(this.state.content ?? { sections: [] }),
      HISTORY: this.history(),
    });
    const res = await this.callJson<any>('structure', system, msg);
    if (res.content?.sections) this.state.content = res.content;
    if (Array.isArray(res.missing)) this.state.missing = res.missing;
    if (!res.proceed) {
      setState(this.state, 'INTERVIEW');
      return res.reply ?? '還需要一些資訊才能開始。';
    }
    setState(this.state, 'CREATE');
    return this.phaseCreate(msg);
  }

  private async phaseCreate(_msg: string): Promise<string> {
    this.prog('generating 3 design directions (layout / density / typography differ)...');
    const dirDir = path.join(this.pdir(), 'directions');
    mkdirSync(dirDir, { recursive: true });
    const content = JSON.stringify(this.state.content ?? { sections: [] }, null, 1);
    const briefs = getDirectionBriefs(this.state.artifactType);
    const results = await Promise.all(
      briefs.map((b) => this.createOneDirection(b, content)),
    );
    const directions: DesignDirection[] = [];
    for (let i = 0; i < results.length; i++) {
      const r = results[i];
      const brief = briefs[i];
      const htmlPath = path.join(dirDir, `${brief.id}.html`);
      writeFileSync(htmlPath, r.html, 'utf8');
      this.prog(`rendering ${brief.id} (${brief.name})...`);
      const screenshotPath = path.join(dirDir, `${brief.id}.png`);
      const out = await this.deps.renderer.render(htmlPath, screenshotPath);
      directions.push({
        id: brief.id,
        name: brief.name,
        description: r.description,
        traits: brief.traits,
        htmlPath,
        screenshotPath: out.screenshotPath,
        renderIssues: out.issues,
      });
    }
    this.state.designDirections = directions;
    setState(this.state, 'RENDER');
    setState(this.state, 'REVIEW');
    return this.presentDirections();
  }

  private async createOneDirection(
    brief: { id: string; name: string; traits: Record<string, string>; brief: string },
    contentJson: string,
  ): Promise<{ html: string; description: string }> {
    const system = fill(loadPrompt('create'), {
      ARTIFACT: this.state.artifactType,
      LANGUAGE: this.state.language,
      BRIEF: brief.brief,
      CONTENT: contentJson,
    });
    const res = await this.callRaw('create', system, 'Create the design now.');
    const html = extractHtml(res.text);
    if (!html || html.length < 200 || !/<html|<!doctype/i.test(html)) {
      throw new Error(`create (${brief.name}): model did not return a usable HTML document`);
    }
    const meta = extractJson<any>(res.text);
    return { html, description: meta?.description ?? brief.name };
  }

  private presentDirections(): string {
    const lines = this.state.designDirections.map(
      (d, i) =>
        `${i + 1}. ${d.name} — ${d.description}\n   screenshot: ${d.screenshotPath}`,
    );
    const lang = this.state.language.startsWith('zh') ? 'zh' : 'en';
    const tail =
      lang === 'zh'
        ? '回覆「1 / 2 / 3」或直接告訴我你的偏好（例如「第二版比較好，但希望更簡潔」）。選定後我會實際看畫面、找問題、自動修正再重新輸出。'
        : 'Reply "1 / 2 / 3" or tell me your preference in natural language (e.g. "the second one, but simpler"). After you pick one, I will visually inspect the rendered page, fix issues, and re-render automatically.';
    return `${lang === 'zh' ? '三個設計方向已完成並渲染：' : 'Three design directions are ready and rendered:'}\n\n${lines.join('\n\n')}\n\n${tail}`;
  }

  private async phaseRenderPending(_msg: string): Promise<string> {
    for (const d of this.state.designDirections) {
      if (!d.screenshotPath) {
        const out = await this.deps.renderer.render(d.htmlPath, path.join(path.dirname(d.htmlPath), `${d.id}.png`));
        d.screenshotPath = out.screenshotPath;
        d.renderIssues = out.issues;
      }
    }
    setState(this.state, 'REVIEW');
    return this.presentDirections();
  }

  private async phaseReview(msg: string): Promise<string> {
    if (!this.state.designDirections.length) {
      setState(this.state, 'CREATE');
      return this.phaseCreate(msg);
    }
    if (!this.state.chosenDirection) {
      const system = fill(loadPrompt('review-pick'), {
        COUNT: String(this.state.designDirections.length),
        DIRECTIONS: this.state.designDirections
          .map((d, i) => `${i + 1}. ${d.name} — ${d.description} [${JSON.stringify(d.traits)}]`)
          .join('\n'),
        MESSAGE: msg,
        LANGUAGE: this.state.language,
      });
      const res = await this.callJson<any>('review-pick', system, msg);
      if (res.action === 'choose' && Number.isInteger(res.direction) && res.direction >= 1 && res.direction <= this.state.designDirections.length) {
        const d = this.state.designDirections[res.direction - 1];
        this.state.chosenDirection = d.id;
        return this.autoVisualLoop(d, String(res.feedback ?? ''));
      }
      if (res.action === 'restart') {
        setState(this.state, 'CREATE');
        return this.phaseCreate(msg);
      }
      return res.reply ?? '(no reply)';
    }
    if (this.state.chosenDirection) {
      if (this.isStrictProvenance() && this.hasUnconfirmedDrafts()) {
        const lower = msg.toLowerCase();
        if (
          lower.includes('確認') ||
          lower.includes('confirm') ||
          lower.includes('approve') ||
          lower.includes('接受') ||
          lower === 'yes' ||
          lower === 'ok' ||
          lower === 'y'
        ) {
          const confirmed = this.confirmDrafts();
          setState(this.state, 'DELIVER');
          await this.exportDeliverables();
          const zh = this.state.language.startsWith('zh');
          const note = zh
            ? `已確認 ${confirmed.count} 處草稿內容。`
            : `Confirmed ${confirmed.count} draft item(s).`;
          return `${note}\n\n` + this.deliveryReply(true, []);
        }
      }
      const d = this.chosen();
      if (!d) {
        this.state.chosenDirection = null;
        return this.phaseReview(msg);
      }
      return this.phaseRefine(msg, 'user-feedback');
    }
    return '(no reply)';
  }

  private chosen(): DesignDirection | null {
    return this.state.designDirections.find((d) => d.id === this.state.chosenDirection) ?? null;
  }

  private async critique(d: DesignDirection): Promise<CritiqueResult> {
    const out = await this.deps.renderer.render(d.htmlPath, d.screenshotPath, { overlayBoundaries: true });
    d.renderIssues = out.issues;
    const progIssues = out.issues.length
      ? out.issues.map((i) => `${i.severity}/${i.kind}: ${i.detail}`).join('; ')
      : 'none';
    const system = fill(loadPrompt('critique'), {
      ARTIFACT: this.state.artifactType,
      LANGUAGE: this.state.language,
      TRAITS: JSON.stringify(d.traits),
      RENDER_ISSUES: progIssues,
    });
    const image: ImageInput = {
      data: readFileSync(d.screenshotPath).toString('base64'),
      mediaType: 'image/jpeg',
    };
    const res = await this.callJson<CritiqueResult>('critique', system, 'Review the attached screenshot of the current design.', [image]);
    const issues: CritiqueIssue[] = Array.isArray(res.issues) ? res.issues : [];
    for (const p of out.issues) {
      issues.push({ severity: p.severity, area: 'page', problem: `${p.kind}: ${p.detail}`, fix: 'fix the layout so nothing overflows or clips' });
    }
    const verdict = issues.some((i) => i.severity === 'high' || i.severity === 'medium') ? 'refine' : 'pass';
    return { verdict, issues, summary: res.summary ?? '' };
  }

  private async refineDirection(
    d: DesignDirection,
    issues: CritiqueIssue[],
    userFeedback: string,
  ): Promise<{ html: string; summary: string; changes: string[] }> {
    const system = fill(loadPrompt('refine'), {
      TRAITS: JSON.stringify(d.traits),
      MESSAGE: userFeedback,
      ISSUES: issues.map((i) => `- [${i.severity}] ${i.area}: ${i.problem} -> fix: ${i.fix}`).join('\n') || '- (user feedback only)',
      HTML: readFileSync(d.htmlPath, 'utf8'),
      LANGUAGE: this.state.language,
    });
    const res = await this.callRaw('refine', system, 'Refine the design now.');
    const html = extractHtml(res.text);
    if (!html || html.length < 200 || !/<html|<!doctype/i.test(html)) {
      throw new Error('refine: model did not return a usable HTML document');
    }
    const meta = extractJson<any>(res.text);
    return { html, summary: meta?.summary ?? '', changes: Array.isArray(meta?.changes) ? meta.changes : [] };
  }

  private async autoVisualLoop(d: DesignDirection, userFeedback: string): Promise<string> {
    this.prog('visual feedback loop: render -> screenshot -> critique -> fix -> re-render');
    const maxRounds = this.maxRounds();
    let pass = false;
    let remaining: string[] = [];
    let round = 0;
    while (round < maxRounds) {
      round++;
      this.prog(`visual review round ${round}/${maxRounds}...`);
      const crit = await this.critique(d);
      const fixable = crit.issues.filter((i) => i.severity === 'high' || i.severity === 'medium');
      if (!fixable.length) {
        pass = true;
        this.state.iterations.push({
          round,
          trigger: 'auto-critique',
          issuesFound: crit.issues.map(briefIssue),
          changes: [],
          issuesRemaining: [],
          htmlPath: d.htmlPath,
          screenshotPath: d.screenshotPath,
        });
        break;
      }
      this.prog(`fixing ${fixable.length} issue(s)...`);
      const refined = await this.refineDirection(d, fixable, userFeedback);
      const iterDir = path.join(this.pdir(), 'iterations');
      mkdirSync(iterDir, { recursive: true });
      writeFileSync(d.htmlPath, refined.html, 'utf8');
      const iterHtml = path.join(iterDir, `r${round}-${d.id}.html`);
      copyFileSync(d.htmlPath, iterHtml);
      this.state.iterations.push({
        round,
        trigger: 'auto-critique',
        issuesFound: fixable.map(briefIssue),
        changes: refined.changes,
        issuesRemaining: [],
        htmlPath: iterHtml,
        screenshotPath: d.screenshotPath,
      });
      userFeedback = '';
    }
    if (!pass) {
      round++;
      this.prog(`final verification (round ${round})...`);
      const crit = await this.critique(d);
      const fixable = crit.issues.filter((i) => i.severity === 'high' || i.severity === 'medium');
      remaining = fixable.map(briefIssue);
      const last = this.state.iterations[this.state.iterations.length - 1];
      if (last) last.issuesRemaining = remaining;
      pass = fixable.length === 0;
    }
    if (pass) {
      if (this.isStrictProvenance() && this.hasUnconfirmedDrafts()) {
        setState(this.state, 'REVIEW');
        return this.strictProvenanceGateReply();
      }
      setState(this.state, 'DELIVER');
      await this.exportDeliverables();
      return this.deliveryReply(true, remaining);
    }
    setState(this.state, 'REFINE');
    return this.deliveryReply(false, remaining);
  }

  private async phaseRefine(msg: string, trigger: 'user-feedback'): Promise<string> {
    const d = this.chosen();
    if (!d) {
      setState(this.state, 'REVIEW');
      return this.phaseReview(msg);
    }
    const lastIssues = this.state.iterations[this.state.iterations.length - 1]?.issuesRemaining ?? [];
    const system = fill(loadPrompt('refine'), {
      TRAITS: JSON.stringify(d.traits),
      MESSAGE: msg,
      ISSUES: lastIssues.map((s) => `- ${s}`).join('\n') || '- (user feedback only)',
      HTML: readFileSync(d.htmlPath, 'utf8'),
      LANGUAGE: this.state.language,
    });
    const res = await this.callRaw('refine', system, 'Refine the design now.');
    const html = extractHtml(res.text);
    if (!html || html.length < 200 || !/<html|<!doctype/i.test(html)) {
      throw new Error('refine: model did not return a usable HTML document');
    }
    const meta = extractJson<any>(res.text);
    writeFileSync(d.htmlPath, html, 'utf8');
    const iterDir = path.join(this.pdir(), 'iterations');
    mkdirSync(iterDir, { recursive: true });
    const round = this.state.iterations.length + 1;
    const iterHtml = path.join(iterDir, `r${round}-${d.id}.html`);
    copyFileSync(d.htmlPath, iterHtml);
    this.prog('re-rendering and re-checking...');
    const crit = await this.critique(d);
    const remaining = crit.issues.filter((i) => i.severity === 'high' || i.severity === 'medium').map(briefIssue);
    this.state.iterations.push({
      round,
      trigger,
      issuesFound: (lastIssues.length ? lastIssues : ['user feedback']).map((s) => s),
      changes: Array.isArray(meta?.changes) ? meta.changes : [],
      issuesRemaining: remaining,
      htmlPath: iterHtml,
      screenshotPath: d.screenshotPath,
    });
    if (!remaining.length) {
      if (this.isStrictProvenance() && this.hasUnconfirmedDrafts()) {
        setState(this.state, 'REVIEW');
        return this.strictProvenanceGateReply(meta?.summary);
      }
      setState(this.state, 'DELIVER');
      await this.exportDeliverables();
      return this.deliveryReply(true, remaining, meta?.summary);
    }
    return this.deliveryReply(false, remaining, meta?.summary);
  }

  private async phaseDeliver(msg: string): Promise<string> {
    const system = fill(loadPrompt('deliver'), { MESSAGE: msg, LANGUAGE: this.state.language });
    const res = await this.callJson<any>('deliver', system, msg);
    if (res.action === 'refine') {
      setState(this.state, 'REFINE');
      return this.phaseRefine(String(res.feedback || msg), 'user-feedback');
    }
    if (res.action === 'more-info') {
      setState(this.state, 'INTERVIEW');
      return res.reply ?? '請告訴我你想補充的內容。';
    }
    await this.exportDeliverables();
    return `${res.reply ?? ''}\n\n${this.pathsBlock()}`.trim();
  }

  private maxRounds(): number {
    return Math.max(1, this.deps.maxAutoRefineRounds);
  }

  async exportDeliverables(): Promise<void> {
    const d = this.chosen();
    if (!d) return;
    const expDir = path.join(this.pdir(), 'exports');
    mkdirSync(expDir, { recursive: true });
    const base = this.state.artifactType || 'cv';
    const pdfPath = path.join(expDir, `${base}.pdf`);
    const htmlPath = path.join(expDir, `${base}.html`);
    const shotPath = path.join(expDir, `${base}.png`);
    const jsonPath = path.join(expDir, `${base}.json`);
    await this.deps.renderer.exportPdf(d.htmlPath, pdfPath);
    copyFileSync(d.htmlPath, htmlPath);
    copyFileSync(d.screenshotPath, shotPath);
    exportContentJson(this.state, jsonPath);
    this.state.deliverables = { html: htmlPath, pdf: pdfPath, screenshot: shotPath, json: jsonPath };
  }

  private pathsBlock(): string {
    const dv = this.state.deliverables;
    if (!dv?.pdf) return '(no exports yet — use /export)';
    return `PDF: ${dv.pdf}\nHTML: ${dv.html}\nScreenshot: ${dv.screenshot}\nJSON: ${dv.json ?? '-'}`;
  }

  async undo(): Promise<string> {
    const res = undoIteration(this.state);
    if (!res.success) {
      return 'no previous iteration to undo';
    }
    const d = this.chosen();
    if (d) {
      const out = await this.deps.renderer.render(d.htmlPath, d.screenshotPath);
      d.renderIssues = out.issues;
    }
    return `reverted to round ${res.revertedToRound} (${res.htmlPath ?? 'original'})`;
  }

  historyReport(): string {
    if (!this.state.iterations.length) return 'no iterations recorded yet';
    const lines = this.state.iterations.map((iter) => {
      const changes = iter.changes.length ? `changes: ${iter.changes.join(', ')}` : 'no structural changes';
      const remaining = iter.issuesRemaining.length ? `remaining issues: ${iter.issuesRemaining.join('; ')}` : 'all visual issues resolved';
      return `[Round ${iter.round}] (${iter.trigger})\n  html: ${iter.htmlPath}\n  ${changes}\n  ${remaining}`;
    });
    return lines.join('\n\n');
  }

  async exportJson(): Promise<string> {
    const expDir = path.join(this.pdir(), 'exports');
    mkdirSync(expDir, { recursive: true });
    const base = this.state.artifactType || 'cv';
    const jsonPath = path.join(expDir, `${base}.json`);
    exportContentJson(this.state, jsonPath);
    this.state.deliverables.json = jsonPath;
    saveProject(this.state);
    return `exported JSON: ${jsonPath}`;
  }

  private strictProvenanceGateReply(summary?: string): string {
    const zh = this.state.language.startsWith('zh');
    const drafts = this.listDrafts();
    const head = summary ? `${summary}\n\n` : '';
    if (zh) {
      const list = drafts.map((d) => `  - [${d.id}] (${d.source}) ${d.sectionTitle}: ${d.summary}`).join('\n');
      return (
        head +
        `視覺審查通過，但專案啟用了 Strict Provenance（嚴格內容防線）：\n` +
        `目前共有 ${drafts.length} 處由 AI 生成/潤飾的草稿內容尚未由您確認：\n\n` +
        `${list}\n\n` +
        `若要完成交付並匯出，請回覆「確認草稿」或在 REPL 中輸入「/confirm-drafts」。\n` +
        `若需調整內容，請直接告訴我修改方式。`
      );
    }
    const list = drafts.map((d) => `  - [${d.id}] (${d.source}) ${d.sectionTitle}: ${d.summary}`).join('\n');
    return (
      head +
      `Visual review passed, but Strict Provenance gate is enabled:\n` +
      `There are ${drafts.length} unconfirmed agent-drafted/polished item(s):\n\n` +
      `${list}\n\n` +
      `To approve and export, reply "confirm drafts" or enter "/confirm-drafts".\n` +
      `If you want changes, describe what to adjust.`
    );
  }

  private deliveryReply(pass: boolean, remaining: string[], summary?: string): string {
    const zh = this.state.language.startsWith('zh');
    const head = summary ? `${summary}\n\n` : '';
    if (pass) {
      return (
        head +
        (zh
          ? `視覺審查通過。已輸出：\n${this.pathsBlock()}\n\n還想調整嗎？直接用自然語言告訴我（例如「這區塊不要這麼突出」）。`
          : `Visual review passed. Exported:\n${this.pathsBlock()}\n\nWant tweaks? Just tell me in natural language.`)
      );
    }
    return (
      head +
      (zh
        ? `已自動修正數輪，仍有以下問題未解決：\n${remaining.map((s) => `- ${s}`).join('\n')}\n\n可以繼續告訴我怎麼調整，或直接描述你的想法。`
        : `Auto-refined for several rounds; these issues remain:\n${remaining.map((s) => `- ${s}`).join('\n')}\n\nTell me how to adjust, or describe what you want.`)
    );
  }

  isStrictProvenance(): boolean {
    return this.state.strictProvenance ?? this.deps.strictProvenance ?? false;
  }

  setStrictProvenance(enabled: boolean): void {
    this.state.strictProvenance = enabled;
    this.state.updatedAt = new Date().toISOString();
    saveProject(this.state);
  }

  hasUnconfirmedDrafts(): boolean {
    return countDrafts(this.state.content) > 0;
  }

  listDrafts(): DraftItem[] {
    return listDrafts(this.state.content);
  }

  confirmDrafts(id?: string): { count: number; ids: string[] } {
    if (!this.state.content) return { count: 0, ids: [] };
    if (id) {
      const ok = confirmDraftById(this.state.content, id);
      if (ok) {
        this.state.updatedAt = new Date().toISOString();
        saveProject(this.state);
        return { count: 1, ids: [id] };
      }
      return { count: 0, ids: [] };
    }
    const drafts = listDrafts(this.state.content);
    const count = confirmAllDrafts(this.state.content);
    this.state.updatedAt = new Date().toISOString();
    saveProject(this.state);
    return { count, ids: drafts.map((d) => d.id) };
  }

  statusReport(): string {
    const s = this.state;
    const draftCount = countDrafts(s.content);
    const strict = this.isStrictProvenance() ? 'enabled' : 'disabled';
    const lines = [
      `project: ${s.id}`,
      `state: ${s.workflowState}`,
      `intent: ${s.intent ?? '-'}`,
      `artifact: ${s.artifactType} | language: ${s.language}`,
      `strict provenance: ${strict}`,
      `known fields: ${Object.keys(s.known).length} | missing: ${s.missing.length} | agent-drafted items: ${draftCount}`,
      `directions: ${s.designDirections.length}${s.chosenDirection ? ` (chosen: ${s.chosenDirection})` : ''}`,
      `iterations: ${s.iterations.length}`,
      `tokens: ${s.tokensUsed.total.input} in / ${s.tokensUsed.total.output} out`,
    ];
    if (s.deliverables?.pdf) lines.push(`exports: ${s.deliverables.pdf}`);
    return lines.join('\n');
  }

  async renderCurrent(): Promise<string> {
    const d = this.chosen() ?? this.state.designDirections[this.state.designDirections.length - 1];
    if (!d) return 'nothing to render yet';
    const out = await this.deps.renderer.render(d.htmlPath, d.screenshotPath);
    d.renderIssues = out.issues;
    return `rendered ${d.id}: ${out.screenshotPath}\nprogrammatic issues: ${out.issues.length ? out.issues.map((i) => `${i.severity}/${i.kind}: ${i.detail}`).join('; ') : 'none'}`;
  }

  async exportCurrent(): Promise<string> {
    await this.exportDeliverables();
    return this.pathsBlock();
  }
}

function briefIssue(i: CritiqueIssue): string {
  return `[${i.severity}] ${i.area}: ${i.problem}`;
}
