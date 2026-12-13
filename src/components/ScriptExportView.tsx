import React, { useMemo, useState } from 'react';
import { Check, Code2, Copy, Download, Smartphone } from 'lucide-react';
import { CustomTemplates, DailyReportMeta, UserSettings } from '../types';
import {
  generateGoogleAppsScript,
  generatePythonScript,
  generateRustScript,
} from '../lib/scriptGenerators';

interface ScriptExportViewProps {
  templates: CustomTemplates;
  settings: UserSettings;
  meta: DailyReportMeta;
}

const ANDROID_COMMANDS = `# 1. Cara Cepat (Otomatis via GitHub Actions — Tanpa Android Studio):
#    Push proyek ini ke GitHub → buka tab "Actions" → klik "Build Android APK"
#    → klik "Run workflow" → unduh artifact "gdps-plm-cleaning-bot-apk" (app-debug.apk)
#    → install langsung di HP Android Anda.

# 2. Cara Lokal (Di Komputer dengan Node.js 20+, Java 21, & Android Studio):
npm install
npm run android:init
npm run android:sync

# Langsung compile file .apk lewat terminal:
npm run android:apk
# Output APK: android/app/build/outputs/apk/debug/app-debug.apk

# Atau buka di Android Studio (Build → Build APK(s) / Generate Signed APK):
npm run android:open`;

export const ScriptExportView: React.FC<ScriptExportViewProps> = ({
  templates,
  settings,
  meta,
}) => {
  const [lang, setLang] = useState<'gas' | 'python' | 'rust' | 'android'>('gas');
  const [copied, setCopied] = useState(false);

  const scriptCode = useMemo(() => {
    if (lang === 'gas') {
      return generateGoogleAppsScript(templates, settings, meta);
    }
    if (lang === 'python') {
      return generatePythonScript(templates, settings, meta);
    }
    if (lang === 'rust') {
      return generateRustScript(templates, settings, meta);
    }
    return ANDROID_COMMANDS;
  }, [lang, templates, settings, meta]);

  const filename =
    lang === 'gas'
      ? 'Code.gs'
      : lang === 'python'
        ? 'report_bot.py'
        : lang === 'rust'
          ? 'main.rs'
          : 'android-apk-commands.sh';

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(scriptCode);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = scriptCode;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    }
  };

  const handleDownload = () => {
    const blob = new Blob([scriptCode], { type: 'text/plain;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-5 max-w-5xl">
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121A26] overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            {lang === 'android' ? (
              <Smartphone className="h-5 w-5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
            ) : (
              <Code2 className="h-5 w-5 text-sky-600 dark:text-sky-400 shrink-0 mt-0.5" />
            )}
            <div>
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                {lang === 'android'
                  ? 'Build Aplikasi Android Native (.APK) via Capacitor'
                  : lang === 'rust'
                    ? 'Backend & CLI Rust (Cargo + Standalone main.rs)'
                    : 'Backend Script Siap Pakai (Google Apps Script, Python & Rust)'}
              </h2>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                {lang === 'android'
                  ? 'Proyek sudah dikonfigurasi dengan Capacitor Android (id.co.gdps.plm.cleaningbot) & GitHub Actions auto-build APK (non-PWA).'
                  : lang === 'rust'
                    ? 'Proyek Cargo lengkap tersedia di folder rust/ (CLI, validasi, format 3 laporan, penyimpanan draft JSON, Google Sheets bulanan, & HTTP API).'
                    : 'Kode otomatis menyesuaikan format template terbaru & ID Spreadsheet Anda untuk validasi duplikat, generate 3 laporan, dan simpan ke Google Sheets.'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleCopy}
              className="inline-flex items-center gap-1.5 rounded-lg bg-sky-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-sky-700 transition-colors whitespace-nowrap cursor-pointer"
            >
              {copied ? (
                <>
                  <Check className="h-3.5 w-3.5" />
                  Tersalin
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" />
                  Salin {lang === 'android' ? 'Perintah' : filename}
                </>
              )}
            </button>
            <button
              type="button"
              onClick={handleDownload}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#162030] px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#1E2B3E] transition-colors whitespace-nowrap cursor-pointer"
            >
              <Download className="h-3.5 w-3.5" />
              Unduh {filename}
            </button>
          </div>
        </div>

        {/* Language Toggle & Usage Steps */}
        <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#0E1520] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="inline-flex flex-wrap items-center gap-1 p-1 rounded-lg bg-slate-200/70 dark:bg-[#0B111A] border border-slate-200 dark:border-slate-800 w-fit">
            <button
              type="button"
              onClick={() => setLang('gas')}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                lang === 'gas'
                  ? 'bg-white dark:bg-[#1A2536] text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              Google Apps Script (Code.gs)
            </button>
            <button
              type="button"
              onClick={() => setLang('python')}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                lang === 'python'
                  ? 'bg-white dark:bg-[#1A2536] text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              Python (report_bot.py)
            </button>
            <button
              type="button"
              onClick={() => setLang('rust')}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                lang === 'rust'
                  ? 'bg-white dark:bg-[#1A2536] text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              Rust (Cargo / main.rs)
            </button>
            <button
              type="button"
              onClick={() => setLang('android')}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                lang === 'android'
                  ? 'bg-white dark:bg-[#1A2536] text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              Android APK (Native)
            </button>
          </div>

          <p className="text-xs text-slate-500 dark:text-slate-400">
            {lang === 'gas'
              ? 'Google Sheets → Extensions → Apps Script → Tempel ke Code.gs → Deploy Web App.'
              : lang === 'python'
                ? 'Install: pip install gspread google-auth · Jalankan: python report_bot.py'
                : lang === 'rust'
                  ? 'Cargo: cargo test && cargo run -- demo · Standalone: rustc -O main.rs && ./main'
                  : 'Push ke GitHub → Actions → Build Android APK → Unduh app-debug.apk'}
          </p>
        </div>

        {/* Source Code Viewer */}
        <div className="p-5 space-y-4">
          {lang === 'android' && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
              <div className="rounded-lg border border-emerald-500/25 bg-emerald-500/5 p-3.5 space-y-1.5">
                <p className="font-semibold text-emerald-700 dark:text-emerald-300">
                  Opsi 1: Auto-Build APK via GitHub Actions (Paling Praktis)
                </p>
                <p className="text-slate-600 dark:text-slate-300 leading-relaxed">
                  Tidak perlu install Android Studio. Ekspor/push proyek ini ke GitHub, buka tab <strong>Actions</strong>, jalankan <strong>Build Android APK</strong>, lalu unduh file <strong>app-debug.apk</strong> langsung ke HP Android Anda.
                </p>
              </div>
              <div className="rounded-lg border border-sky-500/25 bg-sky-500/5 p-3.5 space-y-1.5">
                <p className="font-semibold text-sky-700 dark:text-sky-300">
                  Opsi 2: Build Lokal di Android Studio
                </p>
                <p className="text-slate-600 dark:text-slate-300 leading-relaxed">
                  Unduh proyek ini ke PC, jalankan <code className="font-mono">npm install &amp;&amp; npm run android:apk</code> atau buka folder <code className="font-mono">android/</code> di Android Studio untuk build APK / Release Signed APK.
                </p>
              </div>
            </div>
          )}

          <pre className="w-full max-h-[580px] overflow-auto rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-950 text-slate-100 p-4 font-mono text-xs leading-relaxed select-all">
            {scriptCode}
          </pre>
        </div>
      </section>
    </div>
  );
};
