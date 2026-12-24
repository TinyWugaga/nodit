---
name: nodit-plan
description: 把已確認的 Spec 拆成有相依順序的 Nodit Task，每張都是能獨立驗證的一小步。Spec 確認後要規劃實作、使用者說「拆任務」「排開發順序」時使用。
---

# 拆 Task

## 原則

- **垂直切片**：每張 Task 都從介面做到資料，完成後能看到一小段可運作的行為。不要依技術層拆成「先做全部 API、再做全部 UI」。
- **能獨立驗證**：每張 Task 的 `## Description` 最後寫「完成條件」，必須能用指令或操作檢查。
- **大小**：一張 Task 大約是一次專注工作能完成、一個 commit 能說清楚的量。太大就再拆。
- **相依只寫真的相依**：只有 B 必須等 A 完成才能開始時，B 才 `depends` A。

## 步驟

1. 照 `../nodit-flow/references/project-conventions.md`（相對於這個 skill 的資料夾）讀取專案規範。規範要求的工作，例如補文件或加測試，要算進 Task 的完成條件。
2. 讀 Spec 全文，以及它 `implements` 的 ADR。
3. 草擬 Task 清單：標題、做什麼、完成條件、相依。檢查每條 Acceptance Criteria 都至少被一張 Task 涵蓋。
4. 依相依順序，使用 `nodit-task` skill 逐張建立：
   - `implements` 填這份 Spec。
   - 有相依時加 `depends`。
   - `status: todo`。
5. 在回覆列出 Task 清單與順序，標出哪些可以並行。
