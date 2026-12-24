# 進度回寫規則

目的：使用者打開 Nodit 的 Task 看板，就能知道 AI 正在做哪張卡、卡在哪裡。

## Task

- 開始處理時：`status` 改為 `doing`，`assignee` 填你的 agent 名稱，例如 `claude`、`codex`。
- 每完成一個有意義的步驟，在 `## Log` 段落最後附加一行。段落不存在就加在檔案最後：

  ```markdown
  ## Log

  - 2026-12-13 14:05 新增 `parseDate`，3 個測試通過
  ```

  時間用執行指令取得（`date '+%Y-%m-%d %H:%M'`），不要自己推算。
- 遇到需要使用者處理的阻礙：`status` 改為 `blocked`，在 `## Log` 寫原因，以及使用者要做什麼才能繼續，然後停下並告訴使用者。
- 完成時：`status` 改為 `done`，`## Log` 最後一行寫你怎麼驗證的。

## Spec 與 ADR

- 照 playbook 指示的時機改 `status`，不要提前改。
- 驗收條件的勾選、`## Manual Checks` 與 Spec 的 `## Log`，照 `nodit-verify` skill 回寫。

## 修改方式

- 改 frontmatter 時只改那一行，其他欄位與順序保持原樣。
- 除了上面列的項目，只附加 `## Log`，不改其他段落，避免和使用者在 Nodit UI 的編輯衝突。
- 不要修改 `id`。
