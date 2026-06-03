# 蓮潭8號慈善會｜捐血活動管理系統

## 系統架構總覽

```
【入場QR Code】
      │  掃描後開啟LINE Bot
      ▼
【民眾手機LINE Bot】
  ├─ 點「取得量血壓序號」→ 自動發號 001, 002, 003...
  ├─ 量血壓後工作人員輸入 #bp 001
  ├─ 捐血完成後民眾點「捐血完成，領取贈品」
  └─ 贈品區志工輸入 #gift 001 → 核驗通過 → 發贈品

【志工LINE Bot】
  └─ 隨時輸入 #dashboard 查看即時進度

【Google Sheets】
  └─ 儀表板工作表：自動統計，管理者可隨時查看
```

---

## 一、部署步驟（管理員設定，僅一次）

### 步驟 1：建立 Google Sheets

1. 在 Google Drive 建立新試算表，命名「蓮潭8號捐血活動」
2. 複製試算表網址中的 ID（`/d/` 後面那串英數字）

### 步驟 2：建立 Google Apps Script

1. 在試算表點「擴充功能」→「Apps Script」
2. 刪除原有程式碼
3. 建立兩個檔案：`Code.gs` 和 `init_sheets.gs`，分別貼上對應程式碼
4. 點選「init_sheets.gs」，執行 `initSheets()`，授權並確認
5. 回到試算表，確認已建立「取號紀錄、活動設定、操作日誌、儀表板」四個工作表

### 步驟 3：設定 LINE Bot

1. 登入 [LINE Developers](https://developers.line.biz/console/)
2. 建立 Provider → 建立 Messaging API Channel
3. 記錄：
   - **Channel Access Token**（長期令牌，在 Messaging API 設定頁）
   - **Channel Secret**（Basic settings 頁面）
   - **Bot ID**（格式 `@xxxxx`，在 Messaging API 設定頁）

### 步驟 4：設定 Script Properties

在 Apps Script → 「⚙️ 專案設定」→「指令碼屬性」新增：

| 屬性名稱 | 值 |
|---------|-----|
| `LINE_CHANNEL_ACCESS_TOKEN` | （從LINE Developers複製） |
| `LINE_CHANNEL_SECRET` | （從LINE Developers複製） |
| `SPREADSHEET_ID` | （Google Sheets 的 ID） |
| `ADMIN_IDS` | （管理員LINE ID，多人用逗號分隔） |
| `VOLUNTEER_IDS` | （志工LINE ID，多人用逗號分隔） |

> **取得自己的 LINE ID：** 加入Bot為好友後，向Bot發送 `#myid`（需先將自己設為管理員，初次可暫時硬寫進ADMIN_IDS）

### 步驟 5：部署 Web App

1. Apps Script → 右上角「部署」→「新增部署作業」
2. 類型選「網頁應用程式」
3. 設定：
   - 說明：蓮潭8號捐血活動 v1.0
   - 執行身分：**我（管理員帳號）**
   - 誰可以存取：**所有人**
4. 部署後複製 Web App 網址

### 步驟 6：設定 LINE Webhook

1. 回到 LINE Developers Console
2. Messaging API → Webhook settings
3. Webhook URL 填入上一步的 Web App 網址
4. 開啟「Use webhook」
5. 點「Verify」確認連線成功（應顯示 Success）
6. 關閉「Auto-reply messages」和「Greeting messages」（讓Bot自行控制）

### 步驟 7：製作入場 QR Code

產生以下網址的 QR Code（可用 [qr-code-generator.com](https://www.qr-code-generator.com)）：

```
https://line.me/R/oaMessage/@你的BotID?text=%E5%8F%96%E8%99%9F
```

（`%E5%8F%96%E8%99%9F` = 「取號」的 URL 編碼）

將 QR Code 列印並張貼於活動入口處。

---

## 二、活動當天操作（志工版）

### 基本指令（輸入到LINE Bot聊天室）

| 輸入 | 功能 |
|-----|------|
| `#check 001` | 查詢序號001的狀態 |
| `#bp 001` | 記錄序號001量血壓完成 |
| `#gift 001` | 核驗並發放贈品給序號001 |
| `#dashboard` | 查看即時活動儀表板 |
| `#list` | 查看今日所有取號名單 |

### 贈品發放流程（最重要！）

```
民眾出示手機（LINE Bot顯示「已完成捐血」畫面）
          ↓
志工輸入：#check 001  ← 先確認狀態
          ↓
確認顯示「已捐血 🩸」後
          ↓
志工輸入：#gift 001   ← 正式核驗並發放
          ↓
Bot回覆「✅ 核驗通過」→ 發放贈品
```

> ⚠️ 若民眾忘記在手機按「完成捐血」，志工核驗時 Bot 會提示「尚未確認捐血」，請請民眾先開啟 LINE Bot 按下「捐血完成，領取贈品」按鈕，再重新核驗。

### 常見問題

**Q: 民眾說手機沒有LINE怎麼辦？**
> A: 由現場一台平板/手機代操作取號，向 Bot 取號後記下號碼，請民眾記住號碼牌號。

**Q: 民眾重複掃QR想取第二次號？**
> A: Bot 會自動阻擋，回覆「您已取得序號 xxx」。

**Q: 需要查整體進度？**
> A: 輸入 `#dashboard` 或在 Google Sheets 看「儀表板」工作表（即時更新）。

---

## 三、管理員專屬指令

| 輸入 | 功能 |
|-----|------|
| `#myid` | 查詢自己的 LINE ID（初次設定用） |
| `#addvol U1234...` | 新增志工（填完整LINE ID） |
| `#delvol U1234...` | 移除志工 |
| `#reset` | 清除今日全部資料（慎用） |

---

## 四、Google Sheets 儀表板說明

在「儀表板」工作表可看到：

- 已取號人數
- 量血壓完成人數
- 捐血完成人數
- 已領贈品人數
- 今日最新號碼
- 尚未完成的人數

數字會隨 Bot 操作**即時更新**，管理員可在任何設備開啟 Google Sheets 查看。

---

## 五、Git 版本管理建議

```bash
git init
git add Code.gs init_sheets.gs volunteer_guide.md
git commit -m "初始版本：蓮潭8號捐血活動 LINE Bot 系統"
```

每次更新程式後 commit，方便版本追蹤與還原。

---

## 六、資料隱私設計

- **不記名系統**：LINE ID 在儲存前先進行 SHA-256 雜湊，Sheets 中看不到真實 LINE ID
- **無個人資料**：系統不儲存姓名、手機、身分證等任何個人資訊
- **每日獨立**：以活動日期區隔，不同場次資料不混淆
- **操作日誌**：志工操作同樣以雜湊記錄，可追蹤但不洩露身分

---

## 七、民眾操作流程（超簡單）

```
掃入場QR Code
      ↓
LINE Bot 自動打開
      ↓
點「取得量血壓序號」
      ↓
獲得序號（截圖保存）
      ↓
等待叫號 → 量血壓 → 填表 → 捐血
      ↓
點 LINE Bot「捐血完成，領取贈品」
      ↓
到贈品區出示手機給志工看
      ↓
志工確認 → 領贈品 🎁
```
