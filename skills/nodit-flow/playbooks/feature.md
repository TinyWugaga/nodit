# Feature

新功能或改變既有行為。使用者只在步驟 1 到 3 介入，之後自動進行，遇到阻礙才停。有 AI 驗不準的驗收條件時，最後會請使用者人工確認。

1. **對齊需求**（需要使用者）。使用 `nodit-grill` skill 訪問使用者，直到需求沒有模糊之處。結果用 `nodit-spec` skill 寫成 Spec，`status: draft`，先填 `## Scope`。
2. **選技術方向**（需要使用者）。列出需求裡需要做技術選擇的地方，例如用哪個套件、資料放哪、要不要新增服務。每一個都使用 `nodit-decide` skill，寫成一份 ADR。沒有需要選擇的地方時，跳過這步並寫理由。使用者確認後，把 ADR 的 `status` 改為 `accepted`。
3. **完成 Spec**（需要使用者）。補完 Spec 的 `## Design` 與 `## Acceptance Criteria`。有畫面改動時，照 `references/ui-spec.md` 把畫面規格寫進 `## Design`，看得到的行為同步成驗收條件；沒有畫面改動時跳過，並在 `## Design` 與 todo 寫理由。`implements` 填入步驟 2 的 ADR，以及沿用的既有 ADR。驗收條件要能用指令或操作檢查。讀 `implements` 裡每份 ADR 的 `## Risks`：每一列的緩解措施，要嘛寫成一條驗收條件，要嘛在 `## Scope` 寫明這次不做與原因，不能兩邊都沒有。請使用者確認時，列出每個風險對應到哪條驗收條件或哪句不做的理由。使用者確認後，`status` 改為 `approved`。
4. **拆 Task**。使用 `nodit-plan` skill，把 Spec 拆成 Task。
5. **實作**。依相依順序處理每張 Task：照 `references/progress.md` 把 Task 改為 `doing`，使用 `nodit-tdd` skill 實作，完成後改為 `done`。
6. **驗證**。使用 `nodit-verify` skill，逐條檢查 Spec 的 `## Acceptance Criteria`。有失敗時回到步驟 5 修正。「👤 需人工」的條件不用停下來等，寫好操作步驟就往下走。
7. **審查程式碼**。專案用 git 時，先在新分支提交目前的改動，讓審查有固定的 commit 範圍。使用 `nodit-code-review` skill 審查這次的 diff，結果寫成以這份 Spec 為 `target` 的 review。照它的「修正」一節直接改程式碼、重跑驗證、勾選 finding。P0 全部修完並通過驗證，才往下走；修不掉時照 `references/progress.md` 把相關的 Task 標成 `blocked`，然後停下。
8. **收尾與回報**。
   - 決定 Spec 的 `status`，以審查修正之後的驗證結果為準：每條驗收條件都通過時，改為 `implemented`。還有「👤 需人工」或「無法驗證」的條件時，維持 `approved`。Task 的完成條件都達成就可以是 `done`，不受 👤 影響。
   - 專案用 git 時，把剩下的變更（包含卡片與 review）提交到同一個分支並開 PR（沒有遠端就只提交）。有未確認的 👤 時，PR 內文列出每一條的操作步驟與預期結果，寫明「合併前需要人工驗收」。
   - 回覆使用者：做了什麼、驗證結果、審查結果（修了哪些、哪些沒修和理由）、改了哪些卡片、還有哪些待決事項。有 👤 時放在最前面，附上步驟，請使用者逐條回覆通過或不通過。
   - 使用者回覆後，照 `nodit-verify` skill 的「使用者回報人工驗收結果」處理。全部通過才把 Spec 改為 `implemented`，並把卡片的變更提交到同一個分支。
