import React, { useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';
import { EntryValidationIssue, ValidationSummary } from '../types';

interface ReminderBannerProps {
  validation: ValidationSummary;
  entryCount: number;
  onJumpToIssue: (issue: EntryValidationIssue) => void;
}

export const ReminderBanner: React.FC<ReminderBannerProps> = ({
  validation,
  entryCount,
  onJumpToIssue,
}) => {
  const [expanded, setExpanded] = useState(true);

  if (entryCount === 0) return null;

  if (validation.issues.length === 0) {
    return (
      <div className="rounded-xl border border-emerald-200 dark:border-emerald-900/70 bg-emerald-50/70 dark:bg-emerald-950/25 px-4 py-3 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 text-xs sm:text-sm text-emerald-800 dark:text-emerald-300">
          <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
          <span className="font-medium">
            Semua kolom valid dan tidak ada entri duplikat. Siap dikirim ke WhatsApp &amp; disimpan ke Google Sheets.
          </span>
        </div>
      </div>
    );
  }

  const hasErrors = validation.errorCount > 0;

  return (
    <div
      className={`rounded-xl border px-4 py-3 ${
        hasErrors
          ? 'border-red-200 dark:border-red-900/70 bg-red-50/70 dark:bg-red-950/25'
          : 'border-amber-200 dark:border-amber-900/70 bg-amber-50/70 dark:bg-amber-950/25'
      }`}
    >
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          {hasErrors ? (
            <AlertCircle className="h-4 w-4 text-red-600 dark:text-red-400 shrink-0" />
          ) : (
            <AlertTriangle className="h-4 w-4 text-amber-600 dark:text-amber-400 shrink-0" />
          )}
          <div className="text-xs sm:text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
            <span>Pengingat Formulir: </span>
            {validation.errorCount > 0 && (
              <span className="text-red-700 dark:text-red-300">
                {validation.errorCount} wajib diperbaiki
              </span>
            )}
            {validation.errorCount > 0 && validation.warningCount > 0 && (
              <span className="text-slate-500 dark:text-slate-400"> · </span>
            )}
            {validation.warningCount > 0 && (
              <span className="text-amber-700 dark:text-amber-300">
                {validation.warningCount} belum lengkap / perlu dicek
              </span>
            )}
          </div>
        </div>

        <button
          type="button"
          onClick={() => setExpanded((prev) => !prev)}
          className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white whitespace-nowrap shrink-0 cursor-pointer"
        >
          {expanded ? 'Sembunyikan' : 'Lihat Detail'}
          {expanded ? (
            <ChevronUp className="h-3.5 w-3.5" />
          ) : (
            <ChevronDown className="h-3.5 w-3.5" />
          )}
        </button>
      </div>

      {expanded && (
        <ul className="mt-2.5 pt-2.5 border-t border-slate-200/70 dark:border-slate-800/80 space-y-1.5">
          {validation.issues.slice(0, 8).map((issue, idx) => (
            <li
              key={`${issue.entryId}-${issue.field}-${idx}`}
              className="flex items-center justify-between gap-3 text-xs"
            >
              <span className="text-slate-700 dark:text-slate-300 truncate">
                <span className="font-mono font-semibold">
                  Baris #{issue.rowNumber} ({issue.acRegLabel})
                </span>
                <span className="mx-1.5 text-slate-400">·</span>
                <span>{issue.message}</span>
              </span>
              {issue.field !== 'duplicate' && (
                <button
                  type="button"
                  onClick={() => onJumpToIssue(issue)}
                  className="text-xs font-semibold text-sky-700 dark:text-sky-400 hover:underline whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Isi Kolom
                </button>
              )}
            </li>
          ))}
          {validation.issues.length > 8 && (
            <li className="text-xs text-slate-500 dark:text-slate-400">
              +{validation.issues.length - 8} catatan lainnya pada baris di bawah.
            </li>
          )}
        </ul>
      )}
    </div>
  );
};
