import React, { useState } from 'react';
import {
  CheckCircle2,
  Download,
  ExternalLink,
  FileSpreadsheet,
  Link2,
  PlusCircle,
  RefreshCw,
} from 'lucide-react';
import { GreetingType, UserSettings } from '../types';
import { GoogleSignInButton } from './GoogleSignInButton';
import { parseSpreadsheetId, SpreadsheetInfo } from '../lib/googleSheets';

interface SheetsSettingsViewProps {
  isSignedIn: boolean;
  hasSheetsToken: boolean;
  userEmail: string | null;
  settings: UserSettings;
  availableTabs: string[];
  busyAction: string | null;
  statusMessage: { type: 'success' | 'error'; text: string } | null;
  onSignIn: () => void;
  onUpdateSettings: (patch: Partial<UserSettings>) => void;
  onRequestCreateSpreadsheet: (title: string) => void;
  onConnectExistingSpreadsheet: (spreadsheetId: string) => Promise<SpreadsheetInfo | null>;
  onRequestSyncToday: () => void;
  onDownloadCsv: () => void;
}

export const SheetsSettingsView: React.FC<SheetsSettingsViewProps> = ({
  isSignedIn,
  hasSheetsToken,
  userEmail,
  settings,
  availableTabs,
  busyAction,
  statusMessage,
  onSignIn,
  onUpdateSettings,
  onRequestCreateSpreadsheet,
  onConnectExistingSpreadsheet,
  onRequestSyncToday,
  onDownloadCsv,
}) => {
  const [sheetUrlInput, setSheetUrlInput] = useState(settings.spreadsheetId);
  const [newSheetTitle, setNewSheetTitle] = useState(
    'Log Harian Aircraft Cleaning - PT. GDPS Sta. PLM'
  );

  const handleConnect = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsedId = parseSpreadsheetId(sheetUrlInput);
    if (!parsedId) return;
    await onConnectExistingSpreadsheet(parsedId);
  };

  const tabOptions =
    availableTabs.length > 0
      ? availableTabs
      : settings.sheetName
        ? [settings.sheetName]
        : [];

  return (
    <div className="space-y-6 max-w-4xl">
      {/* Feedback Notice */}
      {statusMessage && (
        <div
          className={`rounded-xl border px-4 py-3 text-xs sm:text-sm ${
            statusMessage.type === 'success'
              ? 'border-emerald-200 dark:border-emerald-900/70 bg-emerald-50/70 dark:bg-emerald-950/25 text-emerald-800 dark:text-emerald-300'
              : 'border-red-200 dark:border-red-900/70 bg-red-50/70 dark:bg-red-950/25 text-red-800 dark:text-red-300'
          }`}
        >
          {statusMessage.text}
        </div>
      )}

      {/* Google Sheets Integration Section */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121A26] overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Integrasi Log Harian Google Sheets
            </h2>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Simpan catatan pengerjaan pesawat harian langsung ke Google Sheets Anda.
            </p>
          </div>
          <FileSpreadsheet className="h-5 w-5 text-emerald-600 dark:text-emerald-400 shrink-0" />
        </div>

        <div className="p-5 space-y-5">
          {!isSignedIn || !hasSheetsToken ? (
            <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B111A] p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="space-y-1">
                <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  {!isSignedIn
                    ? 'Masuk dengan Google untuk mengaktifkan Cloud Sync & Google Sheets'
                    : 'Perbarui sesi Google Sheets Anda'}
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {!isSignedIn
                    ? 'Akses draf Anda secara real-time di berbagai perangkat dan simpan log harian otomatis ke spreadsheet.'
                    : `Akun ${userEmail ?? ''} sudah masuk ke Cloud Sync, namun akses sesi Google Sheets perlu diotorisasi ulang untuk sesi browser ini.`}
                </p>
              </div>
              <GoogleSignInButton
                onClick={onSignIn}
                loading={busyAction === 'auth'}
                label={isSignedIn ? 'Otorisasi Google Sheets' : 'Sign in with Google'}
                className="shrink-0"
              />
            </div>
          ) : (
            <div className="space-y-5">
              {/* Connected Spreadsheet Summary */}
              {settings.spreadsheetId && (
                <div className="rounded-lg border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/50 dark:bg-emerald-950/20 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="space-y-1 min-w-0">
                    <div className="flex items-center gap-2 text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                      <CheckCircle2 className="h-4 w-4 shrink-0" />
                      <span>Terhubung ke Google Sheets</span>
                    </div>
                    <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                      {settings.spreadsheetTitle || 'Spreadsheet Log Harian'}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 font-mono truncate">
                      ID: {settings.spreadsheetId} · Tab: {settings.sheetName || '-'}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <a
                      href={`https://docs.google.com/spreadsheets/d/${settings.spreadsheetId}/edit`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#162030] px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#1E2B3E] transition-colors whitespace-nowrap"
                    >
                      Buka Sheets
                      <ExternalLink className="h-3.5 w-3.5" />
                    </a>
                    <button
                      type="button"
                      disabled={busyAction !== null}
                      onClick={onRequestSyncToday}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-700 transition-colors whitespace-nowrap cursor-pointer disabled:opacity-50"
                    >
                      <RefreshCw className="h-3.5 w-3.5" />
                      Simpan Log Hari Ini
                    </button>
                  </div>
                </div>
              )}

              {/* Option 1: Create new Google Sheet */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                <div className="space-y-3">
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    1. Buat Spreadsheet Log Baru
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Otomatis membuat file Google Sheets baru lengkap dengan 13 kolom header pengerjaan pesawat.
                  </p>
                  <div className="space-y-2.5">
                    <input
                      type="text"
                      value={newSheetTitle}
                      onChange={(e) => setNewSheetTitle(e.target.value)}
                      placeholder="Judul spreadsheet baru..."
                      className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0D141F] px-3 py-2 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-sky-500/30"
                    />
                    <button
                      type="button"
                      disabled={busyAction !== null || !newSheetTitle.trim()}
                      onClick={() => onRequestCreateSpreadsheet(newSheetTitle.trim())}
                      className="inline-flex items-center gap-2 rounded-lg bg-sky-600 px-4 py-2 text-xs font-semibold text-white hover:bg-sky-700 transition-colors cursor-pointer disabled:opacity-50"
                    >
                      <PlusCircle className="h-3.5 w-3.5" />
                      {busyAction === 'createSheet'
                        ? 'Membuat Spreadsheet...'
                        : 'Buat Spreadsheet Baru'}
                    </button>
                  </div>
                </div>

                {/* Option 2: Connect existing Google Sheet */}
                <form onSubmit={handleConnect} className="space-y-3">
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    2. Hubungkan Spreadsheet yang Sudah Ada
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Tempel URL atau ID Google Sheets Anda. Nama tab akan dimuat secara otomatis.
                  </p>
                  <div className="space-y-2.5">
                    <input
                      type="text"
                      value={sheetUrlInput}
                      onChange={(e) => setSheetUrlInput(e.target.value)}
                      placeholder="https://docs.google.com/spreadsheets/d/..."
                      className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0D141F] px-3 py-2 text-sm font-mono text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-sky-500/30"
                    />
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="submit"
                        disabled={busyAction !== null || !sheetUrlInput.trim()}
                        className="inline-flex items-center gap-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#162030] px-4 py-2 text-xs font-semibold text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-[#1E2B3E] transition-colors cursor-pointer disabled:opacity-50"
                      >
                        <Link2 className="h-3.5 w-3.5" />
                        {busyAction === 'connectSheet'
                          ? 'Memuat Tab...'
                          : 'Hubungkan & Baca Tab'}
                      </button>
                    </div>
                  </div>
                </form>
              </div>

              {/* Dynamic Sheet Tab Selector */}
              {tabOptions.length > 0 && (
                <div className="pt-3 border-t border-slate-200 dark:border-slate-800 max-w-sm">
                  <label
                    htmlFor="sheet-tab-select"
                    className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5"
                  >
                    Tab Sheet Tujuan
                  </label>
                  <select
                    id="sheet-tab-select"
                    value={settings.sheetName}
                    onChange={(e) => onUpdateSettings({ sheetName: e.target.value })}
                    className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0D141F] px-3 py-2 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-sky-500/30"
                  >
                    {tabOptions.map((tab) => (
                      <option key={tab} value={tab}>
                        {tab}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>
          )}

          {/* Offline CSV Backup */}
          <div className="pt-4 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                Cadangan Spreadsheet Offline (CSV)
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Unduh log hari ini dalam format .csv yang dapat dibuka langsung di Excel atau Google Sheets.
              </p>
            </div>
            <button
              type="button"
              onClick={onDownloadCsv}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#162030] px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#1E2B3E] transition-colors whitespace-nowrap cursor-pointer"
            >
              <Download className="h-3.5 w-3.5" />
              Unduh CSV Hari Ini
            </button>
          </div>
        </div>
      </section>

      {/* Bot & Automation Preferences */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121A26] overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800">
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            Pengaturan Otomatisasi &amp; Template
          </h2>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            Pengaturan ini disinkronkan ke cloud agar konsisten di ponsel maupun komputer.
          </p>
        </div>

        <div className="p-5 space-y-5">
          {/* Auto-Save Toggle */}
          <div className="flex items-center justify-between gap-4">
            <div>
              <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
                Simpan Otomatis (Auto-Save)
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Menyimpan perubahan draf secara otomatis ke perangkat dan Cloud setiap kali Anda mengetik.
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={settings.autoSaveEnabled}
              onClick={() =>
                onUpdateSettings({ autoSaveEnabled: !settings.autoSaveEnabled })
              }
              className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
                settings.autoSaveEnabled
                  ? 'bg-sky-600'
                  : 'bg-slate-300 dark:bg-slate-700'
              }`}
            >
              <span
                className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                  settings.autoSaveEnabled ? 'translate-x-6' : 'translate-x-1'
                }`}
              />
            </button>
          </div>

          {/* Prompt Sheets Sync on Ready Toggle */}
          <div className="flex items-center justify-between gap-4 pt-4 border-t border-slate-200 dark:border-slate-800">
            <div>
              <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
                Tawarkan Log ke Google Sheets Saat Shift Selesai
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Saat semua Finish Time terisi dan Anda menandai laporan siap, tampilkan konfirmasi simpan cepat ke Google Sheets.
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={settings.autoSyncSheets}
              onClick={() =>
                onUpdateSettings({ autoSyncSheets: !settings.autoSyncSheets })
              }
              className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
                settings.autoSyncSheets
                  ? 'bg-sky-600'
                  : 'bg-slate-300 dark:bg-slate-700'
              }`}
            >
              <span
                className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                  settings.autoSyncSheets ? 'translate-x-6' : 'translate-x-1'
                }`}
              />
            </button>
          </div>

          {/* WhatsApp Target & Default Greeting */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-4 border-t border-slate-200 dark:border-slate-800">
            <div>
              <label
                htmlFor="wa-phone-input"
                className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5"
              >
                Nomor WhatsApp Tujuan Default (Opsional)
              </label>
              <input
                id="wa-phone-input"
                type="text"
                value={settings.whatsappPhone}
                onChange={(e) =>
                  onUpdateSettings({
                    whatsappPhone: e.target.value.replace(/[^\d+]/g, '').slice(0, 30),
                  })
                }
                placeholder="62812xxxxxxxx (kosongkan untuk pilih grup manual)"
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0D141F] px-3 py-2 text-sm font-mono text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-sky-500/30"
              />
            </div>

            <div>
              <label
                htmlFor="default-greeting-select"
                className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5"
              >
                Sapaan Shift Default
              </label>
              <select
                id="default-greeting-select"
                value={settings.defaultGreeting}
                onChange={(e) =>
                  onUpdateSettings({
                    defaultGreeting: e.target.value as GreetingType,
                  })
                }
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0D141F] px-3 py-2 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-sky-500/30"
              >
                <option value="Selamat Malam">Selamat Malam</option>
                <option value="Selamat Pagi">Selamat Pagi</option>
                <option value="Selamat Siang">Selamat Siang</option>
                <option value="Selamat Sore">Selamat Sore</option>
              </select>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
};
