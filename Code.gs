// ============================================================
// 蓮潭8號慈善會｜捐血活動管理系統 v6
// ============================================================

const SHEET = { QUEUE: '取號紀錄', LOG: '操作日誌' };

const COL = {
  NUM:       0,  // A 序號
  HASH:      1,  // B LINE_ID雜湊
  REG_TIME:  2,  // C 取號時間
  DONE_TIME: 3,  // D 捐血完成時間
  GIFT_TIME: 4,  // E 領取贈品時間
  NOTE:      5,  // F 備註
  DATE:      6,  // G 活動日期
};

// ============================================================
// HTTP 入口
// ============================================================

function doPost(e) {
  try {
    const body = JSON.parse(e.postData.contents);
    (body.events || []).forEach(handleEvent);
  } catch (err) {
    console.error('doPost error: ' + err.toString());
  }
  return ContentService
    .createTextOutput(JSON.stringify({ status: 'ok' }))
    .setMimeType(ContentService.MimeType.JSON);
}

function doGet(e) {
  const tmpl     = HtmlService.createTemplateFromFile('gift_verify');
  tmpl.liffId    = prop('LIFF_ID') || '';
  tmpl.eventDate = todayStr();
  return tmpl.evaluate()
    .setTitle('蓮潭8號慈善會 贈品核驗')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL)
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

// ============================================================
// LINE Bot 事件處理
// ============================================================

function handleEvent(event) {
  try {
    const lineId = event.source && event.source.userId;
    if (!lineId) return;
    if (event.type === 'follow')   return handleFollow(event, lineId);
    if (event.type === 'postback') return handlePostback(event, lineId, event.postback.data);
    if (event.type === 'message' && event.message.type === 'text') {
      handleText(event, lineId, event.message.text.trim());
    }
  } catch(err) {
    console.error('handleEvent error: ' + err.toString());
  }
}

function handleFollow(event, lineId) {
  reply(event.replyToken, [msgWelcome()]);
}

function handleText(event, lineId, text) {
  const t = text.toLowerCase();
  if (t === '取號')  return cmdGetNumber(event, lineId);
  if (t === 'vol')   return cmdVolMenu(event, lineId);
  if (t === 'myid')  return reply(event.replyToken, [txt(lineId)]);
  if (t === '領取贈品') return cmdQrGift(event, lineId);
  reply(event.replyToken, [msgWelcome()]);
}

function handlePostback(event, lineId, data) {
  if (data === 'ACT=GET')       return cmdGetNumber(event, lineId);
  if (data === 'ACT=MYNUM')     return cmdMyNumber(event, lineId);
  if (data === 'ACT=DASHBOARD') return cmdDashboard(event, lineId);
  if (data === 'ACT=LIST')      return cmdList(event, lineId);
  if (data === 'ACT=RESET')     return cmdAdminReset(event, lineId);
  if (data === 'ACT=RESET_OK')  return cmdAdminResetConfirmed(event, lineId);
}

// ============================================================
// 指令
// ============================================================

function cmdGetNumber(event, lineId) {
  try {
    const result = getOrCreateNumber(lineId);
    if (result.isNew) {
      logAction(lineId, '取號', result.number);
      reply(event.replyToken, [msgNumberCard(result.number), msgFlowSteps()]);
    } else {
      reply(event.replyToken, [msgAlreadyHas(result.number, result.statusText)]);
    }
  } catch(e) {
    console.error('cmdGetNumber error: ' + e.toString());
    reply(event.replyToken, [txt('取號失敗，請稍後再試。錯誤：' + e.message)]);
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

function cmdQrGift(event, lineId) {
  const rec = findByLineId(lineId);
  if (!rec) {
    return reply(event.replyToken, [
      bubbleSimple('⚠️ 查無取號紀錄', '請先掃入場QR取號後，再至贈品區核驗', '#CC0000')
    ]);
  }
  if (rec.giftCollected) {
    return reply(event.replyToken, [
      bubbleSimple('已領取過', '序號 ' + pad(rec.number) + ' 已於 ' + fmtTime(rec.giftTime) + ' 完成領取\n感謝您的愛心！❤️', '#888888')
    ]);
  }
  const now = new Date();
  updateField(rec.rowIndex, COL.DONE_TIME, now);
  updateField(rec.rowIndex, COL.GIFT_TIME, now);
  logAction(lineId, 'QR核驗完成', rec.number);
  reply(event.replyToken, [msgParticipantVerified(rec.number)]);
}

function cmdAdminReset(event, lineId) {
  if (!checkRole(lineId, 'ADMIN_IDS')) return;
  reply(event.replyToken, [msgResetConfirm()]);
}

function cmdAdminResetConfirmed(event, lineId) {
  if (!checkRole(lineId, 'ADMIN_IDS')) return;
  resetEventData('');
  reply(event.replyToken, [bubbleSimple('✅ 活動已重設', todayStr() + ' 取號紀錄已清除，序號從 001 重新開始', '#006600')]);
}

// ============================================================
// LIFF / 管理後台 伺服器函式
// ============================================================

function verifyAndCollectGift(lineId) {
  if (!lineId) return { status: 'error', msg: '無法取得識別資訊，請重試' };
  const rec = findByLineId(lineId);
  if (!rec) return { status: 'notfound', msg: '查無今日取號紀錄\n請確認是否已掃描入場QR取號' };
  if (rec.giftCollected) return { status: 'already', number: pad(rec.number), time: fmtTime(rec.giftTime) };
  const now = new Date();
  updateField(rec.rowIndex, COL.DONE_TIME, now);
  updateField(rec.rowIndex, COL.GIFT_TIME, now);
  logAction(lineId, 'LIFF核驗完成', rec.number);
  return { status: 'ok', number: pad(rec.number), regTime: fmtTime(rec.regTime), giftTime: fmtTime(now) };
}

function getAdminData() {
  const stats  = getStats();
  const urls   = getQRUrls();
  return {
    stats,
    qr: {
      entry: { label: '① 入場QR（民眾掃→取號）',   url: urls.entry, img: qrImgUrl(urls.entry, 220) },
      gift:  { label: '② 贈品區QR（民眾掃→核驗）', url: urls.gift,  img: qrImgUrl(urls.gift,  220) },
      vol:   { label: '③ 志工選單QR（志工掃）',     url: urls.vol,   img: qrImgUrl(urls.vol,   220) },
    },
  };
}

function resetEventData(eventName) {
  const sheet   = ss().getSheetByName(SHEET.QUEUE);
  const lastRow = sheet.getLastRow();
  if (lastRow > 1) sheet.deleteRows(2, lastRow - 1);
  if (eventName) {
    const s = ss().getSheetByName('活動設定');
    if (s) {
      const data = s.getDataRange().getValues();
      for (let i = 1; i < data.length; i++) {
        if (data[i][0] === '活動名稱') { s.getRange(i + 1, 2).setValue(eventName); break; }
      }
    }
  }
  logAction('admin', '活動重設', 0);
  return { ok: true, date: todayStr() };
}

function getQRUrls() {
  const handle = prop('LINE_BOT_HANDLE') || '@yourbot';
  const liffId = prop('LIFF_ID') || '';
  // 入場QR 建議直接使用 LINE Developers Console 下載的官方 QR Code
  // 此處網址備用（掃描後開啟 Bot 加好友頁面）
  const chatUrl = 'https://line.me/ti/p/' + handle;
  return {
    entry: chatUrl,
    gift:  liffId ? 'https://liff.line.me/' + liffId : '（請先設定 LIFF_ID）',
    vol:   chatUrl,
  };
}

function qrImgUrl(data, size) {
  return 'https://api.qrserver.com/v1/create-qr-code/?size=' + size + 'x' + size + '&data=' + encodeURIComponent(data) + '&margin=8';
}

function pushVolunteerAlert(rec, giftTime) {
  const targets = new Set();
  (prop('VOLUNTEER_IDS') || '').split(',').map(s => s.trim()).filter(Boolean).forEach(id => targets.add(id));
  (prop('ADMIN_IDS')     || '').split(',').map(s => s.trim()).filter(Boolean).forEach(id => targets.add(id));
  const groupId = prop('NOTIFY_GROUP_ID');
  if (groupId) targets.add(groupId);
  targets.forEach(to => push(to, [msgVolGiftAlert(rec, giftTime)]));
}

// ============================================================
// Google Sheets 選單 & 管理側欄
// ============================================================

function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu('🩸 蓮潭8號管理')
    .addItem('📊 開啟管理後台',     'showAdminSidebar')
    .addSeparator()
    .addItem('🔄 重設活動取號',     'showResetDialog')
    .addSeparator()
    .addItem('📋 設定取號捷徑按鈕', 'setupRichMenu')
    .addItem('🗑️ 移除捷徑按鈕',    'deleteRichMenu')
    .addToUi();
}

function showAdminSidebar() {
  const html = HtmlService.createTemplateFromFile('admin')
    .evaluate()
    .setTitle('🩸 蓮潭8號管理後台')
    .setWidth(440);
  SpreadsheetApp.getUi().showSidebar(html);
}

function showResetDialog() {
  const ui  = SpreadsheetApp.getUi();
  const s   = getStats();
  const res = ui.alert('⚠️ 確認重設活動',
    '已取號：' + s.total + ' 人\n已領贈品：' + s.gifts + ' 人\n\n確定清除並從 001 重新開始？',
    ui.ButtonSet.YES_NO);
  if (res === ui.Button.YES) {
    resetEventData('');
    ui.alert('✅ 完成', '活動已重設，序號從 001 重新開始', ui.ButtonSet.OK);
  }
}

// ============================================================
// Rich Menu（圖文選單）設定
// ============================================================

function setupRichMenu() {
  const ui    = SpreadsheetApp.getUi();
  const token = prop('LINE_CHANNEL_ACCESS_TOKEN');

  // ── 1. 建立選單設定（1格全版按鈕）──
  const menuRes = UrlFetchApp.fetch('https://api.line.me/v2/bot/richmenu', {
    method:  'post',
    headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + token },
    payload: JSON.stringify({
      size:        { width: 2500, height: 843 },
      selected:    true,
      name:        '蓮潭8號取號按鈕',
      chatBarText: '📋 點我取號',
      areas: [{
        bounds: { x: 0, y: 0, width: 2500, height: 843 },
        action: { type: 'postback', data: 'ACT=GET', displayText: '取得量血壓序號' },
      }],
    }),
    muteHttpExceptions: true,
  });

  const menuData = JSON.parse(menuRes.getContentText());
  if (!menuData.richMenuId) {
    ui.alert('❌ 建立失敗\n' + menuRes.getContentText());
    return;
  }
  const menuId = menuData.richMenuId;

  // ── 2. 上傳按鈕圖片（自動產生紅底白字）──
  let imgBlob;
  try {
    imgBlob = UrlFetchApp.fetch(
      'https://dummyimage.com/2500x843/C8102E/FFFFFF.png&text=+%E9%BB%9E%E6%AD%A4%E5%8F%96%E5%BE%97%E4%BB%8A%E6%97%A5%E9%87%8F%E8%A1%80%E5%A3%93%E5%BA%8F%E8%99%9F+'
    ).getBlob().setContentType('image/png');
  } catch(e) {
    ui.alert('⚠️ 圖片產生失敗，改用純色圖片');
    imgBlob = makeSolidPng();
  }

  const uploadRes = UrlFetchApp.fetch(
    'https://api-data.line.me/v2/bot/richmenu/' + menuId + '/content',
    {
      method:             'post',
      headers:            { 'Content-Type': 'image/png', 'Authorization': 'Bearer ' + token },
      payload:            imgBlob,
      muteHttpExceptions: true,
    }
  );

  if (uploadRes.getResponseCode() !== 200) {
    ui.alert('⚠️ 圖片上傳失敗（' + uploadRes.getResponseCode() + '），請至 LINE Official Account Manager 手動上傳圖片\nRich Menu ID: ' + menuId);
    return;
  }

  // ── 3. 設為所有用戶的預設選單 ──
  UrlFetchApp.fetch('https://api.line.me/v2/bot/user/all/richmenu/' + menuId, {
    method:             'post',
    headers:            { 'Authorization': 'Bearer ' + token },
    muteHttpExceptions: true,
  });

  // 儲存 ID 供日後刪除
  PropertiesService.getScriptProperties().setProperty('RICH_MENU_ID', menuId);

  ui.alert('✅ 取號捷徑按鈕設定完成！\n\n加好友後聊天室底部會自動出現\n「📋 點我取號」大按鈕\n點一下即可取得量血壓序號');
}

function deleteRichMenu() {
  const ui    = SpreadsheetApp.getUi();
  const token = prop('LINE_CHANNEL_ACCESS_TOKEN');
  const id    = prop('RICH_MENU_ID');

  // 取消預設
  UrlFetchApp.fetch('https://api.line.me/v2/bot/user/all/richmenu', {
    method: 'delete', headers: { 'Authorization': 'Bearer ' + token }, muteHttpExceptions: true,
  });

  // 刪除選單
  if (id) {
    UrlFetchApp.fetch('https://api.line.me/v2/bot/richmenu/' + id, {
      method: 'delete', headers: { 'Authorization': 'Bearer ' + token }, muteHttpExceptions: true,
    });
    PropertiesService.getScriptProperties().deleteProperty('RICH_MENU_ID');
  }

  ui.alert('✅ 取號捷徑按鈕已移除');
}

// 備用：產生純色紅底 PNG Blob
function makeSolidPng() {
  // 最小合法 PNG：1x1 紅色，LINE 會自動 stretch
  const b64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwADhQGAWjR9awAAAABJRU5ErkJggg==';
  return Utilities.newBlob(Utilities.base64Decode(b64), 'image/png', 'rm.png');
}

// ============================================================
// 初始化試算表
// ============================================================

function initSheets() {
  const ss2 = SpreadsheetApp.getActiveSpreadsheet();

  let qSheet = ss2.getSheetByName('取號紀錄');
  if (!qSheet) qSheet = ss2.insertSheet('取號紀錄');
  qSheet.clearContents();
  const qH = ['序號','LINE_ID雜湊(不記名)','取號時間','捐血完成時間','領取贈品時間','備註','活動日期'];
  qSheet.getRange(1,1,1,qH.length).setValues([qH])
    .setBackground('#C8102E').setFontColor('#FFFFFF').setFontWeight('bold');
  qSheet.setFrozenRows(1);
  [60,180,140,140,140,100,100].forEach((w,i) => qSheet.setColumnWidth(i+1, w));

  let sSheet = ss2.getSheetByName('活動設定');
  if (!sSheet) sSheet = ss2.insertSheet('活動設定');
  sSheet.clearContents();
  const settings = [
    ['設定項目','值','說明'],
    ['活動名稱','蓮潭8號慈善會捐血活動',''],
    ['活動地點','高雄市蓮潭',''],
    ['注意事項','請攜帶健保卡',''],
  ];
  sSheet.getRange(1,1,settings.length,3).setValues(settings);
  sSheet.getRange(1,1,1,3).setBackground('#1E3A8A').setFontColor('#FFFFFF').setFontWeight('bold');
  sSheet.setFrozenRows(1);

  let lSheet = ss2.getSheetByName('操作日誌');
  if (!lSheet) lSheet = ss2.insertSheet('操作日誌');
  lSheet.clearContents();
  const lH = ['時間','操作者雜湊','操作類型','序號'];
  lSheet.getRange(1,1,1,lH.length).setValues([lH])
    .setBackground('#555555').setFontColor('#FFFFFF').setFontWeight('bold');
  lSheet.setFrozenRows(1);

  let dSheet = ss2.getSheetByName('儀表板');
  if (!dSheet) dSheet = ss2.insertSheet('儀表板');
  dSheet.clearContents();
  const today = Utilities.formatDate(new Date(), 'Asia/Taipei', 'yyyy-MM-dd');
  const dash = [
    ['📊 活動儀表板','',''],
    ['今日日期',today,''],
    ['','',''],
    ['統計項目','人數','說明'],
    ['已取號','=COUNTIF(取號紀錄!G:G,"'+today+'")','當日取號總人數'],
    ['已領贈品','=COUNTIFS(取號紀錄!G:G,"'+today+'",取號紀錄!E:E,"<>")','已完成領取'],
    ['尚未領取','=COUNTIFS(取號紀錄!G:G,"'+today+'",取號紀錄!E:E,"")','尚未領取贈品'],
    ['','',''],
    ['最新號碼','=IF(COUNTIF(取號紀錄!G:G,"'+today+'")=0,"—",MAXIFS(取號紀錄!A:A,取號紀錄!G:G,"'+today+'"))','今日最新序號'],
    ['領取率(%)','=IFERROR(ROUND(COUNTIFS(取號紀錄!G:G,"'+today+'",取號紀錄!E:E,"<>")/COUNTIF(取號紀錄!G:G,"'+today+'")*100,1),0)',''],
  ];
  dSheet.getRange(1,1,dash.length,3).setValues(dash);
  dSheet.getRange(1,1,1,3).merge()
    .setBackground('#C8102E').setFontColor('#FFFFFF').setFontWeight('bold').setFontSize(16).setHorizontalAlignment('center');
  dSheet.getRange(4,1,1,3).setBackground('#1E3A8A').setFontColor('#FFFFFF').setFontWeight('bold');
  dSheet.setColumnWidths(1,3,180);

  SpreadsheetApp.getUi().alert('✅ 初始化完成！\n已建立：取號紀錄、活動設定、操作日誌、儀表板');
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
function txt(t) { return { type: 'text', text: String(t) }; }

function statusText(rec) {
  return rec.giftCollected ? '已領贈品 🎁' : '已取號 🔢';
}

function progressBar(pct) {
  const f = Math.min(10, Math.round(pct / 10));
  return '█'.repeat(f) + '░'.repeat(10 - f) + ' ' + pct + '%';
}

// ============================================================
// LINE API
// ============================================================

function reply(replyToken, messages) {
  const res = callLine('https://api.line.me/v2/bot/message/reply', {
    replyToken: replyToken,
    messages:   messages.slice(0, 5),
  });
  if (res && res.getResponseCode() !== 200) {
    console.error('reply error ' + res.getResponseCode() + ': ' + res.getContentText());
  }
}

function push(to, messages) {
  callLine('https://api.line.me/v2/bot/message/push', { to: to, messages: messages });
}

function callLine(url, payload) {
  return UrlFetchApp.fetch(url, {
    method:  'post',
    headers: {
      'Content-Type':  'application/json',
      'Authorization': 'Bearer ' + prop('LINE_CHANNEL_ACCESS_TOKEN'),
    },
    payload:             JSON.stringify(payload),
    muteHttpExceptions:  true,
  });
}

// ============================================================
// Flex Message 元件
// ============================================================

function hdr(title, sub, bg) {
  const c = [{ type: 'text', text: title, weight: 'bold', color: '#FFFFFF', size: 'lg' }];
  if (sub) c.push({ type: 'text', text: sub, color: '#DDDDDD', size: 'xs', margin: 'xs' });
  return { type: 'box', layout: 'vertical', backgroundColor: bg, paddingAll: 'md', contents: c };
}

function row(label, value) {
  return {
    type: 'box', layout: 'horizontal', margin: 'sm',
    contents: [
      { type: 'text', text: label, size: 'sm', color: '#777777', flex: 3 },
      { type: 'text', text: value, size: 'sm', weight: 'bold',   flex: 3, align: 'end' },
    ],
  };
}

function btn(label, data, color) {
  return { type: 'button', action: { type: 'postback', label: label, data: data },
           style: 'primary', color: color || '#C8102E', height: 'sm' };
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
// Flex Message 訊息（使用 LINE 安全支援的格式）
// ============================================================

function msgWelcome() {
  return {
    type: 'flex', altText: '歡迎參加蓮潭8號慈善會捐血活動',
    contents: {
      type: 'bubble',
      header: hdr('🩸 蓮潭8號慈善會', '捐血活動報到系統', '#C8102E'),
      body: {
        type: 'box', layout: 'vertical', paddingAll: 'lg',
        contents: [
          { type: 'text', text: '感謝您參與捐血活動！', weight: 'bold', size: 'md' },
          { type: 'text', text: '請點選下方按鈕取得今日量血壓序號',
            size: 'sm', color: '#666666', wrap: true, margin: 'md' },
        ],
      },
      footer: {
        type: 'box', layout: 'vertical', paddingAll: 'md', spacing: 'sm',
        contents: [
          btn('📋 取得量血壓序號', 'ACT=GET'),
          { type: 'button', action: { type: 'postback', label: '🔍 查詢我的序號', data: 'ACT=MYNUM' }, height: 'sm' },
        ],
      },
    },
  };
}

function msgNumberCard(number) {
  return {
    type: 'flex', altText: '量血壓序號：' + pad(number),
    contents: {
      type: 'bubble',
      header: hdr('🩸 蓮潭8號慈善會', '捐血活動量血壓號碼牌', '#C8102E'),
      body: {
        type: 'box', layout: 'vertical', paddingAll: 'xl', alignItems: 'center',
        contents: [
          { type: 'text', text: '今日量血壓序號', size: 'sm', color: '#AAAAAA', align: 'center' },
          { type: 'text', text: pad(number), size: '5xl', weight: 'bold', color: '#C8102E', align: 'center', margin: 'sm' },
          { type: 'text', text: todayStr(), size: 'xs', color: '#BBBBBB', align: 'center', margin: 'xs' },
          { type: 'separator', margin: 'xl' },
          { type: 'text', text: '⚠️ 請截圖保存此號碼', size: 'xs', color: '#999999', align: 'center', margin: 'md' },
          { type: 'text', text: '捐血完成後至贈品區掃描「贈品核驗QR」領取贈品',
            size: 'xs', color: '#C8102E', wrap: true, align: 'center', margin: 'sm', weight: 'bold' },
        ],
      },
    },
  };
}

function msgFlowSteps() {
  const steps = [
    ['1️⃣', '持序號等候叫號量血壓'],
    ['2️⃣', '填寫捐血同意書'],
    ['3️⃣', '進行捐血（約10分鐘）'],
    ['4️⃣', '領取捐血車發放的實體「愛心小卡」'],
    ['5️⃣', '至贈品區掃描「贈品核驗QR」領取贈品'],
  ];
  return {
    type: 'flex', altText: '今日捐血流程',
    contents: {
      type: 'bubble',
      header: hdr('📋 今日捐血流程', '', '#1E3A8A'),
      body: {
        type: 'box', layout: 'vertical', paddingAll: 'lg',
        contents: steps.map(function(s) {
          return {
            type: 'box', layout: 'horizontal', margin: 'sm',
            contents: [
              { type: 'text', text: s[0], flex: 1, size: 'sm' },
              { type: 'text', text: s[1], flex: 6, size: 'sm', color: '#333333', wrap: true },
            ],
          };
        }),
      },
    },
  };
}

function msgVolunteerMenu(stats) {
  const pct = stats.total > 0 ? Math.round(stats.gifts / stats.total * 100) : 0;
  return {
    type: 'flex', altText: '志工選單｜取號' + stats.total + '人',
    contents: {
      type: 'bubble',
      header: hdr('🎛️ 志工選單', stats.date, '#1E3A8A'),
      body: {
        type: 'box', layout: 'vertical', paddingAll: 'lg', spacing: 'sm',
        contents: [
          row('🔢 最新號碼', stats.maxNum ? pad(stats.maxNum) : '—'),
          row('👥 已取號',   stats.total + ' 人'),
          row('🎁 已領贈品', stats.gifts + ' 人'),
          { type: 'separator', margin: 'md' },
          { type: 'text', text: '領取率 ' + progressBar(pct), size: 'xs', color: '#666666', margin: 'sm', wrap: true },
        ],
      },
      footer: {
        type: 'box', layout: 'vertical', paddingAll: 'md', spacing: 'sm',
        contents: [
          btn('📊 完整儀表板', 'ACT=DASHBOARD', '#1E3A8A'),
          btn('📋 今日名單',   'ACT=LIST',      '#555555'),
        ],
      },
    },
  };
}

function msgDashboard(stats) {
  const pct = stats.total > 0 ? Math.round(stats.gifts / stats.total * 100) : 0;
  return {
    type: 'flex', altText: '儀表板：取號' + stats.total + '，領取' + stats.gifts,
    contents: {
      type: 'bubble',
      header: hdr('📊 活動儀表板', stats.date, '#1E3A8A'),
      body: {
        type: 'box', layout: 'vertical', paddingAll: 'lg',
        contents: [
          row('🔢 今日最新號碼', stats.maxNum ? pad(stats.maxNum) : '—'),
          { type: 'separator', margin: 'md' },
          row('👥 已取號',   stats.total + ' 人'),
          row('🎁 已領贈品', stats.gifts + ' 人'),
          row('⏳ 尚未領取', (stats.total - stats.gifts) + ' 人'),
          { type: 'separator', margin: 'md' },
          { type: 'text', text: '領取率 ' + progressBar(pct), size: 'sm', color: '#555555', margin: 'sm', wrap: true },
        ],
      },
    },
  };
}

function msgList(records) {
  if (!records.length) return bubbleSimple('今日名單', '尚無取號紀錄', '#999999');
  const lines = records.map(function(r) {
    return (r.giftCollected ? '🎁' : '🔢') + ' ' + pad(r.number) + '  ' + fmtTime(r.regTime);
  });
  const half = Math.ceil(lines.length / 2);
  return {
    type: 'flex', altText: '今日名單 ' + records.length + ' 人',
    contents: {
      type: 'bubble',
      header: hdr('📋 今日名單', '共 ' + records.length + ' 人', '#1E3A8A'),
      body: {
        type: 'box', layout: 'horizontal', paddingAll: 'lg',
        contents: [
          { type: 'box', layout: 'vertical', flex: 1,
            contents: lines.slice(0, half).map(function(l) {
              return { type: 'text', text: l, size: 'xs', color: '#333333', margin: 'xs' };
            }) },
          { type: 'box', layout: 'vertical', flex: 1,
            contents: lines.slice(half).map(function(l) {
              return { type: 'text', text: l, size: 'xs', color: '#333333', margin: 'xs' };
            }) },
        ],
      },
      footer: {
        type: 'box', layout: 'vertical', paddingAll: 'sm',
        contents: [{ type: 'text', text: '🔢已取號  🎁已領贈品', size: 'xxs', color: '#AAAAAA', align: 'center' }],
      },
    },
  };
}

function msgMyStatus(rec) {
  return {
    type: 'flex', altText: '序號 ' + pad(rec.number) + ' 狀態',
    contents: {
      type: 'bubble',
      header: hdr('🔍 我的取號狀態', '', '#1E3A8A'),
      body: {
        type: 'box', layout: 'vertical', paddingAll: 'lg',
        contents: [
          row('序號',    pad(rec.number)),
          row('狀態',    statusText(rec)),
          row('取號時間', fmtTime(rec.regTime)),
          row('領取贈品', rec.giftCollected ? fmtTime(rec.giftTime) + ' ✅' : '等待中'),
        ],
      },
    },
  };
}

function msgAlreadyHas(number, status) {
  return bubbleSimple('您已取得序號 ' + pad(number), '目前狀態：' + status, '#FF6600');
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
        contents: [btn('📋 立即取號', 'ACT=GET')],
      },
    },
  };
}

function msgParticipantVerified(number) {
  return {
    type: 'flex', altText: '核驗完成，請向志工領取贈品',
    contents: {
      type: 'bubble',
      header: hdr('✅ 核驗完成', '', '#006600'),
      body: {
        type: 'box', layout: 'vertical', paddingAll: 'xl', alignItems: 'center',
        contents: [
          { type: 'text', text: pad(number), size: '5xl', weight: 'bold', color: '#006600', align: 'center' },
          { type: 'separator', margin: 'xl' },
          { type: 'text', text: '🎁 請出示此畫面給志工', size: 'md', color: '#006600', align: 'center', margin: 'lg', weight: 'bold' },
          { type: 'text', text: '並出示捐血車發放的實體愛心小卡\n志工確認後即可領取贈品',
            size: 'sm', color: '#444444', align: 'center', wrap: true, margin: 'sm' },
          { type: 'text', text: '蓮潭8號慈善會感謝您的愛心 ❤️',
            size: 'xxs', color: '#AAAAAA', align: 'center', margin: 'lg' },
        ],
      },
    },
  };
}

function msgVolGiftAlert(rec, giftTime) {
  const t = fmtTime(giftTime || new Date());
  return {
    type: 'flex',
    altText: '🔔 贈品核驗通知｜號碼牌 ' + pad(rec.number) + '｜' + t,
    contents: {
      type: 'bubble',
      header: hdr('🔔 贈品核驗通知', '請核對實體愛心小卡後發贈品', '#006600'),
      body: {
        type: 'box', layout: 'vertical', paddingAll: 'lg', spacing: 'md',
        contents: [
          { type: 'text', text: '✅ 核驗通過', weight: 'bold', size: 'xl', color: '#006600', align: 'center' },
          { type: 'text', text: '號碼牌號碼', size: 'xs', color: '#888888', align: 'center' },
          { type: 'text', text: pad(rec.number), size: '5xl', weight: 'bold', color: '#006600', align: 'center' },
          { type: 'text', text: '核驗時間 ' + t, size: 'xs', color: '#888888', align: 'center' },
          { type: 'separator', margin: 'md' },
          row('📋 取號時間', fmtTime(rec.regTime)),
          row('🕐 核驗時間', t),
          { type: 'separator', margin: 'md' },
          { type: 'box', layout: 'vertical', backgroundColor: '#FFFBE6', paddingAll: 'md',
            contents: [
              { type: 'text', text: '⚠️ 雙重防偽確認', size: 'xs', weight: 'bold', color: '#B8860B' },
              { type: 'text', text: '① 實體愛心小卡有色筆劃線', size: 'xs', color: '#555555', margin: 'xs', wrap: true },
              { type: 'text', text: '② 號碼與後端紀錄吻合', size: 'xs', color: '#555555', margin: 'xs', wrap: true },
            ] },
        ],
      },
    },
  };
}

function msgResetConfirm() {
  const s = getStats();
  return {
    type: 'flex', altText: '確認重設活動？',
    contents: {
      type: 'bubble',
      header: hdr('⚠️ 重設活動確認', '', '#CC0000'),
      body: {
        type: 'box', layout: 'vertical', paddingAll: 'lg',
        contents: [
          { type: 'text', text: '將清除以下資料：', weight: 'bold', size: 'sm', color: '#CC0000' },
          { type: 'text', text: '• 已取號：' + s.total + ' 人\n• 已領贈品：' + s.gifts + ' 人\n• 所有取號紀錄',
            size: 'sm', color: '#555555', margin: 'md', wrap: true },
          { type: 'separator', margin: 'lg' },
          { type: 'text', text: '清除後序號從 001 重新開始，無法復原。',
            size: 'xs', color: '#888888', wrap: true, margin: 'md' },
        ],
      },
      footer: {
        type: 'box', layout: 'vertical', paddingAll: 'md', spacing: 'sm',
        contents: [
          btn('✅ 確認重設', 'ACT=RESET_OK', '#CC0000'),
          { type: 'button', action: { type: 'postback', label: '取消', data: 'ACT=DASHBOARD' }, height: 'sm' },
        ],
      },
    },
  };
}
