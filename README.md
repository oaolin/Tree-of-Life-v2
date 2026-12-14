# 人生樹 · Tree of Life v2

用一棵樹記住每一段關係。每位朋友、家人或同事都是樹上的一片葉子，顏色代表關係、大小代表親近度，虛線則提醒你：該問候了。

這是「人生樹」的第二版，從零重寫：純前端、零依賴、離線可用，所有資料留在自己的裝置。

![樹圖畫面](docs/screenshot-tree.png)

## 功能

**樹圖**
- 依關係分組長出枝條，葉子沿樹冠排列，枝條使用該組的顏色
- 葉片大小對應親近度（1–5），虛線圈代表超過提醒天數未聯絡
- 點葉子開啟人物詳情；在空白處點兩下可快速新增人物

**人物**
- 姓名、關係、親近度、生日、標籤、備註
- 卡片顯示上次聯絡時間、生日倒數與「待問候」標記
- 可依關係篩選、依最近聯絡／親近度／姓名排序

**互動紀錄**
- 記錄見面、通話、訊息、聚餐、送禮等互動與內容
- 依月份分組的時間軸，可編輯或刪除單筆紀錄

**提醒**
- 首頁列出「該問候了」（超過設定天數未聯絡）與「即將生日」（60 天內）
- 提醒天數可在設定中調整（7–365 天）

**資料**
- 自動存入瀏覽器 `localStorage`，重新整理不會遺失
- 可匯出／匯入 JSON 備份；匯入採合併模式，不會覆蓋既有資料
- 內建範例資料，第一次開啟可一鍵體驗

**其他**
- PWA：可安裝到手機主畫面，離線仍可開啟
- 響應式版面，桌面與手機皆有專屬調整
- 全鍵盤可操作（葉子可 Tab 聚焦、Enter 開啟），尊重 `prefers-reduced-motion`

![人物頁面](docs/screenshot-people.png)

## 快速開始

不需要建置流程，任何靜態伺服器都能執行：

```bash
git clone <this-repo>
cd Tree-of-Life-v2
python3 -m http.server 8000
# 開啟 http://localhost:8000
```

> 直接雙擊 `index.html` 也能用，但 `file://` 下無法註冊 Service Worker，離線功能不會生效。

## 部署到 GitHub Pages

1. 進入儲存庫的 **Settings → Pages**
2. Source 選擇 **Deploy from a branch**，分支選 `main`、資料夾選 `/ (root)`
3. 儲存後約一分鐘即可在 `https://<帳號>.github.io/Tree-of-Life-v2/` 開啟

由於檔案使用相對路徑，放在專案子路徑下也能正常運作。

## 專案結構

```
.
├── index.html              # 頁面骨架與三個檢視
├── css/styles.css          # 設計語彙、版面、響應式
├── js/store.js             # 資料層：儲存、CRUD、統計、匯入匯出
├── js/tree.js              # 樹冠佈局的 SVG 繪製
├── js/app.js               # 介面邏輯、事件、對話框
├── sw.js                   # 離線快取（stale-while-revalidate）
├── manifest.webmanifest    # PWA 設定
├── assets/                 # 圖示（SVG 與 192/512 PNG）
└── tools/                  # 圖示產生與瀏覽器冒煙測試
```

## 資料模型

```jsonc
{
  "version": 2,
  "people": [
    {
      "id": "p_xxx",
      "name": "林雅婷",
      "group": "family",          // family | friend | work | school | other
      "closeness": 5,             // 1–5
      "birthday": "1968-03-14",   // 可空白
      "tags": ["媽媽", "台中"],
      "note": "每週日固定通話。",
      "createdAt": "2026-01-02"
    }
  ],
  "interactions": [
    {
      "id": "i_xxx",
      "personId": "p_xxx",
      "date": "2026-12-12",
      "type": "通話",             // 見面 | 通話 | 訊息 | 聚餐 | 送禮 | 其他
      "note": "聊了半小時。"
    }
  ],
  "settings": { "quietDays": 45 }
}
```

## 測試

`tools/smoke_test.py` 會用 Chromium 實際跑一遍主要流程（載入範例、開抽屜、搜尋、新增人物、記錄互動、手機版），並在 `tools/shots/` 輸出截圖：

```bash
python3 tools/make_icons.py     # 重新產生 PWA 圖示
python3 tools/smoke_test.py     # 需要先啟動本機伺服器
```

## 隱私

- 沒有後端、沒有分析追蹤，所有資料只存在使用者的瀏覽器
- 匯出的 JSON 備份由使用者自行保管
- 清除瀏覽器資料會一併清除紀錄，建議定期匯出

## 後續想法

- 跨裝置同步（例如以 Supabase 搭配 Row Level Security，只允許本人讀寫）
- 農曆生日與週年提醒
- 由對話內容輔助整理互動紀錄（需伺服器端處理，金鑰不可放進前端）
- 匯出成可列印的年度回顧

## 授權

目前未指定授權條款。若需開源，可自行加入 MIT 或 Apache-2.0。
