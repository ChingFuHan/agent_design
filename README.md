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
npm start -- new --open        automatically open deliverable in default viewer
```

REPL 內 slash commands：
- `/help`：顯示指令說明
- `/status`：專案當前狀態與 Token / 草稿統計
- `/drafts`：列出由 AI 生成/潤飾的草稿內容
- `/confirm-drafts [id]`：確認所有（或特定）草稿內容
- `/strict [on|off]`：查看或切換 Strict Provenance 嚴格防線模式
- `/directions`：列出當前 3 個設計方向與預覽檔案路徑
- `/render`：重新渲染目前設計並回報視覺/排版檢查問題
- `/history`：顯示視覺審查與各輪迭代修正紀錄
- `/undo`：退回上一輪迭代（Rollback HTML 與視覺截圖）
- `/open [pdf|html|png|json]`：使用系統預設檢視器直接開啟產出檔案
- `/export [json]`：匯出 PDF/HTML/截圖（或指定 `/export json` 結構化資料）
- `/projects`：列出所有已存檔專案
- `/quit`：離開 REPL

## Workflow

```text
DISCOVER → INTERVIEW → STRUCTURE → CREATE → RENDER → REVIEW → REFINE → DELIVER
```

- **Adaptive interview & Depth Calibration**：每輪只問一個最有價值的問題，依已知資訊動態選擇；主動校準關鍵工具與專案的真實掌握度與參與角色（如主導/核心開發/協同/使用），落實反灌水（Anti-Overclaiming）防線。
- **Multi-Artifact Support**：原生支援 `cv`（履歷）、`cv-autobiography`（雙頁履歷+專業自傳套件）、`cover-letter`（求職信）、`portfolio`（作品集 One-Pager），並依據 artifact 類型與職位動態產出最適配的 3 種排版 Brief。
- **Back-edges**：任何階段發現資訊不足可退回 INTERVIEW（state machine 允許任意 → INTERVIEW）。
- **Design exploration & CSS Tokens**：CREATE 產生 3 個方向，差異在 layout / hierarchy / density / typography / style。全面導入 CSS Variables Token（`--primary-color`、`--font-scale` 等）與 `break-inside: avoid` 防孤行排版規範。
- **Visual feedback loop & Layout Engine**（核心）：選定方向後自動跑 `render → screenshot → critique → fix → re-render`，最多 `maxAutoRefineRounds`（預設 3）輪；結合 programmatic 檢查（水平 overflow、文字裁切、A4 邊界孤行標題檢測、WCAG AA 色彩對比度檢測）與 vision LLM 視覺審查（多頁畫面自動疊加 A4 邊界輔助線）。
- **No fabrication & Calibrated Verb Gate**：內容必須來自使用者提供的文字；agent 改寫/建議的內容標記 provenance（`user` / `agent-draft` / `agent-polished`），並嚴格依據真實角色分級動詞（`lead` vs `develop` vs `contribute` vs `utilize`），杜絕誇大包裝。在寬鬆模式下 `/status` 顯示 draft 數量；在嚴格模式（`--strict` 或 `/strict on`）下，交付前若有未確認草稿將進行防線攔截，要求使用者確認（`/confirm-drafts` 或自然語言回覆「確認草稿」）方能輸出終稿。

## Models

預設（`config.json` 可改）：

```json
{ "provider": "opencode-go", "textModel": "glm-5.3", "visionModel": "kimi-k2.6", "maxAutoRefineRounds": 3, "strictProvenance": false }
```

- **API key**：環境變數 `AGENT_DESIGN_KEY`（或 `OPENCODE_GO_KEY`），或 opencode 登入後的 `~/.local/share/opencode/auth.json`。
- **Model capability registry**：`models/registry.json` 如實記錄各模型能力（含失敗），支援跨程序原子檔案鎖（File Locking）。vision model 只能選 registry 中 `supported` / `vision-basic` 的模型，並有 fallback chain。詳見 [docs/models.md](docs/models.md)。
- **隱私提醒**：免費模型（`big-pickle` 等）會把資料用於訓練 — CV 含個資，預設組合全部使用 zero-retention 模型。

## Project state

每個 project 存在 `runtime/projects/<id>/`（gitignored）：

```text
state.json        intent / known / missing / content / directions / iterations / tokens
transcript.jsonl  完整對話紀錄
directions/       d1.html d1.png d2.html d2.png d3.html d3.png
iterations/       rN-*.html  每輪修正的存檔
exports/          cv.pdf cv.html cv.png cv.json
```

## Repo structure

```text
agent_design/
├── README.md / AGENTS.md / docs/models.md
├── config.json              模型與流程設定
├── models/                  capability registry + 零依賴 probe 腳本（原子鎖保護）
├── prompts/                 每個 phase 一個 markdown prompt（含 [PHASE:x] 標記，測試依賴它）
├── src/
│   ├── index.ts / cli/      進入點與 REPL（/open, /history, /undo, /export json）
│   ├── agent/               workflow state machine / phase loop / parsing / dynamic direction briefs
│   ├── state/               ProjectState schema 與持久化（undo 回滾、JSON 匯出）
│   ├── llm/                 provider 抽象（具備指數退避重試與容錯）
│   └── render/              Playwright renderer（A4 邊界、孤行檢測、WCAG 對比度、PDF 匯出）
├── examples/seed-cv.md      範例履歷內容
├── tests/                   unit + smoke（FakeLLM 驅動完整閉環 + 真 renderer）
└── runtime/                 project 資料（gitignored）
```

## Development

```bash
npm run typecheck    # tsc --noEmit
npm test             # vitest（含 smoke e2e：fake LLM + 真 Playwright，100% 通過）
```

## Status / Roadmap

- [x] M1：模糊需求 → adaptive interview → 3 directions → render → visual critique → auto-refine → PDF
- [x] Strict provenance gate（agent 草稿需明確確認才進終稿）
- [x] 技能深度校準與動詞分級防線（Anti-Overclaiming & Depth Calibration）
- [x] 排版引擎升級（WCAG AA 對比度檢測、A4 孤行標題檢測、視覺輔助分頁線、CSS Variables Token）
- [x] More artifact types（CV、CV+自傳雙頁套件、Cover Letter、Portfolio One-Pager + 動態 Brief）
- [x] CLI REPL 升級（`/open`, `/history`, `/undo`, `/export json`）
- [x] Model Registry 健全化（Atomic File Lock 避免並行覆寫）
