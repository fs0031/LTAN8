// ============================================================
// 蓮潭8號慈善會｜捐血活動管理系統 v4
// ============================================================
// LINE Bot (doPost) ── 入場取號
// LIFF Web App (doGet) ── 贈品核驗（直接寫 Sheets，不走 Bot 訊息）
// ============================================================

const SHEET = { QUEUE: '取號紀錄', SETTING: '活動設定', LOG: '操作日誌' };

const COL = {
  NUM: 0, HASH: 1, REG_TIME: 2, BP_TIME: 3,
  DONE_TIME: 4, GIFT_TIME: 5, NOTE: 6, DATE: 7,
};

// ============================================================
// HTTP 入口
// ============================================================

// LINE Bot Webhook（入場取號流程）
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

// LIFF Web App（贈品核驗頁面）
function doGet(e) {
  const tmpl = HtmlService.createTemplateFromFile('gift_verify');
  tmpl.liffId   = prop('LIFF_ID')       || '';
  tmpl.eventDate = todayStr();
  return tmpl.evaluate()
    .setTitle('蓮潭8號慈善會 贈品核驗')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL)
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

// ============================================================
// LINE Bot 事件處理（僅處理入場取號）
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

// QR 觸發文字（由 URL 自動帶入，使用者不手動輸入）
function handleQrText(event, lineId, text) {
  if (text === '取號') return cmdGetNumber(event, lineId);
  if (text === 'VOL')  return cmdVolMenu(event, lineId);

  // 量血壓QR：BP001、BP002…（印在號碼卡的QR內，志工掃）
  const bpM = text.match(/^BP(\d+)$/i);
  if (bpM) return cmdBpByQR(event, lineId, +bpM[1]);

  reply(event.replyToken, [msgWelcome()]);
}

// Postback 按鈕
function handlePostback(event, lineId, data) {
  if (data === 'ACT=GET')       return cmdGetNumber(event, lineId);
  if (data === 'ACT=MYNUM')     return cmdMyNumber(event, lineId);
  if (data === 'ACT=DASHBOARD') return cmdDashboard(event, lineId);
  if (data === 'ACT=LIST')      return cmdList(event, lineId);
  if (data === 'ACT=RESET')     return cmdAdminReset(event, lineId);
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

// 量血壓QR（志工掃號碼卡上的QR記錄）
function cmdBpByQR(event, lineId, number) {
  if (!isStaff(lineId)) {
    return reply(event.replyToken, [
      bubbleSimple('⚠️ 權限不足', '此QR僅供志工掃描使用', '#CC0000')
    ]);
  }
  const rec = findByNumber(number);
  if (!rec) {
    return reply(event.replyToken, [
      bubbleSimple('查無資料', `序號 ${pad(number)} 今日無取號紀錄`, '#CC0000')
    ]);
  }
  if (rec.bpDone) {
    return reply(event.replyToken, [
      bubbleSimple('已記錄', `序號 ${pad(number)}\n量血壓已於 ${fmtTime(rec.bpTime)} 記錄`, '#FF6600')
    ]);
  }
  updateField(rec.rowIndex, COL.BP_TIME, new Date());
  logAction(lineId, '量血壓完成(QR)', number);
  reply(event.replyToken, [msgBpConfirmed(number)]);
}

// 志工選單QR（志工掃）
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

function cmdAdminReset(event, lineId) {
  if (!checkRole(lineId, 'ADMIN_IDS')) return;
  const sheet = ss().getSheetByName(SHEET.QUEUE);
  const last  = sheet.getLastRow();
  if (last > 1) sheet.deleteRows(2, last - 1);
  logAction(lineId, '重置資料', 0);
  reply(event.replyToken, [bubbleSimple('⚠️ 已重置', `${todayStr()} 資料已清除`, '#CC0000')]);
}

// ============================================================
// LIFF 呼叫的伺服器端函式（贈品核驗，直接寫 Sheets）
// ============================================================

// gift_verify.html 透過 google.script.run 呼叫此函式
function verifyAndCollectGift(lineId) {
  if (!lineId) return { status: 'error', msg: '無法取得識別資訊，請重試' };

  const rec = findByLineId(lineId);

  if (!rec) {
    return { status: 'notfound', msg: '查無今日取號紀錄\n請確認是否已於入場時掃描取號QR' };
  }
  if (rec.giftCollected) {
    return {
      status: 'already',
      number: pad(rec.number),
      time:   fmtTime(rec.giftTime),
      msg:    `序號 ${pad(rec.number)} 已於 ${fmtTime(rec.giftTime)} 完成領取`,
    };
  }

  // 核驗通過：同時寫入捐血完成＋領取贈品時間
  const now = new Date();
  updateField(rec.rowIndex, COL.DONE_TIME, now);
  updateField(rec.rowIndex, COL.GIFT_TIME, now);
  logAction(lineId, 'LIFF核驗完成', rec.number);

  // 推播通知給志工（由後端主動呼叫，非 Bot 回應使用者訊息）
  pushVolunteerAlert(rec);

  return {
    status: 'ok',
    number:   pad(rec.number),
    regTime:  fmtTime(rec.regTime),
    bpTime:   rec.bpDone ? fmtTime(rec.bpTime) : '未記錄',
    giftTime: fmtTime(now),
  };
}

// 志工推播（後端主動，不佔 Bot 訊息回應額度）
function pushVolunteerAlert(rec) {
  const targets = new Set();
  (prop('VOLUNTEER_IDS') || '').split(',').map(s => s.trim()).filter(Boolean).forEach(id => targets.add(id));
  (prop('ADMIN_IDS')     || '').split(',').map(s => s.trim()).filter(Boolean).forEach(id => targets.add(id));
  const groupId = prop('NOTIFY_GROUP_ID');
  if (groupId) targets.add(groupId);
  targets.forEach(to => push(to, [msgVolGiftAlert(rec)]));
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
  sheet.appendRow([n, hash, new Date(), '', '', '', '', today]);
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
    bpTime:        row[COL.BP_TIME],
    doneTime:      row[COL.DONE_TIME],
    giftTime:      row[COL.GIFT_TIME],
    bpDone:        !!row[COL.BP_TIME],
    donated:       !!row[COL.DONE_TIME],
    giftCollected: !!row[COL.GIFT_TIME],
  };
}

function updateField(rowIndex, colIndex, value) {
  sheetQueue().getRange(rowIndex, colIndex + 1).setValue(value);
}

function getStats() {
  const data  = sheetQueue().getDataRange().getValues();
  const today = todayStr();
  let total = 0, bp = 0, done = 0, gifts = 0, maxNum = 0;
  for (let i = 1; i < data.length; i++) {
    if (data[i][COL.DATE] !== today) continue;
    total++;
    if (data[i][COL.BP_TIME])   bp++;
    if (data[i][COL.DONE_TIME]) done++;
    if (data[i][COL.GIFT_TIME]) gifts++;
    if (data[i][COL.NUM] > maxNum) maxNum = data[i][COL.NUM];
  }
  return { total, bp, done, gifts, maxNum, date: today };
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
// 工具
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

function pad(n)  { return String(n).padStart(3, '0'); }
function txt(t)  { return { type: 'text', text: t }; }

function statusText(rec) {
  if (rec.giftCollected) return '已領贈品 🎁';
  if (rec.bpDone)        return '已量血壓 💉';
  return '已取號 🔢';
}

function bpQrUrl(number) {
  const handle = prop('LINE_BOT_HANDLE') || '';
  return `https://line.me/R/oaMessage/${handle}?text=BP${pad(number)}`;
}

function qrImgUrl(data, size) {
  return `https://api.qrserver.com/v1/create-qr-code/?size=${size}x${size}&data=${encodeURIComponent(data)}`;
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
    headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + prop('LINE_CHANNEL_ACCESS_TOKEN') },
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
  return { type: 'button', action: { type: 'postback', label, data }, style: 'primary', color: color || '#C8102E', height: 'sm' };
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

function progressBar(pct) {
  const f = Math.round(pct / 10);
  return '█'.repeat(f) + '░'.repeat(10 - f) + ` ${pct}%`;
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

function msgNumberCard(number) {
  const bpUrl = bpQrUrl(number);
  const qr    = qrImgUrl(bpUrl, 120);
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
            contents: [{ type: 'box', layout: 'vertical', height: '12px', backgroundColor: '#FFFFFF', cornerRadius: '12px 12px 0px 0px', contents: [] }],
          },
        ],
      },
      body: {
        type: 'box', layout: 'vertical', paddingAll: 'none', backgroundColor: '#FFFFFF',
        contents: [
          {
            type: 'box', layout: 'vertical', paddingTop: 'lg', paddingBottom: 'md', paddingStart: 'xl', paddingEnd: 'xl', alignItems: 'center',
            contents: [
              { type: 'text', text: '今日量血壓序號', size: 'xs', color: '#AAAAAA', align: 'center' },
              { type: 'text', text: pad(number), size: '5xl', weight: 'bold', color: '#C8102E', align: 'center', margin: 'xs' },
              { type: 'text', text: todayStr(), size: 'xs', color: '#CCCCCC', align: 'center', margin: 'xs' },
            ],
          },
          { type: 'separator' },
          // 量血壓QR：志工掃，民眾請勿自行掃
          {
            type: 'box', layout: 'horizontal', paddingAll: 'lg', backgroundColor: '#F8F8F8',
            contents: [
              {
                type: 'box', layout: 'vertical', flex: 0, justifyContent: 'center',
                contents: [{ type: 'image', url: qr, size: '100px', aspectMode: 'fit', action: { type: 'uri', label: 'QR', uri: bpUrl } }],
              },
              {
                type: 'box', layout: 'vertical', flex: 1, paddingStart: 'md', justifyContent: 'center',
                contents: [
                  { type: 'text', text: '📌 志工專用', size: 'xs', color: '#C8102E', weight: 'bold' },
                  { type: 'text', text: '量血壓完成後請掃此QR記錄', size: 'xs', color: '#555555', wrap: true, margin: 'xs' },
                  { type: 'text', text: '⚠️ 民眾請勿自行掃描', size: 'xxs', color: '#AAAAAA', margin: 'sm', wrap: true },
                ],
              },
            ],
          },
        ],
      },
      footer: {
        type: 'box', layout: 'vertical', backgroundColor: '#FFF0F0',
        paddingTop: 'md', paddingBottom: 'md', paddingStart: 'xl', paddingEnd: 'xl',
        contents: [
          {
            type: 'box', layout: 'horizontal',
            contents: [
              { type: 'text', text: '💡', size: 'sm', flex: 0 },
              { type: 'text', text: ' 捐血完成後，至贈品區掃描「贈品核驗QR」領取贈品', size: 'xs', color: '#C8102E', wrap: true, flex: 1, weight: 'bold' },
            ],
          },
        ],
      },
      styles: { header: { separator: false }, footer: { separator: true } },
    },
  };
}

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

function msgBpConfirmed(number) {
  return {
    type: 'flex', altText: `序號 ${pad(number)} 量血壓完成`,
    contents: {
      type: 'bubble',
      body: {
        type: 'box', layout: 'vertical', paddingAll: 'xl', alignItems: 'center', backgroundColor: '#F0FFF4',
        contents: [
          { type: 'text', text: '✅ 量血壓完成', weight: 'bold', size: 'xl', color: '#006600', align: 'center' },
          { type: 'text', text: pad(number), size: '5xl', weight: 'bold', color: '#006600', align: 'center', margin: 'md' },
          { type: 'separator', margin: 'lg' },
          { type: 'text', text: fmtTime(new Date()) + ' 已記錄', size: 'sm', color: '#888888', align: 'center', margin: 'md' },
        ],
      },
    },
  };
}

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
          statRow('🔢 最新號碼',   pad(stats.maxNum) || '—'),
          statRow('👥 已取號',     `${stats.total} 人`),
          statRow('💉 量血壓完成', `${stats.bp} 人`),
          statRow('🎁 已領贈品',   `${stats.gifts} 人`),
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
          statRow('👥 已取號',     `${stats.total} 人`),
          statRow('💉 量血壓完成', `${stats.bp} 人`),
          statRow('🎁 已領贈品',   `${stats.gifts} 人`),
          { type: 'separator', margin: 'md' },
          { type: 'text', text: `領取率 ${progressBar(pct)}`, size: 'sm', color: '#555555', margin: 'sm', wrap: true },
        ],
      },
    },
  };
}

function msgList(records) {
  if (!records.length) return bubbleSimple('今日名單', '尚無取號紀錄', '#999999');
  const lines = records.map(r => `${r.giftCollected ? '🎁' : r.bpDone ? '💉' : '🔢'} ${pad(r.number)}  ${fmtTime(r.regTime)}`);
  const half  = Math.ceil(lines.length / 2);
  return {
    type: 'flex', altText: `今日名單 ${records.length} 人`,
    contents: {
      type: 'bubble',
      header: headerBox('📋 今日名單', `共 ${records.length} 人`, '#1E3A8A'),
      body: {
        type: 'box', layout: 'horizontal', paddingAll: 'lg',
        contents: [
          { type: 'box', layout: 'vertical', flex: 1, contents: lines.slice(0, half).map(l => ({ type: 'text', text: l, size: 'xs', color: '#333333', margin: 'xs' })) },
          { type: 'box', layout: 'vertical', flex: 1, contents: lines.slice(half).map(l => ({ type: 'text', text: l, size: 'xs', color: '#333333', margin: 'xs' })) },
        ],
      },
      footer: {
        type: 'box', layout: 'vertical', paddingAll: 'sm',
        contents: [{ type: 'text', text: '🔢取號  💉量血壓  🎁已領', size: 'xxs', color: '#AAAAAA', align: 'center' }],
      },
    },
  };
}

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
          statRow('量血壓',  rec.bpDone ? fmtTime(rec.bpTime) + ' ✅' : '等待中'),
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

// 志工大通知（後端 push，非 Bot 回應）
function msgVolGiftAlert(rec) {
  const now = Utilities.formatDate(new Date(), 'Asia/Taipei', 'HH:mm:ss');
  return {
    type: 'flex',
    altText: `🔔 贈品核驗通知｜序號 ${pad(rec.number)}`,
    contents: {
      type: 'bubble', size: 'mega',
      header: {
        type: 'box', layout: 'vertical', backgroundColor: '#006600', paddingAll: 'lg',
        contents: [
          { type: 'text', text: '🔔 贈品核驗通知', color: '#FFFFFF', weight: 'bold', size: 'xl' },
          { type: 'text', text: '請核對實體愛心小卡（色筆劃線）後發贈品', color: '#CCFFCC', size: 'sm', margin: 'xs', wrap: true },
        ],
      },
      body: {
        type: 'box', layout: 'vertical', paddingAll: 'lg', spacing: 'md',
        contents: [
          {
            type: 'box', layout: 'vertical', backgroundColor: '#F0FFF4', cornerRadius: 'md', paddingAll: 'lg', alignItems: 'center',
            contents: [
              { type: 'text', text: '✅ 核驗通過', weight: 'bold', size: 'xl', color: '#006600', align: 'center' },
              { type: 'text', text: pad(rec.number), size: '5xl', weight: 'bold', color: '#006600', align: 'center', margin: 'sm' },
              { type: 'text', text: `核驗時間 ${now}`, size: 'xs', color: '#888888', align: 'center', margin: 'xs' },
            ],
          },
          { type: 'separator' },
          {
            type: 'box', layout: 'vertical',
            contents: [
              { type: 'text', text: '▼ 後端紀錄（對照實體愛心小卡）', size: 'xs', color: '#C8102E', weight: 'bold', margin: 'sm', wrap: true },
              statRow('📋 取號時間', fmtTime(rec.regTime)),
              statRow('💉 量血壓',  rec.bpDone ? fmtTime(rec.bpTime) + ' ✅' : '未記錄 ⚠️'),
              statRow('🕐 核驗時間', now),
            ],
          },
          { type: 'separator' },
          {
            type: 'box', layout: 'vertical', backgroundColor: '#FFFBE6', cornerRadius: 'sm', paddingAll: 'md',
            contents: [
              { type: 'text', text: '⚠️ 雙重防偽確認', size: 'xs', weight: 'bold', color: '#B8860B' },
              { type: 'text', text: '① 實體愛心小卡有捐血車色筆劃線', size: 'xs', color: '#555555', margin: 'xs', wrap: true },
              { type: 'text', text: '② 取號時間與紀錄吻合', size: 'xs', color: '#555555', margin: 'xs', wrap: true },
            ],
          },
        ],
      },
    },
  };
}
