---
id: ADR-013
type: adr
title: Nodit 助手：用卡片內容回答，不呼叫 AI
status: proposed
date: 2026-12-25
relates: [ADR-010, ADR-011]
---

## Context

- 狀態：Proposed
- 日期：2026-12-25
- 延伸：0010 的 AI 觸發邊界、0011 的唯讀線上版

> **結論**
>
> - **做**：畫面右下角的電視頭角色。點開後用白話回答三件事：這是什麼專案、做到哪了、接下來做什麼。內容全部由前端依已存檔的卡片算出。
> - **不做**：不呼叫 LLM、不自己寫檔、不開放自由問答。
> - **交接**：需要 AI 動手的建議，附上可以複製到 Claude Code 的指令。

- Graph、Tasks、Architecture 都假設讀的人懂 ADR、Spec、Milestone。主管、設計師或剛加入的人打開 Nodit，看不出專案在做什麼、進度如何。
- 0010 決定不直接呼叫 AI 供應商的 API，每次執行 agent 都要由使用者觸發。0011 的線上版沒有 server，也無法執行本機的 agent。

## Decision

### 資料來源

| 問題 | 來源 |
| --- | --- |
| 這是什麼專案 | `docs/ARCHITECTURE.md` 的第一段；Milestone 的 Goal；Spec 的 Scope，依 status 分成已經有、確認要做、還在構想 |
| 做到哪了 | Task 的 status、`depends` 與 Milestone 的 `due` |
| 接下來做什麼 | 固定規則，每種情況合併成一項建議 |

- 只算已存檔的值，跟 Tasks 頁的統計一致（0005）。
- 沒有 frontmatter 的文件，status 是推測值，不拿來判斷進度，只提醒補上狀態。
- 介面用「目標」「功能」「任務」「技術方向」，卡片代號只當連結。
- `ARCHITECTURE.md` 還是 init 範本時，直說沒有簡介，不把範本文字當成專案說明。

### 建議的規則

- **調整**：卡住的 Task、過期的 Milestone、前置工作沒完成就開始的 Task、未處理的 review、ADR 已修改的 Spec、做完但還沒驗收或還沒更新狀態的 Spec 與 Milestone、沒有標明狀態的文件。
- **新增**：沒有 Milestone、沒拆 Task 的 Spec、草稿 Spec、未定案的 ADR、沒有卡片實作的 ADR、沒有 Task 的 Milestone。
- 規則只看得出卡片之間的缺口，想不出全新的功能。這部分交給 AI：使用者輸入想法後複製 `/nodit-flow <想法>`，或複製一段請 AI 提出建議的文字。

### 角色

- 電視頭造型，眼睛是兩個 node，嘴巴是連線。表情反映專案狀態：正常、全部完成、有任務卡住或階段過期、沒有卡片、讀取失敗。
- 在 Graph Canvas 站在 Overview 面板上，其他頁面在右下角，窄螢幕改到左下角。Inspector 開啟時往左讓開。

### 替代方案

| 方案 | 不採用的理由 | 重新考慮的條件 |
| --- | --- | --- |
| server 執行本機 `claude` 來回答 | 每次開啟都要等待並消耗額度；線上版不能用；0010 的 job 還沒實作 | 0010 的 job 上線後，「請 AI 幫我想」可以改成按鈕直接執行 |
| 做成 Claude Code skill | 要離開 Nodit 才能看，不懂終端機的人用不到 | — |

## Consequences

- 不新增 API、server 行為與檔案格式，線上版直接可用。
- 建議的品質取決於卡片是否維護。關聯沒寫的 ADR 會被當成還沒實作，建議文字會提醒可以只補上關聯。
