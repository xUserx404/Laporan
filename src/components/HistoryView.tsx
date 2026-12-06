import React, { useMemo, useState } from 'react';
import {
  Calendar,
  Check,
  CheckCircle2,
  FileClock,
  Lock,
  Pencil,
  Plus,
  Search,
  Trash2,
} from 'lucide-react';
import { DailyReportMeta, ReportLifecycleStatus } from '../types';
import { formatIndonesianDate } from '../lib/templates';

interface HistoryViewProps {
  reports: DailyReportMeta[];
  activeReportId: string;
  onSelectReport: (reportId: string) => void;
  onCreateNewReport: () => void;
  onRequestDeleteReports: (reports: DailyReportMeta[]) => void;
}

export const HistoryView: React.FC<HistoryViewProps> = ({
  reports,
  activeReportId,
  onSelectReport,
  onCreateNewReport,
  onRequestDeleteReports,
}) => {
  const [filterStatus, setFilterStatus] = useState<'all' | ReportLifecycleStatus>(
    'all'
  );
  const [queryText, setQueryText] = useState('');
  const [isEditMode, setIsEditMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());

  const filtered = useMemo(() => {
    const q = queryText.trim().toLowerCase();
    return reports.filter((r) => {
      if (filterStatus !== 'all' && r.status !== filterStatus) return false;
      if (!q) return true;
      const indoDate = formatIndonesianDate(r.dateStr).toLowerCase();
      return r.dateStr.includes(q) || indoDate.includes(q);
    });
  }, [reports, filterStatus, queryText]);

  const deletableFiltered = useMemo(
    () => filtered.filter((r) => r.status !== 'archived'),
    [filtered]
  );

  const activeSelectedReports = useMemo(
    () =>
      reports.filter(
        (r) => r.status !== 'archived' && selectedIds.has(r.id)
      ),
    [reports, selectedIds]
  );

  const allDeletableSelected =
    deletableFiltered.length > 0 &&
    deletableFiltered.every((r) => selectedIds.has(r.id));

  const toggleEditMode = () => {
    setIsEditMode((prev) => {
      if (prev) {
        setSelectedIds(new Set());
      }
      return !prev;
    });
  };

  const toggleSelectId = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  const toggleSelectAll = () => {
    if (allDeletableSelected) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(deletableFiltered.map((r) => r.id)));
    }
  };

  const statusLabel = (s: ReportLifecycleStatus) => {
    if (s === 'archived') return 'Arsip (Terkunci)';
    if (s === 'ready') return 'Siap / Selesai';
    return 'Draf';
  };

  return (
    <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121A26] overflow-hidden max-w-4xl">
      <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            Riwayat &amp; Draf Harian
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Lanjutkan pengisian draf kapan saja, klik Edit untuk menghapus draf, atau buat laporan baru.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={queryText}
              onChange={(e) => setQueryText(e.target.value)}
              placeholder="Cari tanggal..."
              className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0D141F] pl-8 pr-3 py-1.5 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-sky-500/30"
            />
          </div>

          <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-[#0B111A] border border-slate-200/80 dark:border-slate-800">
            {(
              [
                { id: 'all', label: 'Semua' },
                { id: 'draft', label: 'Draf' },
                { id: 'ready', label: 'Siap' },
                { id: 'archived', label: 'Arsip' },
              ] as const
            ).map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setFilterStatus(f.id)}
                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                  filterStatus === f.id
                    ? 'bg-white dark:bg-[#1A2536] text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>

          {reports.length > 0 && (
            <button
              type="button"
              onClick={toggleEditMode}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                isEditMode
                  ? 'bg-slate-800 dark:bg-slate-200 text-white dark:text-slate-900'
                  : 'border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#162030] text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#1E2B3E]'
              }`}
            >
              {isEditMode ? (
                <>
                  <Check className="h-3.5 w-3.5" />
                  Selesai
                </>
              ) : (
                <>
                  <Pencil className="h-3.5 w-3.5" />
                  Edit Draf
                </>
              )}
            </button>
          )}

          <button
            type="button"
            onClick={onCreateNewReport}
            className="inline-flex items-center gap-1.5 rounded-lg bg-sky-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-sky-700 transition-colors whitespace-nowrap cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" />
            Laporan Baru
          </button>
        </div>
      </div>

      {/* Bulk edit action bar */}
      {isEditMode && deletableFiltered.length > 0 && (
        <div className="px-5 py-2.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50/90 dark:bg-[#0E1520] flex flex-wrap items-center justify-between gap-2 text-xs">
          <label className="inline-flex items-center gap-2 font-medium text-slate-700 dark:text-slate-300 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={allDeletableSelected}
              onChange={toggleSelectAll}
              className="h-4 w-4 rounded border-slate-300 dark:border-slate-600 accent-sky-600 cursor-pointer"
            />
            <span>
              Pilih Semua ({deletableFiltered.length} draf dapat dihapus)
            </span>
          </label>

          <button
            type="button"
            disabled={activeSelectedReports.length === 0}
            onClick={() => {
              onRequestDeleteReports(activeSelectedReports);
              setSelectedIds(new Set());
            }}
            className="inline-flex items-center gap-1.5 rounded-lg bg-red-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-red-700 transition-colors disabled:opacity-40 cursor-pointer whitespace-nowrap"
          >
            <Trash2 className="h-3.5 w-3.5" />
            Hapus Terpilih ({activeSelectedReports.length})
          </button>
        </div>
      )}

      {filtered.length === 0 ? (
        <div className="px-6 py-12 text-center">
          <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
            Tidak ada draf atau riwayat laporan yang cocok
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Semua laporan yang disimpan otomatis atau manual akan muncul di daftar ini.
          </p>
        </div>
      ) : (
        <div className="divide-y divide-slate-200 dark:divide-slate-800">
          {filtered.map((report) => {
            const isCurrent = report.id === activeReportId;
            const isLocked = report.status === 'archived';
            const isChecked = selectedIds.has(report.id);

            return (
              <div
                key={report.id}
                className="px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-slate-50/70 dark:hover:bg-slate-800/25 transition-colors"
              >
                <div className="flex items-start gap-3 min-w-0">
                  {isEditMode && (
                    <div className="pt-0.5 shrink-0">
                      <input
                        type="checkbox"
                        disabled={isLocked}
                        checked={isChecked}
                        onChange={() => toggleSelectId(report.id)}
                        aria-label={`Pilih draf ${formatIndonesianDate(report.dateStr)}`}
                        className="h-4 w-4 rounded border-slate-300 dark:border-slate-600 accent-sky-600 disabled:opacity-30 cursor-pointer"
                      />
                    </div>
                  )}

                  <div className="space-y-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <Calendar className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                      <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                        {formatIndonesianDate(report.dateStr)}
                      </span>
                      <span className="font-mono text-xs text-slate-400 tabular-nums">
                        ({report.dateStr})
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                      <span>{report.entryCount} pesawat</span>
                      <span aria-hidden="true">·</span>
                      <span className="inline-flex items-center gap-1">
                        {isLocked ? (
                          <Lock className="h-3 w-3 text-slate-400" />
                        ) : report.status === 'ready' ? (
                          <CheckCircle2 className="h-3 w-3 text-emerald-600 dark:text-emerald-400" />
                        ) : (
                          <FileClock className="h-3 w-3 text-amber-600 dark:text-amber-400" />
                        )}
                        {statusLabel(report.status)}
                      </span>
                      {report.sheetsSyncedAt && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="text-emerald-700 dark:text-emerald-400">
                            Tersimpan di Google Sheets
                          </span>
                        </>
                      )}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {isEditMode ? (
                    isLocked ? (
                      <span className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-2 text-xs font-medium text-slate-400 whitespace-nowrap">
                        <Lock className="h-3.5 w-3.5" />
                        Terkunci
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => onRequestDeleteReports([report])}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/30 px-3 py-2 text-xs font-semibold text-red-700 dark:text-red-400 hover:bg-red-100 dark:hover:bg-red-950/50 transition-colors whitespace-nowrap cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        Hapus
                      </button>
                    )
                  ) : (
                    <button
                      type="button"
                      onClick={() => onSelectReport(report.id)}
                      className={`rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        isCurrent
                          ? 'bg-sky-600 text-white'
                          : 'border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#162030] text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#1E2B3E]'
                      }`}
                    >
                      {isCurrent ? 'Sedang Dibuka' : 'Buka Laporan'}
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
};
