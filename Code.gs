/**
 * GDPS PLM Aircraft Cleaning Report Bot — Google Apps Script Backend (Code.gs)
 * --------------------------------------------------------------------------
 * Fitur:
 * 1. Menerima payload JSON form pengerjaan pesawat via Web App (doPost).
 * 2. Memvalidasi kolom wajib & mencegah duplikat A/C Reg dalam satu siklus laporan.
 * 3. Memformat Start Report, Finish Report, dan Cleaning Report identik dengan template aktif.
 * 4. Menyimpan setiap entri pesawat ke Google Sheets secara otomatis.
 *
 * Cara Deploy:
 * 1. Buka Google Sheets Anda -> Extensions -> Apps Script.
 * 2. Hapus kode lama di Code.gs, tempel seluruh isi file ini, lalu simpan.
 * 3. Klik Deploy -> New deployment -> Web app -> Execute as: Me -> Who has access: Anyone.
 * 4. Salin Web app URL (.../exec) lalu tempel di menu Pengaturan Sheets pada aplikasi/APK.
 */

const CONFIG = {
  SPREADSHEET_ID: "GANTI_DENGAN_SPREADSHEET_ID_ANDA",
  SHEET_NAME: "AUTO_MONTHLY", // Otomatis buat sheet per bulan (mis. "Desember 2026")
  TEAM_HEADER: "Team TNL-7 & Team GMF CGK.",
  COMPANY_NAME: "PT. GDPS",
  STATION_CODE: "Sta. PLM",
};

const TEMPLATES = {
  "startTemplate": "*{{date}}*\n*START REPORT – AIRCRAFT CLEANING*\n\n{{greeting}} {{teamHeader}}\n\nIzin menginformasikan bahwa pekerjaan Aircraft Cleaning akan dimulai dengan detail sebagai berikut:\n\n*A/C Reg*       : {{acReg}}\n*Flight*            : {{flight}}\n*Parking Stand* : {{parkingStand}}\n*Job*                : {{job}}\n*Vacuum*         : {{vacuum}}\n*Start Time*    : {{startTime}} WIB\n\nDemikian informasi dimulainya pekerjaan kami sampaikan.\nTerima kasih.\n\n*{{companyName}}*\n*{{stationCode}}*",
  "finishTemplate": "*{{date}}*\n*FINISH REPORT – AIRCRAFT CLEANING*\n\n{{greeting}} {{teamHeader}}\n\nIzin menginformasikan bahwa pekerjaan Aircraft Cleaning telah selesai dilaksanakan dengan detail sebagai berikut:\n\n*A/C Reg*       : {{acReg}}\n*Flight*            : {{flight}}\n*Parking Stand* : {{parkingStand}}\n*Job*                : {{job}}\n*Vacuum*         : {{vacuum}}\n*Start Time*    : {{startTime}} WIB\n*Finish Time*   : {{finishTime}} WIB\n*Status*            : {{status}}\n\nDokumentasi pelaksanaan dan hasil pekerjaan akan disampaikan pada akhir shift.\n\nDemikian informasi penyelesaian pekerjaan kami sampaikan.\nTerima kasih.\n\n*{{companyName}}*\n*{{stationCode}}*",
  "cleaningHeaderTemplate": "*_CLEANING REPORT_* \n_*{{date}}*_",
  "cleaningGroupTemplate": "*{{job}}*\n===================",
  "cleaningItemTemplate": "{{index}}.{{acReg}} x{{flight}}\nStart/Finish({{startTime}}/{{finishTime}}) {{recapStatus}} ",
  "cleaningFooterTemplate": "Terima kasih\nSta, GDPS PLM"
};

const INDONESIAN_DAYS = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
const INDONESIAN_MONTHS = [
  'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
  'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'
];

function formatIndonesianDate(isoDate) {
  const parts = String(isoDate).split('-').map(Number);
  if (parts.length !== 3) return isoDate;
  const d = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2], 12, 0, 0));
  return INDONESIAN_DAYS[d.getUTCDay()] + ', ' + parts[2] + ' ' + INDONESIAN_MONTHS[parts[1] - 1] + ' ' + parts[0];
}

function getMonthlySheetName(isoDate) {
  const parts = String(isoDate || '').split('-').map(Number);
  if (parts.length === 3 && parts[1] >= 1 && parts[1] <= 12) {
    return INDONESIAN_MONTHS[parts[1] - 1] + ' ' + parts[0];
  }
  const now = new Date();
  return INDONESIAN_MONTHS[now.getMonth()] + ' ' + now.getFullYear();
}

function interpolate(tpl, vars) {
  const safeVars = vars || {};
  return String(tpl || '').replace(/\{\{(\w+)\}\}/g, function (match, key) {
    return Object.prototype.hasOwnProperty.call(safeVars, key) ? safeVars[key] : match;
  });
}

function validateEntries(entries) {
  const errors = [];
  const seenRegs = {};
  entries.forEach(function (e, i) {
    const row = i + 1;
    const reg = String(e.acReg || '').trim().toUpperCase();
    if (!reg) errors.push('Baris #' + row + ': A/C Reg wajib diisi.');
    if (reg && seenRegs[reg]) errors.push('Baris #' + row + ': A/C Reg duplikat (' + reg + ').');
    if (reg) seenRegs[reg] = true;
    if (!String(e.flight || '').trim()) errors.push('Baris #' + row + ': Flight wajib diisi.');
    if (!String(e.parkingStand || '').trim()) errors.push('Baris #' + row + ': Parking Stand wajib diisi.');
    if (!String(e.startTime || '').trim()) errors.push('Baris #' + row + ': Start Time wajib diisi.');
  });
  return errors;
}

function generateReports(payload) {
  const dateLabel = formatIndonesianDate(payload.dateStr);
  const greeting = payload.greeting || 'Selamat Malam';
  const entries = payload.entries || [];

  const startReports = [];
  const finishReports = [];
  const grouped = {};
  const priorityJobs = ['Daily Interior Cleaning', 'Interior Cleaning'];

  entries.forEach(function (entry) {
    const job = entry.job || (entry.airline === 'Citilink' ? 'Daily Interior Cleaning' : 'Interior Cleaning');
    const vars = {
      date: dateLabel,
      greeting: greeting,
      teamHeader: payload.teamHeader || CONFIG.TEAM_HEADER,
      companyName: payload.companyName || CONFIG.COMPANY_NAME,
      stationCode: payload.stationCode || CONFIG.STATION_CODE,
      airline: entry.airline || 'Citilink',
      acReg: entry.acReg || '-',
      flight: entry.flight || '-',
      parkingStand: entry.parkingStand || '-',
      job: job,
      vacuum: entry.vacuum || 'Dry Vacuuming',
      startTime: entry.startTime || '-',
      finishTime: entry.finishTime || '-',
      status: entry.status || 'COMPLETED',
      recapStatus: entry.recapStatus || 'Closed',
    };

    startReports.push(interpolate(TEMPLATES.startTemplate, vars));
    finishReports.push(interpolate(TEMPLATES.finishTemplate, vars));

    if (!grouped[job]) grouped[job] = [];
    grouped[job].push(vars);
  });

  const cleaningBlocks = [
    interpolate(TEMPLATES.cleaningHeaderTemplate, { date: dateLabel })
  ];

  const orderedJobs = priorityJobs
    .filter(function (j) { return grouped[j] && grouped[j].length > 0; })
    .concat(Object.keys(grouped).filter(function (j) { return priorityJobs.indexOf(j) === -1; }));

  orderedJobs.forEach(function (jobTitle) {
    const groupLines = [
      interpolate(TEMPLATES.cleaningGroupTemplate, { job: jobTitle, date: dateLabel })
    ];
    grouped[jobTitle].forEach(function (vars, idx) {
      const itemVars = Object.assign({}, vars, { index: String(idx + 1) });
      groupLines.push(interpolate(TEMPLATES.cleaningItemTemplate, itemVars));
    });
    cleaningBlocks.push(groupLines.join('\n'));
  });

  cleaningBlocks.push(interpolate(TEMPLATES.cleaningFooterTemplate, { date: dateLabel }));

  return {
    startReports: startReports,
    finishReports: finishReports,
    cleaningReport: cleaningBlocks.join('\n\n'),
  };
}

function appendToSpreadsheet(payload) {
  const ss =
    CONFIG.SPREADSHEET_ID && CONFIG.SPREADSHEET_ID !== 'GANTI_DENGAN_SPREADSHEET_ID_ANDA'
      ? SpreadsheetApp.openById(CONFIG.SPREADSHEET_ID)
      : SpreadsheetApp.getActiveSpreadsheet();
  if (!ss) {
    throw new Error('Spreadsheet aktif tidak ditemukan. Jalankan script ini dari dalam Google Sheets (Extensions -> Apps Script) atau isi CONFIG.SPREADSHEET_ID.');
  }
  const requestedSheet = payload.sheetName ? String(payload.sheetName).trim() : '';
  const targetSheetName =
    requestedSheet && requestedSheet !== 'AUTO_MONTHLY' && requestedSheet !== 'Log Harian Cleaning'
      ? requestedSheet
      : CONFIG.SHEET_NAME && CONFIG.SHEET_NAME !== 'AUTO_MONTHLY' && CONFIG.SHEET_NAME !== 'Log Harian Cleaning'
        ? CONFIG.SHEET_NAME
        : getMonthlySheetName(payload.dateStr);
  let sheet = ss.getSheetByName(targetSheetName);
  if (!sheet) {
    sheet = ss.insertSheet(targetSheetName);
    sheet.setFrozenRows(1);
  }
  if (sheet.getLastRow() === 0) {
    sheet.appendRow([
      'Tanggal (ISO)', 'Hari & Tanggal', 'Maskapai', 'A/C Reg', 'Flight',
      'Parking Stand', 'Job', 'Vacuum', 'Start Time (WIB)', 'Finish Time (WIB)',
      'Status', 'Recap Status', 'Waktu Dicatat'
    ]);
    sheet.setFrozenRows(1);
  }
  const dateLabel = formatIndonesianDate(payload.dateStr);
  const nowStr = Utilities.formatDate(new Date(), 'Asia/Jakarta', 'yyyy-MM-dd HH:mm:ss');
  const rows = (payload.entries || []).map(function (e) {
    return [
      payload.dateStr,
      dateLabel,
      e.airline,
      e.acReg,
      e.flight,
      e.parkingStand,
      e.job,
      e.vacuum,
      e.startTime ? e.startTime + ' WIB' : '',
      e.finishTime ? e.finishTime + ' WIB' : '',
      e.status || 'COMPLETED',
      e.recapStatus || 'Closed',
      nowStr
    ];
  });
  if (rows.length > 0) {
    sheet.getRange(sheet.getLastRow() + 1, 1, rows.length, rows[0].length).setValues(rows);
  }
  return { appendedRows: rows.length, sheetName: targetSheetName };
}

function doGet() {
  return ContentService.createTextOutput(JSON.stringify({
    ok: true,
    service: 'GDPS PLM Aircraft Cleaning Report Bot'
  })).setMimeType(ContentService.MimeType.JSON);
}

function doPost(e) {
  try {
    const payload = JSON.parse(e.postData.contents);
    const errors = validateEntries(payload.entries || []);
    if (errors.length > 0) {
      return ContentService.createTextOutput(JSON.stringify({ ok: false, errors: errors }))
        .setMimeType(ContentService.MimeType.JSON);
    }
    const reports = generateReports(payload);
    const writeResult = appendToSpreadsheet(payload);
    return ContentService.createTextOutput(JSON.stringify({
      ok: true,
      appendedRows: writeResult.appendedRows,
      sheetName: writeResult.sheetName,
      reports: reports
    })).setMimeType(ContentService.MimeType.JSON);
  } catch (err) {
    return ContentService.createTextOutput(JSON.stringify({
      ok: false,
      error: String(err)
    })).setMimeType(ContentService.MimeType.JSON);
  }
}
