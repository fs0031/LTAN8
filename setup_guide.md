# 蓮潭8號慈善會捐血活動系統｜手把手設定教學

> **閱讀前提示**：全程約需 45 分鐘。請在電腦上操作，建議用 Chrome 瀏覽器。
> 需要的帳號：Google 帳號、LINE 帳號（本人手機）

---

## 準備工作：你需要的東西

| 項目 | 說明 |
|------|------|
| Google 帳號 | 用來建立試算表和程式 |
| LINE 帳號 | 用來建立 LINE Bot 和測試 |
| 手機（LINE App） | 測試 Bot 用 |
| 電腦 + Chrome | 設定用 |

---

## STEP 1：建立 Google 試算表

1. 開啟 [Google 雲端硬碟](https://drive.google.com)，用你的 Google 帳號登入

2. 左上角點「**＋新增**」→「**Google 試算表**」

3. 試算表開啟後，點左上角的名稱「**未命名的試算表**」，改名為：
   ```
   蓮潭8號捐血活動
   ```

4. 看瀏覽器網址列，複製網址中間那串英數字（這是 **Spreadsheet ID**）：
   ```
   https://docs.google.com/spreadsheets/d/【這裡這串就是ID】/edit
   ```
   例如：`1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgVE2upms`

   📌 **把這串 ID 貼到記事本存起來，後面會用到**

---

## STEP 2：建立 Google Apps Script 專案

1. 在剛才的試算表頁面，點上方選單「**擴充功能**」→「**Apps Script**」

2. 新視窗開啟 Apps Script 編輯器，左上角名稱改為：
   ```
   蓮潭8號捐血活動Bot
   ```

3. 你會看到左側有一個預設檔案 `Code.gs`，**先不要動它**

---

## STEP 3：在 Apps Script 加入 4 個檔案

> **說明**：`C:\LTAN8\` 資料夾裡有 4 個需要貼入 Apps Script 的檔案：
> - **程式碼檔（.gs）× 2**：`Code.gs`、`init_sheets.gs`
> - **網頁檔（.html）× 2**：`gift_verify.html`、`admin.html`
>
> Apps Script 裡，.gs 和 .html 是不同類型，新增時要選對。

---

### 3-1 修改現有的 Code.gs

1. 點左側 `Code.gs`（Apps Script 預設就有這個檔案）
2. 按 **Ctrl+A** 全選 → **Delete** 刪除全部內容
3. 用記事本或 VS Code 開啟 `C:\LTAN8\Code.gs`，**Ctrl+A 全選 → Ctrl+C 複製**
4. 回到 Apps Script，**Ctrl+V 貼上**
5. **Ctrl+S 儲存**

---

### 3-2 新增 init_sheets.gs（程式碼檔）

1. 點左側「**檔案**」標題旁的「**＋**」→ 選「**指令碼**」
2. 系統會出現新檔案，名稱欄位輸入：
   ```
   init_sheets
   ```
   按 **Enter** 確認（不要加 `.gs`，系統自動加）
3. 開啟 `C:\LTAN8\init_sheets.gs`，全選複製後貼入
4. **Ctrl+S 儲存**

---

### 3-3 新增 gift_verify.html（網頁檔）

1. 點「**＋**」→ 選「**HTML 檔案**」（注意：這次選 HTML，不是指令碼）
2. 名稱輸入：
   ```
   gift_verify
   ```
   按 **Enter**（不要加 `.html`）
3. 開啟 `C:\LTAN8\gift_verify.html`，全選複製後貼入
4. **Ctrl+S 儲存**

---

### 3-4 新增 admin.html（網頁檔）

1. 點「**＋**」→「**HTML 檔案**」
2. 名稱輸入：
   ```
   admin
   ```
3. 開啟 `C:\LTAN8\admin.html`，全選複製後貼入
4. **Ctrl+S 儲存**

---

### ✅ 完成確認

左側檔案列表應該看到這 4 個檔案：
```
📄 Code.gs          ← 程式碼（主程式）
📄 init_sheets.gs   ← 程式碼（初始化）
🌐 gift_verify.html ← 網頁（贈品核驗頁）
🌐 admin.html       ← 網頁（管理後台）
```

> **開啟檔案的方法**：用「記事本」右鍵開啟 .gs/.html 檔，或用 VS Code。
> Windows 記事本：對檔案按右鍵 → 「以記事本開啟」→ Ctrl+A 全選 → Ctrl+C 複製

---

## STEP 4：初始化試算表工作表

1. 在 Apps Script 上方選單，確認顯示的函式名稱是 **`initSheets`**
   - 點函式名稱旁的下拉選單（可能顯示 `doPost` 或其他），選「**initSheets**」

2. 點「**▶ 執行**」按鈕

3. 第一次執行會彈出「**需要授權**」視窗：
   - 點「**審查權限**」
   - 選你的 Google 帳號
   - 看到「**Google 尚未驗證這個應用程式**」→ 點左下「**進階**」→「**前往蓮潭8號捐血活動Bot（不安全）**」
   - 點「**允許**」

4. 執行完畢後，回到試算表，應該看到四個工作表：
   - `取號紀錄`
   - `活動設定`
   - `操作日誌`
   - `儀表板`

   ✅ **看到這四個工作表代表成功！**

---

## STEP 5：建立 LINE Bot

1. 開啟 [LINE Developers Console](https://developers.line.biz/console/)

2. 用你的 **LINE 帳號**登入（右上角 Log in）

3. 建立 Provider：
   - 點「**Create a new provider**」
   - 名稱填：`蓮潭8號慈善會`
   - 點「**Create**」

4. 建立 Channel（Bot）：
   - 點「**Create a new channel**」
   - 選「**Messaging API**」
   - 填寫以下資訊：
     | 欄位 | 填入內容 |
     |------|---------|
     | Channel name | 蓮潭8號慈善會 |
     | Channel description | 捐血活動管理系統 |
     | Category | 選 Non-profit |
     | Subcategory | 隨意選一個 |
   - 勾選同意條款 → 點「**Create**」

5. 取得 **Channel Secret**：
   - 點「**Basic settings**」分頁
   - 找到「Channel secret」欄位
   - 點「**Copy**」複製
   - 📌 **存到記事本，標注「Channel Secret」**

6. 取得 **Channel Access Token**：
   - 點「**Messaging API**」分頁
   - 拉到最下面「Channel access token」
   - 點「**Issue**」生成 → 點「**Copy**」複製
   - 📌 **存到記事本，標注「Access Token」**

7. 取得 **Bot 的 LINE ID（@handle）**：
   - 在「Messaging API」分頁
   - 找到「Bot basic ID」，格式為 `@abc1234`
   - 📌 **存到記事本，標注「Bot Handle」**

8. 關閉自動回覆訊息：
   - 在「Messaging API」分頁
   - 找到「Auto-reply messages」→ 點「**Edit**」
   - 關閉「Auto-reply messages」（改為 Disabled）
   - 關閉「Greeting messages」（改為 Disabled）
   - 儲存

---

## STEP 6：設定 Script Properties（最重要的步驟）

1. 回到 Apps Script 編輯器

2. 點左側齒輪圖示「**⚙️ 專案設定**」

3. 拉到最下面「**指令碼屬性**」

4. 點「**新增指令碼屬性**」，依序加入以下 7 個屬性：

   > 每加一個就點「新增屬性」再填下一個

   | 屬性名稱 | 值（填入你存的資料） |
   |---------|-------------------|
   | `LINE_CHANNEL_ACCESS_TOKEN` | 你的 Access Token |
   | `LINE_CHANNEL_SECRET` | 你的 Channel Secret |
   | `SPREADSHEET_ID` | STEP 1 存的試算表 ID |
   | `LINE_BOT_HANDLE` | 你的 Bot ID，例如 `@abc1234` |
   | `ADMIN_IDS` | 你自己的 LINE ID（STEP 7 取得） |
   | `ADMIN_TOKEN` | 自訂一個密碼，例如 `ltan8_2026` |
   | `LIFF_ID` | 暫時填 `pending`，STEP 9 再更新 |

5. 全部填完後點「**儲存指令碼屬性**」

---

## STEP 7：取得自己的 LINE ID（設定管理員用）

> 要先完成 STEP 8 部署後才能做這步，請先繼續往下，再回來補填

取得方式：
1. 用手機 LINE 加 Bot 為好友
2. 傳送任何訊息給 Bot
3. 在 LINE Developers Console → 「Messaging API」分頁
4. 點「Webhook」→ 開啟後可在 Log 中看到你的 userId（格式 `Uxxxxxxxxx`）

或者：
- 在試算表的「操作日誌」工作表查看，取號後的 LINE ID 雜湊列可間接確認

---

## STEP 8：部署為 Web App（取得 Webhook 網址）

1. 在 Apps Script 編輯器，右上角點「**部署**」→「**新增部署作業**」

2. 點「**類型**」旁的齒輪 ⚙️ → 選「**網頁應用程式**」

3. 填入設定：
   | 欄位 | 選擇 |
   |------|------|
   | 說明 | 蓮潭8號捐血活動 v1 |
   | 執行身分 | **我（你的 Google 帳號）** |
   | 誰可以存取 | **所有人** |

4. 點「**部署**」

5. 彈出「**需要授權**」→ 點「**授權存取**」→ 重複 STEP 4 步驟 3 的授權流程

6. 部署成功後，複製「**網頁應用程式 URL**」：
   ```
   https://script.google.com/macros/s/AKfycb.../exec
   ```
   📌 **存到記事本，標注「Web App URL」**

---

## STEP 9：設定 LINE Webhook

1. 回到 [LINE Developers Console](https://developers.line.biz/console/)

2. 選你的 Channel → 點「**Messaging API**」分頁

3. 找到「Webhook settings」：
   - 「Webhook URL」填入你的 **Web App URL**
   - 點「**Update**」
   - 開啟「**Use webhook**」開關（變藍色）
   - 點「**Verify**」→ 應該顯示 **Success** ✅

   > 如果顯示失敗，請確認 Web App 已正確部署，且「誰可以存取」設為「所有人」

---

## STEP 10：建立 LIFF App（贈品核驗頁）

1. 在 LINE Developers Console，選你的 Channel

2. 點「**LIFF**」分頁 → 點「**Add**」

3. 填入：
   | 欄位 | 填入 |
   |------|------|
   | LIFF app name | 贈品核驗 |
   | Size | **Full** |
   | Endpoint URL | 你的 **Web App URL**（與 Webhook 同一個） |
   | Scope | 勾選 **profile** |
   | Bot link feature | **On (Aggressive)** |

4. 點「**Add**」

5. 建立後看到「**LIFF ID**」，格式為 `1234567890-xxxxxxxx`
   📌 **存到記事本，標注「LIFF ID」**

6. 回到 Apps Script → 「⚙️ 專案設定」→「指令碼屬性」
   - 找到 `LIFF_ID`，把值從 `pending` **改為你的 LIFF ID**
   - 點「**儲存指令碼屬性**」

7. **重新部署**（很重要！屬性改了要重新部署）：
   - 點「**部署**」→「**管理部署作業**」
   - 找到現有部署，點右側鉛筆 ✏️ 編輯
   - 「版本」選「**新版本**」
   - 點「**部署**」
   - URL 不變，但程式已更新 ✅

---

## STEP 11：取得管理員後台網址 & QR Code

1. 在瀏覽器開啟：
   ```
   你的Web App URL?page=admin&token=你設定的ADMIN_TOKEN
   ```
   例如：
   ```
   https://script.google.com/macros/s/AKfycb.../exec?page=admin&token=ltan8_2026
   ```

2. 看到管理後台頁面，顯示：
   - 今日統計（取號人數、已領贈品）
   - **三張 QR Code 圖片**（入場、贈品區、志工選單）
   - 活動重設功能

3. 點「**🖨️ 列印活動 QR 海報**」→ 瀏覽器列印預覽
   - 選「**儲存為 PDF**」或直接列印
   - 推薦 **A4 直式** 列印，共一頁

---

## STEP 12：加入好友 & 設定管理員 LINE ID

1. 手機掃描管理後台上的「**① 入場QR**」，加入 Bot 為好友

2. 傳送「取號」給 Bot（測試是否成功）
   - ✅ 成功：Bot 回覆號碼牌卡
   - ❌ 失敗：請檢查 Webhook 是否設定正確

3. 到試算表「取號紀錄」工作表，看到剛才的取號紀錄

4. **取得自己的 LINE ID**：
   - 在 LINE Developers Console → 「Messaging API」
   - 點「Webhook」→ 點「Verify」→ 查看 Log 中的 `userId`
   - 或在「取號紀錄」旁的「操作日誌」查看雜湊（只能確認有取號）

   更簡單的方法：
   - 部署一個臨時功能：在試算表 Apps Script 執行以下程式碼取得 ID：
     在測試時，Bot 會在 LINE Developers 的 Webhook Log 顯示你的 `userId`

5. 取得 LINE ID 後，更新 `ADMIN_IDS`：
   - Apps Script → 專案設定 → 指令碼屬性
   - `ADMIN_IDS` 填入你的 LINE ID，例如 `Uxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx`
   - 多位管理員用逗號分隔：`Uaaa...,Ubbb...`

6. 同理，把志工的 LINE ID 填入 `VOLUNTEER_IDS`

---

## STEP 13：設定志工選單（可選加強）

如果要讓志工有更方便的底部選單（Rich Menu），需在 LINE Developers 設定，這是進階功能，活動初期可先跳過，直接用「志工選單QR」替代。

---

## STEP 14：完整測試流程

按以下步驟完整測試一遍：

### 民眾流程測試
```
① 掃「入場QR」→ LINE Bot 加好友
② 點「取得量血壓序號」→ 收到號碼牌卡（如：001）
③ 掃「贈品區QR」→ 開啟核驗頁
  ✅ 應顯示「核驗通過，號碼 001」
④ 同時志工 LINE 應收到「🔔 贈品核驗通知」大通知
```

### 志工流程測試
```
① 掃「志工選單QR」→ LINE Bot 顯示志工選單
② 點「完整儀表板」→ 看到取號統計
③ 點「今日名單」→ 看到取號列表
```

### 試算表確認
- 打開「取號紀錄」→ 看到測試的取號與領取時間
- 打開「儀表板」→ 確認公式自動計算正確

---

## STEP 15：活動前準備清單

| 準備項目 | 說明 |
|---------|------|
| ✅ 列印 QR 海報 | 從管理後台列印，至少印 2 份（入場 + 贈品區）放大張貼 |
| ✅ 準備贈品區立牌 | 將「贈品區QR」放大列印，放在贈品桌明顯位置 |
| ✅ 通知志工加 Bot | 請所有志工掃「入場QR」加Bot好友 |
| ✅ 設定志工 LINE ID | 將志工 ID 填入 `VOLUNTEER_IDS` |
| ✅ 通知志工掃志工QR | 讓志工確認能看到儀表板 |
| ✅ 活動當天重設 | 用管理後台按「重設活動取號」清除測試資料 |

---

## 活動當天操作速查

### 開始前（活動前 15 分鐘）
1. 開啟管理後台 → 點「**重設活動取號**」清除測試資料
2. 確認三張 QR 海報已張貼
3. 請志工掃「志工選單QR」確認通知正常

### 活動中（志工操作）
| 情況 | 操作 |
|------|------|
| 查詢今日進度 | 掃「志工選單QR」→ 點「儀表板」 |
| 查看所有名單 | 掃「志工選單QR」→ 點「今日名單」 |
| 民眾忘記取號 | 請民眾掃「入場QR」補取號 |
| 手機沒有LINE | 找旁邊有LINE的民眾協助，或由志工代取號後告知口頭號碼 |
| 核驗出現「查無記錄」 | 請民眾先掃「入場QR」取號後，再掃「贈品區QR」 |

### Google Sheets 即時監控
開啟試算表「儀表板」工作表，按 **F5** 重新整理可看到最新數字。
可將此頁面投影在現場螢幕上做公開顯示。

---

## 常見問題 FAQ

**Q: Webhook Verify 失敗怎麼辦？**
> A: 確認「誰可以存取」選「所有人」，並點「**管理部署**」確認是最新版本。

**Q: 核驗頁顯示「查無取號紀錄」？**
> A: 民眾尚未掃「入場QR」取號。請引導先掃入場QR加Bot取號。

**Q: Bot 沒有回覆訊息？**
> A: 確認 LINE Developers 的 Webhook 已開啟（Use webhook = On）。

**Q: 想新增第二位管理員？**
> A: 請對方掃入場QR加Bot→取得其 LINE ID（從 Webhook Log 取得）→ 加到 `ADMIN_IDS`（逗號分隔）。

**Q: 活動結束後想保留資料？**
> A: 在 Google Sheets「取號紀錄」複製工作表保存，再執行重設。

---

## Script Properties 完整清單

| 屬性名稱 | 說明 | 範例值 |
|---------|------|--------|
| `LINE_CHANNEL_ACCESS_TOKEN` | LINE Bot 存取令牌 | `xxxxxx...` |
| `LINE_CHANNEL_SECRET` | LINE Bot 密鑰 | `abc123...` |
| `SPREADSHEET_ID` | Google 試算表 ID | `1BxiMV...` |
| `LINE_BOT_HANDLE` | Bot 的 @ 帳號 | `@abc1234` |
| `LIFF_ID` | LIFF App ID | `1234567890-xxxxxxxx` |
| `ADMIN_IDS` | 管理員 LINE ID（逗號分隔） | `Uaaa...,Ubbb...` |
| `VOLUNTEER_IDS` | 志工 LINE ID（逗號分隔） | `Uccc...,Uddd...` |
| `ADMIN_TOKEN` | 管理後台密碼 | `ltan8_2026` |
| `NOTIFY_GROUP_ID` | （選填）LINE 群組 ID，通知推送到群組 | `Cxxx...` |
