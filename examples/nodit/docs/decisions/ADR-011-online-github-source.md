---
id: ADR-011
type: adr
title: 線上版：以 GitHub repo 作為資料來源
status: accepted
date: 2026-12-19
relates: [ADR-003]
---

## Context

- 狀態：Accepted（2026-12-21；唯讀線上版隨 #25–#27 上線，部署在 Vercel 專案 `nodit`，網址 https://nodit-nine.vercel.app；「提交修改」開 PR 的寫入流程尚未實作）
- 日期：2026-12-19
- 延伸：0003 的資料來源與寫入協定（本地版不變）

> **結論**
>
> - **做**：靜態部署的線上版，直接從 GitHub repo 讀取 `docs/`，在瀏覽器裡跑 core 的解析。修改先存成瀏覽器裡的草稿，按「提交修改」時產生一個 commit 並開 PR。
> - **不做**：不直接寫 default branch；每次編輯不各自 commit；v1 不支援沒有寫入權限的使用者走 fork 流程；v1 不做 OAuth。
> - **前提**：寫入規則（欄位驗證、段落替換、關聯修改、新卡片渲染）收斂在不碰 IO 的 core 純函式，本地 server 與瀏覽器共用同一份，不各寫一套。

- 0003 讓本地專案的 `docs/` 成為唯一真相，但只能在 clone 了 repo、跑著 CLI 的機器上看。想把 graph 給 reviewer 或主管看的人，對方也得裝 Nodit。
- 0003 的寫入協定建立在「本機單一 writer 加 lock」上。線上版沒有本機檔案系統，也沒有 lock，即時寫入那一套搬不過去。
- 前端的 `ProjectClient`（`src/data/client.ts`）本來就是不綁 transport 的介面，可以多一個 GitHub 的實作。
- core 目前有兩種程式碼混在一起：
  - 讀寫檔：`scan.ts`、`writer.ts` 直接用 `node:fs`。
  - 純文字轉換：`edit.ts`、`sections.ts`、`frontmatter.ts` 不碰 IO。
  - `writer.ts` 把兩者寫在同一個方法裡，所以線上版重用不到它的驗證與轉換。

## Decision

### 讀取

- 入口：`?repo=owner/name&ref=<branch>`，部署成靜態 SPA。
- 用 Git Trees API 加 `recursive=1` 取得整棵樹與每個 blob 的 sha，過濾出設定裡的卡片目錄、review 目錄與 layout 檔，再逐檔抓內容。內容以 blob sha 為 cache key。
- core 的掃描改成透過可替換的讀檔來源（`list` / `read`），Node 版包 `node:fs`，線上版包 GitHub API。
- 即時更新：不用 SSE。輪詢 branch HEAD 的 commit sha，sha 變了才重抓有變動的 blob。
- 私有 repo：使用者貼 fine-grained PAT，只存 sessionStorage。OAuth 換 token 需要 client secret，等確定有外部使用者再加一個 serverless function 處理。

### 草稿

- 編輯時不呼叫 GitHub。每份文件的草稿存成 `{ docKey, path, baseBlob, ops }`，`ops` 是依序累積的 mutation（欄位 patch、段落替換、關聯修改、raw 取代、刪除、新卡片）。存在 IndexedDB，以 `repo + ref` 為 key，關掉分頁也保留。
- 存 mutation 而不是存整份文字，是為了在 base 前進時可以重放（見下節）。
- UI 永遠顯示「N 份未提交的修改，基於 `<短 sha>`」，並可逐份捨棄。
- 畫面顯示的是「base 內容加上重放草稿」的結果，與本地版一樣立即反映，但標示為未提交。
- layout 座標同樣存草稿，但提交時預設不勾選。

### 提交

按下「提交修改」後依序：

1. **選擇範圍**：列出所有有草稿的文件，可逐份取消勾選。
2. **對齊最新 HEAD**：重抓 branch HEAD 的 tree。
   - 文件的 blob sha 等於 `baseBlob`：直接重放草稿。`ParsedDoc.blob` 已經是 git blob hash，可以直接和 tree 裡的 sha 比對。
   - 上游已變更：在新內容上重放 `ops`。重放失敗（驗證錯誤、受管段落不見、同欄位被上游改成不同值）才算衝突，該文件停在衝突畫面，讓使用者選「保留我的」「採用上游」或改用 raw 編輯。
   - 上游已刪除：一律視為衝突。
3. **配發 ID**：草稿裡的新卡片在編輯期間用暫時 ID（`ADR-new-1`），連到它的關聯也用暫時 ID。這一步依最新 HEAD 取最大號 + 1，並替換所有草稿裡的暫時 ID 與檔名。
4. **建立 commit 與 PR**：用 Git Data API 建立 blobs → 以 HEAD tree 為 base 建立 tree → 一個 commit → 新 branch（`nodit/<日期>-<短 id>`）→ 開 PR 指向原 branch。PR 內文列出每份文件的變更摘要。
5. **收尾**：成功後清掉已提交的草稿，記下 PR 連結。失敗時草稿保持原狀。

### 驗證

- 瀏覽器端在提交前跑完整驗證（解析、schema、ID 重複），規則與本地 server 相同。
- 兩個同時開著的 PR 仍可能配到同一個 ID，瀏覽器端擋不住。要在 repo 的 CI 上跑驗證指令（例如 `nodit validate`），PR 合併前檢查 ID 重複與 schema。這個指令目前不存在，是線上版寫入的前置工作。

### 權限

- PAT 需要 contents 與 pull requests 的寫入權限。偵測到 token 沒有寫入權限時，整個 UI 進唯讀模式，不讓使用者累積無法提交的草稿。

### 分階段

| 階段 | 內容 | 完成條件 |
| --- | --- | --- |
| 0 | 把 `writer.ts` 的驗證與文字轉換拆成純函式（`core/mutate.ts`），`Writer` 只負責佇列、lock、讀寫檔 | 既有測試全數通過，行為不變 |
| 1 | 讀取來源抽象化；`parse.ts`、`scan.ts` 去掉對 `node:crypto`、`Buffer` 的直接依賴；唯讀線上版 | 公開 repo 可在線上看到與本地相同的 graph |
| 2 | 草稿、重放、提交成 PR；`nodit validate` 與 CI 範本 | 一次提交產生一個 commit 與一個 PR，CI 擋得下 ID 重複 |

### 第一階段的實作（2026-12-20）

- 入口：`?repo=owner/name&ref=<branch>`，`ref` 省略時讀預設 branch。線上版以 `npm run build:online` 建置到 `dist-online/`。沒有 `?repo=` 時顯示選 repo 的頁面。
- CSP 的 `connect-src` 只多開 `api.github.com` 與 `raw.githubusercontent.com`，`img-src` 仍是 `'self'`，維持 0010 的「markdown 不能讓瀏覽器連到其他主機」。

### 發布到 Vercel（2026-12-21）

- 部署（2026-12-21）：Vercel 專案 `nodit` 連結本 repo，production branch 是 `main`，第一次部署建自 `945b94b`。實際回應的 header 已確認：`content-security-policy` 與 `ONLINE_CSP` 相同（含 `frame-ancestors 'none'`），另有 `x-content-type-options: nosniff`、`referrer-policy: no-referrer`。

- 線上版發布在 Vercel，不用 GitHub Pages（原本的 `pages.yml` 已移除）。主因是 GitHub Pages 不能自訂 response header，CSP 只能用 `<meta>` 送出，而 `<meta>` 不支援 `frame-ancestors`，頁面可以被任何網站用 iframe 嵌入。第二階段會有「提交修改」按鈕，頁面也會持有 PAT，到時候 clickjacking 就是實際風險。
- 其他理由：每個 PR 有 preview deployment；第二階段若改用 OAuth，換 token 用的 serverless function 可以放在同一個專案。
- `vercel.json` 設定 build 指令、輸出目錄，並在所有路徑送出 `server/csp.ts` 的 `ONLINE_CSP`（含 `frame-ancestors 'none'`）、`X-Content-Type-Options: nosniff`、`Referrer-Policy: no-referrer`。頁面另外帶一份不含 `frame-ancestors` 的 `<meta>` CSP（`ONLINE_META_CSP`），讓 `vite preview` 與其他主機也套用同樣的限制。`tests/online-deploy.test.ts` 檢查 `vercel.json` 與 `csp.ts` 一致。
- 部署在網域根目錄，`base` 不再用相對路徑。
- 設定依據：Vercel 官方文件 [vercel.json](https://vercel.com/docs/project-configuration/vercel-json) 的 `buildCommand`、`outputDirectory`、`framework`、`headers`，2026-12-21 查閱。
- 方案：目前在 Hobby。Vercel [Terms of Service](https://vercel.com/legal/terms) 第 4 節規定 Hobby 只能用於「personal or non-commercial use」，並保留隨時停用 Hobby 專案的權利；條款沒有定義 commercial use，也沒有針對開源專案的條文。個人維護、免費公開的開源工具屬於非商業用途。改成公司或團隊的工作用途、或加入收費功能時，要先換成 Pro。用量依 [Fair Use Guidelines](https://vercel.com/docs/limits/fair-use-guidelines) 的 Hobby 欄：Fast Data Transfer 每月 100 GB、Fast Origin Transfer 10 GB，超過時整個 Hobby team 可能被暫停。線上版的 repo 內容由瀏覽器直接向 GitHub 取得，不經過 Vercel，Vercel 只送出靜態檔。（Terms 2026-10-19 版、Fair Use 2026-12-15 版，2026-12-21 查閱）
- 本地 server 與線上版共用 `core/snapshot.ts` 的 `scanProject` 產生 snapshot，差異只在讀檔來源與資料夾是否存在的判斷（git tree 沒有空資料夾）。
- 唯讀：所有文件與 review 標成不可寫，寫入方法一律回 `auth`，UI 隱藏新增、刪除、init、切換專案與匯入。拖曳後的座標只存在該瀏覽器的 localStorage，疊在 repo 的 layout 檔上。
- 驗證：以 `TinyWugaga/nodit` 的 main（`52ab29a`）比對，線上與本地的 snapshot 只差在 `projectId`：該 repo 的 config 沒寫 `projectId`，本地版的預設值取自專案路徑，線上版取自 `owner/repo`。一次載入用了 2 次 API 與 19 次 raw 請求。

## Consequences

- 本地版與線上版的寫入規則只有一份；差異只在 IO 與並行控制（本地是 lock 加 revision，線上是重放加 PR）。
- 線上版的修改要等 PR 合併後才對其他人生效，跟本地版「存檔即生效」的手感不同，UI 必須講清楚。
- 草稿保存在單一瀏覽器，換裝置就看不到。
- GitHub API 有 rate limit，未帶 token 時每小時只有 60 次，額度與因應方式見下節。

### Rate limit（查閱日期：2026-12-19）

來源：GitHub 官方文件 [Rate limits for the REST API](https://docs.github.com/en/rest/using-the-rest-api/rate-limits-for-the-rest-api)、[Git trees](https://docs.github.com/en/rest/git/trees)、[Git blobs](https://docs.github.com/en/rest/git/blobs)；另於同日以 curl 實測回應標頭。

| 項目 | 官方數字 | 對線上版的影響 |
| --- | --- | --- |
| 未帶 token 的 primary limit | 每小時 60 次，以來源 IP 計 | 只夠 HEAD 與 tree；檔案內容不能走 API |
| PAT 的 primary limit | 每小時 5,000 次 | 帶 token 時內容改走 Git Blobs API |
| secondary limit | 同時最多 100 個請求；REST 每分鐘 900 點，多數 GET 1 點 | 預抓內容限制並行數（預設 8） |
| recursive tree 上限 | 100,000 筆、7 MB，超過時 `truncated: true` | 遇到 truncated 直接報錯，不顯示不完整的 graph |
| Get a blob | 最大 100 MB；`application/vnd.github.raw+json` 回傳原始內容 | 實測可用，回應帶 CORS `*` |

做法：

- 一次載入 = 1 次 `commits/{ref}`（解析 HEAD sha）+ 1 次 `git/trees/{sha}?recursive=1`。未帶 token 時檔案內容從 `raw.githubusercontent.com/{owner}/{repo}/{commit}/{path}` 抓。
- `raw.githubusercontent.com` 實測回應帶 `access-control-allow-origin: *`、沒有 `x-ratelimit-*` 標頭，官方 rate limit 文件也沒提到它。它的額度沒有官方數字，視為未知風險。
- 內容一律以 blob sha 為 cache key，抓到後驗證 git blob hash，上游變更時只重抓 sha 變了的檔案。
- 輪詢 HEAD 每次耗 1 次 API。未帶 token 時 60 次/小時要分給載入與輪詢，輪詢間隔不得短於 1 分鐘，第三階段實作時以剩餘額度（`x-ratelimit-remaining`）動態拉長。
- 官方文件沒有說明 conditional request（304）是否計入額度，這裡不依賴它省額度。

### 已知限制

- 重放只能處理 Nodit 自己的 mutation；上游若用 raw 方式大改同一份文件，多半只能走衝突畫面。
- 暫時 ID 只在提交時替換。草稿裡的正文若手打了暫時 ID 字串，不會被替換。
