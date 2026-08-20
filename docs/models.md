# Model Capability Registry 模型能力登錄

`models/registry.json` 是跨 provider、跨時間的模型能力地圖。它記錄**如實測得的結果** — 包含失敗。失敗不是垃圾桶，而是「待重測清單」：model 未來升級支援影像時，重跑 probe 就會翻盤。

`models/registry.json` is a provider-agnostic, time-aware capability map. It records **honestly measured results — including failures**. Failures are kept as future-retest candidates: when a model gains vision support later, re-running the probe flips its status.

## Protocol 測試協議

標準測試由 `models/probe.mjs`（零依賴 Node script）執行，任何 agent 或人都可以跑：

| Tier | 測試內容 | 判定 |
|---|---|---|
| **tier-1** | 64×64 純紅色 PNG，問「這是什麼顏色？」 | 模型是否真的收到並看見影像 |
| **tier-2** | 1000×1400 合成版面圖（深色頁首、雙欄文字行、紅色方塊），要求以 JSON 回答 header 位置 / 欄數 / 方塊顏色 | 模型是否能讀懂大圖的版面結構（設計評論所需的能力） |

### Status 詞彙

| vision 狀態 | 意義 |
|---|---|
| `supported` | tier-1 + tier-2 全過 — 可用於 visual review |
| `vision-basic` | 看得見影像（tier-1 過），但版面理解未驗證或不足 — 可當備援 |
| `unsupported` | provider 明確拒絕影像輸入 |
| `broken` | 收了請求但看不到圖（假支援）— 例如紅色答成 Black |
| `flaky` | 傳輸/端點問題，無法判定 |
| `untested` | 尚未驗證 |
| `blocked` | 政策阻擋（如資料收集需 opt-in） |
| `deprecated` | 模型已下線 |

`failReason` 進一步分類：`rejected-by-provider` / `silent-failure` / `endpoint-issue` / `malformed-response` / `data-policy-opt-in-required` / `deprecated` / `not-yet-probed`。

### Rules 規則

1. **永不刪除條目** — 狀態只能被重測更新，且必須 append 進 `history`（保留時間軌跡）。
2. **如實記錄** — 任何 agent/使用者遇到「不行」的情況，跑標準 probe 後 append（含日期與證據 `evidence` 原始錯誤節錄）；不確定就標 `untested`。
3. **隱私標記** — `privacy: data-collected` 的模型（多半是免費模型）會把資料用於訓練；**不要把含個資的 CV 截圖送給它們**。零保留模型標 `zero-retention`。
4. Key 解析順序：`--key-env VAR` > `AGENT_DESIGN_KEY` > `OPENCODE_GO_KEY` > `~/.local/share/opencode/auth.json`。

### Commands

```bash
# 測單一模型並存入 registry
node models/probe.mjs --provider opencode-go --model kimi-k2.6 --save

# 重測所有未通過的模型（保留改進機會）
node models/probe.mjs --retest --provider opencode-go

# 自動發現 provider 新模型並建立 untested 條目
node models/probe.mjs --discover --provider opencode-go --save

# 輸出 markdown 報表
node models/probe.mjs --report
```

> 注意：registry.json 沒有檔案鎖 — **不要並行執行多個 `--save` probe**（後寫入者會覆蓋前者的更新）。

## Current results 目前結果

測於 2026-08-20。最新狀態以 `node models/probe.mjs --report` 輸出為準。

### `supported` — 兩層全過，可用於 visual review（皆 zero-retention）

`kimi-k2.6`（預設 vision model）、`kimi-k3`、`mimo-v2.5`、`qwen3.7-plus`、`qwen3.8-max`、`gpt-5.6-luna`（opencode-go）

### `vision-basic` / `flaky` — 部分能力或暫時不可用

- `kimi-k2.5` / `kimi-k2.7-code` / `qwen3.5-plus` / `qwen3.6-plus` — tier-1 過，tier-2 未測
- `big-pickle` / `mimo-v2.5-free`（opencode-zen）— tier-1 曾通過；重測時遇 429 rate limit → `flaky`（history 保留成功紀錄）。且 `data-collected`，**不要送 CV 截圖**
- `muse-spark-1.2-contributor-free` — tier-1 過，但資料用於訓練，**禁用於 CV**

### 不行（如實記錄，待未來重測）

- `glm-5` ~ `glm-5.3` — provider 只允許 text（`allowed values: ['text']`）
- `deepseek-v4-pro` / `v4-flash` / `v4-flash-free` — 只支援文字
- `minimax-m3` / `m2.7` / `m2.5` — 收圖但看不見（答 Black / 要求提供圖片）
- `hy3` / `hy3-free` / `nemotron-3-ultra-free` — 回 200 但答 None/Unknown（假支援）
- `grok-4.5` — responses API 拒絕影像；chat 端點不可用
- `mimo-v2.5-pro` / `nemotron-3.5-lightning-free` / `laguna-s-2.1-free` — 無影像端點
- `mimo-v2-pro` / `mimo-v2-omni` — 已棄用
- `qwen3.7-max` — 回應 body 為 `{"model":"qwen3.7-max"}`（malformed），重測兩次皆同
- `muse-spark-1.2-contributor`（付費版）— 需同意資料收集條款（`blocked`）
