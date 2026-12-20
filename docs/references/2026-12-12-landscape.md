# 參考來源盤點：pstack、Matt Pocock skills、nodit、skills CLI

查閱日期：2026-12-12。來源版本：pstack 取自 `cursor/plugins` main 分支；Matt Pocock skills 取自本機同步的 `mattpocock-skills` plugin；nodit 取自本機 `~/Desktop/Apps/nodit`（v0.5.0）；skills CLI 取自 `vercel-labs/skills` README（npm 最新 1.10.1）。

## 總覽對照

| 面向 | pstack（Lauren Tan） | Matt Pocock skills | nodit（自己的） | skills CLI（vercel-labs） |
| --- | --- | --- | --- | --- |
| 本質 | 一套「工作模式」：路由 skill + playbooks + 原則 | 小而可組合的 skills，不擁有流程 | 文件格式 + 視覺化工具，附帶 AI skills | 跨 agent 的 skill 安裝器 |
| 規模 | 60 個 skill（其中 24 個 `principle-*`），22 個 playbook，2 個 subagent | engineering 18 個，另有 productivity、misc | 7 個 skill（adr、spec、milestone、task、architecture、review、review-resolve） | 不含內容 |
| 入口 | `/poteto-mode`：讀需求 → 選 playbook → 步驟抄進 todo → 委派 → 驗證 → PR | `/ask-matt` 路由；主要入口是 `/grill-with-docs` | `nodit init` 寫入 skills 與 AGENTS.md／CLAUDE.md 規則 | `npx skills add <repo>` |
| 分層 | 模式 skill → playbook（.md，不是 skill）→ workflow skill → principle skill | user-invoked（編排）可呼叫 model-invoked（紀律），反之不行 | 單層，每種卡片一個 skill | — |
| 文件產出 | decision log（TSV）、PR body 固定格式 | `CONTEXT.md`（共通語言）、`docs/adr/`、issue tracker（GitHub／GitLab／`.scratch/`） | `docs/decisions/ADR-001-*.md` 等，frontmatter 帶 `id`、`type`、`status` 與關聯 | — |
| 安裝 | Cursor plugin；Claude Code 用 marketplace 裝生成版 | Claude Code plugin，或 `npx skills add` 複製成可改檔案 | npm 套件 + CLI，受管區塊用 hash 判斷可否更新 | 寫入 `.agents/skills/` 並 symlink 到各 agent；`skills-lock.json` 記 hash |
| 跨 agent 作法 | Cursor 名稱為主，另寫 `docs/harness/claude-code.md` 對照表 | skill 本文中立；Codex 的 user-invoked 用 `agents/openai.yaml` 標記 | AGENTS.md（Codex）與 CLAUDE.md 各寫一份區塊 | 偵測已裝的 agent，自動對應路徑 |
| 模型分派 | 依角色指定模型（`/setup-pstack` 寫 rules 檔） | 不處理 | 不處理 | — |
| 授權 | MIT | MIT | MIT（自有） | — |

## 各自值得借用的設計

**pstack**
- playbook 是普通 markdown，不是 skill。好處是不佔 skill 清單，由路由 skill 按需讀取。
- 路由後把 playbook 步驟原文抄進 todo，跳過的步驟保留並寫理由，流程可追蹤。
- `worker.md`：子代理的第一行固定讀這份規則，讓規則傳到子代理。
- harness 對照表：skill 本文用一套名稱，另以一份檔案對應各 agent 的工具名。

**Matt Pocock skills**
- user-invoked／model-invoked 二分，並限制編排 skill 不可互相呼叫，避免流程纏繞。
- `setup-*` skill：每個 repo 跑一次，把設定寫進 `docs/agents/`，其他 skill 讀它。
- grill → spec → tickets → implement（TDD）→ code-review 是一條完整的 feature 流程。
- `CONTEXT.md` 共通語言，降低 agent 用詞冗長。

**nodit**
- `init` 先列計畫再寫入，只新增或附加，不覆寫。
- 受管內容記錄基準 hash（`managed` 欄位），更新時能判斷使用者是否改過，改過就標為衝突。
- 文件格式已穩定且有 UI 可視化。

**skills CLI**
- 已解決「同一份 skill 裝到多個 agent」與 lock／hash。
- `skills sync` 能從 npm devDependency 連結 skill，套件升級時 skill 跟著更新。

## 不借用或延後的部分

| 項目 | 來源 | 理由 |
| --- | --- | --- |
| 每個原則一個 skill（24 個） | pstack | skill 清單會吃掉每個 session 的 context；改成單一 skill 內的 reference 檔 |
| 依角色指定模型、多模型評審 panel | pstack | 綁特定 agent 與模型名稱，跨 agent 時最容易失效；MVP 不做 |
| Cursor Automations、Bugbot | pstack | 已決定不支援 Cursor |
| 外部 issue tracker（GitHub、GitLab、Linear） | Matt | 已決定沿用 nodit 的 `docs/tasks/`，tracker 整合延後 |
| `docs/adr/` 路徑 | Matt | 改用 nodit 的 `docs/decisions/ADR-NNN-*.md` |
