# Nodit

把專案 `docs/` 裡的 ADR、Spec、Milestone、Task 畫成可編輯的關聯圖。markdown 檔是唯一的資料來源：在 UI 上的修改會以最小 diff 寫回檔案，人或 AI 直接改檔案時，圖也會即時更新。

- **Graph Canvas**：卡片、連線、拖曳排版、Inspector 編輯、診斷面板。
- **Architecture**：渲染 `docs/ARCHITECTURE.md`，支援 mermaid，文中的 `ADR-001`、`MS-01`、`T-001` 會自動連到卡片。
- **Nodit 助手**：右下角的電視頭角色，用白話說明專案的目標與功能、匯報進度，並依卡片現況建議該新增或調整什麼。內容由卡片算出。本機版可以按「請 AI 幫我想」，在背景執行你電腦上的 `claude`，讀專案後提出建議（只讀檔，會消耗你的額度）；需要 AI 動手修改時，會給你可以貼到 Claude Code 的指令。線上版沒有需要 AI 的功能。
- **init**：產生設定檔與資料夾，並在 AGENTS.md、CLAUDE.md 加入格式規則，另外建立 Claude Code skills，讓 AI 照 Nodit 的格式寫卡片，並補完、維護 `docs/ARCHITECTURE.md`（`/nodit-architecture`）。
- **開發工作流程**：`init` 也會安裝 `/nodit-flow` 等 skills。`/nodit-flow` 會先訪問你對齊需求，把技術選擇寫成附白話摘要、選項比較與風險的 ADR，再拆 Task、用測試驅動實作、實際驗證，並在開 PR 前審查程式碼。每一步都以專案自己的規範（`AGENTS.md`、`CLAUDE.md` 等）為優先。過程中 AI 會更新 Task 的 `status` 並寫入 `## Log`，在 Nodit 的 Task 看板就看得到進度。你熟悉與不熟悉的領域記在 `docs/DEVELOPER.md`，決策說明會依此調整深淺。不需要時用 `nodit init --no-workflow`。
- **AI review**：請 Codex 或 Claude 評估卡片時，結果寫成 `docs/reviews/` 裡的 review 檔（`/nodit-review`）；之後直接說「處理 review」，AI 會依未勾選的 findings 修改卡片或開 Task，並勾選已處理的項目（`/nodit-review-resolve`）。也可以直接在 Inspector 按「請 AI 評估」，由 Nodit 執行你電腦上的 `claude` 並寫成 review（AI 只讀檔，會消耗你的額度）。Nodit 會把它掛到目標卡片上：卡片顯示未處理數量，Inspector 列出 reviews，可以閱讀全文、標記整份已處理；目標卡片在 review 後被修改時會標示過期。

## 需求

- Node.js 22.22 以上（檔案監聽用的 chokidar 6 要求這個版本）。

## 安裝

npm 套件名稱是 `@tinywugaga/nodit`，安裝後的指令是 `nodit`。

```bash
npm install -g @tinywugaga/nodit
```

也可以裝成專案的 devDependency，讓整個團隊用同一個版本：

```bash
npm install -D @tinywugaga/nodit
npx --no nodit
```

> 用 npx 時一律加 `--no`：它只執行專案裡已安裝的版本。不加的話，本地找不到時 npx 會從 npm 下載套件來執行。

### 從原始碼安裝

開發 Nodit 本身，或套件還沒發佈時：

```bash
npm install
npm run build
npm link
```

`npm run build` 會產生 `dist/`（UI）與 `dist-server/`（CLI 與 server），`npm link` 會建立全域的 `nodit` 指令。

## 快速開始

```bash
cd your-project
nodit init
nodit
```

打開 http://127.0.0.1:4319 。

`nodit init` 會列出計畫，經你確認後才寫入。它只會新增檔案或附加內容，不會覆寫你的內容。也可以直接在 UI 裡初始化：Sidebar 底部的火箭按鈕，或尚未初始化時頂部橫幅上的「開始 init」。專案已經有文件或 ADR 時，先看[導入既有專案](#導入既有專案)。

## 導入既有專案

已經有程式碼與文件的專案，先 commit 或 stash 手上的修改，再於專案根目錄執行：

```bash
npm install -D @tinywugaga/nodit
npx --no nodit init --dry-run
npx --no nodit init
npx --no nodit
```

`--dry-run` 只列出計畫，不寫入檔案。不是 Node.js 專案時改用全域安裝，並省略指令前的 `npx --no`。

執行 `init` 前先確認：

- **ADR 不在 `docs/decisions/`**：先在根目錄建立 `nodit.config.json` 指定路徑，例如 `{ "paths": { "adr": "docs/adr" } }`。其他可調整的路徑是 `spec`、`milestone`、`task`、`review`、`architecture`。
- **不需要開發工作流程 skills**：加上 `--no-workflow`。連 AI 指令檔都不需要時用 `--no-ai`。

`init` 對既有檔案的處理：

| 既有內容 | 結果 |
| --- | --- |
| `AGENTS.md`、`CLAUDE.md`、`.gitignore` | 在檔尾附加 Nodit 的內容，原文保留 |
| `docs/ARCHITECTURE.md` | 不修改 |
| 同路徑、內容不同的 skill 檔 | 列為衝突，保留你的檔案，其餘項目照常寫入 |

完成後：

1. 重開 Claude Code，載入新的指令檔與 skills。
2. 輸入 `/nodit-architecture`，讓 AI 依現有程式碼補上架構文件。
3. 下一個新功能從 `/nodit-flow <需求>` 開始。既有功能不必回頭補卡片。

### 既有的 ADR

`init` 不會修改既有的 ADR。它們在 Nodit 裡的樣子取決於 frontmatter 與檔名：

| 既有 ADR | 在 Nodit 裡 |
| --- | --- |
| 沒有 frontmatter，檔名以編號開頭（`0001-use-pg.md`） | 唯讀卡片，編號取自檔名；status 一律顯示為 `proposed`，不會讀取內文寫的狀態 |
| 沒有 frontmatter，檔名沒有編號（`use-cache.md`、`README.md`） | 不會變成卡片，只列在 Sidebar 的 Diagnostics |
| 有 frontmatter，但缺少 `id`、`type`、`title` 等必填欄位 | 不會變成卡片，只列在 Sidebar 的 Diagnostics；檔名或 `id` 的編號會保留，新 ADR 不會重複使用 |

只需要轉換仍然有效的 ADR：補上 `id`、`type`、`title`、`status` 就能編輯與連線，檔名可以不改（會有一則檔名 warning）。唯讀卡片可以在 Inspector 按「轉換（raw 編輯）」補，寫入前會先顯示 diff。

## 使用 skills

`nodit init` 會把 skills 裝到 `.claude/skills/`。在 Claude Code 依你想做的事輸入：

| 想做的事 | 輸入 | 得到什麼 |
| --- | --- | --- |
| 做新功能，或改變既有行為 | `/nodit-flow <需求>` | ADR（有技術選擇時）、Spec、Task、程式碼與 PR |
| 只討論技術方向，先不實作 | `/nodit-flow <問題>`，並說明先不實作 | ADR |
| 評估既有卡片 | `/nodit-review ADR-001` | `docs/reviews/` 裡的一份 review |
| 審查程式碼改動 | `/nodit-code-review` | 掛在 Spec 或 Task 上的一份 review；沒有對應的卡片時直接回覆結果 |
| 處理 review 的 findings | `/nodit-review-resolve` | 修改後的卡片或新 Task |
| 只寫或修改一張卡片 | `/nodit-adr`、`/nodit-spec`、`/nodit-milestone`、`/nodit-task` | 符合格式的卡片 |
| 更新架構文件 | `/nodit-architecture` | 更新後的 `docs/ARCHITECTURE.md` |

`/nodit-flow` 只能由你輸入，AI 不會自己啟動。第一次執行時，專案裡如果沒有 `docs/DEVELOPER.md`，它會先問你熟悉與不熟悉的領域。

它依需求選一份 playbook。要實作時走 `feature` playbook，固定在前三步等你回覆，之後遇到需要你處理的阻礙才會停下。動畫、拖曳手感、實機這類 AI 驗不準的驗收條件，會附上操作步驟請你確認；確認之前 Spec 不會改成 `implemented`：

```mermaid
flowchart LR
  subgraph you["等你回覆"]
    A["對齊需求<br/>/nodit-grill"] --> B["選技術方向<br/>/nodit-decide"] --> C["確認 Spec<br/>/nodit-spec"]
  end
  subgraph auto["自動進行"]
    D["拆 Task<br/>/nodit-plan"] --> E["實作<br/>/nodit-tdd"] --> F["驗證<br/>/nodit-verify"] --> H["審查程式碼<br/>/nodit-code-review"] --> G["開 PR"]
    F -.->|"失敗"| E
    H -.->|"修正後重驗"| F
  end
  G -.->|"有 👤 項目"| I["你確認人工驗收"]
  C --> D
```

只討論方向時走 `decision` playbook，寫完 ADR 就停下，不寫 Spec 與程式碼：

```mermaid
flowchart LR
  A["釐清要決定什麼（等你回覆）<br/>/nodit-grill"] --> B["比較選項，寫成 ADR<br/>/nodit-decide"] --> C["確認或改選（等你回覆）"] --> D["回報後停下"]
```

各步驟的完整規則在 [`skills/`](https://github.com/TinyWugaga/nodit/tree/main/skills)。

## 指令

| 指令 | 說明 |
| --- | --- |
| `nodit [dir] [--port 4319]` | 開啟專案，預設是目前目錄 |
| `nodit init [dir] [--no-ai] [--no-workflow] [--yes] [--dry-run]` | 初始化：`nodit.config.json`、卡片資料夾、`docs/ARCHITECTURE.md`、`.gitignore`，以及 AI 指令檔與 skills（`--no-ai` 時略過）、開發工作流程 skills（`--no-ai` 或 `--no-workflow` 時略過） |
| `nodit new <adr\|milestone\|task\|spec> "<標題>" [選項]` | 新建卡片並配發不重複的編號 |
| `nodit rev <ID> [--dir <path>]` | 輸出卡片 body（frontmatter 之後）的指紋，寫進 Spec 的 `adr_rev` |
| `nodit import <file.json> [dir]` | 匯入舊版 localStorage 匯出的 JSON |
| `nodit --version`、`nodit -v` | 顯示版本 |

不認得的參數、多餘的參數、不存在的目錄都會直接報錯，不會啟動 server。

`nodit new` 的選項：

- `--dir <path>`：專案目錄。
- `--status <status>`：初始狀態。
- `--implements <ID>`、`--depends <ID>`、`--supersedes <ID>`、`--relates <ID>`：建立關聯，可以重複指定。
- `--milestone <MS-ID>`：Task 所屬的 milestone。
- `--json`：以 JSON 輸出結果。

`nodit` server 運作中時，`new`、`init` 和 `import` 會經由它的 API 寫入；沒有 server 時，CLI 會自己取得寫入鎖再寫入。

### 匯入舊版資料

舊版 Nodit 把資料存在瀏覽器 localStorage 的 `nodit:project`。在舊版頁面用 Header 的封存按鈕下載 JSON 後，用下列任一種方式匯入：

- CLI：`nodit import nodit-legacy-localstorage.json`。
- UI：按 Header 匯出按鈕旁的上傳按鈕，選擇同一個檔案。

規則：

- 首次匯入只能在已經 init、而且還沒有任何卡片的專案進行。
- 寫入卡片前，會先把「舊 UUID → 新 ID」對照表和每份預定輸出存到 `.nodit/import-<sha1>.json`。
- 舊卡片代號合法而且不重複時會沿用原代號，否則改配下一個編號。關聯依新格式的方向寫回來源端；不合規則的關聯會改存為 `relates`。座標會併入 `.nodit/layout.json`。
- 中斷後用同一個檔案重跑即可續跑。已經寫好的卡片會直接沿用，不會重新配發 ID。
- 如果中斷後有人修改、刪除已匯入的卡片，或預定 ID 被別的卡片佔用，續跑會列出衝突並停止，不覆寫任何檔案。這時要先把檔案改回對照表裡的預定內容，或改成手動完成剩下的部分。

## 檔案格式

| 類型 | 預設路徑 | status |
| --- | --- | --- |
| ADR | `docs/decisions/ADR-001-<slug>.md` | proposed / accepted / deprecated / superseded |
| Milestone | `docs/milestones/MS-01-<slug>.md` | planned / active / done |
| Task | `docs/tasks/T-001-<slug>.md` | todo / doing / blocked / done |
| Spec | `docs/specs/SPEC-001-<slug>.md` | draft / approved / implemented / outdated |

```markdown
---
id: T-012
type: task
title: 加入 SSE 重連
status: todo
priority: medium
milestone: MS-01
implements: [ADR-007]
depends: [T-011]
---

## Description

…
```

- 關聯寫在來源端的 frontmatter：`implements`、`milestone`、`depends`、`supersedes`、`relates`。
- 受管段落：ADR 是 `## Context`、`## Decision`、`## Consequences`；Milestone 是 `## Goal`；Task 是 `## Description`；Spec 是 `## Scope`、`## Design`、`## Acceptance Criteria`。
- Spec 的 `adr_rev` 記錄撰寫時讀到的 ADR 內容指紋（只算 body，不含 frontmatter）。ADR 內文之後被修改時，Spec 卡片會顯示「ADR 已修改」。設計見 [docs/decisions/0009-spec-cards.md](docs/decisions/0009-spec-cards.md)。
- 其他自訂欄位與段落都會原樣保留。
- 路徑可以在 `nodit.config.json` 的 `paths` 調整。
- 卡片座標存在 `.nodit/layout.json`，可以進版控。

完整規則在 `nodit init` 寫入的 AGENTS.md 區塊裡。設計決策見 [docs/decisions/0003-local-project-source.md](docs/decisions/0003-local-project-source.md)。

## 安全

- server 只綁 127.0.0.1，會驗證 Host 與 Origin。
- 寫入需要每次啟動時產生的 token，由 server 注入頁面。
- 所有寫入都限制在設定的路徑內，會擋下 `..` 與 symlink 逃逸。
- Architecture 頁的 markdown 和 mermaid 輸出都經過 DOMPurify 清洗。

## 已知限制

- 外部編輯器不參與 Nodit 的寫入鎖。和 UI 同時存同一份檔案時，revision 檢查只能擋下多數情況。
- server 重啟後要重新整理頁面才能寫入；還沒送出的草稿會遺失。
- 修改標題不會改檔名。
- 舊版存在 localStorage 的資料不會自動匯入，要先匯出 JSON 再用 `nodit import` 匯入。
- Nodit 非正常結束（崩潰、`kill -9`、斷電）後，寫入鎖不會自動回收，之後的寫入會回報鎖已過期。復原方式：停止這個專案的所有 Nodit 程序（server、CLI，以及會呼叫 `nodit` 的 AI 工具），確認復原完成前不會再啟動，再手動刪除 `.nodit/writer.lock`、`.nodit/owner.json`、`.nodit/token`。

## 開發

```bash
npm run dev:server
```

```bash
npm run dev
```

兩個指令分別在兩個 terminal 執行：`dev:server` 以 `examples/demo` 啟動 CLI server（port 4319），`dev` 啟動 Vite（port 5173），由 Vite 轉送 `/api`。

要改開其他專案，兩邊都要指向同一個路徑（Vite 會從那裡讀取寫入 token）：

```bash
npx tsx server/cli.ts ../my-project --port 4319 --dev-origin http://localhost:5173
```

```bash
NODIT_PROJECT=../my-project npm run dev
```

| 指令 | 用途 |
| --- | --- |
| `npm test` | vitest：解析與寫入保真度、寫入鎖與併發、init、server 安全邊界、XSS |
| `npm run typecheck` | TypeScript 型別檢查 |
| `npm run build` | 型別檢查 + 產生 `dist/` 與 `dist-server/` |
| `npx tsx scripts/release.ts` | 檢查目前的版本號 merge 後會不會發佈（CI 也會跑） |

```
core/      domain、解析、最小 diff 編輯、寫入佇列、寫入鎖、init、模板
server/    CLI、HTTP + SSE server、專案 snapshot
src/       React UI（React Flow、Zustand）
tests/     vitest
examples/  demo 專案
docs/      本專案自己的決策紀錄
```

### 發佈

升哪一位版號、什麼變更要寫進 [CHANGELOG](CHANGELOG.md)，依 [decision 0008](docs/decisions/0008-versioning-and-changelog.md)：0.x 期間破壞性變更與新功能升 minor，修正升 patch。改變使用者可觀察行為的 PR，要在同一個 PR 裡更新 CHANGELOG 的 `[Unreleased]`。

**merge 升版 PR 就等於發佈。** 每次 `main` 更新，`.github/workflows/publish.yml` 都會檢查 `package.json` 的版本號；npm 上還沒有這個版本時，就自動發佈並補上 `v<版本號>` tag，不需要手動打 tag。CI 透過 [npm trusted publishing](https://docs.npmjs.com/trusted-publishers) 以 GitHub OIDC 驗證，GitHub 上不存放 npm token，provenance 也會自動產生。

開一個 PR 升版號，並把 CHANGELOG 的 `[Unreleased]` 移到新版本區塊、填上日期、更新檔尾的比較連結：

```bash
npm version minor --no-git-tag-version
npx tsx scripts/release.ts   # 列出 merge 後會做什麼
```

CI 會檢查以下條件，任何一項不符合就停止，不會發佈：

- 版本號是合法的 semver，例如 `1.2.3`、`1.2.3-beta.1`；不接受 `+build` metadata。
- 正式版要比 npm 上目前的 `latest` 新。
- `npm run typecheck` 與 `npm test` 都通過。

發佈中途失敗時，在 GitHub Actions 重跑失敗的 job 即可。只差 tag 沒建立時，下一次 `main` 更新也會補上，而且會指向實際發佈的 commit。

正式版以 `latest` 發佈。預發佈版以第一個識別字當 dist-tag，例如 `1.0.0-beta.1` 發成 `beta`，所以不會影響一般使用者安裝到的版本。

`npm pack` 與 `npm publish` 會先經由 `prepack` 跑 `npm run build`。套件只包含 `bin/`、`dist/`、`dist-server/`；執行期依賴只有 `chokidar`、`proper-lockfile`、`yaml`，UI 用到的套件都已打包進 `dist/`。發佈前可以先看檔案清單：

```bash
npm pack --dry-run
```

## 授權

[MIT](LICENSE)
