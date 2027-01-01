# 市集管家 V3｜同步與安全驗收清單

更新日期：2026-12-31  
適用分支：`feature/ai-voice-scheduling`

## 程式碼檢查已確認（尚不等於環境驗收）

### 前端同步
- 排班更新以 `id + version` 條件更新，更新未命中時會讀回雲端資料並比對欄位。
- 排班新增採單一批次 upsert，之後讀回每筆資料核對 ID、場次、日期、攤位、租金、付款狀態、備註、攤商名稱及顏色。
- 排班刪除以版本條件刪除；待刪除佇列在雲端確認前保留。
- 租金更新以原始平日／假日價格作為條件，偵測其他裝置已修改的情況。
- Realtime 訂閱 `bookings`、`rates`、`markets`、`market_sessions`；頁面回到前景時另行讀取。
- 發現本機未同步修改時，刷新流程會暫停，避免雲端快照直接覆蓋本機編輯。

### AI Edge Function
- 伺服器端讀取 `OPENAI_API_KEY`，不要求將金鑰放進前端。
- 驗證 Bearer token、登入使用者及啟用中的 Owner profile。
- `supabase/config.toml` 設定 `verify_jwt = true`。
- AI 回傳的是草稿；前端檢查後仍由使用者確認才寫入。

## 最近一次 GitHub Actions 驗證紀錄（2026-12-31）

- 最新受測提交：`040cd780cab4432baf03c98f30d4120aa490689c`
- Workflow run：`52987976629`（Run #93）
- 結果：兩個 job 均為 `success`。
  - `Check Supabase Edge Function types`：Deno Edge Function 型別檢查及 `validation_test.ts` 單元測試步驟通過。
  - `Check inline JavaScript syntax`：AI schedule commit guard 測試、`index.html` inline JavaScript 語法檢查，以及前端 server-only secret references 檢查通過。
- 此紀錄對應目前分支 HEAD。這僅代表 GitHub Actions 自動檢查成功，不代表 Supabase schema／RLS、部署、AI API 實際串接或手機／電腦端到端驗收完成。
- 可查證紀錄：`https://github.com/mosmos079/market-manager/actions/runs/52987976629`
- Run #93 對應本分支文件提交 `040cd780cab4432baf03c98f30d4120aa490689c`；兩個 job 均為 `success`。受測內容包含使用者提供的四項正式資料庫唯讀 preflight 結果紀錄及驗證文件更新。

## 阻擋正式驗收的缺口

1. **本分支未追蹤 Supabase migrations／schema SQL。** 目前 `supabase/` 僅看到 `config.toml` 與 Edge Function。無法單靠此分支核對資料表定義、RLS policies、booking version trigger、唯一性約束或 Realtime publication。
2. PR 尚未完成 Supabase Edge Function 部署及 secret 設定。
3. PR 尚未提供可查證的 Render 部署與手機／電腦端到端測試結果。
4. GitHub Actions 已有可查證的 inline JavaScript 語法檢查及 Supabase AI Edge Function Deno 型別檢查；兩項工作均通過。這些檢查仍不涵蓋資料庫 schema／RLS、實際 Supabase 部署或手機／電腦端到端流程。
5. 程式碼中的排班、租金與刪除操作分多個資料庫請求執行，並非跨資料表交易；若中途失敗，可能出現部分已寫入、部分待重試的狀態。必須用測試環境驗證重試與重新讀取後能否收斂，不可假設整輪同步具備交易原子性。

## 市集清單拖曳排序驗收（新增）

- [ ] 手機長按拖曳：只從拖曳把手開始，未達長按時間或手指明顯移動時不應誤觸排序。
- [ ] 手機／桌面排序：拖到第一項、中間項及最後一項，畫面順序與目標位置一致。
- [ ] 雲端成功：排序後重新整理，並在另一台裝置重新讀取，順序保持一致。
- [ ] 雲端衝突／請求失敗：排序流程停止後續步驟，不應在第一步失敗後繼續套用舊索引；重新讀取雲端確認最終順序。
- [ ] 指標取消／失去 pointer capture／視窗失焦：拖曳樣式清除，資料順序不應改變。
- [ ] 本階段不驗收離線排序與恢復網路後補送；第一階段以正常網路下手機／電腦雙向同步為範圍。若未來重新納入離線功能，需另訂離線佇列、衝突處理與恢復同步測試，不得將現有本機暫存行為視為已驗收。

以上是待執行的驗收案例；程式碼調整及文件補充本身不代表已完成手機、桌面或雲端端到端測試。

## AI Edge Function 測試前置條件

- AI-05～AI-08 的請求本文測試必須使用有效且啟用中的 Owner JWT，並在隔離測試環境執行；Edge Function 會先驗證登入與 Owner 權限，再讀取及解析本文。未授權請求只會得到 401／403，不能用來證明本文驗證通過。
- AI-09～AI-13 涉及 OpenAI 上游回應的測試，應以可控的 mock／stub 上游回應執行，不得依賴正式 OpenAI API 的偶發錯誤，也不得把正式 API key 放進 GitHub workflow 或測試程式碼。
- 測試環境必須提供該測試所需的 Supabase URL、anon key、Owner 測試帳號與伺服器端 OpenAI 測試設定；任何憑證均透過安全的測試環境 secret 注入，不寫入 repository。
- 若目前沒有上述隔離環境或可控上游 mock，相關案例維持「待執行」，不可標記通過。

## 必做驗收案例

| 編號 | 測試 | 通過條件 |
|---|---|---|
| DB-01 | 檢查 bookings schema | `version` 有非空預設值，更新時可靠遞增；有適當的日期／場次／攤位唯一性及容量保護 |
| DB-02 | 未登入讀取及寫入 | RLS 拒絕所有私人業務資料存取 |
| DB-03 | 非 Owner 或停用帳號 | 無法讀取／寫入管理資料，也不能呼叫 AI Edge Function |
| SY-01 | 手機新增、電腦讀取 | 電腦讀到完全相同的排班欄位 |
| SY-02 | 電腦修改、手機讀取 | 手機讀到修改後欄位，無舊資料復活 |
| SY-03 | 手機刪除、電腦讀取 | 電腦不再顯示該筆排班，重整不會復活 |
| SY-04 | 兩裝置同時修改同一筆 | 後到的舊版本更新被拒絕，使用者收到衝突提示 |
| SY-05 | 刪除後請求中斷再重試 | 已刪除資料不復活，待刪除佇列只在確認後清除 |
| SY-06 | 多筆新增部分失敗 | 重試不產生重複資料，且不覆蓋同 ID 的不同內容 |
| RT-01 | Realtime 連線中斷／恢復 | 重新訂閱並重新讀取，沒有靜默遺失更新 |
| AI-01 | 多日期、多場次及模糊辨識 | 不確定的日期／場次／攤商留在問題清單，不自行猜測 |
| AI-02 | 超容量與重複攤商 | 不允許未經修正的草稿寫入 |
| AI-03 | 未授權呼叫 | 未登入、非 Owner、停用帳號皆被拒絕 |
| AI-04 | 唭哩岸場次歧義 | 只說「唭哩岸」時必須詢問早餐或晚餐；前端即使收到舊版 API 回傳的「唭哩岸」一般場，也必須拒絕該筆草稿 |
| AI-05 | Edge Function 收到無效 JSON | 傳送格式錯誤或截斷的 JSON body 時，回傳 HTTP 400 與明確錯誤訊息，不應回傳未分類的 HTTP 500 |
| AI-06 | 台灣參考日期有效性 | 缺少日期、格式錯誤或不存在的日期（例如 2026-02-31）皆回傳 HTTP 400；有效日期可正常進入 AI 解析 |
| AI-07 | AI 請求本文大小與 JSON 型態 | 超過 8 MiB 的本文（含未提供或不可信 Content-Length 的串流本文）回傳 HTTP 413；無本文、無效 UTF-8／JSON 或非物件 JSON 回傳 HTTP 400；8 MiB 以下有效物件可進入既有欄位驗證 |
| AI-08 | Content-Length 數字格式 | 僅由十進位數字組成的 Content-Length 才進行大小預檢；大於 8 MiB 回傳 HTTP 413；缺漏或非數字標頭不得繞過實際串流大小檢查 |
| AI-09 | AI 回傳結構防護 | entries 超過 100 筆、entry 不是物件、date／venue 不是字串、vendors 不是字串陣列，或 questions／notes 不是字串陣列時，Edge Function 回傳 HTTP 502；有效結構才進入既有日期、場次及攤商清理流程 |
| AI-10 | 前端 AI 回傳防護 | 前端收到 null／陣列 entry、錯誤欄位型態、非字串 vendors／questions／notes 或超過 100 筆 entries 時，停止預覽並顯示格式錯誤；不得因存取錯誤欄位而發生未捕捉例外 |
| AI-11 | 前端 AI 預覽語法檢查 | AI 預覽的 `validRaw` 過濾器只保留單一、完整的日期／場次／攤商驗證表達式；整份 `index.html` inline JavaScript 必須通過 Node.js `--check`，不得出現重複殘留的條件片段或語法錯誤 |
| AI-12 | 上游 AI 非 JSON 回應 | OpenAI 端點回傳 HTML、空本文或其他無法解析的 JSON 回應時，Edge Function 回傳 HTTP 502 與一般錯誤訊息；不得把 JSON parse exception 當成未分類 HTTP 500，也不得將上游原始 HTML 回傳前端 |
| AI-13 | 上游錯誤訊息邊界 | OpenAI 錯誤本文的 message 不是字串、只有空白、含控制字元或超過 300 字元時，前端只收到清理後且不超過 300 字元的單行訊息；HTTP 429 維持 429，其他上游錯誤回傳 502 |
| AI-14 | AI 請求欄位型態 | transcript／today 必須是字串；image 僅可缺省、null 或字串；venues 若提供必須是字串陣列。欄位型態錯誤回傳 HTTP 400，不得將物件或數字靜默轉成字串，也不得把格式錯誤的 venues 陣列當成預設場次清單。 |

## 執行原則

- 以上測試只能在獨立開發／測試環境執行，不得用正式排班資料做破壞性測試。
- 未取得可核對的 schema、RLS 與 trigger 定義前，不建立猜測性的 migration，也不宣稱資料庫安全驗收通過。
- 未完成手機與電腦實測前，不把 PR 標記為 Ready，也不合併到 `main`。
- 正式資料、正式部署與不可逆資料操作需另行確認。

## main 分支差異檢查（2026-12-31）

本次檢查 main 相對共同祖先新增的 5 筆提交，均只修改 `index.html`，內容是 V2 市集管理的手機長按拖曳排序：

- `da424d2`：加入長按拖曳排序。
- `711735e`：改用其他卡片中線計算插入位置。
- `51b4156`：避免拖曳把手文字被選取。
- `e02bfe3`：拖曳期間限制觸控捲動。
- `53a7fc5`：修正拖曳把手的 touch-action 覆寫。

檢查結果：V3 分支目前的 `index.html` 已包含上述排序行為，並另有 pointer capture、失去 pointer capture／視窗失焦清理，以及雲端排序步驟失敗時停止後續舊索引操作的保護。因此這 5 筆 main 提交的主要功能已有對應實作，不應直接 cherry-pick 或以整檔覆蓋方式帶入，避免重複或破壞 V3 同步修改。

分支關係：截至 2026-12-31 最新檢查，main HEAD 為 `53a7fc5698693743154181c97d88fc27c09b6af2`，V3 分支相對 main 領先 173 筆、落後 5 筆，GitHub compare 狀態為 `diverged`；共同祖先為 `db7afef1af7573f3886a1f4f917e5a88a1ebe6b8`。PR #1 仍為 Draft；先前 GitHub 回報 `mergeable=false`。由於兩邊都修改 `index.html`，目前不執行 merge、rebase 或強制更新；應先在隔離副本逐段整合並通過檢查，再考慮更新 PR。

以上是 GitHub 原始碼比對結果，不代表拖曳排序已完成真機觸控、雲端衝突或雙裝置端到端驗收；相關案例仍依本清單逐項執行。

## Supabase schema 契約盤點（2026-12-31）

補充檢查發現 repository 內有 `docs/FIRST_MIGRATION_SPEC.md`，但它是舊資料遷移規格，不是可執行的 SQL migration，也沒有定義 RLS、trigger、constraint 或 function。因此「尚無 schema SQL」的驗收缺口仍然成立；文件存在不等於資料庫結構可重建或可驗證。

### 前端目前直接依賴的資料表與欄位

以下是從 V3 分支 `index.html` 的 Supabase 查詢／寫入程式整理出的程式碼契約，不代表遠端資料庫已確認具有這些欄位：

- `profiles`：`id`、`display_name`、`role`、`is_active`。
- `markets`：`id`、`name`、`sort_order`、`is_active`。
- `market_sessions`：`id`、`market_id`、`name`、`capacity`、`sort_order`、`is_active`。
- `bookings`：`id`、`session_id`、`booking_date`、`slot_number`、`rent_amount`、`payment_status`、`notes`、`vendor_name_snapshot`、`version`、`color_override`、`created_by`、`updated_by`。
- `rates`：`id`、`session_id`、`weekday_price`、`holiday_price`。

前端另會呼叫 `deactivate_market_session(p_session_id)` RPC。Realtime 目前訂閱 `bookings`、`rates`、`markets`、`market_sessions`。這些都必須納入後續 schema、RLS 與部署檢查。

### 必須由正式 migration 明確定義並驗證的資料庫行為

1. `bookings.version` 必須有安全的初始值；每次成功更新時由資料庫可靠遞增。前端更新條件使用 `id + version`，而更新 payload 本身沒有自行遞增 version，因此不能省略 trigger 或等效資料庫機制。
2. `bookings` 至少要有防止同一 `session_id + booking_date + slot_number` 重複占位的資料庫唯一性保護；容量上限與場次啟用狀態也須在寫入路徑防護，不能只靠前端。
3. `rates.session_id` 需有適當唯一性，避免同一場次出現多筆預設租金。
4. 外鍵需保護 `market_sessions.market_id`、`bookings.session_id`、`rates.session_id` 及使用者欄位；刪除／停用規則必須符合既有排班保留需求。
5. `deactivate_market_session` 必須有明確授權檢查、交易邊界及可預期回傳值；不可用未經核對的前端多步刪除取代。
6. RLS 必須以資料庫端驗證啟用中的 Owner；至少涵蓋上述五張表的讀寫，以及 RPC 權限。前端登入狀態不能代替 RLS。
7. Realtime publication 必須明確包含需要通知的資料表，且不應因開啟 Realtime 而放寬資料讀取權限。

### 文件一致性提醒

`docs/PHASE1_PLAN.md` 的初始資料表草案仍以 `venues` 作為市集／場次模型；目前 V3 前端實際使用的是 `markets` + `market_sessions`。在撰寫正式 migration 前，應先統一資料模型文件與實際程式契約，避免建立出前端無法使用的 `venues` schema。不得依本清單直接猜寫 migration；必須先核對 Supabase 現況與既有資料，再提出可審查 SQL。

本次盤點只讀取 GitHub repository 內容，沒有連線或修改 Supabase 專案，也沒有執行資料庫查詢。

## Supabase live-schema inspection notes (user-provided query results, 2026-12-31)

The following observations are based on read-only SQL query output supplied from the user's `market-manager2` Supabase project. They describe the inspected project's current catalog results; they are not repository-managed migrations and must be rechecked against the intended target environment before any schema change.

### Confirmed catalog observations

- The inspected public schema contains the tables `audit_logs`, `bookings`, `market_sessions`, `markets`, `payments`, `profiles`, `rates`, `vendors`, and `venues`; the supplied column query returned 73 rows.
- RLS is enabled on all nine listed tables.
- Supplied policies are scoped to `authenticated`: most business tables use `is_active_admin()`; `profiles` has owner management and self/owner read policies. Policy definitions alone do not prove effective access behavior; role tests remain required.
- `is_active_admin()` checks the authenticated user's profile is active and role is `owner` or `manager`. `is_owner()` checks active role `owner`. Both supplied definitions are SQL `STABLE SECURITY DEFINER` functions with an empty `search_path`.
- `bookings` has a BEFORE UPDATE trigger `booking_version_trigger` calling `bump_booking_version()`; the supplied function sets `NEW.version = OLD.version + 1`.
- `bookings` has BEFORE INSERT and BEFORE UPDATE triggers calling `guard_active_booking_session()`; the supplied function returns early when `NEW.session_id IS NULL`, otherwise locks the referenced session row and rejects missing or inactive sessions.
- `set_updated_at` updates `updated_at` on booking updates.
- The supplied catalog constraints show a booking FK to `market_sessions` with `ON DELETE RESTRICT`, but no unique constraint on booking session/date/slot and no capacity-range check on `bookings.slot_number`.
- The supplied index list shows ordinary (non-unique) indexes on `bookings(session_id, booking_date)`, `bookings(booking_date)`, and related lookup fields. No unique booking index on `(session_id, booking_date, slot_number)` was present in that result.
- `rates` has a partial unique index on `session_id` where it is not null, while legacy `venue_id` uniqueness and foreign keys remain. This indicates both session-based and legacy venue-based relationships remain in the inspected schema.

### Safety implications and unresolved questions

- Frontend code reads existing slots before allocating new ones, but this pre-read is not an atomic database guarantee. Two clients can race between read and insert. Without a database-enforced unique constraint or transactional allocation mechanism, duplicate slot allocation remains a possible concurrency risk.
- The current catalog output does not establish whether a trigger or RPC elsewhere enforces `slot_number <= market_sessions.capacity`. This must be checked before concluding that capacity is unprotected.
- Because `bookings.session_id` is nullable and the guard function explicitly allows null, legacy venue-based rows can bypass the active-session guard. Confirm whether legacy rows are still intentionally supported before changing nullability or the trigger.
- Do not add a unique index or capacity trigger directly to the live project based only on these observations. First inspect existing data for duplicate occupied slots and out-of-range slot numbers, confirm the intended legacy `venue_id` migration path, and test a migration in an isolated database.
- Do not infer that all authenticated managers should remain authorized if the intended V3 operating model is single Owner; confirm the product role policy before changing `is_active_admin()`.
- No destructive SQL, schema mutation, deployment, or production-data write was performed as part of this inspection.

### Recommended next verification

1. Inspect all triggers and functions attached to `bookings` and `market_sessions`, including any capacity enforcement not included in the supplied trigger-name query.
2. In an isolated test database, verify concurrent inserts targeting the same session/date/slot and inserts beyond capacity.
3. Check existing rows for duplicate `(session_id, booking_date, slot_number)`, null `session_id`, and slot numbers outside the associated session capacity before designing any constraint.
4. Reconcile the live schema with repository-managed SQL migrations before treating the database as reproducible or ready for deployment.

## Read-only preflight SQL for booking slot safeguards

Run these queries in the intended Supabase project before proposing a unique index or capacity trigger. They are diagnostics only; they do not modify data. Review every returned row before planning a migration.

### 1. Duplicate occupied slots

```sql
select
  session_id,
  booking_date,
  slot_number,
  count(*) as booking_count,
  array_agg(id order by created_at) as booking_ids
from public.bookings
where session_id is not null
group by session_id, booking_date, slot_number
having count(*) > 1
order by booking_date, session_id, slot_number;
```

### 2. Slot numbers outside the current session capacity

```sql
select
  b.id,
  b.session_id,
  ms.name as session_name,
  b.booking_date,
  b.slot_number,
  ms.capacity
from public.bookings b
join public.market_sessions ms on ms.id = b.session_id
where b.slot_number < 1
   or b.slot_number > ms.capacity
order by b.booking_date, ms.name, b.slot_number;
```

### 3. Legacy bookings without a session

```sql
select
  count(*) as null_session_booking_count,
  count(*) filter (where venue_id is not null) as with_legacy_venue_id,
  count(*) filter (where venue_id is null) as without_session_or_venue
from public.bookings
where session_id is null;
```

### 4. Booking references to inactive sessions

```sql
select
  b.id,
  b.booking_date,
  b.slot_number,
  b.session_id,
  ms.name as session_name
from public.bookings b
join public.market_sessions ms on ms.id = b.session_id
where ms.is_active is distinct from true
order by b.booking_date, ms.name, b.slot_number;
```

### Interpretation

- Query 1 must return no rows before creating a unique index on `(session_id, booking_date, slot_number)`. PostgreSQL unique indexes allow multiple NULL values for `session_id`, so this index alone will not protect legacy rows with null session IDs.
- Query 2 must return no rows before enforcing the current session capacity. If capacity has changed historically, confirm whether old bookings are expected to remain grandfathered before treating every result as invalid.
- Query 3 identifies records that need an explicit legacy migration decision. Do not silently delete, remap, or make `session_id` NOT NULL.
- Query 4 is a review list, not necessarily a data error: inactive sessions may legitimately retain historical bookings.
- A unique index can prevent two committed rows from occupying the same session/date/slot, but it does not by itself enforce `slot_number <= capacity`. Capacity enforcement needs a concurrency-safe database mechanism, such as a carefully designed trigger or transactional RPC, validated in an isolated environment.


## Repository migration inventory check (2026-12-31)

- Inspected the repository root and the tracked `supabase/` directory on `feature/ai-voice-scheduling`.
- The root contains the application, documentation, scripts, and `supabase/`; the inspected `supabase/` directory contains `config.toml` and `functions/` only.
- No `supabase/migrations/` directory or checked-in SQL migration files were present in this branch at the time of inspection.
- Therefore, the inspected live schema cannot currently be reconstructed or compared against a repository-managed migration history from this branch. The user-provided live catalog results remain observations, not a reproducible schema baseline.
- Do not create a guessed baseline migration from the live database description or apply a slot-uniqueness/capacity migration to production. First export the authoritative schema and policies from the intended Supabase project, decide how legacy `venue_id` / nullable `session_id` rows are handled, and establish a reviewed migration baseline in an isolated project.
- This inventory check is documentation only; it made no Supabase changes and does not resolve the concurrent slot-allocation risk.

## Live booking preflight results supplied by user (2026-12-31)

The user ran all four read-only preflight queries in the intended `market-manager2` Supabase project and supplied these results:

1. Duplicate occupied slots: query completed successfully and returned 0 rows.
2. Slot numbers outside current session capacity: query completed successfully and returned 0 rows.
3. Legacy bookings with null `session_id`: aggregate result was `null_session_booking_count = 0`, `with_legacy_venue_id = 0`, and `without_session_or_venue = 0`.
4. Bookings referencing inactive sessions: query completed successfully and returned 0 rows.

Interpretation and limits:
- These results show no rows matching the four queried conditions at the time the queries were run. They are a useful clean-data preflight for planning safeguards.
- They do not prove protection against concurrent inserts, because a read-only snapshot cannot establish a database uniqueness guarantee or transaction-safe capacity enforcement.
- They do not replace inspection of all relevant triggers, functions, grants, RLS behavior, or a complete authoritative schema export.
- No schema change, migration, deployment, or production-data write was performed as part of these checks.
- A future migration still requires an isolated test database and a reviewed, reproducible schema baseline.

## 後續 GitHub Actions 驗證（2027-01-01）

- 本次重新核對 PR #1：仍為 Open、Draft、未合併；PR 描述仍明確保留 Supabase 部署、AI API 實際呼叫及手機／電腦端到端驗收待辦。
- 本次確認的分支提交：`992336d399d452e03ea7346b1a2cf3ad9a7f8263`（`fix: roll back partial cloud refresh state`）。
- 該提交對應 GitHub Actions push run #98（run ID：`52990138970`），結果為 `completed / success`。
- Run #98 的 workflow 名稱為 `Validate inline JavaScript`。這是該 workflow 所涵蓋的前端 inline JavaScript 檢查；不可將其解讀為 Edge Function、資料庫、AI API、部署或雙裝置端到端驗收。
- 本次檢查未發現可在缺少隔離資料庫與完整 schema migration 的條件下安全實作的佔位唯一性／容量交易保護，因此沒有修改正式資料或資料庫 schema。
- 本次 PR 搜尋仍回報 PR #1 為 Open、Draft；compare 結果為 `diverged`，V3 分支相對 main 領先 178 筆、落後 5 筆。main 的五筆排序相關修改已在 V3 找到對應實作，仍不應直接整檔覆蓋或盲目 cherry-pick。
- 可查證紀錄：[Run #98](https://github.com/mosmos079/market-manager/actions/runs/52990138970)、[commit 992336d](https://github.com/mosmos079/market-manager/commit/992336d399d452e03ea7346b1a2cf3ad9a7f8263)、[PR #1](https://github.com/mosmos079/market-manager/pull/1)。

以上只更新可查證的 GitHub 程式檢查與 PR 狀態；不代表環境驗收完成。

## GitHub Actions follow-up (2027-01-01, Run #99)

- Latest branch head inspected before this update: `81a5c5905a8b35835baf33a1ca915ff04014190e` (`docs: record latest V3 CI and PR verification`).
- GitHub Actions push run #99 (run ID `52999202568`) for that exact head completed successfully: [Run #99](https://github.com/mosmos079/market-manager/actions/runs/52999202568).
- Both jobs succeeded: `Check inline JavaScript syntax` (AI schedule commit-guard tests, inline JavaScript syntax check, and frontend server-only-secret reference scan) and `Check Supabase Edge Function types` (Deno type check and AI validation unit tests).
- This is CI evidence for the branch head before this documentation-only commit. It is not evidence that the new documentation commit itself has run, and it does not establish Supabase schema/RLS correctness, deployment, live OpenAI API behavior, or mobile/desktop end-to-end acceptance.
- PR #1 remains Open and Draft, not merged; GitHub reports `mergeable=false`. The branch comparison is `diverged`: feature branch is 179 commits ahead of `main` and 5 behind. The five main-only changes remain concentrated in `index.html`; do not overwrite, merge, rebase, or cherry-pick without a reviewed conflict-resolution plan and validation.
- No database or production data was accessed or modified in this check.

## GitHub Actions follow-up (2027-01-01, Run #100)

- Verified branch head: `752dc85d85350fc058b1597768a1e78011ab6d7c` (`docs: record V3 CI run 99 and current branch divergence`).
- GitHub Actions push run #100 (run ID `53005051680`) completed successfully: [Run #100](https://github.com/mosmos079/market-manager/actions/runs/53005051680).
- Both jobs completed successfully:
  - `Check Supabase Edge Function types`: Deno type-check of `supabase/functions/ai-schedule-assistant/index.ts` and `validation_test.ts` unit tests.
  - `Check inline JavaScript syntax`: AI schedule commit-guard tests, inline script syntax check for `index.html`, and frontend scan for server-only secret references.
- Run #100 is tied to the exact current branch head above. It verifies only the checks listed by this workflow; it does not establish Supabase schema/RLS correctness, production or test deployment, live OpenAI API behavior, or mobile/desktop end-to-end acceptance.
- PR #1 was rechecked as Open, Draft, and not merged; GitHub reports `mergeable=false`. Current compare result is `diverged`: feature branch is 180 commits ahead of `main` and 5 behind. The five main-only changes remain in `index.html`; no merge, rebase, cherry-pick, or overwrite was attempted.
- No Supabase project, production data, deployment, or runtime secrets were accessed or modified during this check.
- The previously recorded blockers remain: no repository-managed schema/migration baseline, no verified isolated Supabase test project, and no safe basis for implementing database-level slot uniqueness/capacity transactions. These require an authoritative schema export and isolated test environment; do not infer or apply a production migration from frontend assumptions.


## GitHub Actions follow-up (2027-01-01, Run #101)

- Verified branch commit: `9da2ef8b851d69726dc401494c0a125117200eee` (`docs: record V3 CI run 100 and current blockers`).
- GitHub Actions push run #101 (run ID `53007774655`) completed with `success`: [Run #101](https://github.com/mosmos079/market-manager/actions/runs/53007774655).
- Both jobs succeeded:
  - `Check inline JavaScript syntax`: AI schedule commit-guard tests, `index.html` inline JavaScript syntax check, and frontend scan for server-only secret references.
  - `Check Supabase Edge Function types`: Deno type-check of the AI schedule Edge Function and AI validation unit tests.
- This is CI evidence for the exact commit above. It does not verify database schema/RLS, Supabase or Render deployment, live OpenAI API behavior, or mobile/desktop end-to-end synchronization.
- The latest comparison observed during this run is `diverged`: `feature/ai-voice-scheduling` is 181 commits ahead of `main` and 5 behind. The five main-only changes remain concentrated in `index.html`; no merge, rebase, cherry-pick, or overwrite was attempted.
- The previously recorded blockers remain: no repository-managed authoritative schema/migration baseline and no verified isolated Supabase test project. Database-level slot uniqueness/capacity protection and destructive CRUD/sync tests remain unsafe to implement or execute until those prerequisites exist.
- No Supabase project, production data, deployment, or runtime secrets were accessed or modified during this run.


## GitHub Actions follow-up (2027-01-01, Run #102)

- Verified branch commit: `febd5e0411c9b151911c2c284ff19b26bf975171` (`docs: record V3 CI run 101 and current blockers`).
- GitHub Actions push run #102 (run ID `53016589067`) completed with `success`: [Run #102](https://github.com/mosmos079/market-manager/actions/runs/53016589067).
- Both jobs succeeded:
  - `Check inline JavaScript syntax`: AI schedule commit-guard tests, `index.html` inline JavaScript syntax check, and frontend server-only-secret reference scan.
  - `Check Supabase Edge Function types`: AI schedule Edge Function Deno type-check and AI validation unit tests.
- This verifies only the checks executed by Run #102 for the exact commit above. It does not verify database schema/RLS, Supabase or Render deployment, live OpenAI API behavior, or mobile/desktop end-to-end synchronization.
- PR #1 was confirmed Open and Draft, not merged. The current compare result is `diverged`: feature branch 182 commits ahead of `main` and 5 behind. The five main-only changes remain concentrated in `index.html`; no merge, rebase, cherry-pick, or overwrite was attempted.
- The isolated Supabase test project and authoritative repository-managed schema/migration baseline remain unverified. Database-level slot uniqueness/capacity protection and destructive CRUD/sync tests remain blocked pending those prerequisites.
- No Supabase project, production data, deployment, or runtime secrets were accessed or modified during this run.


## GitHub Actions follow-up (2027-01-01, Run #103)

- Verified branch head: `37859b0a04d6dbbdc7cce2ff31bd224869cd90c0`.
- GitHub Actions push run #103 (run ID `53024989855`) completed with `success`: [Run #103](https://github.com/mosmos079/market-manager/actions/runs/53024989855).
- Both jobs succeeded:
  - `Check inline JavaScript syntax`: AI schedule commit-guard tests, `index.html` inline JavaScript syntax check, and frontend server-only-secret reference scan.
  - `Check Supabase Edge Function types`: AI schedule Edge Function Deno type-check and AI validation unit tests.
- This verifies only the checks executed by Run #103 for the exact branch head above. It does not verify database schema/RLS, Supabase or Render deployment, live OpenAI API behavior, or mobile/desktop end-to-end synchronization.
- PR #1 remains Open, Draft, and not merged; GitHub reports `mergeable=false`. The current comparison is `diverged`: feature branch is 183 commits ahead of `main` and 5 behind. No merge, rebase, cherry-pick, or overwrite was attempted.
- The five main-only changes remain concentrated in `index.html`; the branch comparison also shows the existing V3 files and changes. Any reconciliation still requires a reviewed, file-level conflict plan.
- The isolated Supabase test project and authoritative repository-managed schema/migration baseline remain unverified. Database-level slot uniqueness/capacity protection and destructive CRUD/sync tests remain blocked pending those prerequisites.
- No Supabase project, production data, deployment, or runtime secrets were accessed or modified during this run.


## GitHub Actions follow-up (2027-01-01, Run #104)

- Verified GitHub Actions push run #104 (run ID: `53033010116`) completed with `success`: https://github.com/mosmos079/market-manager/actions/runs/53033010116
- Both jobs succeeded:
  - `Check inline JavaScript syntax`: AI schedule commit-guard tests, `index.html` inline JavaScript syntax check, and frontend server-only-secret reference scan.
  - `Check Supabase Edge Function types`: AI schedule Edge Function Deno type-check and AI validation unit tests.
- This records only the checks actually executed by Run #104. It does not establish Supabase schema/RLS correctness, Supabase or Render deployment, live OpenAI API behavior, or mobile/desktop end-to-end synchronization.
- PR #1 was rechecked on 2027-01-01 and remains Open, Draft, and not merged. GitHub's PR search did not return a fresh mergeability value in this lookup; do not infer one.
- The current compare result is `diverged`: `feature/ai-voice-scheduling` is 184 commits ahead of `main` and 5 behind. The five main-only changes remain concentrated in `index.html`; no merge, rebase, cherry-pick, or overwrite was attempted.
- The authoritative repository-managed schema/migration baseline and verified isolated Supabase test project remain unavailable in the checked repository context. Database-level slot uniqueness/capacity safeguards and destructive CRUD/sync tests remain blocked until those prerequisites are supplied and reviewed.
- No Supabase project, production data, deployment, or runtime secrets were accessed or modified during this run.

## GitHub Actions follow-up (2027-01-01, Run #105)

- Verified branch HEAD: `77d2e58f1eb9e8471426913a716e8b8f7247a408` (commit message: `docs: record V3 CI run 104 and current blockers`).
- GitHub Actions push run #105 (run ID `53040345168`) for that exact HEAD completed with conclusion `success`: [Run #105](https://github.com/mosmos079/market-manager/actions/runs/53040345168).
- The workflow is `Validate inline JavaScript`. Its success covers only the checks configured in that workflow; it is not evidence of Supabase schema/RLS correctness, Edge Function deployment, live OpenAI API behavior, or mobile/desktop end-to-end synchronization.
- PR #1 remains open and draft, unmerged; GitHub currently reports `mergeable=false`. The branch comparison with `main` is `diverged` (185 commits ahead, 5 behind) as checked on 2027-01-01.
- No database schema or credentials were available in this run. No migration, production-data write, deployment, merge, rebase, or force update was performed.

## 開發接手檢查（2027-01-01，branch HEAD `7c8b6783ed3f70e34ce3f76cd1a48893827e94bb`）

- GitHub Actions Run #107（run ID `53130415843`）對上述 HEAD 結果為 `success`。`Check inline JavaScript syntax` 與 `Check Supabase Edge Function types` 兩個 job 均通過；本機另重跑 AI 排班 commit guard（12 cases）及 `index.html` 兩段 inline JavaScript 語法檢查，均通過。本機沒有安裝 Deno，Deno typecheck 與 validation tests 以該 HEAD 的 GitHub Actions 結果為準。
- PR #1 仍為 Open、Draft、未合併。對照最新 `main`（`53a7fc5698693743154181c97d88fc27c09b6af2`）為 `diverged`：開發分支領先 187 commits、落後 5 commits。
- 5 筆 `main` 專屬提交只修改 `index.html` 的市集卡片長按拖曳排序。V3 已有對應的行動版樣式、把手觸控限制、長按拖曳、插入位置計算與排序寫入；V3 另有 pointer capture、失去 pointer capture／取消／失焦清理、逐步雲端版本檢查及失敗回復。`git merge-tree` 顯示兩邊在樣式、pointer capture 與排序流程有衝突；本次確認 V3 已包含所需功能，沒有 cherry-pick 或合併這 5 筆提交的必要，避免損失 V3 的保護邏輯。
- 介面只完成原始碼層的手機／桌面響應式檢查，未做登入後瀏覽器、真機觸控或雙裝置同步驗收。
- Supabase 同步、Realtime 與離線恢復僅做程式碼檢視；未連線任何 Supabase 專案。權威 schema 基線和隔離測試專案仍未確認，因此容量／唯一性併發、RLS 與真實重連情境仍待隔離環境驗證。
- 本次沒有程式碼變更、migration、部署或 PR 操作；正式 Supabase 資料未被讀寫。

