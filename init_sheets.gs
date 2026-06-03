// ============================================================
// 蓮潭8號慈善會｜Google Sheets 初始化腳本
// 第一次執行此函式建立所有工作表與表頭
// ============================================================

function initSheets() {
  const spreadsheet = SpreadsheetApp.getActiveSpreadsheet();

  // ── 1. 取號紀錄 ──
  let qSheet = spreadsheet.getSheetByName('取號紀錄');
  if (!qSheet) qSheet = spreadsheet.insertSheet('取號紀錄');
  qSheet.clearContents();
  const qHeaders = ['序號', 'LINE_ID雜湊(不記名)', '取號時間', '量血壓時間', '捐血完成時間', '領取贈品時間', '備註', '活動日期'];
  qSheet.getRange(1, 1, 1, qHeaders.length).setValues([qHeaders]);
  qSheet.getRange(1, 1, 1, qHeaders.length)
    .setBackground('#C8102E')
    .setFontColor('#FFFFFF')
    .setFontWeight('bold');
  qSheet.setFrozenRows(1);
  qSheet.setColumnWidth(1, 60);
  qSheet.setColumnWidth(2, 180);
  qSheet.setColumnWidth(3, 140);
  qSheet.setColumnWidth(4, 140);
  qSheet.setColumnWidth(5, 140);
  qSheet.setColumnWidth(6, 140);
  qSheet.setColumnWidth(7, 100);
  qSheet.setColumnWidth(8, 100);

  // ── 2. 活動設定 ──
  let sSheet = spreadsheet.getSheetByName('活動設定');
  if (!sSheet) sSheet = spreadsheet.insertSheet('活動設定');
  sSheet.clearContents();
  const settings = [
    ['設定項目', '值', '說明'],
    ['活動名稱', '蓮潭8號慈善會捐血活動', '活動名稱（顯示用）'],
    ['活動地點', '高雄市蓮潭', '活動地點（顯示用）'],
    ['注意事項', '請攜帶健保卡，活動當日需空腹', '顯示在取號頁面'],
  ];
  sSheet.getRange(1, 1, settings.length, 3).setValues(settings);
  sSheet.getRange(1, 1, 1, 3)
    .setBackground('#1E3A8A')
    .setFontColor('#FFFFFF')
    .setFontWeight('bold');
  sSheet.setFrozenRows(1);
  sSheet.setColumnWidths(1, 3, 200);

  // ── 3. 操作日誌 ──
  let lSheet = spreadsheet.getSheetByName('操作日誌');
  if (!lSheet) lSheet = spreadsheet.insertSheet('操作日誌');
  lSheet.clearContents();
  const lHeaders = ['時間', '操作者雜湊', '操作類型', '序號'];
  lSheet.getRange(1, 1, 1, lHeaders.length).setValues([lHeaders]);
  lSheet.getRange(1, 1, 1, lHeaders.length)
    .setBackground('#555555')
    .setFontColor('#FFFFFF')
    .setFontWeight('bold');
  lSheet.setFrozenRows(1);
  lSheet.setColumnWidths(1, 4, 160);

  // ── 4. 儀表板（公式自動計算）──
  let dSheet = spreadsheet.getSheetByName('儀表板');
  if (!dSheet) dSheet = spreadsheet.insertSheet('儀表板');
  dSheet.clearContents();

  const today = Utilities.formatDate(new Date(), 'Asia/Taipei', 'yyyy-MM-dd');
  const dashData = [
    ['📊 活動儀表板', '', ''],
    ['今日日期', today, ''],
    ['', '', ''],
    ['統計項目', '人數', '說明'],
    ['已取號', `=COUNTIF(取號紀錄!H:H,"${today}")`, '當日取號總人數'],
    ['量血壓完成', `=COUNTIFS(取號紀錄!H:H,"${today}",取號紀錄!D:D,"<>")`, '已記錄量血壓'],
    ['捐血完成', `=COUNTIFS(取號紀錄!H:H,"${today}",取號紀錄!E:E,"<>")`, '已確認捐血完成'],
    ['已領贈品', `=COUNTIFS(取號紀錄!H:H,"${today}",取號紀錄!F:F,"<>")`, '已領取贈品'],
    ['', '', ''],
    ['最新號碼', `=IF(COUNTIF(取號紀錄!H:H,"${today}")=0,"—",MAXIFS(取號紀錄!A:A,取號紀錄!H:H,"${today}"))`, '今日已發到第幾號'],
    ['尚未完成捐血', `=COUNTIFS(取號紀錄!H:H,"${today}",取號紀錄!E:E,"")`, '取號但未確認捐血'],
    ['未領贈品(已捐血)', `=COUNTIFS(取號紀錄!H:H,"${today}",取號紀錄!E:E,"<>",取號紀錄!F:F,"")`, '已捐血但未領取贈品'],
  ];
  dSheet.getRange(1, 1, dashData.length, 3).setValues(dashData);
  dSheet.getRange(1, 1, 1, 3).merge()
    .setBackground('#C8102E').setFontColor('#FFFFFF')
    .setFontWeight('bold').setFontSize(16).setHorizontalAlignment('center');
  dSheet.getRange(4, 1, 1, 3)
    .setBackground('#1E3A8A').setFontColor('#FFFFFF').setFontWeight('bold');
  dSheet.setColumnWidths(1, 3, 180);

  SpreadsheetApp.getUi().alert(
    '✅ 初始化完成！\n\n' +
    '已建立以下工作表：\n' +
    '• 取號紀錄\n• 活動設定\n• 操作日誌\n• 儀表板\n\n' +
    '請至「擴充功能→Apps Script→專案設定」\n' +
    '填入 Script Properties 後再部署為 Web App。'
  );
}

// 清除今日資料（活動結束/重置用）
function clearTodayData() {
  const ui = SpreadsheetApp.getUi();
  const res = ui.alert('確認清除', '是否清除今日所有取號資料？此操作無法復原。', ui.ButtonSet.YES_NO);
  if (res !== ui.Button.YES) return;

  const spreadsheet = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = spreadsheet.getSheetByName('取號紀錄');
  const today = Utilities.formatDate(new Date(), 'Asia/Taipei', 'yyyy-MM-dd');
  const data  = sheet.getDataRange().getValues();

  const toDelete = [];
  for (let i = data.length - 1; i >= 1; i--) {
    if (data[i][7] === today) toDelete.push(i + 1);
  }
  toDelete.forEach(row => sheet.deleteRow(row));
  ui.alert(`✅ 已清除 ${toDelete.length} 筆今日資料`);
}

// 匯出今日資料為 CSV 連結（供管理員備份）
function exportTodayCSV() {
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName('取號紀錄');
  const today = Utilities.formatDate(new Date(), 'Asia/Taipei', 'yyyy-MM-dd');
  const data  = sheet.getDataRange().getValues();

  const header = data[0];
  const rows   = data.filter((r, i) => i > 0 && r[7] === today);

  const csv = [header, ...rows].map(r =>
    r.map(cell => {
      if (cell instanceof Date) return Utilities.formatDate(cell, 'Asia/Taipei', 'yyyy-MM-dd HH:mm:ss');
      return `"${String(cell).replace(/"/g, '""')}"`;
    }).join(',')
  ).join('\n');

  const blob = Utilities.newBlob(csv, 'text/csv', `捐血活動_${today}.csv`);
  const file = DriveApp.createFile(blob);
  file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);

  SpreadsheetApp.getUi().alert(`✅ CSV 匯出完成\n\n下載連結（請複製）：\n${file.getDownloadUrl()}`);
}
