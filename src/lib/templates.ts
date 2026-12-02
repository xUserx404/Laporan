import {
  AircraftEntry,
  CustomTemplates,
  DailyReportMeta,
  DEFAULT_TEMPLATES,
} from '../types';

const INDONESIAN_DAYS = [
  'Minggu',
  'Senin',
  'Selasa',
  'Rabu',
  'Kamis',
  'Jumat',
  'Sabtu',
] as const;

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
] as const;

/**
 * Formats an ISO date string (YYYY-MM-DD) into exact Indonesian report format:
 * e.g. "2026-12-01" -> "Selasa, 1 Desember 2026"
 */
export function formatIndonesianDate(dateStr: string): string {
  const parts = dateStr.split('-').map((p) => Number(p));
  if (parts.length !== 3 || parts.some((n) => Number.isNaN(n))) {
    return dateStr;
  }
  const [year, month, day] = parts;
  const dateObj = new Date(Date.UTC(year, month - 1, day, 12, 0, 0));
  const dayName = INDONESIAN_DAYS[dateObj.getUTCDay()];
  const monthName = INDONESIAN_MONTHS[month - 1] ?? '';
  return `${dayName}, ${day} ${monthName} ${year}`;
}

export function getTodayIsoDate(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getCurrentHHMM(): string {
  const now = new Date();
  return `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
}

function interpolate(
  template: string,
  vars: Record<string, string>
): string {
  return template.replace(/\{\{(\w+)\}\}/g, (match, key: string) =>
    Object.prototype.hasOwnProperty.call(vars, key) ? vars[key] : match
  );
}

/**
 * Renders Start Report using the active CustomTemplates (identical to original default).
 */
export function formatStartReport(
  entry: AircraftEntry,
  meta: DailyReportMeta,
  templates: CustomTemplates = DEFAULT_TEMPLATES
): string {
  return interpolate(templates.startTemplate, {
    date: formatIndonesianDate(meta.dateStr),
    greeting: meta.greeting,
    teamHeader: meta.teamHeader,
    companyName: meta.companyName,
    stationCode: meta.stationCode,
    airline: entry.airline,
    acReg: entry.acReg.trim() || '-',
    flight: entry.flight.trim() || '-',
    parkingStand: entry.parkingStand.trim() || '-',
    job: entry.job.trim() || '-',
    vacuum: entry.vacuum.trim() || '-',
    startTime: entry.startTime.trim() || '-',
    finishTime: entry.finishTime.trim() || '-',
    status: entry.status || 'COMPLETED',
    recapStatus: entry.recapStatus || 'Closed',
  });
}

/**
 * Renders Finish Report using the active CustomTemplates (identical to original default).
 */
export function formatFinishReport(
  entry: AircraftEntry,
  meta: DailyReportMeta,
  templates: CustomTemplates = DEFAULT_TEMPLATES
): string {
  return interpolate(templates.finishTemplate, {
    date: formatIndonesianDate(meta.dateStr),
    greeting: meta.greeting,
    teamHeader: meta.teamHeader,
    companyName: meta.companyName,
    stationCode: meta.stationCode,
    airline: entry.airline,
    acReg: entry.acReg.trim() || '-',
    flight: entry.flight.trim() || '-',
    parkingStand: entry.parkingStand.trim() || '-',
    job: entry.job.trim() || '-',
    vacuum: entry.vacuum.trim() || '-',
    startTime: entry.startTime.trim() || '-',
    finishTime: entry.finishTime.trim() || '-',
    status: entry.status || 'COMPLETED',
    recapStatus: entry.recapStatus || 'Closed',
  });
}

/**
 * Renders Cleaning Report (Daily Recap) grouping dynamically by Job using CustomTemplates.
 */
export function formatCleaningReport(
  entries: AircraftEntry[],
  meta: DailyReportMeta,
  templates: CustomTemplates = DEFAULT_TEMPLATES
): string {
  const dateLabel = formatIndonesianDate(meta.dateStr);
  const ordered = [...entries].sort((a, b) => a.sortOrder - b.sortOrder);

  const groups = new Map<string, AircraftEntry[]>();
  const priorityJobs = ['Daily Interior Cleaning', 'Interior Cleaning'];

  for (const jobTitle of priorityJobs) {
    const matched = ordered.filter(
      (e) =>
        (e.job.trim() ||
          (e.airline === 'Citilink'
            ? 'Daily Interior Cleaning'
            : 'Interior Cleaning')) === jobTitle
    );
    if (matched.length > 0) {
      groups.set(jobTitle, matched);
    }
  }

  for (const entry of ordered) {
    const jobTitle =
      entry.job.trim() ||
      (entry.airline === 'Citilink'
        ? 'Daily Interior Cleaning'
        : 'Interior Cleaning');
    if (!priorityJobs.includes(jobTitle)) {
      const existingList = groups.get(jobTitle) ?? [];
      existingList.push(entry);
      groups.set(jobTitle, existingList);
    }
  }

  const baseVars = {
    date: dateLabel,
    greeting: meta.greeting,
    teamHeader: meta.teamHeader,
    companyName: meta.companyName,
    stationCode: meta.stationCode,
  };

  const blocks: string[] = [
    interpolate(templates.cleaningHeaderTemplate, baseVars),
  ];

  if (groups.size === 0) {
    blocks.push('(Belum ada data pengerjaan pesawat)');
  } else {
    for (const [jobTitle, groupEntries] of groups.entries()) {
      const groupHeader = interpolate(templates.cleaningGroupTemplate, {
        ...baseVars,
        job: jobTitle,
      });

      const itemLines = groupEntries.map((entry, index) =>
        interpolate(templates.cleaningItemTemplate, {
          ...baseVars,
          index: String(index + 1),
          airline: entry.airline,
          acReg: entry.acReg.trim() || '-',
          flight: entry.flight.trim() || '-',
          parkingStand: entry.parkingStand.trim() || '-',
          job: jobTitle,
          vacuum: entry.vacuum.trim() || '-',
          startTime: entry.startTime.trim() || '--:--',
          finishTime: entry.finishTime.trim() || '--:--',
          status: entry.status || 'COMPLETED',
          recapStatus: entry.recapStatus || 'Closed',
        })
      );

      blocks.push([groupHeader, ...itemLines].join('\n'));
    }
  }

  blocks.push(interpolate(templates.cleaningFooterTemplate, baseVars));
  return blocks.join('\n\n');
}

/**
 * Generates a WhatsApp deep-link URL for 1-click dispatch without window.open.
 */
export function buildWhatsAppUrl(text: string, phone?: string): string {
  const digitsOnly = (phone ?? '').replace(/[^\d]/g, '');
  const encoded = encodeURIComponent(text);
  if (digitsOnly.length >= 8) {
    return `https://wa.me/${digitsOnly}?text=${encoded}`;
  }
  return `https://wa.me/?text=${encoded}`;
}

/**
 * Builds CSV export text as an offline spreadsheet backup.
 */
export function buildDailyCsv(
  entries: AircraftEntry[],
  meta: DailyReportMeta
): string {
  const headers = [
    'Tanggal',
    'Hari/Tanggal',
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
  ];

  const dateLabel = formatIndonesianDate(meta.dateStr);
  const escapeCsv = (value: string) => {
    const clean = value.replace(/"/g, '""');
    return `"${clean}"`;
  };

  const rows = [...entries]
    .sort((a, b) => a.sortOrder - b.sortOrder)
    .map((e) => [
      meta.dateStr,
      dateLabel,
      e.airline,
      e.acReg.trim(),
      e.flight.trim(),
      e.parkingStand.trim(),
      e.job.trim(),
      e.vacuum.trim(),
      e.startTime.trim(),
      e.finishTime.trim(),
      e.status,
      e.recapStatus,
    ]);

  return [headers, ...rows]
    .map((row) => row.map((cell) => escapeCsv(String(cell))).join(','))
    .join('\n');
}
