import React, { useMemo, useRef, useState } from 'react';
import { Check, RotateCcw, Save } from 'lucide-react';
import {
  AircraftEntry,
  CustomTemplates,
  DailyReportMeta,
  DEFAULT_TEMPLATES,
} from '../types';
import {
  formatCleaningReport,
  formatFinishReport,
  formatStartReport,
} from '../lib/templates';

type EditorTab = 'start' | 'finish' | 'cleaning';

interface TemplateEditorViewProps {
  templates: CustomTemplates;
  meta: DailyReportMeta;
  entries: AircraftEntry[];
  isArchived: boolean;
  onSaveTemplates: (next: CustomTemplates) => Promise<void>;
  onUpdateMeta: (patch: Partial<DailyReportMeta>) => void;
}

const SAMPLE_PREVIEW_ENTRIES: AircraftEntry[] = [
  {
    id: 'preview-1',
    sortOrder: 0,
    airline: 'Citilink',
    acReg: 'PK-GLR',
    flight: 'QG 988',
    parkingStand: '7',
    job: 'Daily Interior Cleaning',
    vacuum: 'Dry Vacuuming',
    startTime: '21:15',
    finishTime: '22:15',
    status: 'COMPLETED',
    recapStatus: 'Closed',
  },
  {
    id: 'preview-2',
    sortOrder: 1,
    airline: 'Garuda',
    acReg: 'PK-GUH',
    flight: 'GA 112',
    parkingStand: '9',
    job: 'Interior Cleaning',
    vacuum: 'Dry Vacuuming',
    startTime: '20:10',
    finishTime: '21:10',
    status: 'COMPLETED',
    recapStatus: 'Closed',
  },
];

const SINGLE_REPORT_VARS = [
  '{{date}}',
  '{{greeting}}',
  '{{teamHeader}}',
  '{{acReg}}',
  '{{flight}}',
  '{{parkingStand}}',
  '{{job}}',
  '{{vacuum}}',
  '{{startTime}}',
  '{{finishTime}}',
  '{{status}}',
  '{{companyName}}',
  '{{stationCode}}',
];

const CLEANING_ITEM_VARS = [
  '{{index}}',
  '{{acReg}}',
  '{{flight}}',
  '{{parkingStand}}',
  '{{startTime}}',
  '{{finishTime}}',
  '{{recapStatus}}',
  '{{airline}}',
  '{{job}}',
];

export const TemplateEditorView: React.FC<TemplateEditorViewProps> = ({
  templates,
  meta,
  entries,
  isArchived,
  onSaveTemplates,
  onUpdateMeta,
}) => {
  const [draft, setDraft] = useState<CustomTemplates>(templates);
  const [activeTab, setActiveTab] = useState<EditorTab>('start');
  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);

  const startRef = useRef<HTMLTextAreaElement | null>(null);
  const finishRef = useRef<HTMLTextAreaElement | null>(null);
  const itemRef = useRef<HTMLTextAreaElement | null>(null);

  const previewEntries = entries.length > 0 ? entries : SAMPLE_PREVIEW_ENTRIES;
  const primaryPreviewEntry = previewEntries[previewEntries.length - 1];

  const livePreview = useMemo(() => {
    if (activeTab === 'start') {
      return formatStartReport(primaryPreviewEntry, meta, draft);
    }
    if (activeTab === 'finish') {
      return formatFinishReport(primaryPreviewEntry, meta, draft);
    }
    return formatCleaningReport(previewEntries, meta, draft);
  }, [activeTab, draft, meta, previewEntries, primaryPreviewEntry]);

  const insertVariable = (
    field: keyof CustomTemplates,
    variable: string,
    ref: React.RefObject<HTMLTextAreaElement | null>
  ) => {
    const el = ref.current;
    if (!el) {
      setDraft((prev) => ({ ...prev, [field]: `${prev[field]}${variable}` }));
      return;
    }
    const start = el.selectionStart ?? el.value.length;
    const end = el.selectionEnd ?? el.value.length;
    const updated =
      el.value.slice(0, start) + variable + el.value.slice(end);
    setDraft((prev) => ({ ...prev, [field]: updated }));
    window.requestAnimationFrame(() => {
      el.focus();
      const nextPos = start + variable.length;
      el.setSelectionRange(nextPos, nextPos);
    });
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      await onSaveTemplates(draft);
      setSavedNotice(true);
      window.setTimeout(() => setSavedNotice(false), 2200);
    } finally {
      setSaving(false);
    }
  };

  const handleReset = () => {
    setDraft({ ...DEFAULT_TEMPLATES });
  };

  const isModified =
    JSON.stringify(draft) !== JSON.stringify(templates);

  const textareaClass =
    'w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B111A] p-3.5 font-mono text-xs leading-relaxed text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-sky-500/30';

  return (
    <div className="space-y-5">
      {/* Header & Global Template Actions */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121A26] px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            Editor Format Template Laporan
          </h2>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            Ubah tata letak, tanda tebal WhatsApp (*...*), spasi, atau teks penutup sesuai kebutuhan. Gunakan variabel seperti <span className="font-mono">{'{{acReg}}'}</span> agar data pesawat masuk otomatis.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleReset}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#162030] px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#1E2B3E] transition-colors whitespace-nowrap cursor-pointer"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Reset Template Asli
          </button>

          <button
            type="button"
            disabled={saving}
            onClick={handleSave}
            className="inline-flex items-center gap-1.5 rounded-lg bg-sky-600 px-4 py-2 text-xs font-semibold text-white hover:bg-sky-700 transition-colors whitespace-nowrap cursor-pointer disabled:opacity-50"
          >
            {savedNotice ? (
              <>
                <Check className="h-3.5 w-3.5" />
                Format Tersimpan
              </>
            ) : (
              <>
                <Save className="h-3.5 w-3.5" />
                {saving
                  ? 'Menyimpan...'
                  : isModified
                    ? 'Simpan Perubahan Format'
                    : 'Simpan Format'}
              </>
            )}
          </button>
        </div>
      </section>

      {/* Editable Station / Team Signature Metadata */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121A26] p-5">
        <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 mb-3">
          Metadata Header &amp; Tanda Tangan Shift
        </h3>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div>
            <label
              htmlFor="meta-team-header"
              className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1"
            >
              Tim Tujuan (<span className="font-mono">{'{{teamHeader}}'}</span>)
            </label>
            <input
              id="meta-team-header"
              type="text"
              disabled={isArchived}
              value={meta.teamHeader}
              onChange={(e) =>
                onUpdateMeta({ teamHeader: e.target.value.slice(0, 100) })
              }
              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0D141F] px-3 py-2 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-sky-500/30 disabled:opacity-50"
            />
          </div>
          <div>
            <label
              htmlFor="meta-company-name"
              className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1"
            >
              Nama Perusahaan (<span className="font-mono">{'{{companyName}}'}</span>)
            </label>
            <input
              id="meta-company-name"
              type="text"
              disabled={isArchived}
              value={meta.companyName}
              onChange={(e) =>
                onUpdateMeta({ companyName: e.target.value.slice(0, 60) })
              }
              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0D141F] px-3 py-2 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-sky-500/30 disabled:opacity-50"
            />
          </div>
          <div>
            <label
              htmlFor="meta-station-code"
              className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1"
            >
              Kode Station (<span className="font-mono">{'{{stationCode}}'}</span>)
            </label>
            <input
              id="meta-station-code"
              type="text"
              disabled={isArchived}
              value={meta.stationCode}
              onChange={(e) =>
                onUpdateMeta({ stationCode: e.target.value.slice(0, 40) })
              }
              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0D141F] px-3 py-2 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-sky-500/30 disabled:opacity-50"
            />
          </div>
        </div>
      </section>

      {/* Split Editor + Live Preview */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        {/* Left: Template Editor */}
        <section className="xl:col-span-7 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121A26] overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800">
            <div className="grid grid-cols-3 gap-1 p-1 rounded-lg bg-slate-100 dark:bg-[#0B111A] border border-slate-200/80 dark:border-slate-800">
              {(
                [
                  { id: 'start', label: 'Template Start' },
                  { id: 'finish', label: 'Template Finish' },
                  { id: 'cleaning', label: 'Template Cleaning' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`px-2.5 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                    activeTab === tab.id
                      ? 'bg-white dark:bg-[#1A2536] text-slate-900 dark:text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          <div className="p-5 space-y-4">
            {activeTab === 'start' && (
              <>
                <div className="space-y-1.5">
                  <p className="text-xs font-medium text-slate-600 dark:text-slate-400">
                    Sisipkan Variabel Otomatis (klik untuk masukkan ke kursor):
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {SINGLE_REPORT_VARS.map((v) => (
                      <button
                        key={v}
                        type="button"
                        onClick={() => insertVariable('startTemplate', v, startRef)}
                        className="rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0D141F] px-2 py-1 font-mono text-[11px] text-sky-700 dark:text-sky-300 hover:bg-sky-50 dark:hover:bg-sky-950/40 transition-colors cursor-pointer"
                      >
                        {v}
                      </button>
                    ))}
                  </div>
                </div>
                <textarea
                  ref={startRef}
                  rows={18}
                  value={draft.startTemplate}
                  onChange={(e) =>
                    setDraft((prev) => ({
                      ...prev,
                      startTemplate: e.target.value.slice(0, 2500),
                    }))
                  }
                  className={textareaClass}
                />
              </>
            )}

            {activeTab === 'finish' && (
              <>
                <div className="space-y-1.5">
                  <p className="text-xs font-medium text-slate-600 dark:text-slate-400">
                    Sisipkan Variabel Otomatis (klik untuk masukkan ke kursor):
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {SINGLE_REPORT_VARS.map((v) => (
                      <button
                        key={v}
                        type="button"
                        onClick={() => insertVariable('finishTemplate', v, finishRef)}
                        className="rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0D141F] px-2 py-1 font-mono text-[11px] text-sky-700 dark:text-sky-300 hover:bg-sky-50 dark:hover:bg-sky-950/40 transition-colors cursor-pointer"
                      >
                        {v}
                      </button>
                    ))}
                  </div>
                </div>
                <textarea
                  ref={finishRef}
                  rows={20}
                  value={draft.finishTemplate}
                  onChange={(e) =>
                    setDraft((prev) => ({
                      ...prev,
                      finishTemplate: e.target.value.slice(0, 2500),
                    }))
                  }
                  className={textareaClass}
                />
              </>
            )}

            {activeTab === 'cleaning' && (
              <div className="space-y-4">
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
                    Header Cleaning Report (<span className="font-mono">{'{{date}}'}</span>)
                  </label>
                  <textarea
                    rows={3}
                    value={draft.cleaningHeaderTemplate}
                    onChange={(e) =>
                      setDraft((prev) => ({
                        ...prev,
                        cleaningHeaderTemplate: e.target.value.slice(0, 1000),
                      }))
                    }
                    className={textareaClass}
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
                    Header Grup Pekerjaan (<span className="font-mono">{'{{job}}'}</span>)
                  </label>
                  <textarea
                    rows={3}
                    value={draft.cleaningGroupTemplate}
                    onChange={(e) =>
                      setDraft((prev) => ({
                        ...prev,
                        cleaningGroupTemplate: e.target.value.slice(0, 1000),
                      }))
                    }
                    className={textareaClass}
                  />
                </div>

                <div>
                  <div className="flex flex-col gap-1.5 mb-1.5">
                    <label className="text-xs font-medium text-slate-600 dark:text-slate-400">
                      Format Setiap Baris Pesawat (diulang otomatis sesuai jumlah pesawat)
                    </label>
                    <div className="flex flex-wrap gap-1.5">
                      {CLEANING_ITEM_VARS.map((v) => (
                        <button
                          key={v}
                          type="button"
                          onClick={() =>
                            insertVariable('cleaningItemTemplate', v, itemRef)
                          }
                          className="rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0D141F] px-2 py-1 font-mono text-[11px] text-sky-700 dark:text-sky-300 hover:bg-sky-50 dark:hover:bg-sky-950/40 transition-colors cursor-pointer"
                        >
                          {v}
                        </button>
                      ))}
                    </div>
                  </div>
                  <textarea
                    ref={itemRef}
                    rows={3}
                    value={draft.cleaningItemTemplate}
                    onChange={(e) =>
                      setDraft((prev) => ({
                        ...prev,
                        cleaningItemTemplate: e.target.value.slice(0, 1000),
                      }))
                    }
                    className={textareaClass}
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
                    Footer / Penutup Cleaning Report
                  </label>
                  <textarea
                    rows={3}
                    value={draft.cleaningFooterTemplate}
                    onChange={(e) =>
                      setDraft((prev) => ({
                        ...prev,
                        cleaningFooterTemplate: e.target.value.slice(0, 1000),
                      }))
                    }
                    className={textareaClass}
                  />
                </div>
              </div>
            )}
          </div>
        </section>

        {/* Right: Live Rendered Preview */}
        <aside className="xl:col-span-5 xl:sticky xl:top-20 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121A26] overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Preview Hasil Format Secara Langsung
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Memperlihatkan hasil akhir berdasarkan perubahan template Anda saat ini.
            </p>
          </div>
          <div className="p-5">
            <pre className="w-full rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B111A] p-4 font-mono text-[12.5px] leading-relaxed text-slate-800 dark:text-slate-200 whitespace-pre-wrap break-words overflow-x-auto">
              {livePreview}
            </pre>
          </div>
        </aside>
      </div>
    </div>
  );
};
