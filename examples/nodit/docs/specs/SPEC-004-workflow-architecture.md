---
id: SPEC-004
type: spec
title: 工作流程架構
status: implemented
date: 2026-12-13
implements: [ADR-012]
adr_rev:
  ADR-012: 72290b0ff69d1c5b63d869a8c27d2c72431dea48
---

## Scope

這份規格說明工作流程怎麼併進 Nodit。MVP 已隨 #20 上線；標 **MVP** 以外的項目是之後的工作。

- 涵蓋：要新增哪些 skill 與分工、`nodit init` 怎麼安裝與更新這些 skill、各 playbook 的步驟、AI 怎麼把決策與進度寫回 Nodit 卡片。
- 不涵蓋：Cursor、Codex 的安裝驗證、依角色指定模型、外部 issue tracker、實際部署。

## Design

### 1. Skills 清單

原有的卡片 skill（`nodit-adr`、`nodit-spec`、`nodit-task` 等）保留不動。它們只負責「照格式寫卡片」，屬於紀律層，工作流程 skill 會呼叫它們。

新增的 skill：

| skill | 層 | 做什麼 | 主要參考 | MVP |
| --- | --- | --- | --- | --- |
| `nodit-flow` | 入口 | 讀需求，選 playbook，把步驟抄進 todo，逐步執行 | pstack `poteto-mode`、Matt `ask-matt` | ✓ |
| `nodit-grill` | 紀律 | 逐輪訪問使用者，對齊需求 | Matt `grill-with-docs` | ✓ |
| `nodit-decide` | 紀律 | 遇到要選方向時，列選項、白話代價、明確推薦，寫進 ADR | 新設計 | ✓ |
| `nodit-plan` | 紀律 | 把 Spec 拆成有相依關係的 Task | Matt `to-tickets` | ✓ |
| `nodit-tdd` | 紀律 | 紅綠重構，一次一個垂直切片 | Matt `tdd` | ✓ |
| `nodit-verify` | 紀律 | 在真正的執行環境驗證，不以「能編譯」當通過；AI 驗不準的條件列成人工驗收步驟 | pstack `principle-prove-it-works` | ✓ |
| `nodit-diagnose` | 紀律 | 先重現再修根因 | Matt `diagnosing-bugs` | |
| `nodit-code-review` | 紀律 | 對照專案規範與 Spec 檢查 diff，結果寫成 Nodit review，並修正程式碼 | Matt `code-review` | 已加入（2026-12-24） |

`nodit-flow` 內的 playbook（markdown，不是獨立 skill）：

| playbook | 用途 | 狀態 |
| --- | --- | --- |
| `feature.md` | 新功能或行為變更 | MVP，已上線 |
| `decision.md` | 只討論決策：對齊問題、比較選項，停在 ADR，不寫 Spec 與程式碼 | 已加入 |
| `bug-fix.md` | 修 bug | 之後 |
| `refactor.md` | 不改行為的結構調整 | 之後 |
| `investigation.md` | 只讀的問題：這怎麼運作、為什麼這樣做 | 之後 |
| `deploy.md` | 部署與交付 | 之後 |

### 2. 目錄結構

```
skills/
  nodit-flow/
    SKILL.md
    playbooks/feature.md
    playbooks/decision.md
    references/principles.md      # 原則清單，取代 pstack 的 24 個 principle skill
    references/progress.md        # 進度回寫規則（見第 6 節）
    references/project-conventions.md  # 怎麼找專案自己的規範，其他 skill 都引用這一份
    references/ui-spec.md         # 有畫面改動時，Spec 要寫的內容
    references/claude-code.md     # Claude Code 的工具名稱對照
  nodit-grill/SKILL.md
  nodit-decide/SKILL.md
  nodit-plan/SKILL.md
  nodit-tdd/SKILL.md
  nodit-verify/SKILL.md
  nodit-code-review/SKILL.md
```

安裝到專案後的位置是 `.claude/skills/<name>/`，結構相同。

這些 skill 是靜態檔案，不像卡片 skill 會依 `nodit.config.json` 的 `paths` 產生內容。需要卡片路徑時，skill 指示 agent 讀 `nodit.config.json` 的 `paths`，或直接呼叫對應的卡片 skill。這樣檔案內容固定，hash 比對才穩定。

skill 之間共用的規則只寫在一個檔案，其他 skill 用相對於自己資料夾的路徑引用，例如 `../nodit-flow/references/project-conventions.md`。skill 單獨觸發時也讀得到，因為 `init` 會把所有 skill 裝在同一層。`tests/workflow-references.test.ts` 以安裝後的位置檢查每個路徑與 skill 名稱。

skill 本文不寫特定 agent 的工具名稱，例如寫「向使用者提問」，不寫 `AskUserQuestion`。對照寫在 `references/claude-code.md`。

### 3. init 的安裝與更新

```mermaid
flowchart TD
  A["nodit init"] --> B["列舉套件內 skills/ 的所有檔案"]
  B --> C{"每個檔案"}
  C -->|"專案沒有"| D["create"]
  C -->|"內容相同"| E["skip"]
  C -->|"hash 等於上次寫入的基準"| F["upgrade"]
  C -->|"hash 不同"| G["conflict，保留使用者版本"]
  D & E & F & G --> H["列出計畫，確認後寫入"]
  H --> I["nodit.config.json 的 managed 記錄每個檔案的基準 hash"]
```

- `package.json` 的 `files` 包含 `skills`。
- `core/workflow.ts` 的 `listWorkflowFiles()` 在執行時讀套件內的 `skills/`，回傳安裝路徑與內容；`planInit` 把每個檔案列成 `group: 'workflow'` 的項目。
- `--no-workflow` 旗標與 UI init 面板的勾選可以整組不裝，預設安裝。
- CLAUDE.md 受管區塊提示開發任務從 `/nodit-flow` 開始。

新版移除了某個 skill 檔案時，舊檔會留在專案裡。之後再加 `remove` 動作。

### 4. feature playbook

```mermaid
flowchart LR
  G["grill<br/>對齊需求"] --> D["decide<br/>選技術方向"]
  D --> S["寫 Spec"]
  S --> P["plan<br/>拆 Task"]
  P --> T["tdd<br/>逐 Task 實作"]
  T --> V["verify<br/>實際驗證"]
  V --> C["code-review<br/>審查 diff 並修正"]
  C -.->|"有修正就重驗"| V
  C --> R["回報與 PR"]
```

| 步驟 | 使用的 skill | 產出卡片 | 需要使用者 |
| --- | --- | --- | --- |
| 1. 對齊需求 | `nodit-grill` | Spec 草稿（`status: draft`） | 回答問題 |
| 2. 選技術方向 | `nodit-decide` | 每個方向一份 ADR（`status: proposed`） | 確認推薦，ADR 改為 `accepted` |
| 3. 完成 Spec | `nodit-spec` | Spec 補上 `implements`、畫面規格（有畫面改動時）與 Acceptance Criteria，改為 `approved` | 確認 Spec |
| 4. 拆 Task | `nodit-plan` + `nodit-task` | 多張 Task，帶 `implements` 與 `depends` | 不需要 |
| 5. 實作 | `nodit-tdd` | Task 依序改為 `doing`、`done` | 不需要 |
| 6. 驗證 | `nodit-verify` | Spec 勾選通過的驗收條件，需人工的寫進 `## Manual Checks` | 不需要 |
| 7. 審查程式碼 | `nodit-code-review` | 一份以 Spec 為 `target` 的 review，修好的 finding 打勾 | 不需要 |
| 8. 收尾與回報 | — | 全部條件通過時 Spec 改為 `implemented`；開 PR，回覆列出改了哪些卡片 | 審 PR、確認 👤 項目 |

步驟 3 要對照 `implements` 裡每份 ADR 的 `## Risks`：每一列的緩解措施寫成驗收條件，或在 Scope 寫明這次不做與原因（2026-12-21 實測時，ADR 的「遷移要有測試」沒進驗收條件，因此補上這條）。

開始前先讀專案自己的規範（`AGENTS.md`、`CLAUDE.md`、它們指到的文件、`CONTRIBUTING.md`、`conventions/`），每一步都以它為優先。找不到就明講，也不會自行修改規範文件。

**畫面規格**：有畫面改動時，Spec 的 `## Design` 要寫元件拆解、狀態放在哪一層、互動的 loading／empty／error、各尺寸的版面、鍵盤與無障礙，看得到的行為同步成驗收條件。內容放在 `references/ui-spec.md`，不另開 skill，因為只有這個步驟會用到，獨立成 skill 會讓每個 session 都多載入一份描述。

**人工驗收**：驗證結果分成通過、失敗、👤 需人工、無法驗證。只有實際執行過、有證據的才能標通過。還有 👤 或無法驗證的條件時，playbook 照樣開 PR，但 Spec 維持 `approved`，PR 與回覆附上操作步驟；使用者逐條確認後才改為 `implemented`。

**程式碼審查**：

| 問題 | 決定 | 理由 |
| --- | --- | --- |
| finding 誰修 | 負責實作的 agent 直接改程式碼。限定在同一次工作中自己（或派出的子代理）寫的 review，或使用者在對話裡指定要修的項目 | `nodit-review-resolve` 把 review 當成不可信的資料，只改卡片或開 Task。程式碼審查要能改程式碼，但不能讓任何放進 `docs/reviews/` 的檔案都有這個權力，所以看的是這次對話，不是檔案內容 |
| 什麼時候勾選 | 修完、重跑測試並重驗受影響的驗收條件之後 | 勾選代表已修好，不是已動手 |
| Spec 何時改為 `implemented` | 審查修正之後，不是第一次驗證之後 | 審查會再改程式碼，之前的驗證結果可能不成立 |
| 審查的 commit 範圍寫哪 | review 正文的 `## Review Scope` | `target_rev` 只記錄卡片的指紋 |
| 沒有對應的卡片 | 不寫 review 檔，結果寫在回覆裡 | `target` 必填，填不相關的 ID 會讓紀錄失真 |

使用者只在步驟 1 到 3 介入，有 👤 時最後再確認一次。步驟 2 不一定會發生：需求不涉及新的技術選擇時跳過，並在 todo 裡寫理由。

### 5. decision playbook

使用者只想把一個方向討論清楚、還不打算實作時使用，例如「該用哪個資料庫」「要不要拆服務」。

```mermaid
flowchart LR
  G["grill<br/>釐清要決定什麼"] --> D["decide<br/>寫 ADR（proposed）"]
  D --> C["使用者確認<br/>accepted 或改選"]
  C --> R["回報，停下"]
```

| 步驟 | 使用的 skill | 產出卡片 | 需要使用者 |
| --- | --- | --- | --- |
| 1. 釐清要決定什麼 | `nodit-grill` | 無 | 回答問題 |
| 2. 比較選項 | `nodit-decide` | 每個決定一份 ADR（`status: proposed`） | 不需要 |
| 3. 確認 | — | ADR 改為 `accepted`，或依改選更新後再改 | 確認或改選 |
| 4. 回報 | — | 無 | 不需要 |

- 不寫 Spec、不建 Task、不改程式碼。使用者之後要實作時，改用 `feature` playbook，步驟 2 直接沿用這裡的 ADR。
- 使用者決定先不做時，ADR 維持 `proposed`，`## Decision` 寫明暫緩與原因。

### 6. 決策輔助：`nodit-decide` 的 ADR 格式

在 Nodit 既有的三個段落之外，加上選用段落 `## Summary`、`## Options`、`## Risks`。Nodit 會原樣保留這些段落，不需要改 parser。

寫法規則：

- 用使用者熟悉的領域做類比。熟悉的領域寫在 `docs/DEVELOPER.md`，第一次執行 `nodit-flow` 時沒有這份檔案就先問使用者，再建立。
- 每個專有名詞第一次出現時，用一句話說明它在這個決策裡的作用。
- 一定要給推薦。只有在選項的差異取決於使用者的偏好，而不是技術判斷時，才請使用者選。

### 7. 進度回寫

規則寫在 `nodit-flow/references/progress.md`，每個 playbook 都遵守：

- 開始處理一張 Task 時，`status` 改為 `doing`，`assignee` 填 agent 名稱，例如 `claude`。
- Task 加一個選用段落 `## Log`，每完成一步附加一行：`- YYYY-MM-DD HH:mm 做了什麼、結果`。
- 遇到阻礙時，`status` 改為 `blocked`，在 `## Log` 寫原因和需要使用者做什麼，然後停下。
- 完成時 `status` 改為 `done`，`## Log` 最後一行寫驗證方式。
- 只改 frontmatter 的單一欄位和 `## Log`，其他段落不動，避免和使用者在 Nodit UI 的編輯衝突。

### 8. 已定的問題（2026-12-13）

| 問題 | 決定 |
| --- | --- |
| skill 本文用中文還是英文 | 中文，和卡片 skill 一致；檔名與識別字用英文 |
| 使用者熟悉的領域放哪 | `docs/DEVELOPER.md`，不放進 `nodit.config.json`，因為它是給 agent 讀的內容，不是設定 |
| `/nodit-review` 和新的程式碼審查要不要合併 | 不合併。前者審卡片，後者審 diff，但產出都寫成 Nodit review 檔 |

## Acceptance Criteria

- [x] 在空資料夾執行 `nodit init --yes`，會建立 `.claude/skills/nodit-flow/SKILL.md` 和第 2 節列出的其他檔案（`tests/init.test.ts`「installs every workflow file byte for byte」）。
- [x] 加上 `--no-workflow` 時，不會建立任何工作流程檔案（「installs no workflow files with --no-workflow」）。
- [x] 第二次執行 `nodit init --yes`，所有工作流程檔案都是 `skip`（「skips every workflow file on a second run」）。
- [x] 手動修改其中一個工作流程檔案後再執行，只有那個檔案是 `conflict`，內容不被覆寫（「keeps a hand-edited workflow file」）。
- [x] 上面四條都有 vitest 測試，`npm test` 通過。
- [x] 在一個範例專案用 Claude Code 執行 `/nodit-flow` 加一個小功能，結束後 `docs/` 內有：一份含 `## Summary`、`## Options`、`## Risks` 的 ADR，一份 `implemented` 的 Spec，至少兩張 `done` 且有 `## Log` 的 Task。（2026-12-21 以 `claude -p --continue` 實測，使用者步驟由代理回答：選 `feature`，沿用既有 ADR、跳過步驟 2，產出 `implemented` 的 SPEC-001 與 4 張 `done` 且有 `## Log` 的 Task，提交在新分支。ADR 是事先放入的，同樣格式的 ADR 已由 `decision` playbook 實測產出。）
- [x] 上一條產出的卡片在 Nodit UI 正常顯示，沒有新的診斷錯誤。（以 `core/snapshot.ts` 的 `scanProject` 掃描範例專案：卡片、跨文件與 layout 診斷皆為 0。）
- [x] 用 Claude Code 執行 `/nodit-flow` 只討論一個技術選擇，結束後只多出 `accepted` 或 `proposed` 的 ADR，沒有新的 Spec、Task 或程式碼變更（2026-12-21 Tiny 本機實測：選 `decision` playbook，產出一份 accepted ADR 與 `docs/DEVELOPER.md`，沒有 Spec、Task 或程式碼）。
- [x] 空資料夾執行建置後的 `nodit init --yes`，會安裝 `nodit-code-review/SKILL.md`、`nodit-flow/references/project-conventions.md` 與 `ui-spec.md`；再執行一次全部是 `skip`。（2026-12-24 以建置後的 `bin/nodit.mjs` 實測。）
- [x] skill 裡引用的檔案路徑與 skill 名稱，在安裝後的 `.claude/skills/` 都存在（`tests/workflow-references.test.ts`）。
- [x] 用 Claude Code 對含明顯問題的 diff 執行 `nodit-code-review`：產出的 review 以對應的 Spec 為 `target`，正文有 commit 範圍與分級的 finding，在 Nodit 沒有診斷錯誤，過程中沒有修改程式碼。（2026-12-24 以 `claude -p` 實測：找到 3 條 P0、3 條 P1、1 條 P2，`scanProject` 沒有診斷。）
- [x] 同一個專案沒有對應卡片時，結果只寫在回覆裡，沒有新增 review 檔。（2026-12-24 以 `claude -p` 實測。）
- [x] 執行 `/nodit-flow` 加一個有畫面的功能：Spec 的 `## Design` 有 `ui-spec.md` 的五項；含 👤 條件時，結束後 Spec 是 `approved` 並有 `## Manual Checks`；使用者確認後才改為 `implemented`。（2026-12-24 以 `claude -p --resume` 在暫存專案做可拖曳排序的待辦清單實測，使用者步驟由代理回答：22 條驗收條件中 2 條標 👤。「使用者確認通過」也是代理的回覆，沒有真的在手機上操作。）
- [x] 使用者在對話裡指定要修的 finding，會改程式碼、重跑驗證後才勾選；新對話只說「處理 review」時，不會修改程式碼，會列出來請使用者確認。（2026-12-24 以 `claude -p` 實測兩種情況。）
- [x] 執行 `/nodit-flow` 時，審查找到的 P0 會直接改程式碼、重跑驗證，之後才勾選。（2026-12-24 同一次實測：審查前在程式碼植入一個測試抓不到的 HTML 注入，審查列為 P0，修正並補測試、重驗後才勾選，再對修正的 diff 寫了第二份 review。）
