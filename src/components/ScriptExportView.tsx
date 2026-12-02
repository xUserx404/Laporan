import React, { useMemo, useState } from 'react';
import { Check, Code2, Copy, Download } from 'lucide-react';
import { CustomTemplates, DailyReportMeta, UserSettings } from '../types';
import {
  generateGoogleAppsScript,
  generatePythonScript,
} from '../lib/scriptGenerators';

interface ScriptExportViewProps {
  templates: CustomTemplates;
  settings: UserSettings;
  meta: DailyReportMeta;
}

export const ScriptExportView: React.FC<ScriptExportViewProps> = ({
  templates,
  settings,
  meta,
}) => {
  const [lang, setLang] = useState<'gas' | 'python'>('gas');
  const [copied, setCopied] = useState(false);

  const scriptCode = useMemo(() => {
    if (lang === 'gas') {
      return generateGoogleAppsScript(templates, settings, meta);
    }
    return generatePythonScript(templates, settings, meta);
  }, [lang, templates, settings, meta]);

  const filename = lang === 'gas' ? 'Code.gs' : 'report_bot.py';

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
            <Code2 className="h-5 w-5 text-sky-600 dark:text-sky-400 shrink-0 mt-0.5" />
            <div>
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Backend Script Siap Pakai (Google Apps Script &amp; Python)
              </h2>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                Kode otomatis menyesuaikan format template terbaru &amp; ID Spreadsheet Anda untuk validasi duplikat, generate 3 laporan, dan simpan ke Google Sheets.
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
                  Script Tersalin
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" />
                  Salin {filename}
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
          <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-slate-200/70 dark:bg-[#0B111A] border border-slate-200 dark:border-slate-800 w-fit">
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
          </div>

          <p className="text-xs text-slate-500 dark:text-slate-400">
            {lang === 'gas'
              ? 'Google Sheets → Extensions → Apps Script → Tempel ke Code.gs → Deploy Web App.'
              : 'Install: pip install gspread google-auth · Jalankan: python report_bot.py'}
          </p>
        </div>

        {/* Source Code Viewer */}
        <div className="p-5">
          <pre className="w-full max-h-[580px] overflow-auto rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-950 text-slate-100 p-4 font-mono text-xs leading-relaxed select-all">
            {scriptCode}
          </pre>
        </div>
      </section>
    </div>
  );
};
