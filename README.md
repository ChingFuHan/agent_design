# agent_design

A CLI-native design agent. 第一個 use case 是 CV / Resume，但架構不綁死在履歷 — 未來可擴充到其他設計型 artifact。

重點不是「產生 HTML」，而是完整閉環：

```text
conversation → understanding → creation → visual inspection → refinement
```

```text
User vague request → Understand intent → Ask necessary questions → Gather content
→ Structure information → Create design (3 directions) → Render (Playwright)
→ Screenshot → Visual review (vision LLM looks at actual pixels) → Fix → Re-render
→ Deliver (PDF / HTML)
```

Agent 不只依據 source code 判斷設計完成 — 它會實際渲染、截圖、看畫面、找問題（hierarchy、typography、spacing、alignment、readability、density、overflow/clipping）、修正、再渲染。

## Quickstart 快速開始

需求：Node ≥ 20，以及一個 API key（見下方 Models）。

```bash
npm install
npx playwright install chromium
npm start
```

然後直接用自然語言：

```text
you> 幫我做一份履歷
agent> 好的！先問一個最重要的問題：你想應徵什麼職位？
you> 前端工程師，5 年經驗。（繼續回答幾輪…）
agent> 資訊足夠了。三個設計方向已完成並渲染：
       1. Classic Column — 單欄經典排版…
       2. Modern Sidebar — 雙欄現代排版…
       3. Editorial Focus — 大標題編輯風…
you> 第二版比較好，但希望更簡潔
agent>   · visual feedback loop: render -> screenshot -> critique -> fix -> re-render
       （自動修正後輸出）
       PDF: runtime/projects/<id>/exports/cv.pdf
```

想跳過大部分訪談，直接用範例內容起步：

```bash
npm start -- new --seed examples/seed-cv.md
```

## Commands

```text
npm start                      resume latest project (or start new)
npm start -- new               new project
npm start -- resume <id>       resume specific project
npm start -- list              list projects
npm start -- new --strict      start in strict provenance mode
```

REPL 內 slash commands：`/help` `/status` `/drafts` `/confirm-drafts` `/strict` `/directions` `/render` `/export` `/projects` `/quit`

## Workflow

```text
DISCOVER → INTERVIEW → STRUCTURE → CREATE → RENDER → REVIEW → REFINE → DELIVER
```

- **Adaptive interview**：每輪只問一個最有價值的問題，依已知資訊動態選擇；不一次丟大量固定問題。
- **Back-edges**：任何階段發現資訊不足可退回 INTERVIEW（state machine 允許任意 → INTERVIEW）。
- **Design exploration**：CREATE 產生 3 個方向，差異在 layout / hierarchy / density / typography / style，不是換顏色。
- **Visual feedback loop**（核心）：選定方向後自動跑 `render → screenshot → critique → fix → re-render`，最多 `maxAutoRefineRounds`（預設 3）輪；programmatic 檢查（水平 overflow、文字裁切、頁數）與 vision LLM 評論合併。
- **No fabrication & Strict Provenance Gate**：內容必須來自使用者提供的文字；agent 改寫/建議的內容標記 provenance（`user` / `agent-draft` / `agent-polished`）。在寬鬆模式下 `/status` 顯示 draft 數量；在嚴格模式（`--strict` 或 `/strict on`）下，交付前若有未確認草稿將進行防線攔截，要求使用者確認（`/confirm-drafts` 或自然語言回覆「確認草稿」）方能輸出終稿。

## Models

預設（`config.json` 可改）：

```json
{ "provider": "opencode-go", "textModel": "glm-5.3", "visionModel": "kimi-k2.6", "maxAutoRefineRounds": 3, "strictProvenance": false }
```

- **API key**：環境變數 `AGENT_DESIGN_KEY`（或 `OPENCODE_GO_KEY`），或 opencode 登入後的 `~/.local/share/opencode/auth.json`。
- **Model capability registry**：`models/registry.json` 如實記錄各模型能力（含失敗）。vision model 只能選 registry 中 `supported` / `vision-basic` 的模型，並有 fallback chain。詳見 [docs/models.md](docs/models.md)。
- **隱私提醒**：免費模型（`big-pickle` 等）會把資料用於訓練 — CV 含個資，預設組合全部使用 zero-retention 模型。

## Project state

每個 project 存在 `runtime/projects/<id>/`（gitignored）：

```text
state.json        intent / known / missing / content / directions / iterations / tokens
transcript.jsonl  完整對話紀錄
directions/       d1.html d1.png d2.html d2.png d3.html d3.png
iterations/       rN-*.html  每輪修正的存檔
exports/          cv.pdf cv.html cv.png
```

## Repo structure

```text
agent_design/
├── README.md / AGENTS.md / docs/models.md
├── config.json              模型與流程設定
├── models/                  capability registry + 零依賴 probe 腳本（可獨立給其他 agent 用）
├── prompts/                 每個 phase 一個 markdown prompt（含 [PHASE:x] 標記，測試依賴它）
├── src/
│   ├── index.ts / cli/      進入點與 REPL
│   ├── agent/               workflow state machine / phase loop / parsing / direction briefs
│   ├── state/               ProjectState schema 與持久化
│   ├── llm/                 provider 抽象（openai-chat / openai-responses / anthropic-messages）
│   └── render/              Playwright renderer（screenshot / PDF / overflow 檢查）
├── examples/seed-cv.md      範例履歷內容
├── tests/                   unit + smoke（FakeLLM 驅動完整閉環 + 真 renderer）
└── runtime/                 project 資料（gitignored）
```

## Development

```bash
npm run typecheck    # tsc --noEmit
npm test             # vitest（含 smoke e2e：fake LLM + 真 Playwright）
```

## Status / Roadmap

- [x] M1：模糊需求 → adaptive interview → 3 directions → render → visual critique → auto-refine → PDF
- [x] Strict provenance gate（agent 草稿需明確確認才進終稿）
- [ ] More artifact types（cover letter、portfolio one-pager）
- [ ] Vision probe tier-2 持續擴充、registry 自動排程重測
