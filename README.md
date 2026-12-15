# 人生樹 · Tree of Life v3

用一棵樹記住每一段關係。帳號登入後，人物與互動資料會先存到本機，再同步到該帳號專屬的 Supabase 快照；不同使用者資料以 RLS 隔離。

## 功能

- Email／密碼登入、建立帳號、忘記密碼、既有 Session 繼續登入及登出。
- 登入前不讀取或顯示人物資料；每個帳號使用獨立的本機儲存空間。
- 樹圖、人物卡片、搜尋篩選、生日與久未聯絡提醒。
- 人物資料：姓名、關係、平常稱呼、照片、生日、家鄉、工作、最大興趣、休假喜好、喜歡的食物、最近迷上的事、最想去的地方、目前最想完成的事，以及標籤、親近度與備註。
- 人物照片在瀏覽器端壓縮後同步；使用獨立「顯示照片」按鈕放大。
- 個人美容管理模組：從「互動」主分頁中的「個人美容管理」子頁籤進入，可管理膚質與膚況檔案、肌膚問題改善紀錄、保養品使用／停用履歷、美容療程、肌膚照片（正面／左側／右側）、照片並排比較、膚況歷史時間軸與美容資料 JSON 匯出。照片在瀏覽器端壓縮；美容資料只寫入當前登入者的帳號快照，不會與人生樹人物資料互相連結。
- 互動紀錄包含人物、日期、類型、主題與內容；可編輯或刪除。
- 將聊天文字貼入互動表單，可重複執行本機規則式辨識。結果先顯示舊值與建議新值，使用者勾選、編輯後再套用；有舊值時去重追加，不會直接覆蓋。聊天文字不會送給 AI 或其他服務。
- JSON 備份匯出、按 ID 合併匯入。設定頁提供立即同步；同步失敗會保留本機變更、表單及實際錯誤訊息供重試。
- PWA 可加入 iPhone／Android 主畫面。登入與雲端同步需要網路；Service Worker 只快取同網域靜態檔案，不快取 Supabase API 回應。

## Supabase 初始化（由專案管理者執行）

1. 在 Supabase Dashboard 開啟 **SQL Editor**，貼上儲存庫中的 `supabase-schema.sql` 並執行。腳本可重複執行，建立 `public.renshu_snapshots`（`user_id` 主鍵、`payload` JSONB）、啟用 RLS，並只授權登入使用者存取自己的資料列。
2. 前往 **Authentication → Providers → Email**，啟用 Email／密碼登入。若啟用 Email 確認，註冊後需完成 Supabase 寄出的確認信；若遇到寄信限流，管理者可在 **Authentication → Users** 為已獲授權的本人建立帳號並勾選已確認。密碼請由本人在登入頁設定／輸入，不要透過聊天分享密碼或驗證碼。
3. 前往 **Authentication → URL Configuration**，將 Site URL 設為正式網址：`https://oaolin.github.io/Tree-of-Life-v2/`，並將相同網址加入 Redirect URLs（保留結尾斜線）。若網站網址改變，兩處都要更新。
4. `config.js` 使用原專案既有的 Supabase Project URL 與公開 publishable／anon 前端憑證。公開前端只能放 publishable／anon 憑證；絕不可加入 `service_role` 或 Secret key。不要把密碼或驗證碼寫入程式碼或 Git。
5. 在上述 Pages 網址開啟人生樹，建立／登入帳號。若畫面回報資料表或權限錯誤，確認第 1 步 SQL 已成功套用，再按「立即同步」。

> 此靜態 GitHub Pages 網站不包含管理員後端；管理員新增帳號時請只為本人或明確授權的使用者建立。Supabase RLS 是資料隔離的最後一道防線，請勿關閉。

## 跨裝置驗收

1. 裝置 A 登入帳號甲，新增一位人物及一筆互動，等待儲存完成。
2. 裝置 B（或另一個瀏覽器無痕視窗）以同一帳號甲登入，應能讀到剛新增資料；編輯一個欄位並同步後，回到 A 按「立即同步」應看到更新。
3. 以不同帳號乙登入，不應看到甲的資料；在 Supabase SQL Editor 檢查資料列時，只有管理者可查全表，瀏覽器端依 RLS 僅能存取自己的 `user_id`。
4. 暫時離線或在 Supabase 未設定完成時新增資料：表單應留在畫面並顯示同步錯誤，本機資料仍保留；恢復網路／修正 SQL 後，在設定按「立即同步」。

## 本機開發與部署

```bash
git clone https://github.com/oaolin/Tree-of-Life-v2.git
cd Tree-of-Life-v2
python3 -m http.server 8000
# 開啟 http://localhost:8000
```

GitHub Pages 的部署來源為 `main` 分支根目錄。專案使用相對路徑，可部署在 GitHub Pages 子路徑。更新應用程式資產時請同步遞增 `sw.js` 的 cache 名稱。

## 專案結構

- `index.html`：登入門禁及 App 頁面與表單
- `css/styles.css`：桌面／手機響應式介面
- `js/store.js`：帳號隔離、本機 CRUD、資料模型、時間戳及合併
- `js/sync.js`：Supabase Auth client 與每帳號快照讀寫
- `js/analysis.js`：瀏覽器端規則式聊天文字辨識
- `js/beauty.js`：個人美容管理介面、圖片壓縮、歷史時間軸與資料匯出
- `js/tree.js`、`js/app.js`：樹圖、檢視與介面流程
- `config.js`：Supabase 公開前端設定（不放任何 Secret key）
- `supabase-schema.sql`：資料表、RLS 政策與權限腳本
- `sw.js`、`manifest.webmanifest`：PWA 快取與安裝設定

## 資料模型與隱私

每位使用者在 `renshu_snapshots` 只有一列，JSONB payload 包含人物、互動、個人美容資料、設定及刪除 tombstones。美容資料位於獨立 `beauty` 節點，保存膚況檔案、膚況快照、肌膚問題、產品、療程及照片；美容集合與人物／互動不共用欄位，也不引用關係人 ID。各紀錄以 `updatedAt` 按 ID 合併；刪除 tombstone 會傳到其他裝置，避免刪除項目被舊快照復活。每個 Supabase 使用者仍只有自己的 RLS 資料列，因此美容資料不會自動分享給人生樹中的其他人物。登入前不呼叫本機資料層的讀取，也不渲染任何人物資料。首次登入時，既有舊版 `life-tree.v2` 本機資料僅遷移至第一個登入帳號的私有空間。

聊天分析只在本機執行簡單文字規則，並非 AI 摘要或語音轉錄；請先取得分享聊天文字的同意。Supabase 前端金鑰不是管理員金鑰；不得把 AI、service-role 或任何私密金鑰放在瀏覽器端。


## 自動化冒煙測試

安裝 Python Playwright 與 Chromium 後執行 `python3 tools/auth_sync_test.py`（舊入口 `python3 tools/smoke_test.py` 也會呼叫同一套）。測試使用 mock Supabase，驗證登入門禁、本機先存／同步失敗時表單保留、重試不重複新增、聊天建議、美容模組 CRUD／圖片／歷史及第二瀏覽器讀取快照；它不會驗證真實 Supabase 專案的帳號、RLS 或 Email 設定，仍須依前述跨裝置驗收步驟人工測試。

### 體齡與人物美容資料

每位人生樹人物的個人檔案均可記錄慢性病史、藥物治療及六項體齡數據；未填欄位會顯示「尚未填寫」。健康資料預設不分享。表單中的同意欄僅記錄當事人是否同意，現行版本不提供跨帳號分享，因此勾選不會公開資料。

美容管理保留登入者原有的「本人私人檔案」，並在每位人物檔案另設獨立美容資料。由人物檔案進入可管理該人物美容資料，頁首會標示目前範圍並可返回本人檔案。資料仍保存在目前登入帳號的私人快照，不會分享給其他帳號；匯出內容只包含當前選定範圍。
