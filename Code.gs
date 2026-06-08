// ============================================================
// 蓮潭8號慈善會｜捐血活動管理系統 v7
// ============================================================
// LINE Bot (doPost) ── 取號 / 志工 / 叫號
// LIFF (doGet)      ── 贈品核驗
// Google Sheets     ── 所有設定 / 即時儀表板 / 輪動狀態
// ============================================================

const SHEET = {
  QUEUE:    '取號紀錄',
  SETTING:  '活動設定',
  LOG:      '操作日誌',
  ROTATION: '輪動狀態',
  BACKUP:   '歷史備份',
  PERM:     '權限管理',
  APPLY:    '申請名冊',
};

const ACOL = { TIME:0, LID:1, NAME:2, PHONE:3, MEMBER:4, ROLE:5, STATUS:6, DONE_AT:7 };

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
  } catch (err) {
    console.error('handleEvent error: ' + err.toString());
  }
}

function handleFollow(event, lineId) {
  reply(event.replyToken, [msgWelcome()]);
}

function handleText(event, lineId, text) {
  const t = text.toLowerCase();
  if (t === '取號')                 return cmdGetNumber(event, lineId);
  if (t === 'vol')                  return cmdVolMenu(event, lineId);
  if (t === 'myid')                 return reply(event.replyToken, [txt(lineId)]);
  if (t === '領取贈品')             return cmdQrGift(event, lineId);
  if (t === '查權限')               return cmdListPerms(event, lineId);
  if (text.startsWith('加志工 '))   return cmdAddPerm(event, lineId, text.slice(4).trim(), '志工');
  if (text.startsWith('加管理者 ')) return cmdAddPerm(event, lineId, text.slice(5).trim(), '管理者');
  if (text.startsWith('移除 '))     return cmdRemovePerm(event, lineId, text.slice(3).trim());
  if (text.startsWith('申請志工') || text.startsWith('申請管理者')) return cmdSubmitApplication(event, lineId, text);
  if (text.startsWith('VERIFY_GIFT:'))  return cmdVerifyGiftQR(event, lineId, text.slice(12).trim());
  if (/^\d{1,3}$/.test(text.trim()) && isStaff(lineId))
    return cmdCallNumber(event, lineId, parseInt(text.trim(), 10));
  reply(event.replyToken, [msgWelcome()]);
}

function cmdAddPerm(event, lineId, targetId, role) {
  if (!isAdmin(lineId)) return reply(event.replyToken, [msgWelcome()]);
  const r = addPermission(targetId, role, '');
  reply(event.replyToken, [bubbleSimple(r.ok ? '✅ 權限新增' : '❌ 失敗', r.msg, r.ok ? '#006600' : '#CC0000')]);
}

function cmdRemovePerm(event, lineId, targetId) {
  if (!isAdmin(lineId)) return reply(event.replyToken, [msgWelcome()]);
  const r = removePermission(targetId);
  reply(event.replyToken, [bubbleSimple(r.ok ? '✅ 已移除' : '❌ 失敗', targetId, r.ok ? '#555555' : '#CC0000')]);
}

function cmdListPerms(event, lineId) {
  if (!isAdmin(lineId)) return reply(event.replyToken, [msgWelcome()]);
  const perms = getPermissions();
  if (!perms.length) return reply(event.replyToken, [bubbleSimple('👤 權限列表', '目前無設定任何權限', '#555555')]);
  const lines = perms.map(function(p){
    return (p.role === '管理者' ? '🔴' : '🟡') + ' ' + (p.note || p.lineId.substring(0,12) + '…') + '（' + p.role + '）';
  }).join('\n');
  reply(event.replyToken, [bubbleSimple('👤 權限列表（' + perms.length + ' 人）', lines, '#1E3A8A')]);
}

function handlePostback(event, lineId, data) {
  if (data === 'ACT=GET')        return cmdGetNumber(event, lineId);
  if (data === 'ACT=MYNUM')      return cmdMyNumber(event, lineId);
  if (data === 'ACT=GIFT')       return cmdQrGift(event, lineId);
  if (data === 'ACT=STAFF')      return cmdVolMenu(event, lineId);
  if (data === 'ACT=DASHBOARD')  return cmdDashboard(event, lineId);
  if (data === 'ACT=LIST')       return cmdList(event, lineId);
  if (data === 'ACT=ROTATION')   return cmdRotation(event, lineId);
  if (data === 'ACT=RESET')      return cmdAdminReset(event, lineId);
  if (data === 'ACT=RESET_OK')   return cmdAdminResetConfirmed(event, lineId);
  if (data === 'ACT=LISTPERM')   return cmdListPerms(event, lineId);

  const callM = data.match(/^ACT=CALL&N=(\d+)$/);
  if (callM) return cmdCallNumber(event, lineId, +callM[1]);
}

// ============================================================
// 讀取 Google Sheets 設定
// ============================================================

function getSettings() {
  const sheet = ss().getSheetByName(SHEET.SETTING);
  if (!sheet) return defaultSettings();
  const data = sheet.getDataRange().getValues();
  const map  = {};
  data.forEach(function(r) { if (r[0]) map[r[0]] = r[1]; });
  return {
    name:       map['活動名稱']    || '蓮潭8號慈善會捐血活動',
    date:       map['活動日期']    || todayStr(),
    status:     map['活動狀態']    || '開放',
    openTime:   normTime(map['開放取號時間']) || '00:00',
    closeTime:  normTime(map['結束取號時間']) || '23:59',
    dailyLimit: parseInt(map['每日取號上限'] || '2', 10),
    note:       map['注意事項']    || '',
    curNum:     parseInt(map['當前叫號'] || '0', 10),
  };
}

function defaultSettings() {
  return { name: '蓮潭8號慈善會捐血活動', date: todayStr(), status: '開放',
           openTime: '00:00', closeTime: '23:59', dailyLimit: 2, note: '', curNum: 0 };
}

function saveSettingValue(key, value) {
  const sheet = ss().getSheetByName(SHEET.SETTING);
  if (!sheet) return;
  const data = sheet.getDataRange().getValues();
  for (let i = 0; i < data.length; i++) {
    if (data[i][0] === key) {
      sheet.getRange(i + 1, 2).setValue(value);
      return;
    }
  }
  sheet.appendRow([key, value]);
}

function checkSystemOpen(s) {
  if (s.status !== '開放') return { ok: false, msg: '系統目前' + s.status + '，暫停取號' };
  const now  = Utilities.formatDate(new Date(), 'Asia/Taipei', 'HH:mm');
  if (now < s.openTime)  return { ok: false, msg: '取號尚未開放\n開放時間：' + s.openTime + ' – ' + s.closeTime };
  if (now > s.closeTime) return { ok: false, msg: '今日取號已結束\n開放時間：' + s.openTime + ' – ' + s.closeTime };
  return { ok: true };
}

// ============================================================
// 指令
// ============================================================

function cmdGetNumber(event, lineId) {
  try {
    const s = getSettings();

    // 時間 / 狀態檢查
    const open = checkSystemOpen(s);
    if (!open.ok) {
      return reply(event.replyToken, [bubbleSimple('⏰ 系統未開放', open.msg, '#FF6600')]);
    }

    // 每日取號次數上限（管理員不限）
    if (!checkRole(lineId, 'ADMIN_IDS')) {
      const count = countDailyNumbers(lineId);
      if (count >= s.dailyLimit) {
        return reply(event.replyToken, [
          bubbleSimple('⚠️ 已達今日上限',
            '您今日已取號 ' + count + ' 次\n每日上限：' + s.dailyLimit + ' 次\n如有需要請洽現場志工', '#FF6600')
        ]);
      }
    }

    const result = createNewNumber(lineId);
    logAction(lineId, '取號', result.number);
    reply(event.replyToken, [msgNumberCard(result.number, s), msgFlowSteps()]);

  } catch(e) {
    console.error('cmdGetNumber: ' + e.toString());
    reply(event.replyToken, [txt('取號失敗，請稍後再試')]);
  }
}

function cmdMyNumber(event, lineId) {
  const records = findAllByLineId(lineId);
  if (!records.length) return reply(event.replyToken, [msgNoNumber()]);
  reply(event.replyToken, [msgMyStatus(records[records.length - 1])]);
}

function cmdVolMenu(event, lineId) {
  if (!isStaff(lineId)) return reply(event.replyToken, [msgApplyGuide()]);
  const s    = getSettings();
  const st   = getStats();
  st._isAdmin = isAdmin(lineId);
  reply(event.replyToken, [msgVolunteerMenu(st, s)]);
}

function cmdDashboard(event, lineId) {
  if (!isStaff(lineId)) return;
  reply(event.replyToken, [msgDashboard(getStats(), getSettings())]);
}

function cmdList(event, lineId) {
  if (!isStaff(lineId)) return;
  reply(event.replyToken, [msgList(getTodayRecords())]);
}

function cmdRotation(event, lineId) {
  if (!isStaff(lineId)) return;
  reply(event.replyToken, [msgRotation(getStats(), getSettings())]);
}

// 志工叫號：標記目前服務到幾號（同時提示下一號，方便現場唱名/螢幕顯示，不發送LINE訊息給民眾）
function cmdCallNumber(event, lineId, number) {
  if (!isStaff(lineId)) return;
  saveSettingValue('當前叫號', number);
  logAction(lineId, '叫號', number);
  reply(event.replyToken, [
    bubbleSimple('📢 現在叫號', '目前服務序號：' + pad(number) + '\n下一號請準備：' + pad(number + 1), '#1E3A8A')
  ]);
}

function cmdQrGift(event, lineId) {
  const records = findAllByLineId(lineId);
  if (!records.length) {
    return reply(event.replyToken, [
      bubbleSimple('⚠️ 查無取號紀錄', '請先掃入場QR取號後，再至贈品區核驗', '#CC0000')
    ]);
  }
  // 使用最後一張未領取的號碼
  const rec = records.filter(function(r) { return !r.giftCollected; }).pop()
           || records[records.length - 1];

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
  const r = resetEventData('');
  reply(event.replyToken, [bubbleSimple(
    '✅ 活動已重設',
    todayStr() + ' 序號從 001 重新開始\n已備份 ' + r.archived + ' 筆資料至「歷史備份」',
    '#006600'
  )]);
}

// ============================================================
// LIFF / 管理後台 伺服器函式
// ============================================================

function verifyAndCollectGift(lineId) {
  if (!lineId) return { status: 'error', msg: '無法取得識別資訊，請重試' };
  const records = findAllByLineId(lineId);
  if (!records.length) return { status: 'notfound', msg: '查無今日取號紀錄\n請確認是否已掃描入場QR取號' };
  const rec = records.filter(function(r) { return !r.giftCollected; }).pop()
           || records[records.length - 1];
  if (rec.giftCollected) return { status: 'already', number: pad(rec.number), time: fmtTime(rec.giftTime) };
  const now = new Date();
  updateField(rec.rowIndex, COL.DONE_TIME, now);
  updateField(rec.rowIndex, COL.GIFT_TIME, now);
  logAction(lineId, 'LIFF核驗完成', rec.number);
  return { status: 'ok', number: pad(rec.number), regTime: fmtTime(rec.regTime), giftTime: fmtTime(now) };
}

function getAdminData() {
  const stats = getStats();
  const s     = getSettings();
  const urls  = getQRUrls();
  return {
    stats, settings: s,
    qr: {
      entry: { label: '① 入場QR（加Bot好友）',        url: urls.entry, img: qrImgUrl(urls.entry, 220) },
      gift:  { label: '② 贈品區QR（民眾掃→核驗）',   url: urls.gift,  img: qrImgUrl(urls.gift,  220) },
      vol:   { label: '③ 志工選單QR（志工掃）',       url: urls.vol,   img: qrImgUrl(urls.vol,   220) },
    },
  };
}

// 輕量版：只回傳統計，側欄快速載入用
function getAdminStats() {
  return { stats: getStats(), settings: getSettings(), urls: getQRUrls() };
}

// ============================================================
// 申請名冊
// ============================================================

function sheetApply() { return ss().getSheetByName(SHEET.APPLY); }

function ensureApplySheet() {
  const db = ss();
  let sh = db.getSheetByName(SHEET.APPLY);
  if (!sh) {
    sh = db.insertSheet(SHEET.APPLY);
    const h = ['申請時間','LINE_ID','姓名','電話','是否會員','申請角色','狀態','處理時間'];
    sh.getRange(1,1,1,h.length).setValues([h])
      .setBackground('#333333').setFontColor('#FFFFFF').setFontWeight('bold');
    sh.setFrozenRows(1);
    [160,220,100,120,80,80,80,160].forEach(function(w,i){ sh.setColumnWidth(i+1,w); });
    const statusRule = SpreadsheetApp.newDataValidation()
      .requireValueInList(['待審核','已核准','已拒絕'], true).build();
    sh.getRange('G2:G200').setDataValidation(statusRule);
  }
  return sh;
}

function saveApplication(lineId, role, name, phone, member) {
  const sh   = ensureApplySheet();
  const data = sh.getDataRange().getValues();
  for (let i = 1; i < data.length; i++) {
    if (data[i][ACOL.LID] === lineId && data[i][ACOL.STATUS] === '待審核') {
      sh.getRange(i+1, ACOL.NAME+1).setValue(name);
      sh.getRange(i+1, ACOL.PHONE+1).setValue(phone);
      sh.getRange(i+1, ACOL.MEMBER+1).setValue(member);
      sh.getRange(i+1, ACOL.ROLE+1).setValue(role);
      sh.getRange(i+1, ACOL.TIME+1).setValue(new Date());
      return { ok: true, updated: true };
    }
  }
  sh.appendRow([new Date(), lineId, name, phone, member, role, '待審核', '']);
  return { ok: true, updated: false };
}

function getApplications() {
  const sh = sheetApply();
  if (!sh) return [];
  const data = sh.getDataRange().getValues();
  return data.slice(1).filter(function(r){ return r[ACOL.LID]; }).map(function(r){
    return {
      lineId:    r[ACOL.LID],
      name:      r[ACOL.NAME]   || '',
      phone:     r[ACOL.PHONE]  || '',
      member:    r[ACOL.MEMBER] || '',
      role:      r[ACOL.ROLE]   || '志工',
      status:    r[ACOL.STATUS] || '待審核',
      appliedAt: r[ACOL.TIME]   ? fmtTime(r[ACOL.TIME]) : '',
    };
  });
}

function approveApplication(lineId) {
  const sh = sheetApply();
  if (!sh) return { ok: false, msg: '申請名冊不存在' };
  const data = sh.getDataRange().getValues();
  for (let i = 1; i < data.length; i++) {
    if (data[i][ACOL.LID] === lineId && data[i][ACOL.STATUS] === '待審核') {
      const role = data[i][ACOL.ROLE] || '志工';
      const name = data[i][ACOL.NAME] || '';
      sh.getRange(i+1, ACOL.STATUS+1).setValue('已核准');
      sh.getRange(i+1, ACOL.DONE_AT+1).setValue(new Date());
      addPermission(lineId, role, name);
      try { push(lineId, [bubbleSimple('✅ 申請核准', '您的「' + role + '」申請已核准！\n歡迎加入蓮潭8號慈善會服務團隊 🙏', '#006600')]); } catch(e){}
      logAction('admin', '核准申請:' + role, lineId.substring(0,8));
      return { ok: true, msg: name + ' 已核准為' + role };
    }
  }
  return { ok: false, msg: '找不到待審核申請' };
}

function rejectApplication(lineId) {
  const sh = sheetApply();
  if (!sh) return { ok: false, msg: '申請名冊不存在' };
  const data = sh.getDataRange().getValues();
  for (let i = 1; i < data.length; i++) {
    if (data[i][ACOL.LID] === lineId && data[i][ACOL.STATUS] === '待審核') {
      const name = data[i][ACOL.NAME] || '';
      sh.getRange(i+1, ACOL.STATUS+1).setValue('已拒絕');
      sh.getRange(i+1, ACOL.DONE_AT+1).setValue(new Date());
      try { push(lineId, [bubbleSimple('申請未通過', '很抱歉，您的志工申請未通過審核\n如有疑問請洽現場工作人員', '#888888')]); } catch(e){}
      logAction('admin', '拒絕申請', lineId.substring(0,8));
      return { ok: true, msg: name + ' 申請已拒絕' };
    }
  }
  return { ok: false, msg: '找不到待審核申請' };
}

function getAdminLineIds() {
  const fromProps = (prop('ADMIN_IDS') || '').split(',').map(function(s){return s.trim();}).filter(Boolean);
  const sheet = getPermSheet();
  if (!sheet) return fromProps;
  const data  = sheet.getDataRange().getValues();
  const fromSheet = data.slice(1).filter(function(r){ return r[1]==='管理者'&&r[0]; }).map(function(r){return r[0];});
  return fromProps.concat(fromSheet).filter(function(v,i,a){return a.indexOf(v)===i;});
}

function notifyAdmins(title, body) {
  getAdminLineIds().forEach(function(id) {
    try { push(id, [bubbleSimple(title, body, '#1E3A8A')]); } catch(e) {}
  });
}

// ── 申請表單指引（LINE Bot）──
function cmdSubmitApplication(event, lineId, text) {
  const lines = text.split('\n').map(function(l){return l.trim();}).filter(Boolean);
  if (lines.length < 4) {
    return reply(event.replyToken, [bubbleSimple('⚠️ 請完整填寫',
      '格式（每行一項）：\n申請志工\n您的姓名\n聯絡電話\n是否本會會員（是/否）', '#CC6600')]);
  }
  const role   = lines[0].startsWith('申請管理者') ? '管理者' : '志工';
  const name   = lines[1];
  const phone  = lines[2];
  const member = lines[3];
  saveApplication(lineId, role, name, phone, member);
  notifyAdmins('📋 新' + role + '申請', '姓名：' + name + '\n電話：' + phone + '\n會員：' + member + '\n\n請至管理後台審核');
  reply(event.replyToken, [bubbleSimple('✅ 申請已送出',
    '申請角色：' + role + '\n姓名：' + name + '\n電話：' + phone +
    '\n\n管理者審核後將以 LINE 通知您，請耐心等候。', '#006600')]);
}

// ── 權限管理（admin.html 呼叫）──
function getPermissions() {
  const sheet = getPermSheet();
  if (!sheet) return [];
  const data = sheet.getDataRange().getValues();
  return data.slice(1).filter(function(r){ return r[0]; }).map(function(r){
    return { lineId: r[0], role: r[1], note: r[2] || '', addedAt: r[3] ? fmtTime(r[3]) : '' };
  });
}

function addPermission(lineId, role, note) {
  lineId = (lineId || '').trim();
  if (!lineId || lineId.length < 10) return { ok: false, msg: 'LINE ID 格式不正確' };
  if (role !== '管理者' && role !== '志工') return { ok: false, msg: '角色須為「管理者」或「志工」' };

  const db = ss();
  let sheet = db.getSheetByName(SHEET.PERM);
  if (!sheet) {
    sheet = db.insertSheet(SHEET.PERM);
    sheet.getRange(1,1,1,4).setValues([['LINE_ID','角色','備註/姓名','加入時間']])
      .setBackground('#1E3A8A').setFontColor('#FFFFFF').setFontWeight('bold');
    sheet.setFrozenRows(1);
    [220,80,120,140].forEach(function(w,i){ sheet.setColumnWidth(i+1,w); });
  }

  const data = sheet.getDataRange().getValues();
  for (let i = 1; i < data.length; i++) {
    if (data[i][0] === lineId) {
      sheet.getRange(i+1,2).setValue(role);
      if (note) sheet.getRange(i+1,3).setValue(note);
      logAction('admin', '更新權限:' + role, lineId.substring(0,8));
      return { ok: true, msg: '已更新為「' + role + '」：' + (note || lineId) };
    }
  }
  sheet.appendRow([lineId, role, note || '', new Date()]);
  logAction('admin', '新增權限:' + role, lineId.substring(0,8));
  return { ok: true, msg: '已新增「' + role + '」：' + (note || lineId) };
}

function removePermission(lineId) {
  lineId = (lineId || '').trim();
  const sheet = getPermSheet();
  if (!sheet) return { ok: false, msg: '權限管理工作表不存在' };
  const data = sheet.getDataRange().getValues();
  for (let i = 1; i < data.length; i++) {
    if (data[i][0] === lineId) {
      sheet.deleteRow(i + 1);
      logAction('admin', '移除權限', lineId.substring(0,8));
      return { ok: true };
    }
  }
  return { ok: false, msg: '找不到此 LINE ID' };
}

function saveSettings(data) {
  const keys = ['活動名稱','活動日期','活動狀態','開放取號時間','結束取號時間','每日取號上限','注意事項'];
  keys.forEach(function(k) { if (data[k] !== undefined) saveSettingValue(k, data[k]); });
  return { ok: true };
}

function resetEventData(eventName) {
  const db      = ss();
  const queue   = db.getSheetByName(SHEET.QUEUE);
  const lastRow = queue.getLastRow();
  let archived  = 0;

  // ── 備份：搬至「歷史備份」工作表，永不刪除 ──
  if (lastRow > 1) {
    let bk = db.getSheetByName(SHEET.BACKUP);
    if (!bk) {
      bk = db.insertSheet(SHEET.BACKUP);
      const bH = ['備份時間','活動名稱','序號','LINE_ID雜湊','取號時間','捐血完成時間','領取贈品時間','備註','活動日期'];
      bk.getRange(1, 1, 1, bH.length).setValues([bH])
        .setBackground('#555555').setFontColor('#FFFFFF').setFontWeight('bold');
      bk.setFrozenRows(1);
      bk.setColumnWidths(1, 9, 150);
    }
    const sName = getSettings().name;
    const now   = new Date();
    const rows  = queue.getRange(2, 1, lastRow - 1, 7).getValues()
                       .map(function(r) { return [now, sName].concat(r); });
    bk.getRange(bk.getLastRow() + 1, 1, rows.length, 9).setValues(rows);
    archived = rows.length;
  }

  // ── 清除取號紀錄（保留標頭）──
  if (lastRow > 1) queue.deleteRows(2, lastRow - 1);

  if (eventName) saveSettingValue('活動名稱', eventName);
  saveSettingValue('當前叫號', 0);
  logAction('admin', '活動重設（備份 ' + archived + ' 筆）', 0);
  return { ok: true, date: todayStr(), archived: archived };
}

function getQRUrls() {
  const handle    = prop('LINE_BOT_HANDLE') || '@148sccse';
  const liffId    = prop('LIFF_ID') || '';
  const giftToken = prop('GIFT_QR_TOKEN') || 'LTAN8_GIFT';
  const chatUrl   = 'https://line.me/ti/p/' + handle.replace('@', '%40');
  return {
    entry:     chatUrl,
    gift:      liffId ? 'https://liff.line.me/' + liffId : '（請先設定 LIFF_ID）',
    vol:       chatUrl,
    giftToken: giftToken,   // 贈品核驗站 QR 內容（印出給用戶掃）
  };
}

function qrImgUrl(data, size) {
  return 'https://api.qrserver.com/v1/create-qr-code/?size=' + size + 'x' + size
       + '&data=' + encodeURIComponent(data) + '&margin=8';
}

// ============================================================
// Rich Menu（3格：取號 / 領贈品 / 後台管理）
// ============================================================

// ── 取得 Rich Menu 圖片 Blob（優先用快取 Drive 檔，沒有才重新生成）──
function getRichMenuBlob(forceRegen) {
  const props  = PropertiesService.getScriptProperties();
  const cached = props.getProperty('RM_IMAGE_ID');

  if (!forceRegen && cached) {
    try {
      const file = DriveApp.getFileById(cached);
      console.log('使用快取圖片 ID：' + cached);
      return file.getBlob().setContentType('image/png');
    } catch (e) {
      console.log('快取圖片不存在，重新生成…');
      props.deleteProperty('RM_IMAGE_ID');
    }
  }

  // 重新用 Google Slides 生成，並把 Drive File ID 存起來
  const result = makeRichMenuImage();   // returns { blob, fileId }
  props.setProperty('RM_IMAGE_ID', result.fileId);
  console.log('新圖片已生成，Drive ID：' + result.fileId);
  return result.blob;
}

function setupRichMenu() {
  const ui    = SpreadsheetApp.getUi();
  const token = prop('LINE_CHANNEL_ACCESS_TOKEN');
  const liff  = prop('LIFF_ID') || '';

  if (!token) { ui.alert('❌ 請先在 Script Properties 設定 LINE_CHANNEL_ACCESS_TOKEN'); return; }

  // ── 1. 建立選單結構 ──
  const menuRes = UrlFetchApp.fetch('https://api.line.me/v2/bot/richmenu', {
    method:  'post',
    headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + token },
    payload: JSON.stringify({
      size:        { width: 2500, height: 843 },
      selected:    true,
      name:        '蓮潭8號主選單',
      chatBarText: '📋 活動選單',
      areas: [
        { bounds: { x: 0,    y: 0, width: 833,  height: 843 },
          action: { type: 'postback', data: 'ACT=GET', displayText: '取得量血壓序號' } },
        { bounds: { x: 833,  y: 0, width: 834,  height: 843 },
          action: liff
            ? { type: 'uri', uri: 'https://liff.line.me/' + liff }
            : { type: 'postback', data: 'ACT=GIFT', displayText: '領取贈品' } },
        { bounds: { x: 1667, y: 0, width: 833,  height: 843 },
          action: { type: 'postback', data: 'ACT=STAFF', displayText: '後台管理' } },
      ],
    }),
    muteHttpExceptions: true,
  });

  const menuData = JSON.parse(menuRes.getContentText());
  if (!menuData.richMenuId) {
    ui.alert('❌ 建立失敗\n' + menuRes.getContentText());
    return;
  }
  const menuId = menuData.richMenuId;
  console.log('Rich Menu ID：' + menuId);

  // ── 2. 取得圖片（快取優先）並上傳 ──
  const imgBlob = getRichMenuBlob(false);
  const upRes   = UrlFetchApp.fetch(
    'https://api-data.line.me/v2/bot/richmenu/' + menuId + '/content',
    { method: 'post',
      headers: { 'Content-Type': 'image/png', 'Authorization': 'Bearer ' + token },
      payload: imgBlob, muteHttpExceptions: true }
  );
  console.log('圖片上傳回應：' + upRes.getResponseCode());

  if (upRes.getResponseCode() !== 200) {
    ui.alert('⚠️ 圖片上傳失敗（' + upRes.getResponseCode() + '）\n\n請至 LINE Official Account Manager 手動上傳圖片\nRich Menu ID：' + menuId + '\n\n' + upRes.getContentText());
    return;
  }

  // ── 3. 設為全體預設 ──
  const defRes = UrlFetchApp.fetch('https://api.line.me/v2/bot/user/all/richmenu/' + menuId, {
    method: 'post', headers: { 'Authorization': 'Bearer ' + token }, muteHttpExceptions: true,
  });
  console.log('設為預設回應：' + defRes.getResponseCode());

  PropertiesService.getScriptProperties().setProperty('RICH_MENU_ID', menuId);
  ui.alert('✅ 3格選單設定完成！\n\n加好友後底部出現：\n📋 取號 ｜ 🎁 領贈品 ｜ 🔧 後台管理\n\nRich Menu ID：' + menuId);
}

// 強制重新生成 Rich Menu 圖片（清快取）
function regenerateRichMenuImage() {
  const ui = SpreadsheetApp.getUi();
  PropertiesService.getScriptProperties().deleteProperty('RM_IMAGE_ID');
  const result = makeRichMenuImage();
  PropertiesService.getScriptProperties().setProperty('RM_IMAGE_ID', result.fileId);
  ui.alert('✅ 圖片已重新生成\nDrive 下載連結：\nhttps://drive.google.com/uc?id=' + result.fileId + '&export=download');
}

function deleteRichMenu() {
  const ui    = SpreadsheetApp.getUi();
  const token = prop('LINE_CHANNEL_ACCESS_TOKEN');
  const id    = prop('RICH_MENU_ID');
  UrlFetchApp.fetch('https://api.line.me/v2/bot/user/all/richmenu', {
    method: 'delete', headers: { 'Authorization': 'Bearer ' + token }, muteHttpExceptions: true,
  });
  if (id) {
    UrlFetchApp.fetch('https://api.line.me/v2/bot/richmenu/' + id, {
      method: 'delete', headers: { 'Authorization': 'Bearer ' + token }, muteHttpExceptions: true,
    });
    PropertiesService.getScriptProperties().deleteProperty('RICH_MENU_ID');
  }
  ui.alert('✅ 選單已移除');
}

// ============================================================
// 產生 3 格 Rich Menu 圖片（Google Slides 自動繪製）
//
//  ┌──────────────┬──────────────┬──────────────┐
//  │  ❤️ 捐血     │              │              │
//  │   取  號     │  🎁 領贈品   │ 🔧 後台管理  │
//  │  📋 點我取號 │              │              │
//  └──────────────┴──────────────┴──────────────┘
//
// 匯出比例 ≈ 2500:843，LINE 會自動縮放填滿 Rich Menu 區域
// ============================================================
function makeRichMenuImage() {
  const pres   = SlidesApp.create('__LTAN8_RM3__');
  const slide  = pres.getSlides()[0];
  const presId = pres.getId();

  // 預設 Slide：720 × 405 pt（約 10" × 5.63"，16:9）
  // 匯出約 1600×900 px → LINE 縮放至 2500×843
  const W = 720, H = 405;
  const CW = W / 3;        // 每格寬 240pt
  const PAD = 10;           // 外邊距
  const INNER_PAD = 14;     // 卡片內邊距

  // ── 背景：深紅漸層感（用矩形疊加）──
  slide.getBackground().setSolidFill('#8B0000');

  // 底部品牌色塊
  const baseBg = slide.insertShape(SlidesApp.ShapeType.RECTANGLE, 0, 0, W, H);
  baseBg.getFill().setSolidFill('#C8102E');
  baseBg.getBorder().setTransparent();

  // 頂部細條裝飾
  const topBar = slide.insertShape(SlidesApp.ShapeType.RECTANGLE, 0, 0, W, 8);
  topBar.getFill().setSolidFill('#FF4444');
  topBar.getBorder().setTransparent();

  // ── 三格卡片 ──
  const cards = [
    { emoji: '📋', title: '取  號',   sub: '點我取得序號', bg: '#FFFFFF', fg: '#C8102E', ix: 0 },
    { emoji: '🎁', title: '領贈品',   sub: '捐血後核驗領取', bg: '#FFFFFF', fg: '#006600', ix: 1 },
    { emoji: '🔧', title: '後台管理', sub: '志工管理儀表板', bg: '#FFFFFF', fg: '#1E3A8A', ix: 2 },
  ];

  cards.forEach(function(c) {
    const cx = CW * c.ix + PAD;       // 卡片左上 X
    const cy = PAD + 8;                // 卡片左上 Y（頂條下方）
    const cw = CW - PAD * 2;          // 卡片寬
    const ch = H - PAD * 2 - 8;       // 卡片高

    // 白色卡片底
    const card = slide.insertShape(SlidesApp.ShapeType.ROUND_RECTANGLE, cx, cy, cw, ch);
    card.getFill().setSolidFill(c.bg);
    card.getBorder().setTransparent();

    // Emoji（大）
    const emojiY = cy + INNER_PAD;
    const emojiH = ch * 0.42;
    const emojiBox = slide.insertTextBox(c.emoji, cx + INNER_PAD, emojiY, cw - INNER_PAD * 2, emojiH);
    emojiBox.getText().getTextStyle().setFontSize(54);
    emojiBox.getText().getParagraphStyle()
      .setParagraphAlignment(SlidesApp.ParagraphAlignment.CENTER);
    emojiBox.setContentAlignment(SlidesApp.ContentAlignment.MIDDLE);

    // 主標題（粗體）
    const titleY = cy + INNER_PAD + emojiH + 4;
    const titleH = ch * 0.28;
    const titleBox = slide.insertTextBox(c.title, cx + INNER_PAD, titleY, cw - INNER_PAD * 2, titleH);
    const ts = titleBox.getText().getTextStyle();
    ts.setFontSize(26).setBold(true).setForegroundColor(c.fg);
    titleBox.getText().getParagraphStyle()
      .setParagraphAlignment(SlidesApp.ParagraphAlignment.CENTER);
    titleBox.setContentAlignment(SlidesApp.ContentAlignment.MIDDLE);

    // 副說明（小字）
    const subY = titleY + titleH;
    const subH = ch - INNER_PAD - emojiH - titleH - 4;
    const subBox = slide.insertTextBox(c.sub, cx + INNER_PAD, subY, cw - INNER_PAD * 2, subH);
    const ss2 = subBox.getText().getTextStyle();
    ss2.setFontSize(13).setForegroundColor('#888888');
    subBox.getText().getParagraphStyle()
      .setParagraphAlignment(SlidesApp.ParagraphAlignment.CENTER);
    subBox.setContentAlignment(SlidesApp.ContentAlignment.TOP);
  });

  // ── 格線 ──
  [1, 2].forEach(function(i) {
    const lx = CW * i;
    const lineShape = slide.insertShape(SlidesApp.ShapeType.RECTANGLE, lx - 1, 8, 2, H - 16);
    lineShape.getFill().setSolidFill('#C8102E');
    lineShape.getBorder().setTransparent();
  });

  // ── 底部品牌文字 ──
  const brandBox = slide.insertTextBox('蓮潭8號慈善會捐血活動', 0, H - 22, W, 20);
  brandBox.getText().getTextStyle()
    .setFontSize(11).setForegroundColor('#FFAAAA');
  brandBox.getText().getParagraphStyle()
    .setParagraphAlignment(SlidesApp.ParagraphAlignment.CENTER);

  // ── 匯出 PNG ──
  const pageId = slide.getObjectId();
  const expUrl = 'https://docs.google.com/presentation/d/' + presId
               + '/export/png?id=' + presId + '&pageid=' + pageId;

  const imgBlob = UrlFetchApp.fetch(expUrl, {
    headers: { 'Authorization': 'Bearer ' + ScriptApp.getOAuthToken() },
    muteHttpExceptions: true,
  }).getBlob().setName('rm3.png').setContentType('image/png');

  // 儲存圖片到 Drive 供備查（可手動下載）
  const imgFile = DriveApp.createFile(imgBlob.copyBlob().setName('LTAN8_RichMenu.png'));
  imgFile.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
  console.log('Rich Menu 圖片 URL：' + imgFile.getDownloadUrl());

  // 刪除暫存 Slides
  DriveApp.getFileById(presId).setTrashed(true);

  return { blob: imgBlob, fileId: imgFile.getId() };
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
    .addItem('📋 設定3格捷徑按鈕',  'setupRichMenu')
    .addItem('🖼️ 重新生成選單圖片', 'regenerateRichMenuImage')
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
    '已取號：' + s.total + ' 人\n已領贈品：' + s.gifts + ' 人\n\n' +
    '現有資料將自動備份至「歷史備份」工作表，資料不會遺失。\n\n確定重設並從 001 重新開始？',
    ui.ButtonSet.YES_NO);
  if (res === ui.Button.YES) {
    const r = resetEventData('');
    ui.alert('✅ 完成',
      '活動已重設，序號從 001 重新開始\n' +
      '已備份 ' + r.archived + ' 筆資料至「歷史備份」工作表',
      ui.ButtonSet.OK);
  }
}

// ============================================================
// 初始化試算表
// ============================================================

function initSheets() {
  const ss2 = SpreadsheetApp.getActiveSpreadsheet();

  // ── 取號紀錄 ──
  let qSheet = ss2.getSheetByName('取號紀錄');
  if (!qSheet) qSheet = ss2.insertSheet('取號紀錄');
  qSheet.clearContents();
  const qH = ['序號','LINE_ID雜湊(不記名)','取號時間','捐血完成時間','領取贈品時間','備註','活動日期'];
  qSheet.getRange(1,1,1,qH.length).setValues([qH])
    .setBackground('#C8102E').setFontColor('#FFFFFF').setFontWeight('bold');
  qSheet.setFrozenRows(1);
  [60,180,140,140,140,100,100].forEach(function(w,i){ qSheet.setColumnWidth(i+1,w); });

  // ── 活動設定（所有設定集中在此）──
  let sSheet = ss2.getSheetByName('活動設定');
  if (!sSheet) sSheet = ss2.insertSheet('活動設定');
  sSheet.clearContents();
  const settings = [
    ['設定項目',    '值',                    '說明'],
    ['活動名稱',    '蓮潭8號慈善會捐血活動', '顯示在訊息中'],
    ['活動日期',    todayStr2(),             'yyyy-MM-dd'],
    ['活動狀態',    '開放',                  '開放 / 暫停 / 結束'],
    ['開放取號時間','08:00',                 'HH:mm（24小時制）'],
    ['結束取號時間','17:00',                 'HH:mm（24小時制）'],
    ['每日取號上限','2',                     '每個LINE ID每日最多取號次數（管理員不限）'],
    ['當前叫號',    '0',                     '志工叫到幾號（由叫號功能自動更新）'],
    ['注意事項',    '請攜帶健保卡',          '取號成功訊息附帶顯示'],
  ];
  sSheet.getRange(1,1,settings.length,3).setValues(settings);
  sSheet.getRange(1,1,1,3).setBackground('#1E3A8A').setFontColor('#FFFFFF').setFontWeight('bold');
  sSheet.setFrozenRows(1);
  sSheet.setColumnWidth(1,140); sSheet.setColumnWidth(2,200); sSheet.setColumnWidth(3,260);
  // 活動狀態下拉選單
  const statusRule = SpreadsheetApp.newDataValidation()
    .requireValueInList(['開放','暫停','結束'], true).build();
  sSheet.getRange('B4').setDataValidation(statusRule);

  // ── 操作日誌 ──
  let lSheet = ss2.getSheetByName('操作日誌');
  if (!lSheet) lSheet = ss2.insertSheet('操作日誌');
  lSheet.clearContents();
  const lH = ['時間','操作者雜湊','操作類型','序號'];
  lSheet.getRange(1,1,1,lH.length).setValues([lH])
    .setBackground('#555555').setFontColor('#FFFFFF').setFontWeight('bold');
  lSheet.setFrozenRows(1); lSheet.setColumnWidths(1,4,160);

  // ── 儀表板 ──
  let dSheet = ss2.getSheetByName('儀表板');
  if (!dSheet) dSheet = ss2.insertSheet('儀表板');
  dSheet.clearContents();
  const today = todayStr2();
  const dash = [
    ['📊 活動儀表板','',''],
    ['活動名稱','=活動設定!B2',''],
    ['活動日期','=活動設定!B3',''],
    ['活動狀態','=活動設定!B4',''],
    ['開放時間','=活動設定!B5&" – "&活動設定!B6',''],
    ['','',''],
    ['統計項目','人數',''],
    ['已取號',   '=COUNTIF(取號紀錄!G:G,"'+today+'")', ''],
    ['已領贈品', '=COUNTIFS(取號紀錄!G:G,"'+today+'",取號紀錄!E:E,"<>")', ''],
    ['尚未領取', '=COUNTIFS(取號紀錄!G:G,"'+today+'",取號紀錄!E:E,"")', ''],
    ['最新號碼', '=IFERROR(MAXIFS(取號紀錄!A:A,取號紀錄!G:G,"'+today+'"),"—")', ''],
    ['當前叫號', '=活動設定!B8',''],
    ['等待人數', '=IFERROR(MAXIFS(取號紀錄!A:A,取號紀錄!G:G,"'+today+'")-活動設定!B8,"—")',''],
    ['領取率(%)', '=IFERROR(ROUND(COUNTIFS(取號紀錄!G:G,"'+today+'",取號紀錄!E:E,"<>")/COUNTIF(取號紀錄!G:G,"'+today+'")*100,1),0)', ''],
  ];
  dSheet.getRange(1,1,dash.length,3).setValues(dash);
  dSheet.getRange(1,1,1,3).merge()
    .setBackground('#C8102E').setFontColor('#FFFFFF').setFontWeight('bold').setFontSize(16).setHorizontalAlignment('center');
  dSheet.getRange(7,1,1,2).setBackground('#1E3A8A').setFontColor('#FFFFFF').setFontWeight('bold');
  dSheet.setColumnWidths(1,3,180);

  // ── 輪動狀態 ──
  let rSheet = ss2.getSheetByName('輪動狀態');
  if (!rSheet) rSheet = ss2.insertSheet('輪動狀態');
  rSheet.clearContents();
  const rH = ['序號','取號時間','狀態','備註'];
  rSheet.getRange(1,1,1,rH.length).setValues([rH])
    .setBackground('#1E3A8A').setFontColor('#FFFFFF').setFontWeight('bold');
  rSheet.setFrozenRows(1);
  // 公式：從取號紀錄產生輪動狀態
  rSheet.getRange('A2').setFormula(
    '=IFERROR(SORT(FILTER({取號紀錄!A:A,取號紀錄!C:C,IF(取號紀錄!E:E<>"","已領贈品",IF(取號紀錄!D:D<>"","捐血完成","等待中")),取號紀錄!F:F},取號紀錄!G:G="'+today+'"),1,TRUE),{"","","",""})'
  );
  rSheet.setColumnWidths(1,4,140);

  // ── 權限管理 ──
  let pmSheet = ss2.getSheetByName('權限管理');
  if (!pmSheet) pmSheet = ss2.insertSheet('權限管理');
  pmSheet.clearContents();
  pmSheet.getRange(1,1,1,4).setValues([['LINE_ID','角色','備註/姓名','加入時間']])
    .setBackground('#1E3A8A').setFontColor('#FFFFFF').setFontWeight('bold');
  pmSheet.setFrozenRows(1);
  [220,80,140,160].forEach(function(w,i){ pmSheet.setColumnWidth(i+1,w); });
  // 角色下拉選單
  const roleRule = SpreadsheetApp.newDataValidation()
    .requireValueInList(['管理者','志工'], true).build();
  pmSheet.getRange('B2:B100').setDataValidation(roleRule);

  // ── 歷史備份 ──
  let bkSheet = ss2.getSheetByName('歷史備份');
  if (!bkSheet) bkSheet = ss2.insertSheet('歷史備份');
  bkSheet.clearContents();
  const bkH = ['備份時間','活動名稱','序號','LINE_ID雜湊(不記名)','取號時間','捐血完成時間','領取贈品時間','備註','活動日期'];
  bkSheet.getRange(1,1,1,bkH.length).setValues([bkH])
    .setBackground('#555555').setFontColor('#FFFFFF').setFontWeight('bold');
  bkSheet.setFrozenRows(1);
  bkSheet.setColumnWidths(1, 9, 150);

  // ── 申請名冊 ──
  let apSheet = ss2.getSheetByName('申請名冊');
  if (!apSheet) apSheet = ss2.insertSheet('申請名冊');
  apSheet.clearContents();
  const apH = ['申請時間','LINE_ID','姓名','電話','是否會員','申請角色','狀態','處理時間'];
  apSheet.getRange(1,1,1,apH.length).setValues([apH])
    .setBackground('#333333').setFontColor('#FFFFFF').setFontWeight('bold');
  apSheet.setFrozenRows(1);
  [160,220,100,120,80,80,80,160].forEach(function(w,i){ apSheet.setColumnWidth(i+1,w); });

  SpreadsheetApp.getUi().alert('✅ 初始化完成！\n已建立：取號紀錄、活動設定、操作日誌、儀表板、輪動狀態、歷史備份、權限管理、申請名冊\n\n請在「活動設定」工作表調整開放時間與每日取號上限');
}

function todayStr2() {
  return Utilities.formatDate(new Date(), 'Asia/Taipei', 'yyyy-MM-dd');
}

// ============================================================
// 資料層
// ============================================================

function ss() {
  const id = prop('SPREADSHEET_ID');
  if (id) {
    try { return SpreadsheetApp.openById(id); } catch(e) { /* fall through */ }
  }
  // 從 Sheets 側欄呼叫時，直接用目前開啟的試算表
  return SpreadsheetApp.getActiveSpreadsheet();
}
function sheetQueue() { return ss().getSheetByName(SHEET.QUEUE); }
function sheetLog()   { return ss().getSheetByName(SHEET.LOG); }

// 建立新取號（LockService 防止並發導致重複號碼）
function createNewNumber(lineId) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(8000)) throw new Error('系統忙碌，請稍後再試');
  try {
    const hash  = hashId(lineId);
    const sheet = sheetQueue();
    const data  = sheet.getDataRange().getValues();
    const today = todayStr();
    const n     = nextNumber(data, today);
    sheet.appendRow([n, hash, new Date(), '', '', '', today]);
    return { number: n };
  } finally {
    lock.releaseLock();
  }
}

// 計算今日此 LINE ID 已取號次數
function countDailyNumbers(lineId) {
  const hash  = hashId(lineId);
  const data  = sheetQueue().getDataRange().getValues();
  const today = todayStr();
  let count   = 0;
  for (let i = 1; i < data.length; i++) {
    if (data[i][COL.HASH] === hash && normDate(data[i][COL.DATE]) === today) count++;
  }
  return count;
}

// 取得今日此 LINE ID 的所有取號紀錄
function findAllByLineId(lineId) {
  const hash  = hashId(lineId);
  const sheet = sheetQueue();
  const data  = sheet.getDataRange().getValues();
  const today = todayStr();
  const recs  = [];
  for (let i = 1; i < data.length; i++) {
    if (data[i][COL.HASH] === hash && normDate(data[i][COL.DATE]) === today) {
      recs.push(parseRow(data[i], i + 1));
    }
  }
  return recs;
}

function nextNumber(data, today) {
  let max = 0;
  for (let i = 1; i < data.length; i++) {
    if (normDate(data[i][COL.DATE]) === today && data[i][COL.NUM] > max) max = data[i][COL.NUM];
  }
  return max + 1;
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
  const today = todayStr();
  const sheet = sheetQueue();
  if (!sheet) return { total: 0, gifts: 0, maxNum: 0, date: today };
  const data  = sheet.getDataRange().getValues();
  let total = 0, gifts = 0, maxNum = 0;
  for (let i = 1; i < data.length; i++) {
    if (normDate(data[i][COL.DATE]) !== today) continue;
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
    .filter(function(r){ return normDate(r[COL.DATE]) === today; })
    .map(function(r, i){ return parseRow(r, i + 2); })
    .sort(function(a, b){ return a.number - b.number; });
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
  return bytes.map(function(b){ return ('0' + (b & 0xFF).toString(16)).slice(-2); }).join('').substring(0, 20);
}

function isAdmin(lineId) {
  // Script Properties 向後相容
  if ((prop('ADMIN_IDS') || '').split(',').map(function(s){return s.trim();}).filter(Boolean).includes(lineId)) return true;
  return checkRoleInSheet(lineId, '管理者');
}

function isStaff(lineId) {
  return isAdmin(lineId) || checkRoleInSheet(lineId, '志工');
}

// 舊版 checkRole 保留（管理者限定操作仍使用）
function checkRole(lineId, key) {
  if (key === 'ADMIN_IDS') return isAdmin(lineId);
  if (key === 'VOLUNTEER_IDS') return isStaff(lineId);
  return (prop(key) || '').split(',').map(function(s){return s.trim();}).filter(Boolean).includes(lineId);
}

// ── Sheets 權限查詢 ──
function getPermSheet() { return ss().getSheetByName(SHEET.PERM); }

function checkRoleInSheet(lineId, role) {
  const sheet = getPermSheet();
  if (!sheet) return false;
  const data = sheet.getDataRange().getValues();
  for (let i = 1; i < data.length; i++) {
    if (data[i][0] === lineId && data[i][1] === role) return true;
  }
  return false;
}

function todayStr() {
  return Utilities.formatDate(new Date(), 'Asia/Taipei', 'yyyy-MM-dd');
}

// Sheets 讀回的日期欄位可能是 Date 物件，統一轉成 yyyy-MM-dd 字串再比對
function normDate(v) {
  if (v instanceof Date) return Utilities.formatDate(v, 'Asia/Taipei', 'yyyy-MM-dd');
  return String(v).trim();
}

// Sheets 讀回的時間欄位可能是 Date 物件（基準日 1899-12-30），轉成 HH:mm
function normTime(v) {
  if (!v && v !== 0) return '';
  if (v instanceof Date) return Utilities.formatDate(v, 'Asia/Taipei', 'HH:mm');
  return String(v).trim();
}

function fmtTime(d) {
  if (!d) return '—';
  return Utilities.formatDate(new Date(d), 'Asia/Taipei', 'HH:mm');
}

function pad(n)  { return String(n).padStart(3, '0'); }
function txt(t)  { return { type: 'text', text: String(t) }; }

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
    replyToken: replyToken, messages: messages.slice(0, 5),
  });
  if (res && res.getResponseCode() !== 200) {
    console.error('reply ' + res.getResponseCode() + ': ' + res.getContentText());
  }
}

function push(to, messages) {
  callLine('https://api.line.me/v2/bot/message/push', { to: to, messages: messages });
}

function callLine(url, payload) {
  return UrlFetchApp.fetch(url, {
    method: 'post',
    headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + prop('LINE_CHANNEL_ACCESS_TOKEN') },
    payload: JSON.stringify(payload),
    muteHttpExceptions: true,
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
      { type: 'text', text: String(value), size: 'sm', weight: 'bold', flex: 3, align: 'end' },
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
// Flex Message 訊息
// ============================================================

// ── 贈品 QR 掃描核驗 ──
function cmdVerifyGiftQR(event, lineId, scannedToken) {
  // 驗證 QR 內容
  const validToken = prop('GIFT_QR_TOKEN') || 'LTAN8_GIFT';
  if (!scannedToken.startsWith('LTAN8_GIFT')) {
    return reply(event.replyToken, [
      bubbleSimple('❌ QR碼不正確', '請掃描贈品核驗站的 QR 碼', '#CC0000')
    ]);
  }

  // 查今日紀錄
  const records = findAllByLineId(lineId);
  if (!records.length) {
    return reply(event.replyToken, [
      bubbleSimple('⚠️ 查無取號紀錄', '請先掃入場 QR 取號，再至贈品區核驗', '#CC6600')
    ]);
  }

  // 找未領取的最後一筆
  const rec = records.filter(function(r){ return !r.giftCollected; }).pop()
           || records[records.length - 1];

  // 已領過
  if (rec.giftCollected) {
    return reply(event.replyToken, [msgAlreadyGot(rec)]);
  }

  // 標記已領
  const now = new Date();
  updateField(rec.rowIndex, COL.DONE_TIME, now);
  updateField(rec.rowIndex, COL.GIFT_TIME, now);
  logAction(lineId, 'QR掃描核驗', rec.number);

  // 大通知
  reply(event.replyToken, [msgGiftReceived(rec.number)]);
}

function msgAlreadyGot(rec) {
  return {
    type: 'flex', altText: '贈品已領取過',
    contents: {
      type: 'bubble',
      body: {
        type: 'box', layout: 'vertical', paddingAll: 'xl', alignItems: 'center',
        contents: [
          { type: 'text', text: '🎁', size: '5xl', align: 'center' },
          { type: 'text', text: '贈品已領', weight: 'bold', size: 'xxl',
            color: '#888888', align: 'center', margin: 'md' },
          { type: 'separator', margin: 'lg' },
          { type: 'text', text: '序號 ' + pad(rec.number) + '　已於 ' + fmtTime(rec.giftTime) + ' 領取',
            size: 'sm', color: '#AAAAAA', align: 'center', wrap: true, margin: 'md' },
          { type: 'text', text: '感謝您的愛心 ❤️',
            size: 'sm', color: '#C8102E', align: 'center', margin: 'sm' },
        ],
      },
    },
  };
}

function msgGiftReceived(number) {
  return {
    type: 'flex', altText: '🎁 贈品已領，感謝您的愛心捐血！',
    contents: {
      type: 'bubble', size: 'mega',
      body: {
        type: 'box', layout: 'vertical', paddingAll: 'xxl', alignItems: 'center',
        contents: [
          { type: 'text', text: '🎁', size: '5xl', align: 'center' },
          { type: 'text', text: '贈品已領取！', weight: 'bold', size: 'xxl',
            color: '#006600', align: 'center', margin: 'lg' },
          { type: 'separator', margin: 'lg' },
          { type: 'text', text: pad(number),
            size: '5xl', weight: 'bold', color: '#C8102E', align: 'center', margin: 'lg' },
          { type: 'text', text: todayStr(), size: 'xs', color: '#CCCCCC', align: 'center', margin: 'xs' },
          { type: 'separator', margin: 'lg' },
          { type: 'text', text: '感謝您的愛心捐血！',
            weight: 'bold', size: 'xl', color: '#333333', align: 'center', margin: 'lg', wrap: true },
          { type: 'text', text: '🩸 蓮潭8號慈善會衷心感謝\n您每一滴善心與愛心',
            size: 'sm', color: '#888888', align: 'center', wrap: true, margin: 'md' },
        ],
      },
    },
  };
}

function msgApplyGuide() {
  return {
    type: 'flex', altText: '申請成為志工或管理者',
    contents: {
      type: 'bubble',
      header: hdr('🎯 申請志工／管理者', '蓮潭8號慈善會', '#1E3A8A'),
      body: {
        type: 'box', layout: 'vertical', paddingAll: 'lg',
        contents: [
          { type: 'text', text: '您尚未具備志工權限', weight: 'bold', size: 'md', color: '#333333' },
          { type: 'text', text: '請依下列格式，每行一項，直接回傳此對話框：',
            size: 'xs', color: '#888888', wrap: true, margin: 'sm' },
          { type: 'separator', margin: 'md' },
          { type: 'box', layout: 'vertical', margin: 'md', paddingAll: 'md',
            backgroundColor: '#EEF2FF', cornerRadius: '10px',
            contents: [
              { type: 'text', text: '申請志工', size: 'sm', color: '#1E3A8A', weight: 'bold' },
              { type: 'text', text: '（您的姓名）',    size: 'sm', color: '#555555' },
              { type: 'text', text: '（聯絡電話）',    size: 'sm', color: '#555555' },
              { type: 'text', text: '（是/否 本會會員）', size: 'sm', color: '#555555' },
            ]
          },
          { type: 'text', text: '申請管理者：第一行改為「申請管理者」',
            size: 'xxs', color: '#AAAAAA', wrap: true, margin: 'sm' },
        ],
      },
      footer: {
        type: 'box', layout: 'vertical', paddingAll: 'md',
        contents: [
          { type: 'button', height: 'sm', style: 'primary', color: '#1E3A8A',
            action: { type: 'message', label: '📝 點此開始填寫申請',
              text: '申請志工\n（請改為您的姓名）\n（請填入電話）\n（是否本會會員：是/否）' } },
        ],
      },
    },
  };
}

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
          { type: 'text', text: '請點選下方按鈕或底部選單取得今日量血壓序號',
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

function msgNumberCard(number, s) {
  const note = s && s.note ? s.note : '';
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
          { type: 'text', text: '捐血完成後請至贈品區掃描「贈品核驗QR」',
            size: 'xs', color: '#C8102E', wrap: true, align: 'center', margin: 'sm', weight: 'bold' },
        ].concat(note ? [{ type: 'text', text: '📌 ' + note, size: 'xs', color: '#888888', wrap: true, align: 'center', margin: 'sm' }] : []),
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

function msgVolunteerMenu(stats, s) {
  const pct    = stats.total > 0 ? Math.round(stats.gifts / stats.total * 100) : 0;
  const curNum = s ? s.curNum : 0;
  const waiting = stats.maxNum - curNum;
  return {
    type: 'flex', altText: '志工選單｜取號' + stats.total + '人',
    contents: {
      type: 'bubble',
      header: hdr('🎛️ 志工選單', stats.date, '#1E3A8A'),
      body: {
        type: 'box', layout: 'vertical', paddingAll: 'lg', spacing: 'sm',
        contents: [
          row('🔢 最新號碼',  stats.maxNum ? pad(stats.maxNum) : '—'),
          row('📢 當前叫號',  curNum ? pad(curNum) : '—'),
          row('⏳ 等待人數',  waiting > 0 ? waiting + ' 人' : '—'),
          row('👥 已取號',    stats.total + ' 人'),
          row('🎁 已領贈品',  stats.gifts + ' 人'),
          { type: 'separator', margin: 'md' },
          { type: 'text', text: '領取率 ' + progressBar(pct), size: 'xs', color: '#666666', margin: 'sm', wrap: true },
          s && s.status !== '開放'
            ? { type: 'text', text: '⚠️ 系統狀態：' + s.status, size: 'xs', color: '#CC0000', margin: 'sm', weight: 'bold' }
            : { type: 'text', text: '🟢 系統狀態：開放', size: 'xs', color: '#006600', margin: 'sm' },
        ],
      },
      footer: {
        type: 'box', layout: 'vertical', paddingAll: 'md', spacing: 'sm',
        contents: [
          btn('📊 完整儀表板',  'ACT=DASHBOARD', '#1E3A8A'),
          btn('🔄 輪動狀態',   'ACT=ROTATION',  '#555555'),
          btn('📋 今日名單',   'ACT=LIST',      '#777777'),
        ].concat(stats._isAdmin ? [btn('👤 查看權限列表', 'ACT=LISTPERM', '#333333')] : []),
      },
    },
  };
}

function msgDashboard(stats, s) {
  const pct     = stats.total > 0 ? Math.round(stats.gifts / stats.total * 100) : 0;
  const curNum  = s ? s.curNum : 0;
  const waiting = Math.max(0, stats.maxNum - curNum);
  const openStr = s ? s.openTime + ' – ' + s.closeTime : '—';
  return {
    type: 'flex', altText: '儀表板：取號' + stats.total + '，領取' + stats.gifts,
    contents: {
      type: 'bubble',
      header: hdr('📊 活動儀表板', stats.date, '#1E3A8A'),
      body: {
        type: 'box', layout: 'vertical', paddingAll: 'lg',
        contents: [
          row('🏮 活動名稱',  s ? s.name   : '—'),
          row('📅 活動日期',  stats.date),
          row('🟢 系統狀態',  s ? s.status : '—'),
          row('⏰ 開放時間',  openStr),
          { type: 'separator', margin: 'md' },
          row('👥 已取號',    stats.total + ' 人'),
          row('🎁 已領贈品',  stats.gifts + ' 人'),
          row('📉 尚未領取',  (stats.total - stats.gifts) + ' 人'),
          row('🔢 最新號碼',  stats.maxNum ? pad(stats.maxNum) : '—'),
          row('📢 當前叫號',  curNum ? pad(curNum) : '—'),
          row('⏳ 等待人數',  waiting + ' 人'),
          { type: 'separator', margin: 'md' },
          { type: 'text', text: '領取率 ' + progressBar(pct), size: 'sm', color: '#555555', margin: 'sm', wrap: true },
        ],
      },
    },
  };
}

function msgRotation(stats, s) {
  const curNum = s ? s.curNum : 0;
  const next   = curNum + 1;
  const waiting = Math.max(0, stats.maxNum - curNum);
  return {
    type: 'flex', altText: '輪動狀態｜現在叫號 ' + pad(curNum),
    contents: {
      type: 'bubble',
      header: hdr('🔄 號碼輪動狀態', stats.date, '#555555'),
      body: {
        type: 'box', layout: 'vertical', paddingAll: 'lg',
        contents: [
          { type: 'text', text: '📢 當前叫號', size: 'sm', color: '#888888', align: 'center' },
          { type: 'text', text: curNum > 0 ? pad(curNum) : '—', size: '5xl', weight: 'bold', color: '#1E3A8A', align: 'center', margin: 'sm' },
          { type: 'separator', margin: 'md' },
          row('🔢 最新號碼', stats.maxNum ? pad(stats.maxNum) : '—'),
          row('⏳ 等待人數', waiting + ' 人'),
          row('👥 已取號',   stats.total + ' 人'),
          row('🎁 已領贈品', stats.gifts + ' 人'),
          { type: 'separator', margin: 'md' },
          { type: 'text', text: '下方按鈕叫下一號', size: 'xs', color: '#888888', align: 'center', margin: 'sm' },
        ],
      },
      footer: {
        type: 'box', layout: 'vertical', paddingAll: 'md', spacing: 'sm',
        contents: [
          btn('📢 叫號 ' + pad(next), 'ACT=CALL&N=' + next, '#1E3A8A'),
          btn('📊 重整儀表板', 'ACT=ROTATION', '#555555'),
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
            contents: lines.slice(0, half).map(function(l){ return { type: 'text', text: l, size: 'xs', color: '#333333', margin: 'xs' }; }) },
          { type: 'box', layout: 'vertical', flex: 1,
            contents: lines.slice(half).map(function(l){ return { type: 'text', text: l, size: 'xs', color: '#333333', margin: 'xs' }; }) },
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
          { type: 'text', text: '• 已取號：' + s.total + ' 人\n• 已領贈品：' + s.gifts + ' 人\n• 所有取號紀錄\n• 當前叫號歸零',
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
