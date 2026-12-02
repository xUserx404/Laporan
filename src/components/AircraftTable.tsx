import React, { useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Check,
  Clock,
  CopyPlus,
  Eye,
  Pencil,
  Plus,
  Trash2,
} from 'lucide-react';
import {
  AIRLINE_DEFAULTS,
  AircraftEntry,
  AirlineType,
  RecapStatusType,
  TaskStatusType,
  ValidationSummary,
} from '../types';
import { getCurrentHHMM } from '../lib/templates';
import {
  normalizeAcReg,
  normalizeFlight,
  normalizeStand,
} from '../lib/validation';

interface AircraftTableProps {
  entries: AircraftEntry[];
  selectedEntryId: string | null;
  editingEntryIds: Set<string>;
  validation: ValidationSummary;
  isArchived: boolean;
  onSelectEntry: (id: string) => void;
  onToggleEditEntry: (id: string) => void;
  onExpandAllEdit: () => void;
  onCollapseAllEdit: () => void;
  onAddEntry: (airline: AirlineType) => void;
  onDuplicateEntry: (id: string) => void;
  onUpdateEntry: (id: string, patch: Partial<AircraftEntry>) => void;
  onDeleteEntry: (id: string) => void;
  onLoadSampleShift: () => void;
}

export const AircraftTable: React.FC<AircraftTableProps> = ({
  entries,
  selectedEntryId,
  editingEntryIds,
  validation,
  isArchived,
  onSelectEntry,
  onToggleEditEntry,
  onExpandAllEdit,
  onCollapseAllEdit,
  onAddEntry,
  onDuplicateEntry,
  onUpdateEntry,
  onDeleteEntry,
  onLoadSampleShift,
}) => {
  const [quickAirline, setQuickAirline] = useState<AirlineType>('Citilink');

  const handleAirlineChange = (entry: AircraftEntry, nextAirline: AirlineType) => {
    const prevDefaults = AIRLINE_DEFAULTS[entry.airline];
    const nextDefaults = AIRLINE_DEFAULTS[nextAirline];

    let nextFlight = entry.flight.trim();
    if (!nextFlight || nextFlight === prevDefaults.flightPrefix.trim()) {
      nextFlight = nextDefaults.flightPrefix;
    } else if (nextFlight.startsWith('GA')) {
      nextFlight = nextFlight.replace(/^GA\s*/, nextDefaults.flightPrefix);
    } else if (nextFlight.startsWith('QG')) {
      nextFlight = nextFlight.replace(/^QG\s*/, nextDefaults.flightPrefix);
    }

    const isDefaultJob =
      !entry.job.trim() ||
      entry.job === prevDefaults.job ||
      entry.job === 'Daily Interior Cleaning' ||
      entry.job === 'Interior Cleaning';

    onUpdateEntry(entry.id, {
      airline: nextAirline,
      flight: nextFlight,
      job: isDefaultJob ? nextDefaults.job : entry.job,
    });
  };

  const hasFieldError = (entryId: string, field: keyof AircraftEntry) => {
    const list = validation.issuesByEntry[entryId] ?? [];
    return list.find((i) => i.field === field);
  };

  const inputClass = (issue?: { severity: 'error' | 'warning' }) => {
    const base =
      'w-full rounded-lg border px-2.5 py-2 text-sm bg-white dark:bg-[#0D141F] text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-600 focus:outline-none focus:ring-2 transition-colors disabled:opacity-60 disabled:cursor-not-allowed';
    if (issue?.severity === 'error') {
      return `${base} border-red-400 dark:border-red-500/70 focus:ring-red-500/30`;
    }
    if (issue?.severity === 'warning') {
      return `${base} border-amber-400 dark:border-amber-500/60 focus:ring-amber-500/30`;
    }
    return `${base} border-slate-200 dark:border-slate-700/80 focus:border-sky-500 focus:ring-sky-500/25`;
  };

  const citilinkCount = entries.filter((e) => e.airline === 'Citilink').length;
  const garudaCount = entries.filter((e) => e.airline === 'Garuda').length;
  const allEditing =
    entries.length > 0 && entries.every((e) => editingEntryIds.has(e.id));

  return (
    <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121A26] overflow-hidden">
      {/* Header & Dynamic Add Aircraft Controls */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 px-5 py-4 border-b border-slate-200 dark:border-slate-800">
        <div>
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            Daftar Pengerjaan Pesawat
          </h2>
          <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            <span>Total {entries.length} pesawat</span>
            <span aria-hidden="true">·</span>
            <span>Citilink {citilinkCount}</span>
            <span aria-hidden="true">·</span>
            <span>Garuda {garudaCount}</span>
            {entries.length > 0 && !isArchived && (
              <>
                <span aria-hidden="true">·</span>
                <button
                  type="button"
                  onClick={allEditing ? onCollapseAllEdit : onExpandAllEdit}
                  className="font-medium text-sky-600 dark:text-sky-400 hover:underline cursor-pointer"
                >
                  {allEditing ? 'Tampilkan Ringkas' : 'Edit Semua Baris'}
                </button>
              </>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Pilih maskapai untuk baris baru"
            disabled={isArchived}
            value={quickAirline}
            onChange={(e) => setQuickAirline(e.target.value as AirlineType)}
            className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#162030] px-2.5 py-2 text-xs font-medium text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-sky-500/30 disabled:opacity-50"
          >
            <option value="Citilink">Citilink (QG)</option>
            <option value="Garuda">Garuda (GA)</option>
          </select>
          <button
            type="button"
            disabled={isArchived}
            onClick={() => onAddEntry(quickAirline)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-sky-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-sky-700 transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <Plus className="h-3.5 w-3.5" />
            Add Aircraft
          </button>
        </div>
      </div>

      {/* Empty State */}
      {entries.length === 0 ? (
        <div className="px-6 py-12 text-center">
          <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
            Belum ada pengerjaan pesawat untuk tanggal ini
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
            Klik Add Aircraft untuk menambah baris pesawat Garuda atau Citilink secara dinamis. Satu kali input langsung mengisi Start Report, Finish Report, dan Cleaning Report.
          </p>
          <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
            <button
              type="button"
              disabled={isArchived}
              onClick={() => onAddEntry('Citilink')}
              className="inline-flex items-center gap-1.5 rounded-lg bg-sky-600 px-4 py-2 text-xs font-semibold text-white hover:bg-sky-700 transition-colors cursor-pointer disabled:opacity-50"
            >
              <Plus className="h-3.5 w-3.5" />
              Add Aircraft Pertama
            </button>
            <button
              type="button"
              disabled={isArchived}
              onClick={onLoadSampleShift}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 px-4 py-2 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/60 transition-colors cursor-pointer disabled:opacity-50"
            >
              Muat Contoh 3 Pesawat (2 QG + 1 GA)
            </button>
          </div>
        </div>
      ) : (
        <div className="divide-y divide-slate-200 dark:divide-slate-800">
          {entries.map((entry, idx) => {
            const entryIssues = validation.issuesByEntry[entry.id] ?? [];
            const isSelected = selectedEntryId === entry.id;
            const isEditing = !isArchived && editingEntryIds.has(entry.id);
            const isDuplicate = validation.duplicateIds.has(entry.id);
            const hasErrors = entryIssues.some((i) => i.severity === 'error');

            return (
              <div
                key={entry.id}
                onClick={() => onSelectEntry(entry.id)}
                className={`px-5 py-4 transition-colors ${
                  isSelected
                    ? 'bg-sky-50/60 dark:bg-sky-950/20'
                    : 'hover:bg-slate-50/70 dark:hover:bg-slate-800/20'
                }`}
              >
                {/* Row Header */}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="font-mono font-semibold text-slate-500 dark:text-slate-400 tabular-nums">
                      #{idx + 1}
                    </span>
                    <span className="font-semibold text-slate-900 dark:text-slate-100">
                      {entry.airline}
                    </span>
                    <span aria-hidden="true" className="text-slate-400">
                      ·
                    </span>
                    <span className="font-mono font-medium text-slate-800 dark:text-slate-200">
                      {entry.acReg.trim() || 'A/C Reg kosong'}
                    </span>
                    <span aria-hidden="true" className="text-slate-400">
                      ·
                    </span>
                    <span className="font-mono text-slate-600 dark:text-slate-400">
                      {entry.flight.trim() || 'Flight kosong'}
                    </span>
                    {!isEditing && (
                      <>
                        <span aria-hidden="true" className="text-slate-400">
                          ·
                        </span>
                        <span className="font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                          Stand {entry.parkingStand.trim() || '-'} ·{' '}
                          {entry.startTime || '--:--'}/{entry.finishTime || '--:--'} WIB
                        </span>
                      </>
                    )}
                    {isDuplicate && (
                      <span className="inline-flex items-center gap-1 text-red-600 dark:text-red-400 font-medium">
                        <AlertCircle className="h-3.5 w-3.5" />
                        Duplikat A/C Reg
                      </span>
                    )}
                    {!isDuplicate && hasErrors && (
                      <span className="inline-flex items-center gap-1 text-red-600 dark:text-red-400 font-medium">
                        <AlertCircle className="h-3.5 w-3.5" />
                        Perlu dilengkapi
                      </span>
                    )}
                  </div>

                  {/* Row Actions: Explicit Edit, Preview, Duplicate, Delete */}
                  <div className="flex items-center gap-1.5">
                    {!isArchived && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onSelectEntry(entry.id);
                          onToggleEditEntry(entry.id);
                        }}
                        className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                          isEditing
                            ? 'bg-emerald-600 text-white hover:bg-emerald-700'
                            : 'border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#162030] text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#1E2B3E]'
                        }`}
                      >
                        {isEditing ? (
                          <>
                            <Check className="h-3.5 w-3.5" />
                            Selesai Edit
                          </>
                        ) : (
                          <>
                            <Pencil className="h-3.5 w-3.5" />
                            Edit
                          </>
                        )}
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onSelectEntry(entry.id);
                      }}
                      className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                        isSelected
                          ? 'bg-sky-600 text-white'
                          : 'text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800'
                      }`}
                    >
                      <Eye className="h-3.5 w-3.5" />
                      {isSelected ? 'Aktif' : 'Preview'}
                    </button>

                    <button
                      type="button"
                      disabled={isArchived}
                      title="Duplikasi baris"
                      onClick={(e) => {
                        e.stopPropagation();
                        onDuplicateEntry(entry.id);
                      }}
                      className="inline-flex items-center justify-center rounded-md p-1.5 text-slate-500 dark:text-slate-400 hover:bg-slate-200/70 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-slate-100 transition-colors cursor-pointer disabled:opacity-40"
                    >
                      <CopyPlus className="h-3.5 w-3.5" />
                    </button>

                    <button
                      type="button"
                      disabled={isArchived}
                      title="Hapus baris"
                      onClick={(e) => {
                        e.stopPropagation();
                        onDeleteEntry(entry.id);
                      }}
                      className="inline-flex items-center justify-center rounded-md p-1.5 text-slate-500 dark:text-slate-400 hover:bg-red-50 dark:hover:bg-red-950/50 hover:text-red-600 dark:hover:text-red-400 transition-colors cursor-pointer disabled:opacity-40"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                {/* Compact Summary Details when collapsed */}
                {!isEditing && (
                  <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
                    <span>Job: {entry.job || '-'}</span>
                    <span aria-hidden="true">·</span>
                    <span>Vacuum: {entry.vacuum || '-'}</span>
                    <span aria-hidden="true">·</span>
                    <span>Status: {entry.status}</span>
                    <span aria-hidden="true">·</span>
                    <span>Recap: {entry.recapStatus}</span>
                  </div>
                )}

                {/* Full Editable Form Grid when in Edit mode */}
                {isEditing && (
                  <div className="mt-3.5 space-y-3">
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                      {/* Airline Dropdown */}
                      <div>
                        <label
                          htmlFor={`airline-${entry.id}`}
                          className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1"
                        >
                          Airline (Dropdown)
                        </label>
                        <select
                          id={`airline-${entry.id}`}
                          disabled={isArchived}
                          value={entry.airline}
                          onChange={(e) =>
                            handleAirlineChange(
                              entry,
                              e.target.value as AirlineType
                            )
                          }
                          className={inputClass()}
                        >
                          <option value="Citilink">Citilink (QG)</option>
                          <option value="Garuda">Garuda (GA)</option>
                        </select>
                      </div>

                      {/* A/C Reg */}
                      <div>
                        <label
                          htmlFor={`acReg-${entry.id}`}
                          className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1"
                        >
                          Aircraft Registration (A/C Reg) *
                        </label>
                        <input
                          id={`acReg-${entry.id}`}
                          type="text"
                          disabled={isArchived}
                          value={entry.acReg}
                          placeholder={AIRLINE_DEFAULTS[entry.airline].sampleReg}
                          onChange={(e) =>
                            onUpdateEntry(entry.id, {
                              acReg: normalizeAcReg(e.target.value),
                            })
                          }
                          className={`${inputClass(hasFieldError(entry.id, 'acReg'))} font-mono`}
                        />
                      </div>

                      {/* Flight */}
                      <div>
                        <label
                          htmlFor={`flight-${entry.id}`}
                          className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1"
                        >
                          Flight Number *
                        </label>
                        <input
                          id={`flight-${entry.id}`}
                          type="text"
                          disabled={isArchived}
                          value={entry.flight}
                          placeholder={
                            entry.airline === 'Citilink' ? 'QG 988' : 'GA 112'
                          }
                          onChange={(e) =>
                            onUpdateEntry(entry.id, {
                              flight: normalizeFlight(e.target.value),
                            })
                          }
                          className={`${inputClass(hasFieldError(entry.id, 'flight'))} font-mono`}
                        />
                      </div>

                      {/* Parking Stand */}
                      <div>
                        <label
                          htmlFor={`parkingStand-${entry.id}`}
                          className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1"
                        >
                          Parking Stand *
                        </label>
                        <input
                          id={`parkingStand-${entry.id}`}
                          type="text"
                          disabled={isArchived}
                          value={entry.parkingStand}
                          placeholder="9"
                          onChange={(e) =>
                            onUpdateEntry(entry.id, {
                              parkingStand: normalizeStand(e.target.value),
                            })
                          }
                          className={`${inputClass(hasFieldError(entry.id, 'parkingStand'))} font-mono`}
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
                      {/* Start Time */}
                      <div>
                        <div className="flex items-center justify-between mb-1">
                          <label
                            htmlFor={`startTime-${entry.id}`}
                            className="text-xs font-medium text-slate-600 dark:text-slate-400"
                          >
                            Start Time (WIB) *
                          </label>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onUpdateEntry(entry.id, {
                                startTime: getCurrentHHMM(),
                              });
                            }}
                            className="inline-flex items-center gap-0.5 text-[11px] font-medium text-sky-600 dark:text-sky-400 hover:underline cursor-pointer"
                          >
                            <Clock className="h-3 w-3" />
                            Kini
                          </button>
                        </div>
                        <input
                          id={`startTime-${entry.id}`}
                          type="time"
                          disabled={isArchived}
                          value={entry.startTime}
                          onChange={(e) =>
                            onUpdateEntry(entry.id, { startTime: e.target.value })
                          }
                          className={`${inputClass(hasFieldError(entry.id, 'startTime'))} font-mono tabular-nums`}
                        />
                      </div>

                      {/* Finish Time */}
                      <div>
                        <div className="flex items-center justify-between mb-1">
                          <label
                            htmlFor={`finishTime-${entry.id}`}
                            className="text-xs font-medium text-slate-600 dark:text-slate-400"
                          >
                            Finish Time (WIB)
                          </label>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onUpdateEntry(entry.id, {
                                finishTime: getCurrentHHMM(),
                                status: 'COMPLETED',
                                recapStatus: 'Closed',
                              });
                            }}
                            className="inline-flex items-center gap-0.5 text-[11px] font-medium text-sky-600 dark:text-sky-400 hover:underline cursor-pointer"
                          >
                            <Clock className="h-3 w-3" />
                            Kini
                          </button>
                        </div>
                        <input
                          id={`finishTime-${entry.id}`}
                          type="time"
                          disabled={isArchived}
                          value={entry.finishTime}
                          onChange={(e) =>
                            onUpdateEntry(entry.id, {
                              finishTime: e.target.value,
                            })
                          }
                          className={`${inputClass(hasFieldError(entry.id, 'finishTime'))} font-mono tabular-nums`}
                        />
                      </div>

                      {/* Job Type */}
                      <div>
                        <label
                          htmlFor={`job-${entry.id}`}
                          className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1"
                        >
                          Job Type *
                        </label>
                        <input
                          id={`job-${entry.id}`}
                          type="text"
                          disabled={isArchived}
                          value={entry.job}
                          onChange={(e) =>
                            onUpdateEntry(entry.id, {
                              job: e.target.value.slice(0, 60),
                            })
                          }
                          className={inputClass(hasFieldError(entry.id, 'job'))}
                        />
                      </div>

                      {/* Vacuum Type */}
                      <div>
                        <label
                          htmlFor={`vacuum-${entry.id}`}
                          className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1"
                        >
                          Vacuum Type *
                        </label>
                        <input
                          id={`vacuum-${entry.id}`}
                          type="text"
                          disabled={isArchived}
                          value={entry.vacuum}
                          onChange={(e) =>
                            onUpdateEntry(entry.id, {
                              vacuum: e.target.value.slice(0, 60),
                            })
                          }
                          className={inputClass(hasFieldError(entry.id, 'vacuum'))}
                        />
                      </div>

                      {/* Status & Recap */}
                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <label
                            htmlFor={`status-${entry.id}`}
                            className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1"
                          >
                            Status
                          </label>
                          <select
                            id={`status-${entry.id}`}
                            disabled={isArchived}
                            value={entry.status}
                            onChange={(e) => {
                              const nextStatus = e.target.value as TaskStatusType;
                              onUpdateEntry(entry.id, {
                                status: nextStatus,
                                recapStatus:
                                  nextStatus === 'COMPLETED' ? 'Closed' : 'Open',
                              });
                            }}
                            className={inputClass()}
                          >
                            <option value="COMPLETED">COMPLETED</option>
                            <option value="IN PROGRESS">IN PROGRESS</option>
                            <option value="PENDING">PENDING</option>
                          </select>
                        </div>
                        <div>
                          <label
                            htmlFor={`recap-${entry.id}`}
                            className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1"
                          >
                            Recap
                          </label>
                          <select
                            id={`recap-${entry.id}`}
                            disabled={isArchived}
                            value={entry.recapStatus}
                            onChange={(e) =>
                              onUpdateEntry(entry.id, {
                                recapStatus: e.target.value as RecapStatusType,
                              })
                            }
                            className={inputClass()}
                          >
                            <option value="Closed">Closed</option>
                            <option value="Open">Open</option>
                          </select>
                        </div>
                      </div>
                    </div>
                  </div>
                )}

                {/* Inline Validation Feedback */}
                {entryIssues.length > 0 && (
                  <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs">
                    {entryIssues.map((issue, i) => (
                      <div
                        key={`${issue.field}-${i}`}
                        className={`inline-flex items-center gap-1.5 ${
                          issue.severity === 'error'
                            ? 'text-red-600 dark:text-red-400'
                            : 'text-amber-600 dark:text-amber-400'
                        }`}
                      >
                        {issue.severity === 'error' ? (
                          <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                        ) : (
                          <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                        )}
                        <span>{issue.message}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
};
