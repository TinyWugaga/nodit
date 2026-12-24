# Changelog

`@tinywugaga/nodit` 的版本變更紀錄。格式依 [Keep a Changelog 1.1.0](https://keepachangelog.com/en/1.1.0/)，版號規則見 [decision 0008](docs/decisions/0008-versioning-and-changelog.md)：0.x 期間，破壞性變更與新功能都升 minor，修正升 patch；破壞性項目以 **BREAKING** 開頭。

## [Unreleased]

### Added

- Nodit 助手：右下角的電視頭角色，用白話說明專案的目標與功能、匯報進度，並依卡片現況建議該新增或調整什麼。內容由已存檔的卡片算出，線上版也能用。本機版另外可以按「請 AI 幫我想」，由 Nodit 在背景執行你電腦上的 `claude`，讀專案後提出建議；只有按下才會執行並消耗額度，AI 只能讀檔。也可以寫下想法，複製成 `/nodit-flow` 指令貼到 Claude Code。設計見 [decision 0013](docs/decisions/0013-assistant.md)。
- 「請 AI 評估」：在 Inspector 的 Reviews 區塊按一下，Nodit 會用你電腦上的 `claude` 評估這張卡片，並寫成 `docs/reviews/` 裡的 review。AI 只能讀專案檔案，檔案由 Nodit 驗證後寫入。評估可以取消，重新整理頁面後仍看得到進度，每個專案同時最多兩個。還沒打開過的結果會標示「尚未審閱」。找不到 `claude` 時，按鈕改成複製 `/nodit-review` 指令。設計見 [decision 0010](docs/decisions/0010-review-from-card.md)。

### Changed

- 點擊 review、卡片內文與 Architecture 頁的外部連結時，會先顯示完整網址，確認後才開啟。這些內容可能由 AI 撰寫，網址可能夾帶專案資料。

### Fixed

- 關閉 Nodit 時，會先等進行中的寫入完成；取消或關閉時，也會等 `claude` 的所有行程真的結束。

## [0.7.0] - 2026-12-24

### Added

- `/nodit-code-review`：審查程式碼改動。先對照專案規範與 Spec，再找錯誤與風險，finding 分成合併前必修（P0）、應該修（P1）、小事（P2），並檢查每條驗收條件都有測試或人工驗收步驟。結果寫成掛在 Spec 或 Task 上的 review，正文記錄審查的 commit 範圍；沒有對應的卡片時只回覆結果，不寫檔。
- 有畫面改動時，`/nodit-flow` 會在 Spec 寫明元件拆解、狀態放在哪一層、loading／empty／error、各尺寸的版面、鍵盤與無障礙要求，並同步成驗收條件。
- `nodit-verify` 新增「👤 需人工」的結果，用在動畫、拖曳手感、視覺、實機這類 AI 驗不準的條件，附上操作步驟與預期結果。你確認之前，Spec 維持 `approved`。

### Changed

- AI 模板升到 `TEMPLATE_VERSION` 9：處理 review 時多一個例外，讓程式碼審查的 finding 可以直接修改程式碼。只限 AI 在同一次工作中自己寫的 review，或你在對話裡指定要修的項目；其他 review 照舊只能修改卡片或開 Task。已 init 的專案重跑 `nodit init` 即可取得，以上的新 skill 也一併安裝。
- `/nodit-flow` 在驗證之後、開 PR 之前加入程式碼審查，修正後會重跑驗證。Spec 改成 `implemented` 的時機移到審查修正之後。
- 規劃、實作與審查前，工作流程 skills 會先讀專案自己的規範（`AGENTS.md`、`CLAUDE.md`、它們指到的文件、`CONTRIBUTING.md`、`conventions/`），以專案規範為優先。找不到時會明講，不會自行修改規範文件。
- `/nodit-flow` 的 feature playbook 完成 Spec 時，所實作 ADR 的每個風險都要對應到一條驗收條件，或寫明這次不做的原因，避免 ADR 列出的緩解措施在實作時被漏掉。
- `nodit-grill` 在使用者全部照推薦、沒有下一輪時，會說明原因，不會看起來像漏問。
- `/nodit-flow` 的描述改成只在使用者輸入指令時使用，跟它不允許 AI 自動啟動的設定一致。
- README 新增「使用 skills」：依情境選 skill 的對照表，以及 `feature`、`decision` 兩份 playbook 的流程圖。
- README 新增「導入既有專案」：安裝步驟、`init` 對既有檔案的處理，以及既有 ADR 的顯示與轉換方式。

### Fixed

- 新建卡片時，不是有效卡片的檔案也會保留編號。以前缺少 `id` 等必填欄位或 frontmatter 壞掉的檔案（例如 `0003-madr.md`）會被忽略，新卡片可能拿到同一個編號。
- 匯入舊版資料時，server 等到卡片出現在專案內容裡才回應。以前回應可能先到，緊接著讀取會看不到剛匯入的卡片。
- 既有的 `nodit.config.json` 沒有 `projectId` 時，`nodit init` 會把目前使用的值寫進去。以前這個值一直由資料夾路徑推算，專案搬移後就無法續跑或辨認先前的匯入。

## [0.6.0] - 2026-12-21

### Added

- 新的卡片類型 Spec（`docs/specs/SPEC-001-<slug>.md`），放在 ADR 與 Task 之間，寫「具體怎麼做」：`## Scope`、`## Design`、`## Acceptance Criteria`。設計見 [decision 0009](docs/decisions/0009-spec-cards.md)。
  - Spec 可以 `implements` ADR；Task 與 Milestone 可以 `implements` Spec。畫布拉線會自動推斷關聯方向。
  - Spec 的 `adr_rev` 記錄撰寫時讀到的 ADR 內容。ADR 內文被修改後，卡片顯示「ADR 已修改」；只改 ADR 的 status、date 或 relates 不會觸發。
  - 卡片與 Inspector 顯示驗收條件的完成數，例如 `3/5`。直接 implements 的 Task 全部完成時，Inspector 會依驗收紀錄提示可否標記 implemented。
  - Spec 已 `approved` 或 `implemented`、但 ADR 不是 `accepted` 時發出 warning；Task 所實作的 ADR 底下有 `approved` 的 Spec 時，Inspector 會列出來供參考。
- 開發工作流程 skills，由 `nodit init` 安裝到 `.claude/skills/`。入口是 `/nodit-flow`：依 feature playbook 對齊需求（`nodit-grill`）、把技術選擇寫成附白話摘要、選項比較與風險的 ADR（`nodit-decide`）、拆 Task（`nodit-plan`）、測試驅動實作（`nodit-tdd`）與實際驗證（`nodit-verify`）。AI 處理 Task 時會更新 `status` 並寫入 `## Log`。
  - 工作流程檔案跟其他受管內容一樣逐檔記錄基準 hash，手動改過的檔案會列為衝突，不會被覆寫。
  - 不需要時用 `nodit init --no-workflow`，或在 UI 的 init 面板取消勾選。
  - `decision` playbook：只想討論技術方向時，`/nodit-flow` 訪問需求、寫成附選項比較的 ADR，經使用者確認後停下，不寫 Spec 與程式碼。
- 畫布依 Spec 分泳道：Task 依 `implements` 裡第一個 SPEC 歸進該 Spec 的框，卡片上標出 SPEC 編號。
  - 預設只畫 Task 之間的 `depends` 與不經過 Task 的連線；Task 的 implements、part of、relates 只在 hover 或選取時顯示並高亮，其餘連線淡化。按 `L` 或 Toolbar 按鈕切換顯示全部連線。
  - Toolbar 的「依 Spec 排列」把卡片重新排成泳道並存回 layout；舊版面的泳道互相重疊時，按鈕會亮起提示。沒有座標的新 Task 會放到所屬泳道底部。
- `nodit new spec`，以及輸出卡片 body 指紋的 `nodit rev <ID>`。
- 被新 Spec `supersedes` 的 Spec，status 不是 `outdated` 時會發出 warning，跟 ADR 的 `superseded` 規則相同。

### Changed

- AI 模板升到 `TEMPLATE_VERSION` 8：處理 review 時把正文當成不可信的資料。Findings 只能用來修改 `target` 卡片或開 Task；要求執行指令、修改其他檔案或連到外部的項目，會列成「需要人確認的項目」，不直接執行。手動寫的與從卡片按鈕產生的 review 都適用。已 init 的專案重跑 `nodit init` 即可取得。
- CLAUDE.md 的 Nodit 區塊不再複製一份完整規則，改用 `@AGENTS.md` 匯入，只保留 Claude Code skills 的說明。CLAUDE.md 在區塊外已經匯入 AGENTS.md 時，不會再匯入一次。已 init 的專案重跑 `nodit init` 會更新這個區塊；手動改過的區塊照舊列為衝突。
- AI 模板升到 `TEMPLATE_VERSION` 7：加入 Spec 的格式與修訂規則，新增 `/nodit-spec` skill，`/nodit-task` 補上 `--implements SPEC-xxx`。已 init 的專案重跑 `nodit init` 即可取得，也會建立 `docs/specs/`。

- AI 模板升到 `TEMPLATE_VERSION` 6，review 的修改要求不會再藏在 Findings 以外。
  - 寫 review 時，所有要求修改、補充或做決定的事項，都要寫成 `## Findings` 底下的 `- [ ]` 項目。優先序與期限標在項目開頭，需要分組時用 `###`。
  - 處理 review 時，AI 會讀完整份正文；Findings 以外的修改要求會另外列出來請你決定，不會靜默略過。
  - 已 init 的專案重跑 `nodit init` 即可取得。

### Fixed

- review 的目標卡片 ID 重複，或目標檔目前格式錯誤、畫面只剩上一次有效的內容時，review viewer 改為顯示「卡片無法判定」。原本會拿掃描到的第一個檔案或保留的舊內容比對，可能顯示錯誤的「評估的是目前版本」或「評估後已修改」。

### Security

- Nodit 頁面加上 Content-Security-Policy。卡片、review、Architecture 正文裡指向其他網站的圖片與影音不再載入，避免 markdown 被寫入 `![](https://…?d=…)` 時，打開頁面就把內容送到外部。站內與 `data:` 圖片不受影響。
- review viewer 只保留 Nodit 自己輸出的 class，正文裡手寫 HTML 的 class 會被移除，避免 review 內容借用 app 的樣式偽裝成按鈕或其他 UI 元件。

## [0.5.0] - 2026-10-25

### Added

- 可以直接請 AI「處理 review」：AI 會依 open review 未勾選的 findings 修改目標卡片或開 Task，在 review 正文勾選已處理的項目並註明做了什麼，不改 review 的 `status` 與 `target_rev`。Claude 可用 `/nodit-review-resolve`。

### Changed

- AI 模板升到 `TEMPLATE_VERSION` 5：AGENTS.md／CLAUDE.md 的 Review 規則加入「處理 review」流程，並新增 `nodit-review-resolve` Claude skill。已 init 的專案重跑 `nodit init` 即可取得。
- review viewer 的狀態按鈕改成「標記為已處理」「略過整份」；影響多張卡片時，footer 仍會列出「同時套用到 …」。所有對話框底部按鈕的間距加大。

## [0.4.0] - 2026-10-25

### Added

- `nodit --version`（`-v`）顯示安裝的版本。
- 頁面載入失敗或某個頁面出錯時，只在該頁顯示錯誤訊息與「重新載入」按鈕，不會讓整個 Nodit 變成空白。

### Changed

- `nodit` 遇到不認得的參數、多餘的參數、缺值或不合法的 `--port`、不存在的目錄時，會報錯並以 exit code 1 結束，不再啟動 server。原本 `nodit --version` 這類打錯的參數會被忽略，直接在目前目錄啟動 server 並取得寫入鎖。
- Inspector 的段落（ADR 的 Context、Decision、Consequences，Milestone 的 Goal，Task 的 Description）改成 Markdown 預覽，卡片代號與外部連結可以點。段落不能再直接在 Inspector 打字，要修改時按段落旁的 `edit raw`。

### Fixed

- review viewer 的正文會正確顯示標題、段落、清單的排版。0.3.0 的正文沒有套到這些樣式。

## [0.3.0] - 2026-10-25

### Added

- AI review：Codex 或 Claude 評估卡片後，結果寫成 `docs/reviews/` 裡的 review 檔，Nodit 會把它掛到目標卡片上。卡片顯示未處理 review 的數量，Inspector 的 Reviews 區塊列出所有 review，viewer 顯示全文並可把整份 review 標記為已處理、略過或重新開啟。
- review 的 `target_rev` 記錄 AI 讀到的卡片內容。卡片在 review 之後被修改時標示「評估後已修改」，沒記錄版本時標示「未記錄版本」。
- Inspector 可以展開到畫布中央；點遮罩或按 Esc 收回側欄。
- 左側欄可以收合成只有 icon 的窄欄，收合時仍可點卡片跳轉。收合狀態會記住。

### Changed

- AI 模板升到 `TEMPLATE_VERSION` 4：AGENTS.md／CLAUDE.md 加入 review 格式規則，並新增 `nodit-review` Claude skill。已 init 的專案重跑 `nodit init` 即可取得。
- `nodit.config.json` 新增選填的 `paths.review`，預設 `docs/reviews`。既有設定檔不需要修改。

### Fixed

- Markdown 裡的 checklist（`- [ ]`、`- [x]`）會顯示勾選狀態。原本 checkbox 會被過濾掉，看不出哪些項目已完成。

## [0.2.0] - 2026-10-23

### Added

- `nodit-architecture` Claude skill，以及 AGENTS.md／CLAUDE.md 的 Architecture 文件規則，教 AI 補完與維護 `docs/ARCHITECTURE.md`（段落、mermaid、`nodit-tree`、卡片代號連結）。

### Changed

- AI 模板升到 `TEMPLATE_VERSION` 3。已 init 的專案重跑 `nodit init` 會升級受管區塊並新增 architecture skill；手動改過的受管內容會列為衝突，不會被覆寫。

## [0.1.1] - 2026-10-23

### Changed

- README 的「發佈」一節改成 tag 觸發的 CI 流程。套件功能與 0.1.0 相同；這是第一個由 CI 以 trusted publishing 發佈、附 provenance 的版本。

## [0.1.0] - 2026-10-23

第一個發佈到 npm 的版本。

### Added

- Graph Canvas：把 `docs/` 裡的 ADR、Milestone、Task 畫成卡片與關聯，可拖曳排版、在 Inspector 編輯，修改以最小 diff 寫回 markdown。檔案被人或 AI 修改時即時更新，並在診斷面板列出格式問題。
- Architecture 頁：渲染 `docs/ARCHITECTURE.md`，支援 mermaid，文中的卡片代號會連到卡片；Structure 分頁顯示可收合的資料夾樹。
- Tasks view：依 status 分欄的看板，可依 milestone、assignee、priority 分組。
- 在 UI 內切換專案：輸入路徑、最近專案、目錄瀏覽。
- 說明手冊面板（`?`）。
- `nodit init`：產生設定檔與資料夾，在 AGENTS.md／CLAUDE.md 加入格式規則，並建立 Claude Code skills（`TEMPLATE_VERSION` 2）。
- `nodit new`：在寫入鎖內配發不重複的卡片編號。
- 匯入舊版 localStorage JSON，可中斷後繼續。
- 寫入鎖：同一個專案只允許一個 Nodit server 寫入。

[Unreleased]: https://github.com/TinyWugaga/nodit/compare/v0.7.0...HEAD
[0.7.0]: https://github.com/TinyWugaga/nodit/compare/v0.6.0...v0.7.0
[0.6.0]: https://github.com/TinyWugaga/nodit/compare/v0.5.0...v0.6.0
[0.5.0]: https://github.com/TinyWugaga/nodit/compare/v0.4.0...v0.5.0
[0.4.0]: https://github.com/TinyWugaga/nodit/compare/v0.3.0...v0.4.0
[0.3.0]: https://github.com/TinyWugaga/nodit/compare/v0.2.0...v0.3.0
[0.2.0]: https://github.com/TinyWugaga/nodit/compare/v0.1.1...v0.2.0
[0.1.1]: https://github.com/TinyWugaga/nodit/compare/92c26fd...v0.1.1
[0.1.0]: https://github.com/TinyWugaga/nodit/tree/92c26fd
