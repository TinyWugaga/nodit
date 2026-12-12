# Claude Code 對照

Nodit 工作流程的 skill 用中立的說法描述動作。在 Claude Code 裡照下表對應：

| skill 裡的說法 | Claude Code |
| --- | --- |
| 使用 `<name>` skill | 用 Skill tool 呼叫 `<name>` |
| 抄進 todo 清單、更新 todo | `TodoWrite` |
| 向使用者提問、等使用者回覆 | 直接在回覆裡提問並結束這一輪；選項明確時可用 `AskUserQuestion` |
| 交給子代理 | `Agent` tool，`subagent_type: "general-purpose"` |
| 只讀的探索 | `Agent` tool，`subagent_type: "Explore"` |
