// ============================================================
// 蓮潭8號慈善會｜捐血活動管理系統
// LINE Bot + Google Apps Script + Google Sheets
// ============================================================
// 架構說明：
//   取號QR → LINE Bot取號 → 量血壓排隊 → 捐血完成打卡
//   → 志工輸入序號核驗 → 發放贈品 → 全程統計儀表板
// ============================================================

// ---------- 常數定義 ----------
const SHEET = {
  QUEUE: '取號紀錄',
  SETTING: '活動設定',
  LOG: '操作日誌',
};

// 欄位索引（取號紀錄，0-based）
const COL = {
  NUM:       0,  // A: 序號
  HASH:      1,  // B: LINE_ID雜湊（不記名）
  REG_TIME:  2,  // C: 取號時間
  BP_TIME:   3,  // D: 量血壓時間
  DONE_TIME: 4,  // E: 捐血完成時間
  GIFT_TIME: 5,  // F: 領取贈品時間
  NOTE:      6,  // G: 備註
  DATE:      7,  // H: 活動日期
};

// ============================================================
// LINE Webhook 入口
// ============================================================

function doPost(e) {
  try {
    const body = JSON.parse(e.postData.contents);
    (body.events || []).forEach(handleEvent);
  } catch (err) {
    console.error('doPost error:', err.toString());
  }
  return ContentService
    .createTextOutput(JSON.stringify({ status: 'ok' }))
    .setMimeType(ContentService.MimeType.JSON);
}

function handleEvent(event) {
  const lineId = event.source && event.source.userId;
  if (!lineId) return;

  if (event.type === 'follow') {
    handleFollow(event, lineId);
  } else if (event.type === 'message' && event.message.type === 'text') {
    handleText(event, lineId, event.message.text.trim());
  } else if (event.type === 'postback') {
    handlePostback(event, lineId, event.postback.data);
  }
}

// ============================================================
// 事件處理器
// ============================================================

function handleFollow(event, lineId) {
  reply(event.replyToken, [msgWelcome()]);
}

function handleText(event, lineId, text) {
  const isVol   = checkRole(lineId, 'VOLUNTEER_IDS') || checkRole(lineId, 'ADMIN_IDS');
  const isAdmin = checkRole(lineId, 'ADMIN_IDS');

  // ── 一般民眾指令 ──
  if (text === '取號' || text === '取號碼' || text === '1') {
    return cmdGetNumber(event, lineId);
  }
  if (text === '我的號碼' || text === '查號' || text === '2') {
    return cmdMyNumber(event, lineId);
  }
  if (text === '完成捐血' || text === '我已捐血' || text === '3') {
    return cmdDonationDone(event, lineId);
  }

  // ── 志工 / 管理員指令（以 # 開頭）──
  if (isVol || isAdmin) {
    const checkM = text.match(/^#check\s+(\d+)$/i);
    if (checkM) return cmdVolCheck(event, lineId, +checkM[1]);

    const bpM = text.match(/^#bp\s+(\d+)$/i);
    if (bpM) return cmdMarkBP(event, lineId, +bpM[1]);

    const giftM = text.match(/^#gift\s+(\d+)$/i);
    if (giftM) return cmdGiveGift(event, lineId, +giftM[1]);

    if (text === '#dashboard' || text === '#儀表板' || text === '#d') {
      return cmdDashboard(event, lineId);
    }
    if (text === '#list' || text === '#名單') {
      return cmdList(event, lineId);
    }
    if (text === '#help' || text === '#說明') {
      return reply(event.replyToken, [msgHelp(true)]);
    }
  }

  // ── 管理員專屬 ──
  if (isAdmin) {
    if (text === '#reset') return cmdAdminReset(event, lineId);

    const addVolM = text.match(/^#addvol\s+(U[0-9a-f]{32})$/i);
    if (addVolM) return cmdAddVolunteer(event, lineId, addVolM[1]);

    const delVolM = text.match(/^#delvol\s+(U[0-9a-f]{32})$/i);
    if (delVolM) return cmdDelVolunteer(event, lineId, delVolM[1]);

    if (text === '#myid') {
      return reply(event.replyToken, [{ type: 'text', text: `您的 LINE ID：\n${lineId}` }]);
    }
  }

  reply(event.replyToken, [msgHelp(isVol || isAdmin)]);
}

function handlePostback(event, lineId, data) {
  if (data === 'ACT=GET')    return cmdGetNumber(event, lineId);
  if (data === 'ACT=MYNUM')  return cmdMyNumber(event, lineId);
  if (data === 'ACT=DONE')   return cmdDonationDone(event, lineId);

  const giftM = data.match(/^ACT=GIFT&N=(\d+)$/);
  if (giftM) return cmdGiveGift(event, lineId, +giftM[1]);
}

// ============================================================
// 業務指令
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

function cmdDonationDone(event, lineId) {
  const rec = findByLineId(lineId);
  if (!rec) return reply(event.replyToken, [msgNoNumber()]);
  if (rec.giftCollected) return reply(event.replyToken, [txt(`序號 ${pad(rec.number)} 已完成全部流程，感謝您的愛心！❤️`)]);
  if (rec.donated) return reply(event.replyToken, [msgDoneDone(rec.number)]);

  updateField(rec.rowIndex, COL.DONE_TIME, new Date());
  logAction(lineId, '捐血完成', rec.number);
  reply(event.replyToken, [msgDonationCompleted(rec.number)]);
}

function cmdVolCheck(event, lineId, number) {
  const rec = findByNumber(number);
  if (!rec) return reply(event.replyToken, [bubbleSimple('查詢結果', `序號 ${pad(number)} 不存在`, '#CC0000')]);
  reply(event.replyToken, [msgRecordDetail(rec, true)]);
}

function cmdMarkBP(event, lineId, number) {
  const rec = findByNumber(number);
  if (!rec) return reply(event.replyToken, [bubbleSimple('錯誤', `序號 ${pad(number)} 不存在`, '#CC0000')]);
  if (rec.bpDone) return reply(event.replyToken, [bubbleSimple('已記錄', `序號 ${pad(number)} 量血壓已記錄過`, '#FF6600')]);

  updateField(rec.rowIndex, COL.BP_TIME, new Date());
  logAction(lineId, '量血壓完成', number);
  reply(event.replyToken, [bubbleSimple('✅ 量血壓完成', `序號 ${pad(number)} 已記錄`, '#006600')]);
}

function cmdGiveGift(event, lineId, number) {
  const rec = findByNumber(number);
  if (!rec) return reply(event.replyToken, [bubbleSimple('錯誤', `序號 ${pad(number)} 不存在`, '#CC0000')]);
  if (!rec.donated) {
    return reply(event.replyToken, [
      bubbleSimple('⚠️ 尚未確認捐血', `序號 ${pad(number)} 尚未按「完成捐血」\n請確認捐血者操作後再試`, '#FF6600')
    ]);
  }
  if (rec.giftCollected) {
    return reply(event.replyToken, [
      bubbleSimple('已領過', `序號 ${pad(number)} 已於 ${fmtTime(rec.giftTime)} 領取贈品`, '#FF6600')
    ]);
  }

  updateField(rec.rowIndex, COL.GIFT_TIME, new Date());
  logAction(lineId, '發放贈品', number);
  reply(event.replyToken, [msgGiftApproved(number)]);
}

function cmdDashboard(event, lineId) {
  reply(event.replyToken, [msgDashboard(getStats())]);
}

function cmdList(event, lineId) {
  reply(event.replyToken, [msgList(getTodayRecords())]);
}

function cmdAdminReset(event, lineId) {
  if (!checkRole(lineId, 'ADMIN_IDS')) return;
  const sheet = ss().getSheetByName(SHEET.QUEUE);
  const lastRow = sheet.getLastRow();
  if (lastRow > 1) sheet.deleteRows(2, lastRow - 1);
  logAction(lineId, '重置資料', 0);
  reply(event.replyToken, [bubbleSimple('⚠️ 資料已重置', `${todayStr()} 的取號紀錄已清除`, '#CC0000')]);
}

function cmdAddVolunteer(event, lineId, targetId) {
  const prop = PropertiesService.getScriptProperties();
  const current = (prop.getProperty('VOLUNTEER_IDS') || '').split(',').filter(Boolean);
  if (!current.includes(targetId)) {
    current.push(targetId);
    prop.setProperty('VOLUNTEER_IDS', current.join(','));
  }
  reply(event.replyToken, [txt(`志工已新增：${targetId.substring(0, 8)}…`)]);
}

function cmdDelVolunteer(event, lineId, targetId) {
  const prop = PropertiesService.getScriptProperties();
  const current = (prop.getProperty('VOLUNTEER_IDS') || '').split(',').filter(id => id !== targetId);
  prop.setProperty('VOLUNTEER_IDS', current.join(','));
  reply(event.replyToken, [txt(`志工已移除：${targetId.substring(0, 8)}…`)]);
}

// ============================================================
// 資料層（Google Sheets）
// ============================================================

function ss() {
  return SpreadsheetApp.openById(prop('SPREADSHEET_ID'));
}

function sheetQueue() { return ss().getSheetByName(SHEET.QUEUE); }
function sheetLog()   { return ss().getSheetByName(SHEET.LOG); }

function getOrCreateNumber(lineId) {
  const hash = hashId(lineId);
  const sheet = sheetQueue();
  const data  = sheet.getDataRange().getValues();
  const today = todayStr();

  for (let i = 1; i < data.length; i++) {
    if (data[i][COL.HASH] === hash && data[i][COL.DATE] === today) {
      const rec = parseRow(data[i], i + 1);
      return { isNew: false, number: rec.number, statusText: statusText(rec) };
    }
  }

  const nextNum = nextNumber(data, today);
  sheet.appendRow([nextNum, hash, new Date(), '', '', '', '', today]);
  return { isNew: true, number: nextNum };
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
    number:       row[COL.NUM],
    hash:         row[COL.HASH],
    regTime:      row[COL.REG_TIME],
    bpTime:       row[COL.BP_TIME],
    doneTime:     row[COL.DONE_TIME],
    giftTime:     row[COL.GIFT_TIME],
    bpDone:       !!row[COL.BP_TIME],
    donated:      !!row[COL.DONE_TIME],
    giftCollected:!!row[COL.GIFT_TIME],
  };
}

function updateField(rowIndex, colIndex, value) {
  sheetQueue().getRange(rowIndex, colIndex + 1).setValue(value);
}

function getStats() {
  const data  = sheetQueue().getDataRange().getValues();
  const today = todayStr();
  let total = 0, bp = 0, donated = 0, gifts = 0, maxNum = 0;
  for (let i = 1; i < data.length; i++) {
    if (data[i][COL.DATE] !== today) continue;
    total++;
    if (data[i][COL.BP_TIME])   bp++;
    if (data[i][COL.DONE_TIME]) donated++;
    if (data[i][COL.GIFT_TIME]) gifts++;
    if (data[i][COL.NUM] > maxNum) maxNum = data[i][COL.NUM];
  }
  return { total, bp, donated, gifts, maxNum, date: today };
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
  if (!s) return;
  s.appendRow([new Date(), hashId(lineId).substring(0, 8), action, number]);
}

// ============================================================
// 工具函式
// ============================================================

function prop(key) {
  return PropertiesService.getScriptProperties().getProperty(key);
}

function hashId(lineId) {
  const secret = prop('LINE_CHANNEL_SECRET') || 'default_secret';
  const bytes  = Utilities.computeDigest(
    Utilities.DigestAlgorithm.SHA_256,
    lineId + secret
  );
  return bytes.map(b => ('0' + (b & 0xFF).toString(16)).slice(-2)).join('').substring(0, 20);
}

function checkRole(lineId, propKey) {
  const ids = (prop(propKey) || '').split(',').map(s => s.trim()).filter(Boolean);
  return ids.includes(lineId);
}

function todayStr() {
  return Utilities.formatDate(new Date(), 'Asia/Taipei', 'yyyy-MM-dd');
}

function fmtTime(d) {
  if (!d) return '—';
  return Utilities.formatDate(new Date(d), 'Asia/Taipei', 'HH:mm');
}

function pad(n) {
  return String(n).padStart(3, '0');
}

function txt(t) {
  return { type: 'text', text: t };
}

function statusText(rec) {
  if (rec.giftCollected) return '已領贈品 🎁';
  if (rec.donated)       return '已捐血 🩸';
  if (rec.bpDone)        return '已量血壓 💉';
  return '已取號 🔢';
}

// ============================================================
// LINE API
// ============================================================

function reply(replyToken, messages) {
  callLine('https://api.line.me/v2/bot/message/reply', {
    replyToken,
    messages: messages.slice(0, 5),
  });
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
// Flex Message 組件庫
// ============================================================

function msgWelcome() {
  return {
    type: 'flex', altText: '歡迎參加蓮潭8號慈善會捐血活動',
    contents: {
      type: 'bubble',
      header: headerBox('🩸 蓮潭8號慈善會', '捐血活動報到系統', '#C8102E'),
      body: {
        type: 'box', layout: 'vertical', paddingAll: 'lg',
        contents: [
          { type: 'text', text: '感謝您參與捐血活動！', weight: 'bold', size: 'md' },
          { type: 'text', text: '請點選下方按鈕取得今日量血壓序號\n（每人限取一次）', size: 'sm', color: '#666666', wrap: true, margin: 'md' },
        ],
      },
      footer: {
        type: 'box', layout: 'vertical', paddingAll: 'md',
        contents: [
          primaryBtn('📋 取得量血壓序號', 'ACT=GET'),
          { type: 'button', action: { type: 'postback', label: '🔍 查詢我的號碼', data: 'ACT=MYNUM' }, height: 'sm', margin: 'sm' },
        ],
      },
    },
  };
}

function msgNumberCard(number) {
  return {
    type: 'flex', altText: `您的量血壓序號：${pad(number)}`,
    contents: {
      type: 'bubble',
      header: headerBox('✅ 取號成功', '', '#006600'),
      body: {
        type: 'box', layout: 'vertical', paddingAll: 'xl', alignItems: 'center',
        contents: [
          { type: 'text', text: '今日量血壓序號', size: 'sm', color: '#999999', align: 'center' },
          { type: 'text', text: pad(number), size: '5xl', weight: 'bold', color: '#C8102E', align: 'center', margin: 'sm' },
          { type: 'separator', margin: 'md' },
          { type: 'text', text: todayStr(), size: 'xs', color: '#AAAAAA', align: 'center', margin: 'sm' },
          { type: 'text', text: '⚠️ 請截圖保存此號碼', size: 'xs', color: '#888888', align: 'center', margin: 'xs' },
        ],
      },
      footer: {
        type: 'box', layout: 'vertical', paddingAll: 'md',
        contents: [
          { type: 'button', action: { type: 'postback', label: '✅ 捐血完成，領取贈品', data: 'ACT=DONE' }, style: 'primary', color: '#006600', height: 'sm' },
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
    ['4️⃣', '捐血完成→點「捐血完成，領取贈品」'],
    ['5️⃣', '至贈品區出示 LINE 通知領取贈品'],
  ];
  return {
    type: 'flex', altText: '捐血流程說明',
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

function msgAlreadyHas(number, status) {
  return bubbleSimple(
    `您已取得序號 ${pad(number)}`,
    `目前狀態：${status}\n如需查看詳細狀態，請輸入「我的號碼」`,
    '#FF6600'
  );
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
          { type: 'text', text: '您今日尚未取得序號\n請點下方按鈕取號', size: 'sm', color: '#666666', wrap: true, margin: 'md' },
        ],
      },
      footer: {
        type: 'box', layout: 'vertical', paddingAll: 'md',
        contents: [primaryBtn('📋 立即取號', 'ACT=GET')],
      },
    },
  };
}

function msgMyStatus(rec) {
  const rows = [
    statRow('序號', pad(rec.number)),
    statRow('狀態', statusText(rec)),
    statRow('取號時間', fmtTime(rec.regTime)),
    statRow('量血壓', rec.bpDone ? fmtTime(rec.bpTime) + ' ✅' : '等待中'),
    statRow('捐血完成', rec.donated ? fmtTime(rec.doneTime) + ' ✅' : '等待中'),
    statRow('領取贈品', rec.giftCollected ? fmtTime(rec.giftTime) + ' ✅' : '等待中'),
  ];
  const footerContents = [];
  if (!rec.donated) {
    footerContents.push({ type: 'button', action: { type: 'postback', label: '✅ 捐血完成，領取贈品', data: 'ACT=DONE' }, style: 'primary', color: '#006600', height: 'sm' });
  }
  return {
    type: 'flex', altText: `序號 ${pad(rec.number)} 狀態`,
    contents: {
      type: 'bubble',
      header: headerBox('🔍 我的取號狀態', '', '#1E3A8A'),
      body: { type: 'box', layout: 'vertical', paddingAll: 'lg', contents: rows },
      ...(footerContents.length ? { footer: { type: 'box', layout: 'vertical', paddingAll: 'md', contents: footerContents } } : {}),
    },
  };
}

function msgDonationCompleted(number) {
  return loveCard(number, false);
}

function msgDoneDone(number) {
  return loveCard(number, true);
}

// 愛心小卡：捐血完成後出示給志工的憑證卡
function loveCard(number, alreadyDone) {
  const now     = Utilities.formatDate(new Date(), 'Asia/Taipei', 'HH:mm');
  const dateStr = todayStr();
  const subtitle = alreadyDone ? '您已完成捐血打卡' : '感謝您完成捐血！';

  return {
    type: 'flex',
    altText: `【蓮潭8號愛心小卡】序號 ${pad(number)}｜${dateStr}`,
    contents: {
      type: 'bubble',
      size: 'mega',

      // ── 頂部：紅色品牌列 ──
      header: {
        type: 'box',
        layout: 'vertical',
        paddingAll: 'none',
        contents: [
          // 紅色色塊背景
          {
            type: 'box',
            layout: 'horizontal',
            paddingTop: 'lg',
            paddingBottom: 'md',
            paddingStart: 'xl',
            paddingEnd: 'xl',
            backgroundColor: '#C8102E',
            contents: [
              {
                type: 'box',
                layout: 'vertical',
                flex: 1,
                contents: [
                  { type: 'text', text: '🩸 蓮潭8號慈善會', color: '#FFFFFF', size: 'sm', weight: 'bold' },
                  { type: 'text', text: '捐血活動愛心小卡', color: '#FFCCCC', size: 'xs', margin: 'xs' },
                ],
              },
              {
                type: 'box',
                layout: 'vertical',
                flex: 0,
                justifyContent: 'center',
                contents: [
                  { type: 'text', text: '❤️', size: '3xl', align: 'end' },
                ],
              },
            ],
          },
          // 白色斜角裝飾
          {
            type: 'box',
            layout: 'vertical',
            height: '12px',
            backgroundColor: '#C8102E',
            contents: [
              {
                type: 'box',
                layout: 'vertical',
                height: '12px',
                backgroundColor: '#FFFFFF',
                cornerRadius: '12px 12px 0px 0px',
                contents: [],
              },
            ],
          },
        ],
      },

      // ── 主體：序號 + 資訊 ──
      body: {
        type: 'box',
        layout: 'vertical',
        paddingAll: 'none',
        backgroundColor: '#FFFFFF',
        contents: [
          // 狀態標題
          {
            type: 'box',
            layout: 'vertical',
            paddingTop: 'lg',
            paddingStart: 'xl',
            paddingEnd: 'xl',
            paddingBottom: 'sm',
            contents: [
              {
                type: 'text',
                text: subtitle,
                size: 'md',
                weight: 'bold',
                color: '#C8102E',
                align: 'center',
              },
            ],
          },
          // 大序號
          {
            type: 'box',
            layout: 'vertical',
            paddingTop: 'md',
            paddingBottom: 'md',
            paddingStart: 'xl',
            paddingEnd: 'xl',
            backgroundColor: '#FFF5F5',
            margin: 'sm',
            cornerRadius: 'md',
            contents: [
              { type: 'text', text: '量血壓序號', size: 'xs', color: '#AAAAAA', align: 'center' },
              {
                type: 'text',
                text: pad(number),
                size: '5xl',
                weight: 'bold',
                color: '#C8102E',
                align: 'center',
                margin: 'xs',
              },
            ],
          },
          // 分隔虛線
          {
            type: 'box',
            layout: 'horizontal',
            margin: 'lg',
            paddingStart: 'xl',
            paddingEnd: 'xl',
            contents: [
              { type: 'separator' },
            ],
          },
          // 資訊欄：日期 / 時間
          {
            type: 'box',
            layout: 'horizontal',
            paddingStart: 'xl',
            paddingEnd: 'xl',
            paddingBottom: 'lg',
            contents: [
              {
                type: 'box', layout: 'vertical', flex: 1, alignItems: 'center',
                contents: [
                  { type: 'text', text: '📅 活動日期', size: 'xxs', color: '#AAAAAA' },
                  { type: 'text', text: dateStr, size: 'sm', weight: 'bold', color: '#333333', margin: 'xs' },
                ],
              },
              {
                type: 'box', layout: 'vertical', flex: 0, width: '1px', backgroundColor: '#EEEEEE',
                contents: [],
              },
              {
                type: 'box', layout: 'vertical', flex: 1, alignItems: 'center',
                contents: [
                  { type: 'text', text: '🕐 打卡時間', size: 'xxs', color: '#AAAAAA' },
                  { type: 'text', text: now, size: 'sm', weight: 'bold', color: '#333333', margin: 'xs' },
                ],
              },
            ],
          },
        ],
      },

      // ── 頁尾：出示說明 ──
      footer: {
        type: 'box',
        layout: 'vertical',
        backgroundColor: '#FFF0F0',
        paddingTop: 'md',
        paddingBottom: 'md',
        paddingStart: 'xl',
        paddingEnd: 'xl',
        contents: [
          {
            type: 'box',
            layout: 'horizontal',
            contents: [
              { type: 'text', text: '🎁', size: 'lg', flex: 0 },
              {
                type: 'text',
                text: ' 請將此畫面出示給贈品區志工掃描核驗',
                size: 'xs',
                color: '#C8102E',
                wrap: true,
                flex: 1,
                weight: 'bold',
              },
            ],
          },
          {
            type: 'text',
            text: '蓮潭8號慈善會感謝您的愛心捐獻 ❤️',
            size: 'xxs',
            color: '#AAAAAA',
            align: 'center',
            margin: 'sm',
          },
        ],
      },

      styles: {
        header: { separator: false },
        footer: { separator: true },
      },
    },
  };
}

function msgGiftApproved(number) {
  return {
    type: 'flex', altText: `序號 ${pad(number)} 核驗通過`,
    contents: {
      type: 'bubble',
      body: {
        type: 'box', layout: 'vertical', paddingAll: 'xl', alignItems: 'center',
        backgroundColor: '#F0FFF4',
        contents: [
          { type: 'text', text: '✅ 核驗通過', weight: 'bold', size: 'xl', color: '#006600', align: 'center' },
          { type: 'text', text: pad(number), size: '5xl', weight: 'bold', align: 'center', margin: 'md' },
          { type: 'separator', margin: 'md' },
          { type: 'text', text: '捐血程序完備，請發放贈品', size: 'sm', color: '#444444', align: 'center', margin: 'md', wrap: true },
        ],
      },
    },
  };
}

function msgRecordDetail(rec, isStaff) {
  const rows = [
    statRow('序號', pad(rec.number)),
    statRow('狀態', statusText(rec)),
    statRow('取號時間', fmtTime(rec.regTime)),
    statRow('量血壓', rec.bpDone ? fmtTime(rec.bpTime) + ' ✅' : '未記錄'),
    statRow('捐血完成', rec.donated ? fmtTime(rec.doneTime) + ' ✅' : '未確認'),
    statRow('領取贈品', rec.giftCollected ? fmtTime(rec.giftTime) + ' ✅' : '未領取'),
  ];
  const footerBtns = [];
  if (isStaff) {
    if (!rec.bpDone) {
      footerBtns.push(outlineBtn(`#bp ${rec.number}：記錄量血壓`, `ACT=BP&N=${rec.number}`));
    }
    if (rec.donated && !rec.giftCollected) {
      footerBtns.push(primaryBtn(`🎁 發放贈品給 ${pad(rec.number)}`, `ACT=GIFT&N=${rec.number}`));
    }
  }
  return {
    type: 'flex', altText: `序號 ${pad(rec.number)} 查詢`,
    contents: {
      type: 'bubble',
      header: headerBox('🔍 序號查詢', '', '#1E3A8A'),
      body: { type: 'box', layout: 'vertical', paddingAll: 'lg', contents: rows },
      ...(footerBtns.length ? { footer: { type: 'box', layout: 'vertical', paddingAll: 'md', contents: footerBtns } } : {}),
    },
  };
}

function msgDashboard(stats) {
  const pct = stats.total > 0 ? Math.round(stats.donated / stats.total * 100) : 0;
  const bar = progressBar(pct);
  return {
    type: 'flex', altText: `儀表板：取號${stats.total}人 捐血完成${stats.donated}人`,
    contents: {
      type: 'bubble',
      header: headerBox('📊 活動儀表板', stats.date, '#1E3A8A'),
      body: {
        type: 'box', layout: 'vertical', paddingAll: 'lg',
        contents: [
          statRow('🔢 今日最新號碼', pad(stats.maxNum) || '—'),
          { type: 'separator', margin: 'md' },
          statRow('👥 已取號', `${stats.total} 人`),
          statRow('💉 量血壓完成', `${stats.bp} 人`),
          statRow('🩸 捐血完成', `${stats.donated} 人`),
          statRow('🎁 已領贈品', `${stats.gifts} 人`),
          { type: 'separator', margin: 'md' },
          { type: 'text', text: `捐血完成率 ${pct}%  ${bar}`, size: 'sm', color: '#555555', margin: 'sm', wrap: true },
        ],
      },
    },
  };
}

function msgList(records) {
  if (records.length === 0) {
    return bubbleSimple('今日名單', '尚無取號紀錄', '#999999');
  }
  const lines = records.map(r => {
    const s = r.giftCollected ? '🎁' : r.donated ? '🩸' : r.bpDone ? '💉' : '🔢';
    return `${s} ${pad(r.number)}  ${fmtTime(r.regTime)}`;
  });
  const half = Math.ceil(lines.length / 2);
  return {
    type: 'flex', altText: `今日名單共 ${records.length} 人`,
    contents: {
      type: 'bubble',
      header: headerBox('📋 今日名單', `共 ${records.length} 人`, '#1E3A8A'),
      body: {
        type: 'box', layout: 'horizontal', paddingAll: 'lg',
        contents: [
          colBox(lines.slice(0, half)),
          colBox(lines.slice(half)),
        ],
      },
      footer: {
        type: 'box', layout: 'vertical', paddingAll: 'sm',
        contents: [{ type: 'text', text: '圖例：🔢取號 💉量血壓 🩸捐血 🎁贈品', size: 'xxs', color: '#AAAAAA', align: 'center', wrap: true }],
      },
    },
  };
}

function msgHelp(isStaff) {
  const pub = [
    '取號    ─ 取得今日序號',
    '我的號碼 ─ 查詢自己狀態',
    '完成捐血 ─ 打卡確認捐血',
  ];
  const vol = isStaff ? [
    '',
    '─── 志工指令 ───',
    '#check 001  查詢序號狀態',
    '#bp 001     標記量血壓完成',
    '#gift 001   確認發放贈品',
    '#dashboard  活動儀表板',
    '#list       今日全部名單',
  ] : [];
  const all = [...pub, ...vol];
  return {
    type: 'flex', altText: '使用說明',
    contents: {
      type: 'bubble',
      header: headerBox('📖 使用說明', '', '#555555'),
      body: {
        type: 'box', layout: 'vertical', paddingAll: 'lg',
        contents: all.map(line => ({
          type: 'text', text: line || ' ',
          size: 'sm',
          color: line.startsWith('─') ? '#999999' : '#333333',
          margin: 'xs', wrap: true,
          ...(line.startsWith('#') ? { weight: 'bold' } : {}),
        })),
      },
    },
  };
}

// ── Flex 小元件 ──

function headerBox(title, subtitle, bgColor) {
  const contents = [{ type: 'text', text: title, weight: 'bold', color: '#ffffff', size: 'lg' }];
  if (subtitle) contents.push({ type: 'text', text: subtitle, color: '#DDDDDD', size: 'xs', margin: 'xs' });
  return { type: 'box', layout: 'vertical', contents, backgroundColor: bgColor, paddingAll: 'md' };
}

function statRow(label, value) {
  return {
    type: 'box', layout: 'horizontal', margin: 'sm',
    contents: [
      { type: 'text', text: label, size: 'sm', color: '#777777', flex: 3 },
      { type: 'text', text: value,  size: 'sm', weight: 'bold', flex: 3, align: 'end' },
    ],
  };
}

function primaryBtn(label, data) {
  return { type: 'button', action: { type: 'postback', label, data }, style: 'primary', color: '#C8102E', height: 'sm' };
}

function outlineBtn(label, data) {
  return { type: 'button', action: { type: 'postback', label, data }, style: 'secondary', height: 'sm', margin: 'sm' };
}

function colBox(lines) {
  return {
    type: 'box', layout: 'vertical', flex: 1,
    contents: lines.map(l => ({ type: 'text', text: l, size: 'xs', color: '#333333', margin: 'xs' })),
  };
}

function progressBar(pct) {
  const filled = Math.round(pct / 10);
  return '█'.repeat(filled) + '░'.repeat(10 - filled) + ` ${pct}%`;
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
          { type: 'text', text: body,  size: 'sm',  color: '#555555', wrap: true, margin: 'md' },
        ],
      },
    },
  };
}
