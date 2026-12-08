import { AircraftEntry, DailyReportMeta } from '../types';
import { formatIndonesianDate } from './templates';

const SHEETS_API_BASE = 'https://sheets.googleapis.com/v4/spreadsheets';

export const LOG_SHEET_HEADERS = [
  'Tanggal (ISO)',
  'Hari & Tanggal',
  'Maskapai',
  'A/C Reg',
  'Flight',
  'Parking Stand',
  'Job',
  'Vacuum',
  'Start Time (WIB)',
  'Finish Time (WIB)',
  'Status',
  'Recap Status',
  'Waktu Dicatat',
];

export interface SpreadsheetInfo {
  spreadsheetId: string;
  spreadsheetTitle: string;
  sheetNames: string[];
  spreadsheetUrl: string;
}

export class SheetsAuthExpiredError extends Error {
  constructor(message = 'Sesi akses Google Sheets telah kedaluwarsa. Silakan masuk ulang dengan Google.') {
    super(message);
    this.name = 'SheetsAuthExpiredError';
  }
}

/**
 * Extracts a Google Sheets spreadsheet ID from either a full URL or raw ID.
 */
export function parseSpreadsheetId(input: string): string {
  const trimmed = input.trim();
  const match = trimmed.match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/);
  if (match && match[1]) {
    return match[1];
  }
  return trimmed.replace(/[^a-zA-Z0-9-_]/g, '');
}

async function handleSheetsResponse(res: Response) {
  if (res.status === 401 || res.status === 403) {
    const bodyText = await res.text();
    if (res.status === 401 || bodyText.includes('UNAUTHENTICATED')) {
      throw new SheetsAuthExpiredError();
    }
    throw new Error(
      `Akses Google Sheets ditolak (${res.status}). Pastikan akun Google Anda memiliki izin edit pada spreadsheet tersebut.`
    );
  }
  if (!res.ok) {
    let detail = '';
    try {
      const json = await res.json();
      detail = json?.error?.message ?? '';
    } catch {
      detail = res.statusText;
    }
    throw new Error(detail || `Gagal menghubungi Google Sheets (${res.status}).`);
  }
  return res.json();
}

/**
 * Fetches spreadsheet title and actual tab names dynamically (never hardcodes "Sheet1").
 */
export async function fetchSpreadsheetMetadata(
  accessToken: string,
  spreadsheetId: string
): Promise<SpreadsheetInfo> {
  const res = await fetch(
    `${SHEETS_API_BASE}/${encodeURIComponent(spreadsheetId)}?fields=spreadsheetId,spreadsheetUrl,properties.title,sheets.properties.title`,
    {
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    }
  );
  const data = await handleSheetsResponse(res);
  const sheetNames: string[] = (data.sheets ?? [])
    .map((s: { properties?: { title?: string } }) => s.properties?.title)
    .filter((t: string | undefined): t is string => Boolean(t));

  return {
    spreadsheetId: data.spreadsheetId,
    spreadsheetTitle: data.properties?.title ?? 'Spreadsheet Log Harian',
    sheetNames,
    spreadsheetUrl:
      data.spreadsheetUrl ??
      `https://docs.google.com/spreadsheets/d/${data.spreadsheetId}/edit`,
  };
}

/**
 * Creates a brand-new formatted Google Spreadsheet dedicated to GDPS PLM daily cleaning logs.
 */
export async function createDailyLogSpreadsheet(
  accessToken: string,
  title = 'Log Harian Aircraft Cleaning - PT. GDPS Sta. PLM'
): Promise<SpreadsheetInfo> {
  const defaultTabName = 'Log Harian Cleaning';
  const createRes = await fetch(SHEETS_API_BASE, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      properties: { title },
      sheets: [
        {
          properties: {
            title: defaultTabName,
            gridProperties: {
              frozenRowCount: 1,
            },
          },
        },
      ],
    }),
  });

  const created = await handleSheetsResponse(createRes);
  const spreadsheetId: string = created.spreadsheetId;

  // Populate header row
  await fetch(
    `${SHEETS_API_BASE}/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(`'${defaultTabName}'!A1:M1`)}?valueInputOption=USER_ENTERED`,
    {
      method: 'PUT',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        range: `'${defaultTabName}'!A1:M1`,
        majorDimension: 'ROWS',
        values: [LOG_SHEET_HEADERS],
      }),
    }
  ).then(handleSheetsResponse);

  return {
    spreadsheetId,
    spreadsheetTitle: created.properties?.title ?? title,
    sheetNames: [defaultTabName],
    spreadsheetUrl:
      created.spreadsheetUrl ??
      `https://docs.google.com/spreadsheets/d/${spreadsheetId}/edit`,
  };
}

/**
 * Appends daily aircraft cleaning entries to the selected Google Sheets tab.
 * Automatically inserts column headers if the sheet is currently empty.
 */
export async function appendDailyLogToSheets(
  accessToken: string,
  spreadsheetId: string,
  sheetName: string,
  meta: DailyReportMeta,
  entries: AircraftEntry[]
): Promise<{ appendedRows: number; updatedRange: string }> {
  const escapedTab = `'${sheetName.replace(/'/g, "''")}'`;

  // Check if header row already exists
  const checkRes = await fetch(
    `${SHEETS_API_BASE}/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(`${escapedTab}!A1:M1`)}`,
    {
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    }
  );
  const checkData = await handleSheetsResponse(checkRes);
  const hasHeader =
    Array.isArray(checkData.values) &&
    checkData.values.length > 0 &&
    checkData.values[0].length > 0;

  const dateLabel = formatIndonesianDate(meta.dateStr);
  const recordedAt = new Date().toLocaleString('id-ID', {
    dateStyle: 'short',
    timeStyle: 'short',
  });

  const orderedEntries = [...entries].sort((a, b) => a.sortOrder - b.sortOrder);
  const dataRows = orderedEntries.map((entry) => [
    meta.dateStr,
    dateLabel,
    entry.airline,
    entry.acReg.trim(),
    entry.flight.trim(),
    entry.parkingStand.trim(),
    entry.job.trim(),
    entry.vacuum.trim(),
    entry.startTime.trim() ? `${entry.startTime.trim()} WIB` : '',
    entry.finishTime.trim() ? `${entry.finishTime.trim()} WIB` : '',
    entry.status,
    entry.recapStatus,
    recordedAt,
  ]);

  const rowsToWrite = hasHeader ? dataRows : [LOG_SHEET_HEADERS, ...dataRows];

  const appendRes = await fetch(
    `${SHEETS_API_BASE}/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(`${escapedTab}!A1`)}:append?valueInputOption=USER_ENTERED&insertDataOption=INSERT_ROWS`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        majorDimension: 'ROWS',
        values: rowsToWrite,
      }),
    }
  );

  const appendData = await handleSheetsResponse(appendRes);
  return {
    appendedRows: dataRows.length,
    updatedRange: appendData?.updates?.updatedRange ?? sheetName,
  };
}

/**
 * Validates that a webhook URL strictly targets a Google Apps Script Web App endpoint.
 */
export function isValidAppsScriptUrl(rawUrl: string): boolean {
  const trimmed = rawUrl.trim();
  if (!trimmed) return false;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') return false;
    if (parsed.hostname !== 'script.google.com') return false;
    return /^\/(?:a\/[^/]+\/)?macros\/s\/[a-zA-Z0-9_-]+\/(?:exec|dev)$/.test(
      parsed.pathname
    );
  } catch {
    return false;
  }
}

/**
 * Tests reachability of a deployed Google Apps Script Web App URL via GET.
 */
export async function testAppsScriptConnection(
  appsScriptUrl: string
): Promise<{ ok: boolean; message: string }> {
  const url = appsScriptUrl.trim();
  if (!isValidAppsScriptUrl(url)) {
    throw new Error(
      'URL tidak valid. Pastikan memakai URL Web App Google Apps Script (https://script.google.com/macros/s/.../exec).'
    );
  }

  const res = await fetch(url, {
    method: 'GET',
    redirect: 'follow',
  });

  if (!res.ok) {
    throw new Error(
      `Apps Script merespons HTTP ${res.status}. Pastikan deployment diatur "Who has access: Anyone".`
    );
  }

  const text = await res.text();
  try {
    const json = JSON.parse(text) as { ok?: boolean; service?: string };
    if (json.ok) {
      return {
        ok: true,
        message: `Terhubung ke Web App Apps Script (${json.service ?? 'Siap menerima data'}).`,
      };
    }
  } catch {
    // Older deployments without doGet() return HTML; still reachable if HTTP 200
  }

  return {
    ok: true,
    message:
      'URL Apps Script dapat dijangkau. Siap digunakan untuk mengirim log langsung ke Google Sheets.',
  };
}

/**
 * Sends daily aircraft cleaning entries directly to a deployed Google Apps Script Web App
 * without requiring Google OAuth or Firebase login (ideal for standalone Android APK).
 */
export async function appendDailyLogViaAppsScript(
  appsScriptUrl: string,
  meta: DailyReportMeta,
  entries: AircraftEntry[],
  sheetName?: string
): Promise<{ appendedRows: number }> {
  const url = appsScriptUrl.trim();
  if (!isValidAppsScriptUrl(url)) {
    throw new Error(
      'URL Web App Google Apps Script tidak valid. Periksa kembali di menu Sheets & Pengaturan.'
    );
  }

  const orderedEntries = [...entries]
    .sort((a, b) => a.sortOrder - b.sortOrder)
    .map((e) => ({
      airline: e.airline,
      acReg: e.acReg.trim(),
      flight: e.flight.trim(),
      parkingStand: e.parkingStand.trim(),
      job: e.job.trim(),
      vacuum: e.vacuum.trim(),
      startTime: e.startTime.trim(),
      finishTime: e.finishTime.trim(),
      status: e.status,
      recapStatus: e.recapStatus,
    }));

  // Use text/plain to avoid CORS preflight (OPTIONS), which Google Apps Script does not support
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'text/plain;charset=utf-8',
    },
    body: JSON.stringify({
      dateStr: meta.dateStr,
      greeting: meta.greeting,
      teamHeader: meta.teamHeader,
      companyName: meta.companyName,
      stationCode: meta.stationCode,
      sheetName: sheetName?.trim() || 'Log Harian Cleaning',
      entries: orderedEntries,
    }),
    redirect: 'follow',
  });

  if (!res.ok) {
    throw new Error(
      `Gagal mengirim ke Apps Script (HTTP ${res.status}). Pastikan akses Web App diatur ke "Anyone".`
    );
  }

  const text = await res.text();
  let data: { ok?: boolean; appendedRows?: number; error?: string; errors?: string[] };
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error(
      'Respons Apps Script bukan JSON. Pastikan Anda menyalin URL Web App (/exec) dan akses diatur ke "Anyone".'
    );
  }

  if (!data.ok) {
    const detail =
      data.error ||
      (Array.isArray(data.errors) && data.errors.length > 0
        ? data.errors.join(' ')
        : 'Apps Script menolak payload.');
    throw new Error(detail);
  }

  return {
    appendedRows: Number(data.appendedRows ?? orderedEntries.length),
  };
}
