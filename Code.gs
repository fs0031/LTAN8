// ============================================================
// 蓮潭8號慈善會｜捐血活動管理系統 v5
// ============================================================
// LINE Bot (doPost) ── 入場取號 / 志工選單
// LIFF Web App (doGet) ── 贈品核驗（直接寫 Sheets，不走 Bot 訊息）
//
// QR 清單（共3種靜態QR，可列印）：
//   1. 入場QR     → 民眾掃 → 取號（LINE Bot）
//   2. 贈品區QR   → 民眾掃 → 核驗＋寫Sheets（LIFF）→ push大通知給志工
//   3. 志工選單QR → 志工掃 → 儀表板 / 名單（LINE Bot）
// ============================================================

const SHEET = { QUEUE: '取號紀錄', LOG: '操作日誌' };

// 欄位索引（0-based），對應試算表欄 A~G
const COL = {
  NUM:       0,  // A 序號
  HASH:      1,  // B LINE_ID雜湊（不記名）
  REG_TIME:  2,  // C 取號時間
  DONE_TIME: 3,  // D 捐血完成時間（與E同時寫入）
  GIFT_TIME: 4,  // E 領取贈品時間
  NOTE:      5,  // F 備註
  DATE:      6,  // G 活動日期
};

// ============================================================
// HTTP 入口
// ============================================================

// LINE Bot Webhook（入場取號 / 志工選單）
function doPost(e) {
  try {
    const body = JSON.parse(e.postData.contents);
    (body.events || []).forEach(handleEvent);
  } catch (err) {
    console.error(err.toString());
  }
  return ContentService
    .createTextOutput(JSON.stringify({ status: 'ok' }))
    .setMimeType(ContentService.MimeType.JSON);
}

// LIFF / Admin 路由
function doGet(e) {
  const p = e.parameter || {};

  // 管理員後台（需 token 驗證）
  if (p.page === 'admin' && p.token && p.token === prop('ADMIN_TOKEN')) {
    return HtmlService.createTemplateFromFile('admin')
      .evaluate()
      .setTitle('蓮潭8號 活動管理後台')
      .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL)
      .addMetaTag('viewport', 'width=device-width, initial-scale=1');
  }

  // 預設：贈品核驗 LIFF 頁
  const tmpl     = HtmlService.createTemplateFromFile('gift_verify');
  tmpl.liffId    = prop('LIFF_ID') || '';
  tmpl.eventDate = todayStr();
  return tmpl.evaluate()
    .setTitle('蓮潭8號慈善會 贈品核驗')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL)
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

// ── Admin 後台呼叫的伺服器函式 ──────────────────────────────

// 取得後台所需資料（統計 + QR URL）
function getAdminData() {
  const stats  = getStats();
  const urls   = getQRUrls();
  const webUrl = ScriptApp.getService().getUrl();
  return {
    stats,
    qr: {
      entry: { label: '① 入場QR（民眾掃→取號）',   url: urls.entry, img: qrImg(urls.entry, 220) },
      gift:  { label: '② 贈品區QR（民眾掃→核驗）', url: urls.gift,  img: qrImg(urls.gift,  220) },
      vol:   { label: '③ 志工選單QR（志工掃）',     url: urls.vol,   img: qrImg(urls.vol,   220) },
    },
    adminUrl: webUrl + '?page=admin&token=' + (prop('ADMIN_TOKEN') || ''),
  };
}

// 重設活動（清除所有取號紀錄）
function resetEventData(eventName) {
  const sheet   = ss().getSheetByName(SHEET.QUEUE);
  const lastRow = sheet.getLastRow();
  if (lastRow > 1) sheet.deleteRows(2, lastRow - 1);

  // 更新活動設定工作表的活動名稱
  const settingSheet = ss().getSheetByName('活動設定');
  if (settingSheet && eventName) {
    const data = settingSheet.getDataRange().getValues();
    for (let i = 1; i < data.length; i++) {
      if (data[i][0] === '活動名稱') {
        settingSheet.getRange(i + 1, 2).setValue(eventName);
        break;
      }
    }
  }

  logAction('admin', '活動重設', 0);
  return { ok: true, date: todayStr(), eventName: eventName || '' };
}

// 產生三種 QR 的觸發 URL
function getQRUrls() {
  const handle = (prop('LINE_BOT_HANDLE') || '@yourbot');
  const liffId = prop('LIFF_ID') || '';
  const enc    = encodeURIComponent;
  return {
    entry: `https://line.me/R/oaMessage/${handle}?text=${enc('取號')}`,
    gift:  liffId ? `https://liff.line.me/${liffId}` : '（請先設定 LIFF_ID）',
    vol:   `https://line.me/R/oaMessage/${handle}?text=VOL`,
  };
}

// QR 圖片 URL（使用 qrserver.com 免費服務）
function qrImg(data, size) {
  return `https://api.qrserver.com/v1/create-qr-code/?size=${size}x${size}&data=${encodeURIComponent(data)}&margin=8`;
}

// ============================================================
// LINE Bot 事件處理
// ============================================================

function handleEvent(event) {
  const lineId = event.source && event.source.userId;
  if (!lineId) return;
  if (event.type === 'follow')   return handleFollow(event, lineId);
  if (event.type === 'postback') return handlePostback(event, lineId, event.postback.data);
  if (event.type === 'message' && event.message.type === 'text') {
    handleQrText(event, lineId, event.message.text.trim());
  }
}

function handleFollow(event, lineId) {
  reply(event.replyToken, [msgWelcome()]);
}

// QR URL 自動帶入的觸發文字（使用者不需手動輸入）
function handleQrText(event, lineId, text) {
  if (text === '取號') return cmdGetNumber(event, lineId);
  if (text === 'VOL')  return cmdVolMenu(event, lineId);
  reply(event.replyToken, [msgWelcome()]);
}

// 按鈕點擊（Postback）
function handlePostback(event, lineId, data) {
  if (data === 'ACT=GET')       return cmdGetNumber(event, lineId);
  if (data === 'ACT=MYNUM')     return cmdMyNumber(event, lineId);
  if (data === 'ACT=DASHBOARD') return cmdDashboard(event, lineId);
  if (data === 'ACT=LIST')      return cmdList(event, lineId);
  if (data === 'ACT=SHOW_QR')   return cmdShowQR(event, lineId);
  if (data === 'ACT=RESET')     return cmdAdminReset(event, lineId);
  if (data === 'ACT=RESET_OK')  return cmdAdminResetConfirmed(event, lineId);
}

// ============================================================
// LINE Bot 指令
// ============================================================

function cmdGetNumber(event, lineId) {
  const result = getOrCreateNumber(lineId);
  if (result.isNew) {
    logAction(lineId, '取號', result.number);
    reply(event.replyToken, [msgNumberCard(result.number), msgFlowSteps()]);
  } else {
    reply(event.replyToken, [msgAlreadyHas(result.number, result.statusText)]);
  }
}

function cmdMyNumber(event, lineId) {
  const rec = findByLineId(lineId);
  if (!rec) return reply(event.replyToken, [msgNoNumber()]);
  reply(event.replyToken, [msgMyStatus(rec)]);
}

function cmdVolMenu(event, lineId) {
  if (!isStaff(lineId)) return reply(event.replyToken, [msgWelcome()]);
  reply(event.replyToken, [msgVolunteerMenu(getStats())]);
}

function cmdDashboard(event, lineId) {
  if (!isStaff(lineId)) return;
  reply(event.replyToken, [msgDashboard(getStats())]);
}

function cmdList(event, lineId) {
  if (!isStaff(lineId)) return;
  reply(event.replyToken, [msgList(getTodayRecords())]);
}

// 顯示三種QR碼（管理員專用）
function cmdShowQR(event, lineId) {
  if (!checkRole(lineId, 'ADMIN_IDS')) return;
  const urls   = getQRUrls();
  const webUrl = ScriptApp.getService().getUrl();
  const token  = prop('ADMIN_TOKEN') || '';
  reply(event.replyToken, [
    msgQRCard(urls),
    msgAdminLinks(webUrl, token),
  ]);
}

function cmdAdminReset(event, lineId) {
  if (!checkRole(lineId, 'ADMIN_IDS')) return;
  reply(event.replyToken, [msgResetConfirm()]);
}

// 管理員確認重設（從重設確認卡的按鈕觸發）
function cmdAdminResetConfirmed(event, lineId) {
  if (!checkRole(lineId, 'ADMIN_IDS')) return;
  resetEventData('');
  logAction(lineId, 'LINE Bot重設', 0);
  const stats = getStats();
  reply(event.replyToken, [
    bubbleSimple('✅ 活動已重設', `${todayStr()} 取號紀錄已清除，序號從 001 重新開始`, '#006600'),
  ]);
}

// ============================================================
// LIFF 呼叫的伺服器端函式
// 贈品核驗：直接讀寫 Google Sheets，不走 LINE Bot 訊息回應
// ============================================================

function verifyAndCollectGift(lineId) {
  if (!lineId) return { status: 'error', msg: '無法取得識別資訊，請重試' };

  const rec = findByLineId(lineId);

  if (!rec) {
    return {
      status: 'notfound',
      msg: '查無今日取號紀錄\n請確認是否已於入場時掃描取號QR',
    };
  }

  if (rec.giftCollected) {
    return {
      status:  'already',
      number:  pad(rec.number),
      time:    fmtTime(rec.giftTime),
      msg:     `序號 ${pad(rec.number)} 已於 ${fmtTime(rec.giftTime)} 完成領取`,
    };
  }

  // ── 核驗通過：同時寫入捐血完成＋領取贈品時間 ──
  const now = new Date();
  updateField(rec.rowIndex, COL.DONE_TIME, now);
  updateField(rec.rowIndex, COL.GIFT_TIME, now);
  logAction(lineId, 'LIFF核驗完成', rec.number);

  // ── 後端主動 push 大通知給志工（含號碼牌號碼＋取號時間）──
  pushVolunteerAlert(rec, now);

  return {
    status:   'ok',
    number:   pad(rec.number),
    regTime:  fmtTime(rec.regTime),
    giftTime: fmtTime(now),
  };
}

// 推播志工大通知（後端主動呼叫，非 Bot 回應使用者）
function pushVolunteerAlert(rec, giftTime) {
  const targets = new Set();
  (prop('VOLUNTEER_IDS') || '').split(',').map(s => s.trim()).filter(Boolean).forEach(id => targets.add(id));
  (prop('ADMIN_IDS')     || '').split(',').map(s => s.trim()).filter(Boolean).forEach(id => targets.add(id));
  const groupId = prop('NOTIFY_GROUP_ID');
  if (groupId) targets.add(groupId);
  targets.forEach(to => push(to, [msgVolGiftAlert(rec, giftTime)]));
}

// ============================================================
// 資料層
// ============================================================

function ss()         { return SpreadsheetApp.openById(prop('SPREADSHEET_ID')); }
function sheetQueue() { return ss().getSheetByName(SHEET.QUEUE); }
function sheetLog()   { return ss().getSheetByName(SHEET.LOG); }

function getOrCreateNumber(lineId) {
  const hash  = hashId(lineId);
  const sheet = sheetQueue();
  const data  = sheet.getDataRange().getValues();
  const today = todayStr();
  for (let i = 1; i < data.length; i++) {
    if (data[i][COL.HASH] === hash && data[i][COL.DATE] === today) {
      const rec = parseRow(data[i], i + 1);
      return { isNew: false, number: rec.number, statusText: statusText(rec) };
    }
  }
  const n = nextNumber(data, today);
  sheet.appendRow([n, hash, new Date(), '', '', '', today]);
  return { isNew: true, number: n };
}

function nextNumber(data, today) {
  let max = 0;
  for (let i = 1; i < data.length; i++) {
    if (data[i][COL.DATE] === today && data[i][COL.NUM] > max) max = data[i][COL.NUM];
  }
  return max + 1;
}

function findByLineId(lineId) {
  const hash  = hashId(lineId);
  const sheet = sheetQueue();
  const data  = sheet.getDataRange().getValues();
  const today = todayStr();
  for (let i = 1; i < data.length; i++) {
    if (data[i][COL.HASH] === hash && data[i][COL.DATE] === today) return parseRow(data[i], i + 1);
  }
  return null;
}

function findByNumber(number) {
  const sheet = sheetQueue();
  const data  = sheet.getDataRange().getValues();
  const today = todayStr();
  for (let i = 1; i < data.length; i++) {
    if (data[i][COL.NUM] === number && data[i][COL.DATE] === today) return parseRow(data[i], i + 1);
  }
  return null;
}

function parseRow(row, rowIndex) {
  return {
    rowIndex,
    number:        row[COL.NUM],
    hash:          row[COL.HASH],
    regTime:       row[COL.REG_TIME],
    doneTime:      row[COL.DONE_TIME],
    giftTime:      row[COL.GIFT_TIME],
    giftCollected: !!row[COL.GIFT_TIME],
  };
}

function updateField(rowIndex, colIndex, value) {
  sheetQueue().getRange(rowIndex, colIndex + 1).setValue(value);
}

function getStats() {
  const data  = sheetQueue().getDataRange().getValues();
  const today = todayStr();
  let total = 0, gifts = 0, maxNum = 0;
  for (let i = 1; i < data.length; i++) {
    if (data[i][COL.DATE] !== today) continue;
    total++;
    if (data[i][COL.GIFT_TIME]) gifts++;
    if (data[i][COL.NUM] > maxNum) maxNum = data[i][COL.NUM];
  }
  return { total, gifts, maxNum, date: today };
}

function getTodayRecords() {
  const data  = sheetQueue().getDataRange().getValues();
  const today = todayStr();
  return data.slice(1)
    .filter(r => r[COL.DATE] === today)
    .map((r, i) => parseRow(r, i + 2))
    .sort((a, b) => a.number - b.number);
}

function logAction(lineId, action, number) {
  const s = sheetLog();
  if (s) s.appendRow([new Date(), hashId(lineId).substring(0, 8), action, number]);
}

// ============================================================
// 工具函式
// ============================================================

function prop(key) { return PropertiesService.getScriptProperties().getProperty(key); }

function hashId(lineId) {
  const bytes = Utilities.computeDigest(
    Utilities.DigestAlgorithm.SHA_256, lineId + (prop('LINE_CHANNEL_SECRET') || 'salt')
  );
  return bytes.map(b => ('0' + (b & 0xFF).toString(16)).slice(-2)).join('').substring(0, 20);
}

function isStaff(lineId) {
  return checkRole(lineId, 'VOLUNTEER_IDS') || checkRole(lineId, 'ADMIN_IDS');
}

function checkRole(lineId, key) {
  return (prop(key) || '').split(',').map(s => s.trim()).filter(Boolean).includes(lineId);
}

function todayStr() {
  return Utilities.formatDate(new Date(), 'Asia/Taipei', 'yyyy-MM-dd');
}

function fmtTime(d) {
  if (!d) return '—';
  return Utilities.formatDate(new Date(d), 'Asia/Taipei', 'HH:mm');
}

function pad(n) { return String(n).padStart(3, '0'); }

function statusText(rec) {
  return rec.giftCollected ? '已領贈品 🎁' : '已取號 🔢';
}

function progressBar(pct) {
  const f = Math.round(pct / 10);
  return '█'.repeat(f) + '░'.repeat(10 - f) + ` ${pct}%`;
}

// ============================================================
// LINE API
// ============================================================

function reply(replyToken, messages) {
  callLine('https://api.line.me/v2/bot/message/reply', { replyToken, messages: messages.slice(0, 5) });
}

function push(to, messages) {
  callLine('https://api.line.me/v2/bot/message/push', { to, messages });
}

function callLine(url, payload) {
  UrlFetchApp.fetch(url, {
    method: 'post',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': 'Bearer ' + prop('LINE_CHANNEL_ACCESS_TOKEN'),
    },
    payload: JSON.stringify(payload),
    muteHttpExceptions: true,
  });
}

// ============================================================
// Flex Message 元件
// ============================================================

function headerBox(title, sub, bg) {
  const c = [{ type: 'text', text: title, weight: 'bold', color: '#FFFFFF', size: 'lg' }];
  if (sub) c.push({ type: 'text', text: sub, color: '#DDDDDD', size: 'xs', margin: 'xs' });
  return { type: 'box', layout: 'vertical', backgroundColor: bg, paddingAll: 'md', contents: c };
}

function statRow(label, value) {
  return {
    type: 'box', layout: 'horizontal', margin: 'sm',
    contents: [
      { type: 'text', text: label, size: 'sm', color: '#777777', flex: 3 },
      { type: 'text', text: value, size: 'sm', weight: 'bold',   flex: 3, align: 'end' },
    ],
  };
}

function primaryBtn(label, data, color) {
  return {
    type: 'button',
    action: { type: 'postback', label, data },
    style: 'primary', color: color || '#C8102E', height: 'sm',
  };
}

function bubbleSimple(title, body, color) {
  return {
    type: 'flex', altText: title,
    contents: {
      type: 'bubble',
      body: {
        type: 'box', layout: 'vertical', paddingAll: 'lg',
        contents: [
          { type: 'text', text: title, weight: 'bold', size: 'lg', color: color || '#333333', wrap: true },
          { type: 'text', text: body,  size: 'sm', color: '#555555', wrap: true, margin: 'md' },
        ],
      },
    },
  };
}

// ============================================================
// Flex Message 訊息
// ============================================================

function msgWelcome() {
  return {
    type: 'flex', altText: '歡迎！請點選取號',
    contents: {
      type: 'bubble',
      header: headerBox('🩸 蓮潭8號慈善會', '捐血活動報到系統', '#C8102E'),
      body: {
        type: 'box', layout: 'vertical', paddingAll: 'lg',
        contents: [
          { type: 'text', text: '感謝您參與捐血活動！', weight: 'bold', size: 'md' },
          { type: 'text', text: '請點選下方按鈕取得今日量血壓序號', size: 'sm', color: '#666666', wrap: true, margin: 'md' },
        ],
      },
      footer: {
        type: 'box', layout: 'vertical', paddingAll: 'md', spacing: 'sm',
        contents: [
          primaryBtn('📋 取得量血壓序號', 'ACT=GET'),
          { type: 'button', action: { type: 'postback', label: '🔍 查詢我的序號', data: 'ACT=MYNUM' }, height: 'sm' },
        ],
      },
    },
  };
}

// 號碼牌卡（取號成功後發給民眾）
function msgNumberCard(number) {
  return {
    type: 'flex', altText: `量血壓序號：${pad(number)}`,
    contents: {
      type: 'bubble', size: 'mega',
      header: {
        type: 'box', layout: 'vertical', backgroundColor: '#C8102E', paddingAll: 'none',
        contents: [
          {
            type: 'box', layout: 'horizontal',
            paddingTop: 'lg', paddingBottom: 'md', paddingStart: 'xl', paddingEnd: 'xl',
            contents: [
              {
                type: 'box', layout: 'vertical', flex: 1,
                contents: [
                  { type: 'text', text: '🩸 蓮潭8號慈善會', color: '#FFFFFF', size: 'sm', weight: 'bold' },
                  { type: 'text', text: '捐血活動量血壓號碼牌', color: '#FFCCCC', size: 'xs', margin: 'xs' },
                ],
              },
              { type: 'text', text: '❤️', size: '3xl', flex: 0, align: 'end' },
            ],
          },
          {
            type: 'box', layout: 'vertical', height: '12px', backgroundColor: '#C8102E',
            contents: [{
              type: 'box', layout: 'vertical', height: '12px',
              backgroundColor: '#FFFFFF', cornerRadius: '12px 12px 0px 0px', contents: [],
            }],
          },
        ],
      },
      body: {
        type: 'box', layout: 'vertical', paddingAll: 'xl', alignItems: 'center',
        contents: [
          { type: 'text', text: '今日量血壓序號', size: 'xs', color: '#AAAAAA', align: 'center' },
          { type: 'text', text: pad(number), size: '5xl', weight: 'bold', color: '#C8102E', align: 'center', margin: 'xs' },
          { type: 'text', text: todayStr(), size: 'xs', color: '#CCCCCC', align: 'center', margin: 'xs' },
          { type: 'text', text: '⚠️ 請截圖保存此號碼', size: 'xs', color: '#999999', align: 'center', margin: 'md' },
        ],
      },
      footer: {
        type: 'box', layout: 'vertical', backgroundColor: '#FFF0F0',
        paddingTop: 'md', paddingBottom: 'md', paddingStart: 'xl', paddingEnd: 'xl',
        contents: [{
          type: 'box', layout: 'horizontal',
          contents: [
            { type: 'text', text: '💡', size: 'sm', flex: 0 },
            { type: 'text', text: ' 捐血完成後，至贈品區掃描「贈品核驗QR」領取贈品',
              size: 'xs', color: '#C8102E', wrap: true, flex: 1, weight: 'bold' },
          ],
        }],
      },
      styles: { header: { separator: false }, footer: { separator: true } },
    },
  };
}

// 流程說明卡
function msgFlowSteps() {
  const steps = [
    ['1️⃣', '持序號等候叫號量血壓'],
    ['2️⃣', '填寫捐血同意書'],
    ['3️⃣', '進行捐血（約10分鐘）'],
    ['4️⃣', '領取捐血車發放的實體「愛心小卡」（有色筆劃線）'],
    ['5️⃣', '至贈品區掃描「贈品核驗QR」領取贈品'],
  ];
  return {
    type: 'flex', altText: '今日捐血流程',
    contents: {
      type: 'bubble',
      header: headerBox('📋 今日捐血流程', '', '#1E3A8A'),
      body: {
        type: 'box', layout: 'vertical', paddingAll: 'lg',
        contents: steps.map(([icon, label]) => ({
          type: 'box', layout: 'horizontal', margin: 'sm',
          contents: [
            { type: 'text', text: icon, flex: 1, size: 'sm' },
            { type: 'text', text: label, flex: 6, size: 'sm', color: '#333333', wrap: true },
          ],
        })),
      },
    },
  };
}

// 志工選單卡
function msgVolunteerMenu(stats) {
  const pct = stats.total > 0 ? Math.round(stats.gifts / stats.total * 100) : 0;
  return {
    type: 'flex', altText: `志工選單｜取號${stats.total}人`,
    contents: {
      type: 'bubble',
      header: headerBox('🎛️ 志工選單', stats.date, '#1E3A8A'),
      body: {
        type: 'box', layout: 'vertical', paddingAll: 'lg', spacing: 'sm',
        contents: [
          statRow('🔢 最新號碼', pad(stats.maxNum) || '—'),
          statRow('👥 已取號',   `${stats.total} 人`),
          statRow('🎁 已領贈品', `${stats.gifts} 人`),
          { type: 'separator', margin: 'md' },
          { type: 'text', text: `領取率 ${progressBar(pct)}`, size: 'xs', color: '#666666', margin: 'sm', wrap: true },
        ],
      },
      footer: {
        type: 'box', layout: 'vertical', paddingAll: 'md', spacing: 'sm',
        contents: [
          primaryBtn('📊 完整儀表板', 'ACT=DASHBOARD', '#1E3A8A'),
          primaryBtn('📋 今日名單',   'ACT=LIST',      '#555555'),
        ],
      },
    },
  };
}

// 完整儀表板卡
function msgDashboard(stats) {
  const pct = stats.total > 0 ? Math.round(stats.gifts / stats.total * 100) : 0;
  return {
    type: 'flex', altText: `儀表板：取號${stats.total}，領取${stats.gifts}`,
    contents: {
      type: 'bubble',
      header: headerBox('📊 活動儀表板', stats.date, '#1E3A8A'),
      body: {
        type: 'box', layout: 'vertical', paddingAll: 'lg',
        contents: [
          statRow('🔢 今日最新號碼', pad(stats.maxNum) || '—'),
          { type: 'separator', margin: 'md' },
          statRow('👥 已取號',   `${stats.total} 人`),
          statRow('🎁 已領贈品', `${stats.gifts} 人`),
          statRow('⏳ 尚未領取', `${stats.total - stats.gifts} 人`),
          { type: 'separator', margin: 'md' },
          { type: 'text', text: `領取率 ${progressBar(pct)}`, size: 'sm', color: '#555555', margin: 'sm', wrap: true },
        ],
      },
    },
  };
}

// 今日名單卡
function msgList(records) {
  if (!records.length) return bubbleSimple('今日名單', '尚無取號紀錄', '#999999');
  const lines = records.map(r =>
    `${r.giftCollected ? '🎁' : '🔢'} ${pad(r.number)}  ${fmtTime(r.regTime)}`
  );
  const half = Math.ceil(lines.length / 2);
  return {
    type: 'flex', altText: `今日名單 ${records.length} 人`,
    contents: {
      type: 'bubble',
      header: headerBox('📋 今日名單', `共 ${records.length} 人`, '#1E3A8A'),
      body: {
        type: 'box', layout: 'horizontal', paddingAll: 'lg',
        contents: [
          {
            type: 'box', layout: 'vertical', flex: 1,
            contents: lines.slice(0, half).map(l => ({ type: 'text', text: l, size: 'xs', color: '#333333', margin: 'xs' })),
          },
          {
            type: 'box', layout: 'vertical', flex: 1,
            contents: lines.slice(half).map(l => ({ type: 'text', text: l, size: 'xs', color: '#333333', margin: 'xs' })),
          },
        ],
      },
      footer: {
        type: 'box', layout: 'vertical', paddingAll: 'sm',
        contents: [{ type: 'text', text: '🔢已取號  🎁已領贈品', size: 'xxs', color: '#AAAAAA', align: 'center' }],
      },
    },
  };
}

// 查詢我的序號狀態
function msgMyStatus(rec) {
  return {
    type: 'flex', altText: `序號 ${pad(rec.number)} 狀態`,
    contents: {
      type: 'bubble',
      header: headerBox('🔍 我的取號狀態', '', '#1E3A8A'),
      body: {
        type: 'box', layout: 'vertical', paddingAll: 'lg',
        contents: [
          statRow('序號',    pad(rec.number)),
          statRow('狀態',    statusText(rec)),
          statRow('取號時間', fmtTime(rec.regTime)),
          statRow('領取贈品', rec.giftCollected ? fmtTime(rec.giftTime) + ' ✅' : '等待中'),
        ],
      },
    },
  };
}

function msgAlreadyHas(number, status) {
  return bubbleSimple(`您已取得序號 ${pad(number)}`, `目前狀態：${status}`, '#FF6600');
}

function msgNoNumber() {
  return {
    type: 'flex', altText: '尚未取號',
    contents: {
      type: 'bubble',
      body: {
        type: 'box', layout: 'vertical', paddingAll: 'lg',
        contents: [
          { type: 'text', text: '尚未取號', weight: 'bold', size: 'lg', color: '#CC0000' },
          { type: 'text', text: '請點下方按鈕取號', size: 'sm', color: '#666666', wrap: true, margin: 'md' },
        ],
      },
      footer: {
        type: 'box', layout: 'vertical', paddingAll: 'md',
        contents: [primaryBtn('📋 立即取號', 'ACT=GET')],
      },
    },
  };
}

// ── 志工大通知（後端 pushVolunteerAlert 主動呼叫）──
// 含「早先取得的號碼牌號碼」＋取號時間，對照實體愛心小卡雙重確認
function msgVolGiftAlert(rec, giftTime) {
  const giftTimeStr = fmtTime(giftTime || new Date());
  return {
    type: 'flex',
    altText: `🔔 贈品核驗通知｜號碼牌 ${pad(rec.number)}｜${giftTimeStr}`,
    contents: {
      type: 'bubble', size: 'mega',
      header: {
        type: 'box', layout: 'vertical', backgroundColor: '#006600', paddingAll: 'lg',
        contents: [
          { type: 'text', text: '🔔 贈品核驗通知', color: '#FFFFFF', weight: 'bold', size: 'xl' },
          { type: 'text', text: '請核對實體愛心小卡（捐血車色筆劃線）後發贈品',
            color: '#CCFFCC', size: 'sm', margin: 'xs', wrap: true },
        ],
      },
      body: {
        type: 'box', layout: 'vertical', paddingAll: 'lg', spacing: 'md',
        contents: [
          // 大號碼（入場時取得的號碼牌號碼）
          {
            type: 'box', layout: 'vertical', backgroundColor: '#F0FFF4',
            cornerRadius: 'md', paddingAll: 'lg', alignItems: 'center',
            contents: [
              { type: 'text', text: '✅ 核驗通過', weight: 'bold', size: 'xl', color: '#006600', align: 'center' },
              { type: 'text', text: '號碼牌號碼', size: 'xs', color: '#888888', align: 'center', margin: 'md' },
              { type: 'text', text: pad(rec.number), size: '5xl', weight: 'bold', color: '#006600', align: 'center', margin: 'xs' },
              { type: 'text', text: `核驗時間 ${giftTimeStr}`, size: 'xs', color: '#888888', align: 'center', margin: 'sm' },
            ],
          },
          { type: 'separator' },
          // 後端紀錄（供雙重比對）
          {
            type: 'box', layout: 'vertical',
            contents: [
              { type: 'text', text: '▼ 後端紀錄（對照實體愛心小卡）',
                size: 'xs', color: '#C8102E', weight: 'bold', margin: 'sm', wrap: true },
              statRow('📋 取號時間', fmtTime(rec.regTime)),
              statRow('🕐 核驗時間', giftTimeStr),
            ],
          },
          { type: 'separator' },
          // 防偽提示
          {
            type: 'box', layout: 'vertical', backgroundColor: '#FFFBE6',
            cornerRadius: 'sm', paddingAll: 'md',
            contents: [
              { type: 'text', text: '⚠️ 雙重防偽確認', size: 'xs', weight: 'bold', color: '#B8860B' },
              { type: 'text', text: '① 實體愛心小卡有捐血車色筆劃線', size: 'xs', color: '#555555', margin: 'xs', wrap: true },
              { type: 'text', text: '② 號碼牌號碼與後端紀錄吻合', size: 'xs', color: '#555555', margin: 'xs', wrap: true },
            ],
          },
        ],
      },
    },
  };
}

// ── 管理員：三種QR碼卡 ──
function msgQRCard(urls) {
  const items = [
    { label: '① 入場QR', sub: '民眾掃→取號',   url: urls.entry },
    { label: '② 贈品區QR', sub: '民眾掃→核驗', url: urls.gift  },
    { label: '③ 志工選單QR', sub: '志工掃',    url: urls.vol   },
  ];
  return {
    type: 'flex', altText: '活動QR碼一覽',
    contents: {
      type: 'carousel',
      contents: items.map(item => ({
        type: 'bubble',
        header: headerBox(item.label, item.sub, '#1E3A8A'),
        body: {
          type: 'box', layout: 'vertical', paddingAll: 'lg', alignItems: 'center',
          contents: [
            {
              type: 'image',
              url: qrImg(item.url, 240),
              size: '200px',
              aspectMode: 'fit',
              action: { type: 'uri', label: '開啟', uri: item.url },
            },
            { type: 'separator', margin: 'lg' },
            {
              type: 'text', text: '點圖可開啟連結', size: 'xxs', color: '#AAAAAA',
              align: 'center', margin: 'sm',
            },
          ],
        },
        footer: {
          type: 'box', layout: 'vertical', paddingAll: 'sm',
          contents: [{
            type: 'button',
            action: { type: 'uri', label: '🔗 複製連結', uri: item.url },
            height: 'sm',
          }],
        },
      })),
    },
  };
}

// ── 管理員：後台連結卡 ──
function msgAdminLinks(webUrl, token) {
  const adminUrl = `${webUrl}?page=admin&token=${token}`;
  return {
    type: 'flex', altText: '管理後台連結',
    contents: {
      type: 'bubble',
      header: headerBox('🛠️ 管理後台', '含QR列印 / 活動重設', '#555555'),
      body: {
        type: 'box', layout: 'vertical', paddingAll: 'lg',
        contents: [
          { type: 'text', text: '點下方進入後台，可列印QR海報或重設活動', size: 'sm', color: '#555555', wrap: true },
        ],
      },
      footer: {
        type: 'box', layout: 'vertical', paddingAll: 'md', spacing: 'sm',
        contents: [
          { type: 'button', action: { type: 'uri', label: '🖥️ 開啟管理後台', uri: adminUrl }, style: 'primary', color: '#1E3A8A', height: 'sm' },
          { type: 'button', action: { type: 'postback', label: '⚠️ 重設活動取號', data: 'ACT=RESET' }, height: 'sm' },
        ],
      },
    },
  };
}

// ── 重設確認卡 ──
function msgResetConfirm() {
  const stats = getStats();
  return {
    type: 'flex', altText: '確認重設活動？',
    contents: {
      type: 'bubble',
      header: headerBox('⚠️ 重設活動確認', '', '#CC0000'),
      body: {
        type: 'box', layout: 'vertical', paddingAll: 'lg',
        contents: [
          { type: 'text', text: '此操作將清除以下資料：', weight: 'bold', size: 'sm', color: '#CC0000' },
          { type: 'text', text: `• 今日已取號：${stats.total} 人\n• 已領贈品：${stats.gifts} 人\n• 所有取號紀錄`, size: 'sm', color: '#555555', margin: 'md', wrap: true },
          { type: 'separator', margin: 'lg' },
          { type: 'text', text: '清除後序號將從 001 重新開始，此操作無法復原。', size: 'xs', color: '#888888', wrap: true, margin: 'md' },
        ],
      },
      footer: {
        type: 'box', layout: 'vertical', paddingAll: 'md', spacing: 'sm',
        contents: [
          { type: 'button', action: { type: 'postback', label: '✅ 確認重設', data: 'ACT=RESET_OK' }, style: 'primary', color: '#CC0000', height: 'sm' },
          { type: 'button', action: { type: 'postback', label: '取消',         data: 'ACT=DASHBOARD' }, height: 'sm' },
        ],
      },
    },
  };
}
