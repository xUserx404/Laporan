export type AirlineType = 'Citilink' | 'Garuda';

export type GreetingType =
  | 'Selamat Pagi'
  | 'Selamat Siang'
  | 'Selamat Sore'
  | 'Selamat Malam';

export type TaskStatusType = 'COMPLETED' | 'IN PROGRESS' | 'PENDING';

export type RecapStatusType = 'Closed' | 'Open';

export type ReportLifecycleStatus = 'draft' | 'ready' | 'archived';

export interface AircraftEntry {
  id: string;
  sortOrder: number;
  airline: AirlineType;
  acReg: string;
  flight: string;
  parkingStand: string;
  job: string;
  vacuum: string;
  startTime: string;
  finishTime: string;
  status: TaskStatusType;
  recapStatus: RecapStatusType;
  /** Local tracking for Firestore create vs update */
  persistedInCloud?: boolean;
}

export interface DailyReportMeta {
  id: string; // Independent report document ID (allows editing dateStr in place)
  dateStr: string; // YYYY-MM-DD
  greeting: GreetingType;
  teamHeader: string;
  companyName: string;
  stationCode: string;
  status: ReportLifecycleStatus;
  sheetsSyncedAt: string;
  entryCount: number;
  updatedAtMs?: number;
}

export interface DailyReportBundle {
  meta: DailyReportMeta;
  entries: AircraftEntry[];
}

export interface UserSettings {
  spreadsheetId: string;
  spreadsheetTitle: string;
  sheetName: string;
  appsScriptUrl: string;
  autoSaveEnabled: boolean;
  autoSyncSheets: boolean;
  whatsappPhone: string;
  defaultGreeting: GreetingType;
}

export interface EntryValidationIssue {
  entryId: string;
  rowNumber: number;
  acRegLabel: string;
  field: keyof AircraftEntry | 'duplicate';
  fieldLabel: string;
  severity: 'error' | 'warning';
  message: string;
}

export interface ValidationSummary {
  issues: EntryValidationIssue[];
  errorCount: number;
  warningCount: number;
  missingFieldsCount: number;
  duplicateIds: Set<string>;
  issuesByEntry: Record<string, EntryValidationIssue[]>;
  isReadyForStart: boolean;
  isReadyForFinish: boolean;
}

export const AIRLINE_DEFAULTS: Record<
  AirlineType,
  { flightPrefix: string; job: string; vacuum: string; sampleReg: string }
> = {
  Citilink: {
    flightPrefix: 'QG ',
    job: 'Daily Interior Cleaning',
    vacuum: 'Dry Vacuuming',
    sampleReg: 'PK-GLR',
  },
  Garuda: {
    flightPrefix: 'GA ',
    job: 'Interior Cleaning',
    vacuum: 'Dry Vacuuming',
    sampleReg: 'PK-GUH',
  },
};

export const DEFAULT_META: Omit<DailyReportMeta, 'id' | 'dateStr'> = {
  greeting: 'Selamat Malam',
  teamHeader: 'Team TNL-7 & Team GMF CGK.',
  companyName: 'PT. GDPS',
  stationCode: 'Sta. PLM',
  status: 'draft',
  sheetsSyncedAt: '',
  entryCount: 0,
};

export const DEFAULT_SETTINGS: UserSettings = {
  spreadsheetId: '',
  spreadsheetTitle: '',
  sheetName: '',
  appsScriptUrl: '',
  autoSaveEnabled: true,
  autoSyncSheets: false,
  whatsappPhone: '',
  defaultGreeting: 'Selamat Malam',
};

export interface CustomTemplates {
  startTemplate: string;
  finishTemplate: string;
  cleaningHeaderTemplate: string;
  cleaningGroupTemplate: string;
  cleaningItemTemplate: string;
  cleaningFooterTemplate: string;
}

export const DEFAULT_TEMPLATES: CustomTemplates = {
  startTemplate: [
    '*{{date}}*',
    '*START REPORT – AIRCRAFT CLEANING*',
    '',
    '{{greeting}} {{teamHeader}}',
    '',
    'Izin menginformasikan bahwa pekerjaan Aircraft Cleaning akan dimulai dengan detail sebagai berikut:',
    '',
    '*A/C Reg*       : {{acReg}}',
    '*Flight*            : {{flight}}',
    '*Parking Stand* : {{parkingStand}}',
    '*Job*                : {{job}}',
    '*Vacuum*         : {{vacuum}}',
    '*Start Time*    : {{startTime}} WIB',
    '',
    'Demikian informasi dimulainya pekerjaan kami sampaikan.',
    'Terima kasih.',
    '',
    '*{{companyName}}*',
    '*{{stationCode}}*',
  ].join('\n'),
  finishTemplate: [
    '*{{date}}*',
    '*FINISH REPORT – AIRCRAFT CLEANING*',
    '',
    '{{greeting}} {{teamHeader}}',
    '',
    'Izin menginformasikan bahwa pekerjaan Aircraft Cleaning telah selesai dilaksanakan dengan detail sebagai berikut:',
    '',
    '*A/C Reg*       : {{acReg}}',
    '*Flight*            : {{flight}}',
    '*Parking Stand* : {{parkingStand}}',
    '*Job*                : {{job}}',
    '*Vacuum*         : {{vacuum}}',
    '*Start Time*    : {{startTime}} WIB',
    '*Finish Time*   : {{finishTime}} WIB',
    '*Status*            : {{status}}',
    '',
    'Dokumentasi pelaksanaan dan hasil pekerjaan akan disampaikan pada akhir shift.',
    '',
    'Demikian informasi penyelesaian pekerjaan kami sampaikan.',
    'Terima kasih.',
    '',
    '*{{companyName}}*',
    '*{{stationCode}}*',
  ].join('\n'),
  cleaningHeaderTemplate: ['*_CLEANING REPORT_* ', '_*{{date}}*_'].join('\n'),
  cleaningGroupTemplate: ['*{{job}}*', '==================='].join('\n'),
  cleaningItemTemplate: [
    '{{index}}.{{acReg}} x{{flight}}',
    'Start/Finish({{startTime}}/{{finishTime}}) {{recapStatus}} ',
  ].join('\n'),
  cleaningFooterTemplate: ['Terima kasih', 'Sta, GDPS PLM'].join('\n'),
};
