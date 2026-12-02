import {
  AircraftEntry,
  EntryValidationIssue,
  ValidationSummary,
} from '../types';

const TIME_REGEX = /^([01]\d|2[0-3]):[0-5]\d$/;
const REG_HINT_REGEX = /^[A-Z0-9]{2}-[A-Z0-9]{3,5}$/;

export function normalizeAcReg(raw: string): string {
  return raw.toUpperCase().replace(/[^A-Z0-9-]/g, '').slice(0, 20);
}

export function normalizeFlight(raw: string): string {
  return raw.toUpperCase().replace(/[^A-Z0-9\s-]/g, '').slice(0, 20);
}

export function normalizeStand(raw: string): string {
  return raw.toUpperCase().replace(/[^A-Z0-9\s-]/g, '').slice(0, 20);
}

export function validateEntries(entries: AircraftEntry[]): ValidationSummary {
  const issues: EntryValidationIssue[] = [];
  const issuesByEntry: Record<string, EntryValidationIssue[]> = {};
  const duplicateIds = new Set<string>();

  const pushIssue = (issue: EntryValidationIssue) => {
    issues.push(issue);
    if (!issuesByEntry[issue.entryId]) {
      issuesByEntry[issue.entryId] = [];
    }
    issuesByEntry[issue.entryId].push(issue);
  };

  // Track duplicate A/C Reg + Flight combinations and duplicate A/C Reg
  const regFlightMap = new Map<string, string[]>();
  const regOnlyMap = new Map<string, string[]>();

  entries.forEach((entry) => {
    const regKey = entry.acReg.trim().toUpperCase();
    const flightKey = entry.flight.trim().toUpperCase().replace(/\s+/g, ' ');
    if (regKey && flightKey) {
      const composite = `${regKey}::${flightKey}`;
      const list = regFlightMap.get(composite) ?? [];
      list.push(entry.id);
      regFlightMap.set(composite, list);
    }
    if (regKey) {
      const list = regOnlyMap.get(regKey) ?? [];
      list.push(entry.id);
      regOnlyMap.set(regKey, list);
    }
  });

  entries.forEach((entry, idx) => {
    const rowNumber = idx + 1;
    const reg = entry.acReg.trim();
    const flight = entry.flight.trim();
    const stand = entry.parkingStand.trim();
    const startTime = entry.startTime.trim();
    const finishTime = entry.finishTime.trim();
    const job = entry.job.trim();
    const vacuum = entry.vacuum.trim();
    const acRegLabel = reg || `Baris #${rowNumber}`;

    // Required fields for Start Report
    if (!reg) {
      pushIssue({
        entryId: entry.id,
        rowNumber,
        acRegLabel,
        field: 'acReg',
        fieldLabel: 'A/C Reg',
        severity: 'error',
        message: 'Nomor registrasi pesawat (A/C Reg) belum diisi.',
      });
    } else if (!REG_HINT_REGEX.test(reg)) {
      pushIssue({
        entryId: entry.id,
        rowNumber,
        acRegLabel,
        field: 'acReg',
        fieldLabel: 'A/C Reg',
        severity: 'warning',
        message: `Format A/C Reg "${reg}" tidak standar (contoh: PK-GUH).`,
      });
    }

    if (!flight || flight === 'GA' || flight === 'QG') {
      pushIssue({
        entryId: entry.id,
        rowNumber,
        acRegLabel,
        field: 'flight',
        fieldLabel: 'Flight',
        severity: 'error',
        message: 'Nomor penerbangan (Flight) belum lengkap.',
      });
    } else {
      // Check airline prefix consistency
      if (entry.airline === 'Garuda' && flight.startsWith('QG')) {
        pushIssue({
          entryId: entry.id,
          rowNumber,
          acRegLabel,
          field: 'flight',
          fieldLabel: 'Flight',
          severity: 'warning',
          message: 'Maskapai Garuda biasanya menggunakan kode flight GA, bukan QG.',
        });
      }
      if (entry.airline === 'Citilink' && flight.startsWith('GA')) {
        pushIssue({
          entryId: entry.id,
          rowNumber,
          acRegLabel,
          field: 'flight',
          fieldLabel: 'Flight',
          severity: 'warning',
          message: 'Maskapai Citilink biasanya menggunakan kode flight QG, bukan GA.',
        });
      }
    }

    if (!stand) {
      pushIssue({
        entryId: entry.id,
        rowNumber,
        acRegLabel,
        field: 'parkingStand',
        fieldLabel: 'Parking Stand',
        severity: 'error',
        message: 'Parking Stand belum diisi.',
      });
    }

    if (!job) {
      pushIssue({
        entryId: entry.id,
        rowNumber,
        acRegLabel,
        field: 'job',
        fieldLabel: 'Job',
        severity: 'error',
        message: 'Jenis pekerjaan (Job) belum diisi.',
      });
    }

    if (!vacuum) {
      pushIssue({
        entryId: entry.id,
        rowNumber,
        acRegLabel,
        field: 'vacuum',
        fieldLabel: 'Vacuum',
        severity: 'error',
        message: 'Metode Vacuum belum diisi.',
      });
    }

    if (!startTime) {
      pushIssue({
        entryId: entry.id,
        rowNumber,
        acRegLabel,
        field: 'startTime',
        fieldLabel: 'Start Time',
        severity: 'error',
        message: 'Start Time (WIB) belum diisi.',
      });
    } else if (!TIME_REGEX.test(startTime)) {
      pushIssue({
        entryId: entry.id,
        rowNumber,
        acRegLabel,
        field: 'startTime',
        fieldLabel: 'Start Time',
        severity: 'error',
        message: 'Format Start Time harus HH:MM (contoh: 20:10).',
      });
    }

    // Finish time validation (warning while in progress, error if format invalid)
    if (!finishTime) {
      pushIssue({
        entryId: entry.id,
        rowNumber,
        acRegLabel,
        field: 'finishTime',
        fieldLabel: 'Finish Time',
        severity: 'warning',
        message: 'Finish Time belum diisi (diperlukan untuk Finish & Cleaning Report).',
      });
    } else if (!TIME_REGEX.test(finishTime)) {
      pushIssue({
        entryId: entry.id,
        rowNumber,
        acRegLabel,
        field: 'finishTime',
        fieldLabel: 'Finish Time',
        severity: 'error',
        message: 'Format Finish Time harus HH:MM (contoh: 21:10).',
      });
    } else if (startTime && TIME_REGEX.test(startTime) && startTime === finishTime) {
      pushIssue({
        entryId: entry.id,
        rowNumber,
        acRegLabel,
        field: 'finishTime',
        fieldLabel: 'Finish Time',
        severity: 'warning',
        message: 'Finish Time sama persis dengan Start Time.',
      });
    }

    // Duplicate registration prevention per report cycle (strict error)
    const regKey = reg.toUpperCase();
    const flightKey = flight.toUpperCase().replace(/\s+/g, ' ');
    if (regKey) {
      const sameRegIds = regOnlyMap.get(regKey) ?? [];
      if (sameRegIds.length > 1) {
        duplicateIds.add(entry.id);
        const compositeIds = flightKey
          ? regFlightMap.get(`${regKey}::${flightKey}`) ?? []
          : [];
        pushIssue({
          entryId: entry.id,
          rowNumber,
          acRegLabel,
          field: 'duplicate',
          fieldLabel: 'Duplikat A/C Reg',
          severity: 'error',
          message:
            compositeIds.length > 1
              ? `Entri duplikat: ${regKey} (${flightKey}) sudah tercatat di siklus laporan hari ini.`
              : `Registrasi duplikat: A/C Reg ${regKey} tidak boleh tercatat lebih dari satu kali dalam satu siklus laporan.`,
        });
      }
    }
  });

  const errorCount = issues.filter((i) => i.severity === 'error').length;
  const warningCount = issues.filter((i) => i.severity === 'warning').length;
  const missingFieldsCount = issues.filter(
    (i) =>
      i.field !== 'duplicate' &&
      (i.message.includes('belum diisi') || i.message.includes('belum lengkap'))
  ).length;

  const isReadyForStart = entries.length > 0 && errorCount === 0;
  const isReadyForFinish =
    isReadyForStart &&
    entries.every((e) => TIME_REGEX.test(e.finishTime.trim()));

  return {
    issues,
    errorCount,
    warningCount,
    missingFieldsCount,
    duplicateIds,
    issuesByEntry,
    isReadyForStart,
    isReadyForFinish,
  };
}
