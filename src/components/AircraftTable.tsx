import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Check,
  ChevronDown,
  Clock,
  CopyPlus,
  Eye,
  Pencil,
  Plus,
  Search,
  Trash2,
  X,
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
import { RecyclerView, RecyclerViewHandle } from './RecyclerView';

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

function formatCleaningDuration(startTime: string, finishTime: string): string | null {
  const startMatch = /^(\d{2}):(\d{2})$/.exec(startTime.trim());
  const finishMatch = /^(\d{2}):(\d{2})$/.exec(finishTime.trim());
  if (!startMatch || !finishMatch) return null;

  const startMins = Number(startMatch[1]) * 60 + Number(startMatch[2]);
  let finishMins = Number(finishMatch[1]) * 60 + Number(finishMatch[2]);
  if (finishMins < startMins) {
    // Overnight night-shift rollover (e.g. 23:30 -> 00:30)
    finishMins += 24 * 60;
  }
  const diff = finishMins - startMins;
  if (diff <= 0) return '0m';
  const hours = Math.floor(diff / 60);
  const mins = diff % 60;
  if (hours > 0 && mins > 0) return `${hours}j ${mins}m`;
  if (hours > 0) return `${hours}j`;
  return `${mins}m`;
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
  const [airlineFilter, setAirlineFilter] = useState<'all' | AirlineType>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [expandedDetailIds, setExpandedDetailIds] = useState<Set<string>>(
    () => new Set()
  );

  const recyclerRef = useRef<RecyclerViewHandle | null>(null);
  const prevEntriesLengthRef = useRef(entries.length);

  // Clean up expanded IDs for deleted entries
  useEffect(() => {
    const validIds = new Set(entries.map((e) => e.id));
    setExpandedDetailIds((prev) => {
      let changed = false;
      const next = new Set<string>();
      for (const id of prev) {
        if (validIds.has(id)) {
          next.add(id);
        } else {
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [entries]);

  const filteredEntries = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return entries.filter((entry) => {
      if (airlineFilter !== 'all' && entry.airline !== airlineFilter) {
        return false;
      }
      if (!q) return true;
      return (
        entry.acReg.toLowerCase().includes(q) ||
        entry.flight.toLowerCase().includes(q) ||
        entry.parkingStand.toLowerCase().includes(q) ||
        entry.job.toLowerCase().includes(q) ||
        entry.airline.toLowerCase().includes(q)
      );
    });
  }, [entries, airlineFilter, searchQuery]);

  // Original 1-based numbering lookup so card numbers stay stable during search/filter
  const entryNumberMap = useMemo(() => {
    const map = new Map<string, number>();
    entries.forEach((e, i) => map.set(e.id, i + 1));
    return map;
  }, [entries]);

  // Auto-scroll RecyclerView when a new aircraft card is added
  useEffect(() => {
    if (entries.length > prevEntriesLengthRef.current && filteredEntries.length > 0) {
      const lastEntry = entries[entries.length - 1];
      const idx = filteredEntries.findIndex((e) => e.id === lastEntry.id);
      if (idx >= 0) {
        window.setTimeout(() => {
          recyclerRef.current?.scrollToIndex(idx, 'smooth');
        }, 40);
      }
    }
    prevEntriesLengthRef.current = entries.length;
  }, [entries, filteredEntries]);

  // Auto-scroll RecyclerView when selectedEntryId enters edit mode (e.g. ReminderBanner jump)
  useEffect(() => {
    if (!selectedEntryId || !editingEntryIds.has(selectedEntryId)) return;
    const idx = filteredEntries.findIndex((e) => e.id === selectedEntryId);
    if (idx >= 0) {
      recyclerRef.current?.scrollToIndex(idx, 'smooth');
    }
  }, [selectedEntryId, editingEntryIds, filteredEntries]);

  const toggleExpandDetail = useCallback((id: string) => {
    setExpandedDetailIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  }, []);

  const allDetailsExpanded =
    filteredEntries.length > 0 &&
    filteredEntries.every(
      (e) => expandedDetailIds.has(e.id) || editingEntryIds.has(e.id)
    );

  const handleToggleAllDetails = () => {
    if (allDetailsExpanded) {
      setExpandedDetailIds(new Set());
      if (editingEntryIds.size > 0) {
        onCollapseAllEdit();
      }
    } else {
      setExpandedDetailIds(new Set(filteredEntries.map((e) => e.id)));
    }
  };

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
      'w-full rounded-lg border px-3 py-2 text-sm bg-white dark:bg-[#0D141F] text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-600 focus:outline-none focus:ring-2 transition-colors disabled:opacity-60 disabled:cursor-not-allowed';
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

  const pinnedKeys = useMemo(() => {
    const keys = new Set<string>();
    if (selectedEntryId) keys.add(selectedEntryId);
    editingEntryIds.forEach((id) => keys.add(id));
    return Array.from(keys);
  }, [selectedEntryId, editingEntryIds]);

  const getEntryKey = useCallback((entry: AircraftEntry) => entry.id, []);

  const renderAircraftCard = (entry: AircraftEntry) => {
    const entryNum = entryNumberMap.get(entry.id) ?? 1;
    const entryIssues = validation.issuesByEntry[entry.id] ?? [];
    const isSelected = selectedEntryId === entry.id;
    const isEditing = !isArchived && editingEntryIds.has(entry.id);
    const isDetailExpanded = isEditing || expandedDetailIds.has(entry.id);
    const isDuplicate = validation.duplicateIds.has(entry.id);
    const hasErrors = entryIssues.some((i) => i.severity === 'error');
    const duration = formatCleaningDuration(entry.startTime, entry.finishTime);

    const statusToneClass =
      entry.status === 'COMPLETED'
        ? 'text-emerald-700 dark:text-emerald-400'
        : entry.status === 'IN PROGRESS'
          ? 'text-sky-700 dark:text-sky-400'
          : 'text-amber-700 dark:text-amber-400';

    return (
      <article
        className={`rounded-2xl border bg-white dark:bg-[#121A26] transition-colors ${
          hasErrors
            ? 'border-red-300/90 dark:border-red-900/80'
            : isSelected
              ? 'border-sky-500/70 dark:border-sky-500/60 shadow-sm shadow-sky-500/10'
              : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
        }`}
      >
        {/* CardView Header — Full-width tap zone to toggle Expand Detail */}
        <div
          role="button"
          tabIndex={0}
          aria-expanded={isDetailExpanded}
          onClick={() => {
            onSelectEntry(entry.id);
            if (!isEditing) {
              toggleExpandDetail(entry.id);
            }
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              onSelectEntry(entry.id);
              if (!isEditing) {
                toggleExpandDetail(entry.id);
              }
            }
          }}
          className="w-full p-4 text-left cursor-pointer select-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500/40 rounded-2xl"
        >
          <div className="flex items-start justify-between gap-3">
            {/* Primary Card Identity & Scannable Summary */}
            <div className="min-w-0 flex-1 space-y-1.5">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <span className="font-mono text-xs font-semibold text-slate-400 dark:text-slate-500 tabular-nums">
                  #{entryNum}
                </span>
                <h3 className="font-mono text-sm sm:text-base font-bold text-slate-900 dark:text-white tracking-tight">
                  {entry.acReg.trim() || 'A/C Reg kosong'}
                </h3>
                <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">
                  ·
                </span>
                <span className="font-mono text-xs sm:text-sm font-semibold text-slate-700 dark:text-slate-200">
                  {entry.flight.trim() || 'Flight kosong'}
                </span>
                <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">
                  ·
                </span>
                <span className="text-xs font-medium text-slate-600 dark:text-slate-300">
                  {entry.airline}
                </span>
              </div>

              {/* Compact Operational Line (Unboxed Metadata) */}
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                <span>Stand {entry.parkingStand.trim() || '-'}</span>
                <span aria-hidden="true">·</span>
                <span className="font-mono">
                  {entry.startTime || '--:--'} – {entry.finishTime || '--:--'} WIB
                </span>
                {duration && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono">{duration}</span>
                  </>
                )}
                <span aria-hidden="true">·</span>
                <span className={`font-semibold ${statusToneClass}`}>
                  {entry.status}
                </span>
                {isSelected && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="font-semibold text-sky-600 dark:text-sky-400">
                      Preview Aktif
                    </span>
                  </>
                )}
              </div>

              {/* Validation Inline Flag */}
              {(isDuplicate || hasErrors) && (
                <div className="flex items-center gap-1.5 text-xs font-medium text-red-600 dark:text-red-400 pt-0.5">
                  <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                  <span>
                    {isDuplicate
                      ? 'Duplikat A/C Reg dalam shift ini'
                      : `${entryIssues.filter((i) => i.severity === 'error').length} kolom wajib perlu dilengkapi`}
                  </span>
                </div>
              )}
            </div>

            {/* Right Touch Controls: Quick Edit & Expand Detail Chevron */}
            <div className="flex items-center gap-1.5 shrink-0">
              {!isArchived && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onSelectEntry(entry.id);
                    onToggleEditEntry(entry.id);
                  }}
                  className={`inline-flex items-center justify-center gap-1.5 rounded-lg min-h-[40px] px-3 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                    isEditing
                      ? 'bg-emerald-600 text-white hover:bg-emerald-700'
                      : 'border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#162030] text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#1E2B3E]'
                  }`}
                >
                  {isEditing ? (
                    <>
                      <Check className="h-3.5 w-3.5" />
                      <span>Selesai</span>
                    </>
                  ) : (
                    <>
                      <Pencil className="h-3.5 w-3.5" />
                      <span>Edit</span>
                    </>
                  )}
                </button>
              )}

              <button
                type="button"
                aria-label={isDetailExpanded ? 'Tutup detail kartu' : 'Buka detail kartu'}
                onClick={(e) => {
                  e.stopPropagation();
                  onSelectEntry(entry.id);
                  if (isEditing) {
                    onToggleEditEntry(entry.id);
                    setExpandedDetailIds((prev) => {
                      const next = new Set(prev);
                      next.delete(entry.id);
                      return next;
                    });
                  } else {
                    toggleExpandDetail(entry.id);
                  }
                }}
                className="inline-flex h-10 w-10 items-center justify-center rounded-lg text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-slate-100 transition-colors cursor-pointer"
              >
                <ChevronDown
                  className={`h-4 w-4 transition-transform duration-200 ${
                    isDetailExpanded ? 'rotate-180' : ''
                  }`}
                />
              </button>
            </div>
          </div>
        </div>

        {/* EXPAND DETAIL PANEL (Read-Only Detail View when expanded & not editing) */}
        {isDetailExpanded && !isEditing && (
          <div className="px-4 pb-4 pt-3 border-t border-slate-200/80 dark:border-slate-800 space-y-4">
            <dl className="grid grid-cols-2 sm:grid-cols-4 gap-x-4 gap-y-3 text-xs">
              <div>
                <dt className="text-slate-500 dark:text-slate-400">Maskapai</dt>
                <dd className="mt-0.5 font-semibold text-slate-900 dark:text-slate-100">
                  {entry.airline}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500 dark:text-slate-400">A/C Reg</dt>
                <dd className="mt-0.5 font-mono font-semibold text-slate-900 dark:text-slate-100">
                  {entry.acReg.trim() || '-'}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500 dark:text-slate-400">Flight</dt>
                <dd className="mt-0.5 font-mono font-semibold text-slate-900 dark:text-slate-100">
                  {entry.flight.trim() || '-'}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500 dark:text-slate-400">Parking Stand</dt>
                <dd className="mt-0.5 font-mono font-semibold text-slate-900 dark:text-slate-100">
                  {entry.parkingStand.trim() || '-'}
                </dd>
              </div>
              <div className="col-span-2 sm:col-span-2">
                <dt className="text-slate-500 dark:text-slate-400">Job Type</dt>
                <dd className="mt-0.5 font-medium text-slate-900 dark:text-slate-100">
                  {entry.job.trim() || '-'}
                </dd>
              </div>
              <div className="col-span-2 sm:col-span-2">
                <dt className="text-slate-500 dark:text-slate-400">Vacuum</dt>
                <dd className="mt-0.5 font-medium text-slate-900 dark:text-slate-100">
                  {entry.vacuum.trim() || '-'}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500 dark:text-slate-400">Start Time</dt>
                <dd className="mt-0.5 font-mono font-medium text-slate-900 dark:text-slate-100 tabular-nums">
                  {entry.startTime ? `${entry.startTime} WIB` : '-'}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500 dark:text-slate-400">Finish Time</dt>
                <dd className="mt-0.5 font-mono font-medium text-slate-900 dark:text-slate-100 tabular-nums">
                  {entry.finishTime ? `${entry.finishTime} WIB` : 'Belum selesai'}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500 dark:text-slate-400">Durasi</dt>
                <dd className="mt-0.5 font-mono font-medium text-slate-900 dark:text-slate-100 tabular-nums">
                  {duration ?? '-'}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500 dark:text-slate-400">Status / Recap</dt>
                <dd className={`mt-0.5 font-semibold ${statusToneClass}`}>
                  {entry.status} · {entry.recapStatus}
                </dd>
              </div>
            </dl>

            {/* Touch-friendly Card Action Row */}
            <div className="pt-3 border-t border-slate-100 dark:border-slate-800/80 flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                {!isArchived && (
                  <button
                    type="button"
                    onClick={() => {
                      onSelectEntry(entry.id);
                      onToggleEditEntry(entry.id);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-sky-600 min-h-[40px] px-3.5 text-xs font-semibold text-white hover:bg-sky-700 transition-colors whitespace-nowrap cursor-pointer"
                  >
                    <Pencil className="h-3.5 w-3.5" />
                    Edit Data
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => onSelectEntry(entry.id)}
                  className={`inline-flex items-center gap-1.5 rounded-lg min-h-[40px] px-3.5 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                    isSelected
                      ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900'
                      : 'border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#162030] text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#1E2B3E]'
                  }`}
                >
                  <Eye className="h-3.5 w-3.5" />
                  {isSelected ? 'Sedang di Preview' : 'Preview Laporan'}
                </button>
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={isArchived}
                  onClick={() => onDuplicateEntry(entry.id)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 min-h-[40px] px-3 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap cursor-pointer disabled:opacity-40"
                >
                  <CopyPlus className="h-3.5 w-3.5" />
                  Duplikat
                </button>

                <button
                  type="button"
                  disabled={isArchived}
                  onClick={() => onDeleteEntry(entry.id)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 dark:border-red-900/60 min-h-[40px] px-3 text-xs font-medium text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 transition-colors whitespace-nowrap cursor-pointer disabled:opacity-40"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Hapus
                </button>
              </div>
            </div>
          </div>
        )}

        {/* EXPANDED INLINE EDIT FORM (When in Edit mode) */}
        {isEditing && (
          <div className="px-4 pb-4 pt-3.5 border-t border-slate-200/80 dark:border-slate-800 space-y-3.5">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              {/* Airline Dropdown */}
              <div>
                <label
                  htmlFor={`airline-${entry.id}`}
                  className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1"
                >
                  Airline
                </label>
                <select
                  id={`airline-${entry.id}`}
                  disabled={isArchived}
                  value={entry.airline}
                  onChange={(e) =>
                    handleAirlineChange(entry, e.target.value as AirlineType)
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
                  A/C Reg *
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
                  placeholder={entry.airline === 'Citilink' ? 'QG 988' : 'GA 112'}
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
                    Start (WIB) *
                  </label>
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateEntry(entry.id, { startTime: getCurrentHHMM() })
                    }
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
                    Finish (WIB)
                  </label>
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateEntry(entry.id, {
                        finishTime: getCurrentHHMM(),
                        status: 'COMPLETED',
                        recapStatus: 'Closed',
                      })
                    }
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
                    onUpdateEntry(entry.id, { finishTime: e.target.value })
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

            {/* Edit Form Footer Actions */}
            <div className="pt-2 border-t border-slate-100 dark:border-slate-800/80 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={isArchived}
                  onClick={() => onDuplicateEntry(entry.id)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 min-h-[38px] px-3 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer disabled:opacity-40"
                >
                  <CopyPlus className="h-3.5 w-3.5" />
                  Duplikat
                </button>
                <button
                  type="button"
                  disabled={isArchived}
                  onClick={() => onDeleteEntry(entry.id)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 dark:border-red-900/60 min-h-[38px] px-3 text-xs font-medium text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 transition-colors cursor-pointer disabled:opacity-40"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Hapus
                </button>
              </div>

              <button
                type="button"
                onClick={() => onToggleEditEntry(entry.id)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 min-h-[38px] px-4 text-xs font-semibold text-white hover:bg-emerald-700 transition-colors cursor-pointer"
              >
                <Check className="h-3.5 w-3.5" />
                Selesai Edit
              </button>
            </div>
          </div>
        )}

        {/* Inline Validation Feedback (when expanded or editing) */}
        {entryIssues.length > 0 && isDetailExpanded && (
          <div className="px-4 pb-3.5 flex flex-wrap gap-x-4 gap-y-1 text-xs">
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
      </article>
    );
  };

  return (
    <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121A26] overflow-hidden">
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
            {entries.length > 0 && (
              <>
                <span aria-hidden="true">·</span>
                <button
                  type="button"
                  onClick={handleToggleAllDetails}
                  className="font-medium text-sky-600 dark:text-sky-400 hover:underline cursor-pointer"
                >
                  {allDetailsExpanded ? 'Tutup Semua Detail' : 'Expand Semua'}
                </button>
              </>
            )}
            {entries.length > 0 && !isArchived && (
              <>
                <span aria-hidden="true">·</span>
                <button
                  type="button"
                  onClick={allEditing ? onCollapseAllEdit : onExpandAllEdit}
                  className="font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:underline cursor-pointer"
                >
                  {allEditing ? 'Tutup Edit Semua' : 'Edit Semua'}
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
            className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#162030] min-h-[40px] px-2.5 text-xs font-medium text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-sky-500/30 disabled:opacity-50"
          >
            <option value="Citilink">Citilink (QG)</option>
            <option value="Garuda">Garuda (GA)</option>
          </select>
          <button
            type="button"
            disabled={isArchived}
            onClick={() => onAddEntry(quickAirline)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-sky-600 min-h-[40px] px-4 text-xs font-semibold text-white hover:bg-sky-700 transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <Plus className="h-4 w-4" />
            Add Aircraft
          </button>
        </div>
      </div>

      {/* Filter & Search Bar for CardView RecyclerView */}
      {entries.length > 0 && (
        <div className="px-4 sm:px-5 py-3 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#0D141F] flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div className="relative flex-1 max-w-xs">
            <Search className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Cari A/C Reg, Flight, Stand..."
              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#121A26] pl-8 pr-8 py-2 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-sky-500/30"
            />
            {searchQuery && (
              <button
                type="button"
                aria-label="Hapus pencarian"
                onClick={() => setSearchQuery('')}
                className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-200/70 dark:bg-[#121A26] border border-slate-200/80 dark:border-slate-800 self-start sm:self-auto">
            {(
              [
                { id: 'all', label: `Semua (${entries.length})` },
                { id: 'Citilink', label: `Citilink (${citilinkCount})` },
                { id: 'Garuda', label: `Garuda (${garudaCount})` },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setAirlineFilter(tab.id)}
                className={`px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer tabular-nums ${
                  airlineFilter === tab.id
                    ? 'bg-white dark:bg-[#1D2A3D] text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Empty State or Virtualized RecyclerView of CardViews */}
      {entries.length === 0 ? (
        <div className="px-6 py-12 text-center">
          <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
            Belum ada pengerjaan pesawat untuk tanggal ini
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
            Klik Add Aircraft untuk menambah kartu pesawat Garuda atau Citilink. Tap kartu kapan saja untuk melihat detail lengkap atau mengedit.
          </p>
          <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
            <button
              type="button"
              disabled={isArchived}
              onClick={() => onAddEntry('Citilink')}
              className="inline-flex items-center gap-1.5 rounded-lg bg-sky-600 min-h-[42px] px-4 text-xs font-semibold text-white hover:bg-sky-700 transition-colors cursor-pointer disabled:opacity-50"
            >
              <Plus className="h-4 w-4" />
              Add Aircraft Pertama
            </button>
            <button
              type="button"
              disabled={isArchived}
              onClick={onLoadSampleShift}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 min-h-[42px] px-4 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/60 transition-colors cursor-pointer disabled:opacity-50"
            >
              Muat Contoh 3 Pesawat (2 QG + 1 GA)
            </button>
          </div>
        </div>
      ) : (
        <div className="bg-slate-50/60 dark:bg-[#0A1018]">
          <RecyclerView
            ref={recyclerRef}
            items={filteredEntries}
            getItemKey={getEntryKey}
            renderItem={renderAircraftCard}
            estimatedItemHeight={106}
            gap={12}
            overscan={4}
            recycleThreshold={10}
            pinnedKeys={pinnedKeys}
            maxHeightClassName="max-h-[72vh]"
            paddingClassName="p-3 sm:p-4"
            ariaLabel="Daftar kartu pengerjaan pesawat"
            emptyState={
              <div className="px-6 py-10 text-center">
                <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
                  Tidak ada pesawat yang cocok dengan filter
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setAirlineFilter('all');
                    setSearchQuery('');
                  }}
                  className="mt-3 inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-white dark:hover:bg-slate-800 transition-colors cursor-pointer"
                >
                  Reset Filter
                </button>
              </div>
            }
          />
        </div>
      )}
    </section>
  );
};
