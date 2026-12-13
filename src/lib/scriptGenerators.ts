import { CustomTemplates, DailyReportMeta, UserSettings } from '../types';

/**
 * Generates a complete, ready-to-deploy Google Apps Script (Code.gs)
 * synchronized with the user's active templates & spreadsheet configuration.
 */
export function generateGoogleAppsScript(
  templates: CustomTemplates,
  settings: UserSettings,
  meta: DailyReportMeta
): string {
  const sheetId = settings.spreadsheetId || 'GANTI_DENGAN_SPREADSHEET_ID_ANDA';
  const sheetTab =
    settings.sheetName && settings.sheetName !== 'Log Harian Cleaning'
      ? settings.sheetName
      : 'AUTO_MONTHLY';

  return `/**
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
 * 2. Tempel seluruh kode ini ke Code.gs, lalu simpan.
 * 3. Klik Deploy -> New deployment -> Web app -> Execute as: Me -> Who has access: Anyone.
 */

const CONFIG = {
  SPREADSHEET_ID: ${JSON.stringify(sheetId)},
  SHEET_NAME: ${JSON.stringify(sheetTab)},
  TEAM_HEADER: ${JSON.stringify(meta.teamHeader)},
  COMPANY_NAME: ${JSON.stringify(meta.companyName)},
  STATION_CODE: ${JSON.stringify(meta.stationCode)},
};

const TEMPLATES = ${JSON.stringify(templates, null, 2)};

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
  return String(tpl || '').replace(/\\{\\{(\\w+)\\}\\}/g, function (match, key) {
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
    cleaningBlocks.push(groupLines.join('\\n'));
  });

  cleaningBlocks.push(interpolate(TEMPLATES.cleaningFooterTemplate, { date: dateLabel }));

  return {
    startReports: startReports,
    finishReports: finishReports,
    cleaningReport: cleaningBlocks.join('\\n\\n'),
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
`;
}

/**
 * Generates a complete, standalone Python backend script (report_bot.py)
 * using gspread + google-auth synchronized with the user's active templates.
 */
export function generatePythonScript(
  templates: CustomTemplates,
  settings: UserSettings,
  meta: DailyReportMeta
): string {
  const sheetId = settings.spreadsheetId || 'GANTI_DENGAN_SPREADSHEET_ID_ANDA';
  const sheetTab =
    settings.sheetName && settings.sheetName !== 'Log Harian Cleaning'
      ? settings.sheetName
      : 'AUTO_MONTHLY';

  return `"""
GDPS PLM Aircraft Cleaning Report Bot — Python Backend Script (report_bot.py)
-----------------------------------------------------------------------------
Dependensi:
    pip install gspread google-auth

Penggunaan:
    Siapkan file credentials service account Google (credentials.json),
    sesuaikan SPREADSHEET_ID di bawah, lalu jalankan:
    python report_bot.py
"""

from datetime import datetime
import json
import re
from typing import Dict, List

import gspread
from google.oauth2.service_account import Credentials

SPREADSHEET_ID = ${JSON.stringify(sheetId)}
SHEET_NAME = ${JSON.stringify(sheetTab)}
DEFAULT_TEAM_HEADER = ${JSON.stringify(meta.teamHeader)}
DEFAULT_COMPANY_NAME = ${JSON.stringify(meta.companyName)}
DEFAULT_STATION_CODE = ${JSON.stringify(meta.stationCode)}

TEMPLATES = ${JSON.stringify(templates, null, 2)}

INDONESIAN_DAYS = ["Senin", "Selasa", "Rabu", "Kamis", "Jumat", "Sabtu", "Minggu"]
INDONESIAN_MONTHS = [
    "Januari", "Februari", "Maret", "April", "Mei", "Juni",
    "Juli", "Agustus", "September", "Oktober", "November", "Desember",
]


def format_indonesian_date(iso_date: str) -> str:
    dt = datetime.strptime(iso_date, "%Y-%m-%d")
    return f"{INDONESIAN_DAYS[dt.weekday()]}, {dt.day} {INDONESIAN_MONTHS[dt.month - 1]} {dt.year}"


def interpolate(template: str, variables: Dict[str, str]) -> str:
    return re.sub(
        r"\\{\\{(\\w+)\\}\\}",
        lambda m: str(variables.get(m.group(1), m.group(0))),
        template,
    )


def validate_entries(entries: List[Dict[str, str]]) -> List[str]:
    errors: List[str] = []
    seen_regs = set()
    for idx, entry in enumerate(entries, start=1):
        reg = entry.get("acReg", "").strip().upper()
        if not reg:
            errors.append(f"Baris #{idx}: A/C Reg wajib diisi.")
        elif reg in seen_regs:
            errors.append(f"Baris #{idx}: A/C Reg duplikat ({reg}) dalam satu siklus laporan.")
        else:
            seen_regs.add(reg)

        for field, label in [
            ("flight", "Flight"),
            ("parkingStand", "Parking Stand"),
            ("startTime", "Start Time"),
        ]:
            if not entry.get(field, "").strip():
                errors.append(f"Baris #{idx}: {label} wajib diisi.")
    return errors


def build_reports(
    date_str: str,
    entries: List[Dict[str, str]],
    greeting: str = "Selamat Malam",
) -> Dict[str, object]:
    date_label = format_indonesian_date(date_str)
    start_reports: List[str] = []
    finish_reports: List[str] = []
    grouped: Dict[str, List[Dict[str, str]]] = {}

    for entry in entries:
        airline = entry.get("airline", "Citilink")
        job = entry.get("job") or (
            "Daily Interior Cleaning" if airline == "Citilink" else "Interior Cleaning"
        )
        variables = {
            "date": date_label,
            "greeting": greeting,
            "teamHeader": DEFAULT_TEAM_HEADER,
            "companyName": DEFAULT_COMPANY_NAME,
            "stationCode": DEFAULT_STATION_CODE,
            "airline": airline,
            "acReg": entry.get("acReg", "-"),
            "flight": entry.get("flight", "-"),
            "parkingStand": entry.get("parkingStand", "-"),
            "job": job,
            "vacuum": entry.get("vacuum", "Dry Vacuuming"),
            "startTime": entry.get("startTime", "-"),
            "finishTime": entry.get("finishTime", "-"),
            "status": entry.get("status", "COMPLETED"),
            "recapStatus": entry.get("recapStatus", "Closed"),
        }
        start_reports.append(interpolate(TEMPLATES["startTemplate"], variables))
        finish_reports.append(interpolate(TEMPLATES["finishTemplate"], variables))
        grouped.setdefault(job, []).append(variables)

    blocks = [interpolate(TEMPLATES["cleaningHeaderTemplate"], {"date": date_label})]
    priority = ["Daily Interior Cleaning", "Interior Cleaning"]
    ordered_jobs = [j for j in priority if j in grouped] + [
        j for j in grouped if j not in priority
    ]

    for job_title in ordered_jobs:
        group_lines = [
            interpolate(
                TEMPLATES["cleaningGroupTemplate"],
                {"job": job_title, "date": date_label},
            )
        ]
        for idx, item in enumerate(grouped[job_title], start=1):
            group_lines.append(
                interpolate(
                    TEMPLATES["cleaningItemTemplate"],
                    {**item, "index": str(idx)},
                )
            )
        blocks.append("\\n".join(group_lines))

    blocks.append(interpolate(TEMPLATES["cleaningFooterTemplate"], {"date": date_label}))

    return {
        "start_reports": start_reports,
        "finish_reports": finish_reports,
        "cleaning_report": "\\n\\n".join(blocks),
    }


def get_monthly_sheet_name(iso_date: str) -> str:
    dt = datetime.strptime(iso_date, "%Y-%m-%d")
    return f"{INDONESIAN_MONTHS[dt.month - 1]} {dt.year}"


def save_to_google_sheets(
    date_str: str,
    entries: List[Dict[str, str]],
    credentials_file: str = "credentials.json",
) -> int:
    scopes = ["https://www.googleapis.com/auth/spreadsheets"]
    creds = Credentials.from_service_account_file(credentials_file, scopes=scopes)
    client = gspread.authorize(creds)
    spreadsheet = client.open_by_key(SPREADSHEET_ID)

    target_sheet = (
        get_monthly_sheet_name(date_str)
        if not SHEET_NAME or SHEET_NAME in ("AUTO_MONTHLY", "Log Harian Cleaning")
        else SHEET_NAME
    )

    try:
        worksheet = spreadsheet.worksheet(target_sheet)
    except gspread.WorksheetNotFound:
        worksheet = spreadsheet.add_worksheet(title=target_sheet, rows=1000, cols=13)
        worksheet.freeze(rows=1)

    if not worksheet.row_values(1):
        worksheet.append_row([
            "Tanggal (ISO)", "Hari & Tanggal", "Maskapai", "A/C Reg", "Flight",
            "Parking Stand", "Job", "Vacuum", "Start Time (WIB)", "Finish Time (WIB)",
            "Status", "Recap Status", "Waktu Dicatat",
        ])

    date_label = format_indonesian_date(date_str)
    recorded_at = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
    rows = [
        [
            date_str,
            date_label,
            e.get("airline", ""),
            e.get("acReg", ""),
            e.get("flight", ""),
            e.get("parkingStand", ""),
            e.get("job", ""),
            e.get("vacuum", "Dry Vacuuming"),
            f"{e.get('startTime', '')} WIB" if e.get("startTime") else "",
            f"{e.get('finishTime', '')} WIB" if e.get("finishTime") else "",
            e.get("status", "COMPLETED"),
            e.get("recapStatus", "Closed"),
            recorded_at,
        ]
        for e in entries
    ]
    worksheet.append_rows(rows, value_input_option="USER_ENTERED")
    return len(rows)


if __name__ == "__main__":
    sample_entries = [
        {
            "airline": "Citilink",
            "acReg": "PK-GLR",
            "flight": "QG 988",
            "parkingStand": "7",
            "job": "Daily Interior Cleaning",
            "vacuum": "Dry Vacuuming",
            "startTime": "21:15",
            "finishTime": "22:15",
            "status": "COMPLETED",
            "recapStatus": "Closed",
        },
        {
            "airline": "Garuda",
            "acReg": "PK-GUH",
            "flight": "GA 112",
            "parkingStand": "9",
            "job": "Interior Cleaning",
            "vacuum": "Dry Vacuuming",
            "startTime": "20:10",
            "finishTime": "21:10",
            "status": "COMPLETED",
            "recapStatus": "Closed",
        },
    ]

    errs = validate_entries(sample_entries)
    if errs:
        print("Validasi gagal:", json.dumps(errs, indent=2))
    else:
        output = build_reports("2026-12-01", sample_entries)
        print("=== CLEANING REPORT ===")
        print(output["cleaning_report"])
`;
}

/**
 * Generates a standalone, zero-dependency Rust source file (main.rs)
 * synchronized with the user's active templates & station configuration.
 * Can be compiled directly with `rustc main.rs` or run via the full Cargo project in `/rust/`.
 */
export function generateRustScript(
  templates: CustomTemplates,
  settings: UserSettings,
  meta: DailyReportMeta
): string {
  const rustStr = (s: string) => JSON.stringify(s);
  const sheetTab =
    settings.sheetName && settings.sheetName !== 'Log Harian Cleaning'
      ? settings.sheetName
      : 'AUTO_MONTHLY';
  const appsScriptUrl = settings.appsScriptUrl || '';

  return `//! GDPS PLM Aircraft Cleaning Report Bot — Standalone Rust (main.rs)
//! ------------------------------------------------------------------
//! Kompilasi & Jalankan (tanpa crate eksternal):
//!     rustc -O main.rs -o gdps_bot && ./gdps_bot
//!
//! Proyek Rust modular lengkap (CLI + JSON Storage + HTTP API + Cargo Tests)
//! juga tersedia di folder \`rust/\`:
//!     cd rust && cargo test && cargo run -- demo

use std::collections::{HashMap, HashSet};
use std::process::Command;

const TEAM_HEADER: &str = ${rustStr(meta.teamHeader)};
const COMPANY_NAME: &str = ${rustStr(meta.companyName)};
const STATION_CODE: &str = ${rustStr(meta.stationCode)};
const SHEET_MODE: &str = ${rustStr(sheetTab)};
const APPS_SCRIPT_URL: &str = ${rustStr(appsScriptUrl)};

const START_TEMPLATE: &str = ${rustStr(templates.startTemplate)};
const FINISH_TEMPLATE: &str = ${rustStr(templates.finishTemplate)};
const CLEANING_HEADER_TEMPLATE: &str = ${rustStr(templates.cleaningHeaderTemplate)};
const CLEANING_GROUP_TEMPLATE: &str = ${rustStr(templates.cleaningGroupTemplate)};
const CLEANING_ITEM_TEMPLATE: &str = ${rustStr(templates.cleaningItemTemplate)};
const CLEANING_FOOTER_TEMPLATE: &str = ${rustStr(templates.cleaningFooterTemplate)};

const DAYS: [&str; 7] = ["Minggu", "Senin", "Selasa", "Rabu", "Kamis", "Jumat", "Sabtu"];
const MONTHS: [&str; 12] = [
    "Januari", "Februari", "Maret", "April", "Mei", "Juni",
    "Juli", "Agustus", "September", "Oktober", "November", "Desember",
];

#[derive(Debug, Clone)]
struct AircraftEntry {
    airline: &'static str,
    ac_reg: &'static str,
    flight: &'static str,
    parking_stand: &'static str,
    job: &'static str,
    vacuum: &'static str,
    start_time: &'static str,
    finish_time: &'static str,
    status: &'static str,
    recap_status: &'static str,
}

fn parse_iso(date_str: &str) -> Option<(i32, u32, u32)> {
    let p: Vec<&str> = date_str.trim().split('-').collect();
    if p.len() != 3 { return None; }
    let y: i32 = p[0].parse().ok()?;
    let m: u32 = p[1].parse().ok()?;
    let d: u32 = p[2].parse().ok()?;
    if !(1..=12).contains(&m) || !(1..=31).contains(&d) { return None; }
    Some((y, m, d))
}

fn format_indonesian_date(date_str: &str) -> String {
    let Some((y, m, d)) = parse_iso(date_str) else {
        return date_str.to_string();
    };
    const T: [i32; 12] = [0, 3, 2, 5, 0, 3, 5, 1, 4, 6, 2, 4];
    let adj_y = if m < 3 { y - 1 } else { y };
    let dow = ((adj_y + adj_y / 4 - adj_y / 100 + adj_y / 400 + T[(m - 1) as usize] + d as i32) % 7).rem_euclid(7) as usize;
    format!("{}, {} {} {}", DAYS[dow], d, MONTHS[(m - 1) as usize], y)
}

fn get_monthly_sheet_name(date_str: &str) -> String {
    if SHEET_MODE != "AUTO_MONTHLY" && !SHEET_MODE.is_empty() {
        return SHEET_MODE.to_string();
    }
    let Some((y, m, _)) = parse_iso(date_str) else {
        return "Daily_Log".to_string();
    };
    format!("{} {}", MONTHS[(m - 1) as usize], y)
}

fn interpolate(tpl: &str, vars: &HashMap<&str, String>) -> String {
    let mut out = tpl.to_string();
    for (k, v) in vars {
        out = out.replace(&format!("{{{{{}}}}}", k), v);
    }
    out
}

fn validate_entries(entries: &[AircraftEntry]) -> Vec<String> {
    let mut errors = Vec::new();
    let mut seen = HashSet::new();
    for (i, e) in entries.iter().enumerate() {
        let row = i + 1;
        let reg = e.ac_reg.trim().to_uppercase();
        if reg.is_empty() {
            errors.push(format!("Baris #{}: A/C Reg wajib diisi.", row));
        } else if !seen.insert(format!("{}|{}", reg, e.flight.trim().to_uppercase())) {
            errors.push(format!("Baris #{}: Duplikat A/C Reg & Flight ({} / {}).", row, reg, e.flight));
        }
        if e.flight.trim().is_empty() { errors.push(format!("Baris #{}: Flight wajib diisi.", row)); }
        if e.parking_stand.trim().is_empty() { errors.push(format!("Baris #{}: Parking Stand wajib diisi.", row)); }
        if e.start_time.trim().is_empty() { errors.push(format!("Baris #{}: Start Time wajib diisi.", row)); }
    }
    errors
}

fn generate_cleaning_report(date_str: &str, entries: &[AircraftEntry]) -> String {
    let date_label = format_indonesian_date(date_str);
    let mut hdr = HashMap::new();
    hdr.insert("date", date_label.clone());
    hdr.insert("companyName", COMPANY_NAME.to_string());
    hdr.insert("stationCode", STATION_CODE.to_string());

    let mut grouped: HashMap<&str, Vec<&AircraftEntry>> = HashMap::new();
    for e in entries {
        grouped.entry(e.job).or_default().push(e);
    }

    let mut ordered: Vec<&str> = Vec::new();
    for prio in ["Daily Interior Cleaning", "Interior Cleaning"] {
        if grouped.contains_key(prio) { ordered.push(prio); }
    }
    for e in entries {
        if !ordered.contains(&e.job) { ordered.push(e.job); }
    }

    let mut blocks = vec![interpolate(CLEANING_HEADER_TEMPLATE, &hdr)];
    for job in ordered {
        let mut gvars = HashMap::new();
        gvars.insert("job", job.to_string());
        gvars.insert("date", date_label.clone());
        let mut lines = vec![interpolate(CLEANING_GROUP_TEMPLATE, &gvars)];
        for (idx, item) in grouped[job].iter().enumerate() {
            let mut iv = HashMap::new();
            iv.insert("index", (idx + 1).to_string());
            iv.insert("acReg", item.ac_reg.to_string());
            iv.insert("flight", item.flight.to_string());
            iv.insert("startTime", item.start_time.to_string());
            iv.insert("finishTime", item.finish_time.to_string());
            iv.insert("recapStatus", item.recap_status.to_string());
            lines.push(interpolate(CLEANING_ITEM_TEMPLATE, &iv));
        }
        blocks.push(lines.join("\\n"));
    }
    blocks.push(interpolate(CLEANING_FOOTER_TEMPLATE, &hdr));
    blocks.join("\\n\\n")
}

fn main() {
    let date_str = ${rustStr(meta.dateStr || '2026-12-01')};
    let greeting = ${rustStr(meta.greeting)};
    let entries = vec![
        AircraftEntry {
            airline: "Citilink", ac_reg: "PK-GLR", flight: "QG 998", parking_stand: "2",
            job: "Daily Interior Cleaning", vacuum: "Dry Vacuuming",
            start_time: "22:30", finish_time: "23:45", status: "COMPLETED", recap_status: "Closed",
        },
        AircraftEntry {
            airline: "Garuda", ac_reg: "PK-GUH", flight: "GA 118", parking_stand: "5",
            job: "Interior Cleaning", vacuum: "Dry Vacuuming",
            start_time: "21:40", finish_time: "22:25", status: "COMPLETED", recap_status: "Closed",
        },
    ];

    let errors = validate_entries(&entries);
    if !errors.is_empty() {
        eprintln!("Validasi gagal: {:?}", errors);
        std::process::exit(1);
    }

    let date_label = format_indonesian_date(date_str);
    println!("Tab Google Sheets Bulanan: {}", get_monthly_sheet_name(date_str));
    for e in &entries {
        let mut vars = HashMap::new();
        vars.insert("date", date_label.clone());
        vars.insert("greeting", greeting.to_string());
        vars.insert("teamHeader", TEAM_HEADER.to_string());
        vars.insert("companyName", COMPANY_NAME.to_string());
        vars.insert("stationCode", STATION_CODE.to_string());
        vars.insert("airline", e.airline.to_string());
        vars.insert("acReg", e.ac_reg.to_string());
        vars.insert("flight", e.flight.to_string());
        vars.insert("parkingStand", e.parking_stand.to_string());
        vars.insert("job", e.job.to_string());
        vars.insert("vacuum", e.vacuum.to_string());
        vars.insert("startTime", e.start_time.to_string());
        vars.insert("finishTime", e.finish_time.to_string());
        vars.insert("status", e.status.to_string());
        println!("\\n=== START REPORT ({}) ===\\n{}", e.ac_reg, interpolate(START_TEMPLATE, &vars));
        println!("\\n=== FINISH REPORT ({}) ===\\n{}", e.ac_reg, interpolate(FINISH_TEMPLATE, &vars));
    }

    println!("\\n=== CLEANING REPORT ===\\n{}", generate_cleaning_report(date_str, &entries));

    if !APPS_SCRIPT_URL.is_empty() {
        let _ = Command::new("curl").args(["-sS", "-L", APPS_SCRIPT_URL]).status();
    }
}
`;
}

