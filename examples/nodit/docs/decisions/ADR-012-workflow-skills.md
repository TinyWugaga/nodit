---
id: ADR-012
type: adr
title: 開發工作流程併入 Nodit
status: accepted
date: 2026-12-12
---

## Context

- 狀態：Accepted（2026-12-13；MVP 隨 #20 上線）
- 日期：2026-12-12
- 規格：[0004 工作流程架構](../specs/0004-workflow-architecture.md)
- 參考：[參考來源盤點](../references/2026-12-12-landscape.md)

> **結論**
>
> - **做**：工作流程 skills 隨 `@tinywugaga/nodit` 發佈，由 `nodit init` 安裝。分三層：一個入口 skill（`/nodit-flow`）、入口內的 playbook、可單獨觸發的紀律 skill。決策輔助（`nodit-decide`）是核心，AI 的每一步都落在 Nodit 卡片上。
> - **不做**：不另開套件；不做成 Claude Code plugin；不支援 Cursor；不把每條原則拆成一個 skill。
> - **前提**：MVP 只在 Claude Code 驗證，Codex 之後再加；文件沿用 Nodit 格式。

要建立一套開發應用的工作流程，參考 pstack 與 Matt Pocock skills。不做成 Claude Code plugin，因為之後可能不只 Claude 會用。

目標使用者是專業知識不夠全面的開發者，例如只熟前端的人。工作流程要做到三件事：

1. **看懂決策**：每個決策都講清楚要做什麼、用什麼做、風險是什麼。
2. **容易做決定**：遇到不熟的領域，也有選項比較和明確推薦，不會卡在不知道往哪走。
3. **自動化但不失控**：AI 協助規格建立、任務規劃、實作、測試、部署交付，開發者仍然看得到專案結構、目前任務與進度。

第三點的「看得到結構與進度」就是 Nodit 現在做的事：ADR、Spec、Task 畫成關聯圖，Task 有狀態看板，Architecture 頁顯示結構。

各來源的比較見 `docs/references/2026-12-12-landscape.md`。

## Decision

### 1. 發佈形式：併入 Nodit，不另開套件

工作流程 skills 隨 `@tinywugaga/nodit` 發佈，由 `nodit init` 安裝。沿用 Nodit 現有機制：

- 先列計畫再寫入。
- 受管內容記錄基準 hash，使用者改過的檔案標為衝突，不覆寫。
- `CLAUDE.md`／`AGENTS.md` 的受管區塊。

需要調整的地方：

- 原本 7 個 skill 寫在 `core/templates.ts` 的字串裡。工作流程 skills 有 reference 與 playbook 多個檔案，改成套件內的 `skills/` 目錄，`init` 複製整個目錄並逐檔記 hash。
- `init` 加一個選項，讓只想要視覺化的使用者可以不裝工作流程。

skill 目錄維持 `skills/<name>/SKILL.md` 標準結構，使用者也能用 `npx skills add` 安裝。這條只是保持相容，不是依賴。

### 2. 內容分三層

| 層 | 形式 | 誰觸發 | 例子 |
| --- | --- | --- | --- |
| 入口 | 1 個路由 skill | 使用者 | 讀需求，選 playbook，把步驟抄進 todo |
| Playbook | skill 內的 markdown，不是獨立 skill | 路由 skill 讀取 | feature、decision、bug-fix、refactor、deploy |
| 紀律 | 獨立 skill，可被模型自動觸發 | 模型或使用者 | grill、decide、tdd、diagnose、review、verify |

原則（例如先證明可行、修根因）放在路由 skill 的 reference 檔，不拆成獨立 skill。編排類 skill 不互相呼叫，只呼叫紀律類 skill（取自 Matt Pocock）。

### 3. 決策輔助是核心，不是附加

`nodit-decide` 紀律 skill 處理所有需要選方向的 playbook 步驟。它的產出寫進 ADR，固定包含：

- 白話摘要：要做什麼、用什麼做、主要風險，各一句。
- 選項比較表：每個選項的代價與適用條件，用非該領域專家看得懂的話寫。
- 明確推薦與理由。

這些內容放在 ADR 的選用段落（`## Summary`、`## Options`、`## Risks`）。Nodit 會原樣保留自訂段落，既有 ADR 不會因此出現缺段落的診斷。Inspector 要不要特別顯示這些段落，留到 MVP 之後決定。

### 4. 進度可見：AI 的每一步都落在 Nodit 卡片上

playbook 開始前先建或更新 Task，過程中改 `status`，完成時寫回結果。開發者打開 Nodit 就能看到 AI 正在做哪張卡、卡在哪裡。

### 5. 跨 agent 中立

skill 本文不寫特定 agent 的工具名稱。需要對應時，集中寫在一份 adapter 文件，作法同 pstack 的 harness 對照表。MVP 只寫 Claude Code 的 adapter。

### 6. MVP 範圍外

- 依角色指定模型、多模型評審。
- 外部 issue tracker 整合。
- 部署 playbook 的實際執行（MVP 只寫到測試通過與開 PR）。
- Codex 與其他 agent 的實際安裝驗證。

### 不採用的方案

| 方案 | 不採用的理由 |
| --- | --- |
| 獨立套件，只沿用 Nodit 格式 | 「看得到結構與進度」仍要靠 Nodit，等於兩個套件綁在一起用，卻要各自維護格式規則 |
| 只做 skills 內容，安裝全交給 `npx skills` | skills CLI 只管 skill 檔案，不處理 AGENTS.md 區塊與 docs 骨架，而且還在 1.x 快速變動 |
| 做成 Claude Code plugin | 綁定單一 agent，與「不只 Claude 用」的目標衝突 |
| 每個原則一個 skill（pstack 作法） | skill 清單會佔每個 session 的 context |

## Consequences

- Nodit 的定位從「文件視覺化工具」擴大成「AI 開發工作流程 + 視覺化」，README 與 init 流程要改寫。
- 套件變大，而且工作流程 skills 的改版會跟著 Nodit 版號走。
- 格式規則只有一份，不必在兩個套件之間同步。
- playbook 不是 skill，使用者不能直接 `/feature` 呼叫，一律從 `/nodit-flow` 進入。
