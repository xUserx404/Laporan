import {
  AIRLINE_DEFAULTS,
  AircraftEntry,
  CustomTemplates,
  DailyReportBundle,
  DailyReportMeta,
  DEFAULT_META,
  DEFAULT_SETTINGS,
  DEFAULT_TEMPLATES,
  UserSettings,
} from '../types';

const DRAFTS_KEY = 'gdps_plm_local_drafts_v1';
const SETTINGS_KEY = 'gdps_plm_local_settings_v1';
const TEMPLATES_KEY = 'gdps_plm_local_templates_v1';
const THEME_KEY = 'gdps_plm_theme_v1';

export function createReportId(): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `rpt_${Date.now().toString(36)}_${rand}`;
}

export function createEntryId(): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `ac_${Date.now().toString(36)}_${rand}`;
}

export function createBlankEntry(
  airline: 'Citilink' | 'Garuda',
  sortOrder: number
): AircraftEntry {
  const defaults = AIRLINE_DEFAULTS[airline];
  return {
    id: createEntryId(),
    sortOrder,
    airline,
    acReg: 'PK-',
    flight: defaults.flightPrefix,
    parkingStand: '',
    job: defaults.job,
    vacuum: defaults.vacuum,
    startTime: '',
    finishTime: '',
    status: 'COMPLETED',
    recapStatus: 'Closed',
    persistedInCloud: false,
  };
}

/**
 * Provides an immediately testable starter example matching the user's real workflow
 * (2 Citilink + 1 Garuda) only when the user explicitly clicks "Muat Contoh Shift"
 * or starts fresh on first launch with zero saved data.
 */
export function createSampleShiftEntries(): AircraftEntry[] {
  return [
    {
      id: createEntryId(),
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
      persistedInCloud: false,
    },
    {
      id: createEntryId(),
      sortOrder: 1,
      airline: 'Citilink',
      acReg: 'PK-GLQ',
      flight: 'QG 986',
      parkingStand: '8',
      job: 'Daily Interior Cleaning',
      vacuum: 'Dry Vacuuming',
      startTime: '22:20',
      finishTime: '23:20',
      status: 'COMPLETED',
      recapStatus: 'Closed',
      persistedInCloud: false,
    },
    {
      id: createEntryId(),
      sortOrder: 2,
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
      persistedInCloud: false,
    },
  ];
}

export function loadAllLocalDrafts(): Record<string, DailyReportBundle> {
  try {
    const raw = localStorage.getItem(DRAFTS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, DailyReportBundle>;
    const normalized: Record<string, DailyReportBundle> = {};
    for (const [key, bundle] of Object.entries(parsed)) {
      const id = bundle.meta?.id || key;
      normalized[id] = {
        meta: {
          ...DEFAULT_META,
          ...bundle.meta,
          id,
        },
        entries: Array.isArray(bundle.entries) ? bundle.entries : [],
      };
    }
    return normalized;
  } catch {
    return {};
  }
}

export function loadLocalDraft(reportId: string): DailyReportBundle | null {
  const all = loadAllLocalDrafts();
  return all[reportId] ?? null;
}

export function saveLocalDraft(bundle: DailyReportBundle): void {
  try {
    const all = loadAllLocalDrafts();
    const id = bundle.meta.id || bundle.meta.dateStr;
    all[id] = {
      meta: {
        ...DEFAULT_META,
        ...bundle.meta,
        id,
        entryCount: bundle.entries.length,
        updatedAtMs: Date.now(),
      },
      entries: bundle.entries,
    };
    localStorage.setItem(DRAFTS_KEY, JSON.stringify(all));
  } catch {
    // Ignore quota errors on private browsing
  }
}

export function deleteLocalDraft(reportId: string): void {
  deleteLocalDrafts([reportId]);
}

export function deleteLocalDrafts(reportIds: string[]): void {
  if (reportIds.length === 0) return;
  try {
    const all = loadAllLocalDrafts();
    for (const id of reportIds) {
      delete all[id];
    }
    localStorage.setItem(DRAFTS_KEY, JSON.stringify(all));
  } catch {
    // Ignore storage errors
  }
}

export function listLocalDraftMetas(): DailyReportMeta[] {
  const all = loadAllLocalDrafts();
  return Object.values(all)
    .map((b) => b.meta)
    .sort((a, b) => {
      const dateCmp = b.dateStr.localeCompare(a.dateStr);
      if (dateCmp !== 0) return dateCmp;
      return (b.updatedAtMs ?? 0) - (a.updatedAtMs ?? 0);
    });
}

export function loadLocalSettings(): UserSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return { ...DEFAULT_SETTINGS };
    return { ...DEFAULT_SETTINGS, ...(JSON.parse(raw) as Partial<UserSettings>) };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function saveLocalSettings(settings: UserSettings): void {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // Ignore storage errors
  }
}

export function loadThemePreference(): 'dark' | 'light' {
  try {
    const saved = localStorage.getItem(THEME_KEY);
    if (saved === 'light' || saved === 'dark') return saved;
    return 'dark'; // Default dark mode for night shift apron readability
  } catch {
    return 'dark';
  }
}

export function saveThemePreference(theme: 'dark' | 'light'): void {
  try {
    localStorage.setItem(THEME_KEY, theme);
  } catch {
    // Ignore storage errors
  }
}

export function loadLocalTemplates(): CustomTemplates {
  try {
    const raw = localStorage.getItem(TEMPLATES_KEY);
    if (!raw) return { ...DEFAULT_TEMPLATES };
    return {
      ...DEFAULT_TEMPLATES,
      ...(JSON.parse(raw) as Partial<CustomTemplates>),
    };
  } catch {
    return { ...DEFAULT_TEMPLATES };
  }
}

export function saveLocalTemplates(templates: CustomTemplates): void {
  try {
    localStorage.setItem(TEMPLATES_KEY, JSON.stringify(templates));
  } catch {
    // Ignore storage errors
  }
}
