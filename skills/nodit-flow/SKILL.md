---
name: nodit-flow
description: 用 Nodit 工作流程處理開發任務：讀需求、選 playbook、逐步執行，並把決策與進度寫回 Nodit 卡片。只在使用者輸入 /nodit-flow 時使用。
disable-model-invocation: true
---

# Nodit 工作流程

這個 skill 是開發任務的入口。它不自己寫程式，而是挑一份 playbook，照步驟呼叫其他 skill，並讓使用者隨時能在 Nodit 看到進度。

本 skill 的其他檔案都在這個資料夾裡，以下路徑都相對於這個資料夾。

## 開始前

1. 讀 `references/principles.md`，整個任務都遵守。
2. 讀 `references/progress.md`，整個任務都照它回寫進度。
3. 照 `references/project-conventions.md` 找出並讀取專案自己的規範。後面的每一步都以專案規範為優先。
4. 讀專案根目錄的 `nodit.config.json`，取得 `paths`（ADR、Spec、Task 等卡片的資料夾）。檔案不存在時，告訴使用者先執行 `nodit init`，然後停下。
5. 讀 `docs/DEVELOPER.md`。不存在時，先問使用者兩件事再建立它：熟悉哪些領域與技術、不熟悉哪些領域。格式：

   ```markdown
   # Developer profile

   ## 熟悉
   - …

   ## 不熟悉
   - …
   ```

   之後所有向使用者解釋的內容，都用「熟悉」的領域做類比，「不熟悉」的領域要多解釋一步。
6. 如果你的 agent 不是 Claude Code，跳過這步。是 Claude Code 時，讀 `references/claude-code.md`。

## 選 playbook

依需求挑一份，打開 `playbooks/<名稱>.md`：

| playbook | 用在 |
| --- | --- |
| `feature` | 新功能，或改變既有行為 |
| `decision` | 只想討論決策、比較方向，還不打算實作，例如「該用哪個資料庫」「A 還是 B」 |

需求同時要決定方向又要實作時，用 `feature`，它的「選技術方向」步驟已包含決策。沒有適合的 playbook 時，照 `feature` 的步驟做，並在回覆開頭說明你這樣選的原因。

## 執行

1. 把 playbook 的步驟原文抄進 todo 清單。跳過的步驟不要刪掉，標記跳過並寫理由。
2. 逐步執行。每一步完成時更新 todo，並照 `references/progress.md` 回寫卡片。
3. playbook 標明「需要使用者」的步驟，一定要等使用者回覆才往下。其他步驟不要停下來問可以自己決定、而且之後能改回來的事；做了之後說明你選了什麼、為什麼。
4. 以下動作一律先問使用者：部署、刪除資料、force push、對專案以外的人發訊息。

## 回覆

每次回覆開頭先講結果或需要使用者決定的事。最後列出這次新增或改了哪些卡片（ID 與標題），讓使用者能在 Nodit 找到它們。
