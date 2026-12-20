# Decision

只討論決策：把一個或幾個技術方向討論清楚，寫成 ADR 就停下。不寫 Spec、不建 Task、不改程式碼。

1. **釐清要決定什麼**（需要使用者）。使用 `nodit-grill` skill 訪問使用者，問到雙方對「要決定的是什麼、限制條件是什麼、什麼結果算好」理解一致。需求裡其實有好幾個獨立的決定時，逐一列出，請使用者確認範圍。
2. **比較選項**。每個要決定的事各使用一次 `nodit-decide` skill，寫成一份 ADR，`status: proposed`。
3. **確認**（需要使用者）。把每份 ADR 的 Summary 與推薦貼給使用者。使用者確認後，`status` 改為 `accepted`；改選時先更新 `## Decision`，再改 `accepted`。使用者決定先不做時，`status` 維持 `proposed`，在 `## Decision` 寫明暫緩與原因。
4. **回報後停下**。回覆使用者每份 ADR 的 ID、標題、最後的 status。說明之後要實作時，用 `/nodit-flow` 走 `feature` playbook，它的「選技術方向」步驟會沿用這些 ADR。不要接著寫 Spec 或程式碼。
