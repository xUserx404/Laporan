import { Capacitor, CapacitorHttp } from '@capacitor/core';
import { AircraftEntry, DailyReportMeta } from '../types';
import { formatIndonesianDate } from './templates';

const SHEETS_API_BASE = 'https://sheets.googleapis.com/v4/spreadsheets';

export const MONTHLY_SHEET_MODE = 'AUTO_MONTHLY';

const INDONESIAN_MONTHS = [
  'Januari',
  'Februari',
  'Maret',
  'April',
  'Mei',
  'Juni',
  'Juli',
  'Agustus',
  'September',
  'Oktober',
  'November',
  'Desember',
];

/**
 * Generates an Indonesian monthly Google Sheets tab name from an ISO date (YYYY-MM-DD),
 * e.g. "2026-12-10" -> "Desember 2026".
 */
export function getMonthlySheetName(dateStr?: string): string {
  const match = /^(\d{4})-(\d{2})-\d{2}$/.exec((dateStr || '').trim());
  if (match) {
    const year = Number(match[1]);
    const monthIndex = Number(match[2]) - 1;
    if (monthIndex >= 0 && monthIndex < 12) {
      return `${INDONESIAN_MONTHS[monthIndex]} ${year}`;
    }
  }
  const now = new Date();
  return `${INDONESIAN_MONTHS[now.getMonth()]} ${now.getFullYear()}`;
}

/**
 * Resolves the actual Google Sheets tab name to write to.
 * Defaults to automatic monthly tabs (e.g. "Desember 2026") unless a custom fixed tab is selected.
 */
export function resolveTargetSheetName(
  dateStr: string,
  configuredSheetName?: string
): string {
  const trimmed = (configuredSheetName || '').trim();
  if (
    !trimmed ||
    trimmed === MONTHLY_SHEET_MODE ||
    trimmed === 'Log Harian Cleaning'
  ) {
    return getMonthlySheetName(dateStr);
  }
  return trimmed;
}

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
 * Ensures a sheet tab with the given title exists inside the spreadsheet;
 * creates it automatically (with frozen header row) if missing.
 */
async function ensureSheetTabExists(
  accessToken: string,
  spreadsheetId: string,
  targetTabTitle: string
): Promise<string[]> {
  const info = await fetchSpreadsheetMetadata(accessToken, spreadsheetId);
  if (info.sheetNames.includes(targetTabTitle)) {
    return info.sheetNames;
  }

  const batchRes = await fetch(
    `${SHEETS_API_BASE}/${encodeURIComponent(spreadsheetId)}:batchUpdate`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        requests: [
          {
            addSheet: {
              properties: {
                title: targetTabTitle,
                gridProperties: {
                  frozenRowCount: 1,
                },
              },
            },
          },
        ],
      }),
    }
  );
  await handleSheetsResponse(batchRes);
  return [...info.sheetNames, targetTabTitle];
}

/**
 * Creates a brand-new formatted Google Spreadsheet dedicated to GDPS PLM monthly cleaning logs.
 */
export async function createDailyLogSpreadsheet(
  accessToken: string,
  title = 'Log Harian Aircraft Cleaning - PT. GDPS Sta. PLM',
  initialDateStr?: string
): Promise<SpreadsheetInfo> {
  const defaultTabName = getMonthlySheetName(initialDateStr);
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
    `${SHEETS_API_BASE}/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(`'${defaultTabName.replace(/'/g, "''")}'!A1:M1`)}?valueInputOption=USER_ENTERED`,
    {
      method: 'PUT',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        range: `'${defaultTabName.replace(/'/g, "''")}'!A1:M1`,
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
 * Appends daily aircraft cleaning entries to the monthly (or configured) Google Sheets tab.
 * Automatically creates the monthly tab if it doesn't exist yet and inserts headers if empty.
 */
export async function appendDailyLogToSheets(
  accessToken: string,
  spreadsheetId: string,
  sheetName: string,
  meta: DailyReportMeta,
  entries: AircraftEntry[]
): Promise<{
  appendedRows: number;
  updatedRange: string;
  sheetName: string;
  sheetNames: string[];
}> {
  const targetTab = resolveTargetSheetName(meta.dateStr, sheetName);
  const sheetNames = await ensureSheetTabExists(
    accessToken,
    spreadsheetId,
    targetTab
  );
  const escapedTab = `'${targetTab.replace(/'/g, "''")}'`;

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
    updatedRange: appendData?.updates?.updatedRange ?? targetTab,
    sheetName: targetTab,
    sheetNames,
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

const APPS_SCRIPT_ACCESS_HINT =
  'Pastikan di Google Apps Script → Deploy → Manage deployments: (1) Execute as = "Me", (2) Who has access = "Anyone" (bukan "Only myself"), (3) URL berakhiran "/exec" (bukan "/dev"), dan (4) setelah ubah Code.gs sudah Deploy versi baru (New version).';

function findHeaderIgnoreCase(
  headers: Record<string, string> | undefined,
  name: string
): string | undefined {
  if (!headers) return undefined;
  const target = name.toLowerCase();
  for (const [k, v] of Object.entries(headers)) {
    if (k.toLowerCase() === target) {
      return v;
    }
  }
  return undefined;
}

async function requestAppsScript(
  url: string,
  method: 'GET' | 'POST',
  body?: string
): Promise<{ status: number; text: string }> {
  if (Capacitor.isNativePlatform()) {
    let currentUrl = url;
    let currentMethod: 'GET' | 'POST' = method;
    let currentBody = body;

    for (let hop = 0; hop < 6; hop += 1) {
      const response = await CapacitorHttp.request({
        url: currentUrl,
        method: currentMethod,
        headers:
          currentMethod === 'POST'
            ? { 'Content-Type': 'text/plain;charset=utf-8' }
            : undefined,
        data: currentMethod === 'POST' ? currentBody : undefined,
        disableRedirects: true,
        responseType: 'text',
        connectTimeout: 20000,
        readTimeout: 20000,
      });

      const status = response.status;
      if (status >= 300 && status < 400) {
        const location = findHeaderIgnoreCase(response.headers, 'location');
        if (!location) {
          throw new Error(`Apps Script mengembalikan redirect (${status}) tanpa alamat tujuan.`);
        }
        const resolved = new URL(location, currentUrl).toString();
        if (resolved.includes('accounts.google.com')) {
          throw new Error(
            `Apps Script meminta login Google (akses belum dibuka ke publik). ${APPS_SCRIPT_ACCESS_HINT}`
          );
        }
        currentUrl = resolved;
        if (status === 301 || status === 302 || status === 303) {
          currentMethod = 'GET';
          currentBody = undefined;
        }
        continue;
      }

      const rawText =
        typeof response.data === 'string'
          ? response.data
          : JSON.stringify(response.data ?? '');
      if (
        rawText.includes('accounts.google.com/ServiceLogin') ||
        rawText.includes('Sign in - Google Accounts')
      ) {
        throw new Error(
          `Apps Script meminta login Google (akses belum dibuka ke publik). ${APPS_SCRIPT_ACCESS_HINT}`
        );
      }

      return { status, text: rawText };
    }

    throw new Error('Terlalu banyak redirect saat menghubungi Google Apps Script.');
  }

  let res: Response;
  try {
    res = await fetch(url, {
      method,
      headers:
        method === 'POST'
          ? { 'Content-Type': 'text/plain;charset=utf-8' }
          : undefined,
      body: method === 'POST' ? body : undefined,
      redirect: 'follow',
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (
      msg.toLowerCase().includes('failed to fetch') ||
      msg.toLowerCase().includes('networkerror') ||
      msg.toLowerCase().includes('load failed')
    ) {
      throw new Error(
        `Gagal menghubungi Apps Script (diblokir CORS / akses belum publik). ${APPS_SCRIPT_ACCESS_HINT}`
      );
    }
    throw err;
  }

  const text = await res.text();
  if (
    res.url.includes('accounts.google.com') ||
    text.includes('accounts.google.com/ServiceLogin')
  ) {
    throw new Error(
      `Apps Script meminta login Google (akses belum dibuka ke publik). ${APPS_SCRIPT_ACCESS_HINT}`
    );
  }
  return { status: res.status, text };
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

  if (url.endsWith('/dev')) {
    throw new Error(
      'Anda menempel URL uji coba (/dev) yang wajib login Google. Gunakan URL Web App resmi yang berakhiran "/exec" dari menu Deploy → New deployment.'
    );
  }

  const { status, text } = await requestAppsScript(url, 'GET');

  if (status < 200 || status >= 300) {
    throw new Error(
      `Apps Script merespons HTTP ${status}. ${APPS_SCRIPT_ACCESS_HINT}`
    );
  }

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
): Promise<{ appendedRows: number; sheetName: string }> {
  const url = appsScriptUrl.trim();
  if (!isValidAppsScriptUrl(url)) {
    throw new Error(
      'URL Web App Google Apps Script tidak valid. Periksa kembali di menu Sheets & Pengaturan.'
    );
  }

  if (url.endsWith('/dev')) {
    throw new Error(
      'URL Web App berakhiran "/dev" tidak dapat dipakai langsung. Ganti dengan URL deployment berakhiran "/exec".'
    );
  }

  const targetTab = resolveTargetSheetName(meta.dateStr, sheetName);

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

  const payloadJson = JSON.stringify({
    dateStr: meta.dateStr,
    greeting: meta.greeting,
    teamHeader: meta.teamHeader,
    companyName: meta.companyName,
    stationCode: meta.stationCode,
    sheetName: targetTab,
    entries: orderedEntries,
  });

  const { status, text } = await requestAppsScript(url, 'POST', payloadJson);

  if (status < 200 || status >= 300) {
    throw new Error(
      `Gagal mengirim ke Apps Script (HTTP ${status}). ${APPS_SCRIPT_ACCESS_HINT}`
    );
  }

  let data: {
    ok?: boolean;
    appendedRows?: number;
    sheetName?: string;
    error?: string;
    errors?: string[];
  };
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error(
      `Respons Apps Script bukan JSON. ${APPS_SCRIPT_ACCESS_HINT}`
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
    sheetName: data.sheetName || targetTab,
  };
}
