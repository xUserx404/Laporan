import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  AIRLINE_DEFAULTS,
  AircraftEntry,
  CustomTemplates,
  DailyReportMeta,
  DEFAULT_META,
  DEFAULT_SETTINGS,
  DEFAULT_TEMPLATES,
  GreetingType,
  UserSettings,
} from '../types';
import { db, handleFirestoreError, OperationType } from './firebase';

const VALID_GREETINGS: GreetingType[] = [
  'Selamat Pagi',
  'Selamat Siang',
  'Selamat Sore',
  'Selamat Malam',
];

function sanitizeGreeting(val: string): GreetingType {
  return VALID_GREETINGS.includes(val as GreetingType)
    ? (val as GreetingType)
    : 'Selamat Malam';
}

function clampString(val: string, maxLen: number, fallback = ''): string {
  const trimmed = (val ?? '').slice(0, maxLen);
  return trimmed.length > 0 ? trimmed : fallback;
}

function sanitizeEntryForCloud(
  entry: AircraftEntry,
  uid: string,
  reportId: string,
  sortOrder: number
) {
  const airline = entry.airline === 'Garuda' ? 'Garuda' : 'Citilink';
  const defaults = AIRLINE_DEFAULTS[airline];
  const status =
    entry.status === 'IN PROGRESS' || entry.status === 'PENDING'
      ? entry.status
      : 'COMPLETED';
  const recapStatus = entry.recapStatus === 'Open' ? 'Open' : 'Closed';

  return {
    ownerId: uid,
    reportId,
    sortOrder: Math.max(0, Math.min(500, Math.floor(sortOrder))),
    airline,
    acReg: clampString(entry.acReg.trim(), 20),
    flight: clampString(entry.flight.trim(), 20),
    parkingStand: clampString(entry.parkingStand.trim(), 20),
    job: clampString(entry.job.trim(), 60, defaults.job),
    vacuum: clampString(entry.vacuum.trim(), 60, defaults.vacuum),
    startTime: clampString(entry.startTime.trim(), 10),
    finishTime: clampString(entry.finishTime.trim(), 10),
    status,
    recapStatus,
  };
}

function sanitizeMetaForCloud(
  meta: DailyReportMeta,
  uid: string,
  entryCount: number
) {
  return {
    ownerId: uid,
    dateStr: meta.dateStr,
    greeting: sanitizeGreeting(meta.greeting),
    teamHeader: clampString(meta.teamHeader.trim(), 100, DEFAULT_META.teamHeader),
    companyName: clampString(meta.companyName.trim(), 60, DEFAULT_META.companyName),
    stationCode: clampString(meta.stationCode.trim(), 40, DEFAULT_META.stationCode),
    status:
      meta.status === 'ready' || meta.status === 'archived'
        ? meta.status
        : 'draft',
    sheetsSyncedAt: clampString(meta.sheetsSyncedAt ?? '', 40),
    entryCount: Math.max(0, Math.min(500, Math.floor(entryCount))),
  };
}

/**
 * Subscribe to all daily report summaries for the authenticated user (real-time multi-device).
 */
export function subscribeDailyReportsList(
  uid: string,
  onData: (reports: DailyReportMeta[]) => void,
  onError?: (err: Error) => void
) {
  const colPath = `users/${uid}/dailyReports`;
  const q = query(collection(db, colPath), where('ownerId', '==', uid));

  return onSnapshot(
    q,
    (snapshot) => {
      const list: DailyReportMeta[] = snapshot.docs.map((snap) => {
        const d = snap.data();
        const updatedTs = d.updatedAt as Timestamp | undefined;
        return {
          id: snap.id,
          dateStr: String(d.dateStr ?? snap.id),
          greeting: sanitizeGreeting(String(d.greeting ?? 'Selamat Malam')),
          teamHeader: String(d.teamHeader ?? DEFAULT_META.teamHeader),
          companyName: String(d.companyName ?? DEFAULT_META.companyName),
          stationCode: String(d.stationCode ?? DEFAULT_META.stationCode),
          status:
            d.status === 'ready' || d.status === 'archived'
              ? d.status
              : 'draft',
          sheetsSyncedAt: String(d.sheetsSyncedAt ?? ''),
          entryCount: Number(d.entryCount ?? 0),
          updatedAtMs: updatedTs ? updatedTs.toMillis() : undefined,
        };
      });
      list.sort((a, b) => {
        const dateCmp = b.dateStr.localeCompare(a.dateStr);
        if (dateCmp !== 0) return dateCmp;
        return (b.updatedAtMs ?? 0) - (a.updatedAtMs ?? 0);
      });
      onData(list);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, colPath);
      } catch (wrapped) {
        onError?.(wrapped as Error);
      }
    }
  );
}

/**
 * Subscribe to a single daily report's metadata and its aircraft entries subcollection in real-time.
 */
export function subscribeDailyReportDetail(
  uid: string,
  reportId: string,
  onMeta: (meta: DailyReportMeta | null) => void,
  onEntries: (entries: AircraftEntry[]) => void,
  onError?: (err: Error) => void
) {
  const reportPath = `users/${uid}/dailyReports/${reportId}`;
  const entriesPath = `${reportPath}/entries`;

  const unsubMeta = onSnapshot(
    doc(db, reportPath),
    (snap) => {
      if (!snap.exists()) {
        onMeta(null);
        return;
      }
      const d = snap.data();
      const updatedTs = d.updatedAt as Timestamp | undefined;
      onMeta({
        id: snap.id,
        dateStr: String(d.dateStr ?? reportId),
        greeting: sanitizeGreeting(String(d.greeting ?? 'Selamat Malam')),
        teamHeader: String(d.teamHeader ?? DEFAULT_META.teamHeader),
        companyName: String(d.companyName ?? DEFAULT_META.companyName),
        stationCode: String(d.stationCode ?? DEFAULT_META.stationCode),
        status:
          d.status === 'ready' || d.status === 'archived' ? d.status : 'draft',
        sheetsSyncedAt: String(d.sheetsSyncedAt ?? ''),
        entryCount: Number(d.entryCount ?? 0),
        updatedAtMs: updatedTs ? updatedTs.toMillis() : undefined,
      });
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.GET, reportPath);
      } catch (wrapped) {
        onError?.(wrapped as Error);
      }
    }
  );

  const entriesQuery = query(
    collection(db, entriesPath),
    where('ownerId', '==', uid)
  );

  const unsubEntries = onSnapshot(
    entriesQuery,
    (snapshot) => {
      const items: AircraftEntry[] = snapshot.docs.map((snap) => {
        const d = snap.data();
        return {
          id: snap.id,
          sortOrder: Number(d.sortOrder ?? 0),
          airline: d.airline === 'Garuda' ? 'Garuda' : 'Citilink',
          acReg: String(d.acReg ?? ''),
          flight: String(d.flight ?? ''),
          parkingStand: String(d.parkingStand ?? ''),
          job: String(d.job ?? ''),
          vacuum: String(d.vacuum ?? 'Dry Vacuuming'),
          startTime: String(d.startTime ?? ''),
          finishTime: String(d.finishTime ?? ''),
          status:
            d.status === 'IN PROGRESS' || d.status === 'PENDING'
              ? d.status
              : 'COMPLETED',
          recapStatus: d.recapStatus === 'Open' ? 'Open' : 'Closed',
          persistedInCloud: true,
        };
      });
      items.sort((a, b) => a.sortOrder - b.sortOrder);
      onEntries(items);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, entriesPath);
      } catch (wrapped) {
        onError?.(wrapped as Error);
      }
    }
  );

  return () => {
    unsubMeta();
    unsubEntries();
  };
}

/**
 * Atomically saves the daily report document and upserts/deletes changed aircraft entries.
 */
export async function saveDailyReportToCloud(
  uid: string,
  meta: DailyReportMeta,
  entries: AircraftEntry[],
  deletedEntryIds: string[] = []
): Promise<void> {
  const reportId = meta.id || meta.dateStr;
  const reportPath = `users/${uid}/dailyReports/${reportId}`;
  const reportRef = doc(db, reportPath);

  try {
    const existingReportSnap = await getDoc(reportRef);
    const batch = writeBatch(db);
    const sanitizedMeta = sanitizeMetaForCloud(meta, uid, entries.length);

    if (!existingReportSnap.exists()) {
      batch.set(reportRef, {
        ...sanitizedMeta,
        status: sanitizedMeta.status === 'archived' ? 'ready' : sanitizedMeta.status,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      const existingData = existingReportSnap.data();
      if (existingData.status === 'archived') {
        throw new Error('Laporan hari ini sudah diarsipkan (terkunci) dan tidak dapat diubah.');
      }
      batch.update(reportRef, {
        dateStr: sanitizedMeta.dateStr,
        greeting: sanitizedMeta.greeting,
        teamHeader: sanitizedMeta.teamHeader,
        companyName: sanitizedMeta.companyName,
        stationCode: sanitizedMeta.stationCode,
        status: sanitizedMeta.status === 'archived' ? existingData.status : sanitizedMeta.status,
        entryCount: sanitizedMeta.entryCount,
        updatedAt: serverTimestamp(),
      });
    }

    for (let i = 0; i < entries.length; i++) {
      const entry = entries[i];
      const entryRef = doc(db, `${reportPath}/entries/${entry.id}`);
      const payload = sanitizeEntryForCloud(entry, uid, reportId, i);

      if (entry.persistedInCloud) {
        batch.update(entryRef, {
          sortOrder: payload.sortOrder,
          airline: payload.airline,
          acReg: payload.acReg,
          flight: payload.flight,
          parkingStand: payload.parkingStand,
          job: payload.job,
          vacuum: payload.vacuum,
          startTime: payload.startTime,
          finishTime: payload.finishTime,
          status: payload.status,
          recapStatus: payload.recapStatus,
          updatedAt: serverTimestamp(),
        });
      } else {
        // Double-check existence if local flag was stale
        const existingEntrySnap = existingReportSnap.exists()
          ? await getDoc(entryRef)
          : null;
        if (existingEntrySnap?.exists()) {
          batch.update(entryRef, {
            sortOrder: payload.sortOrder,
            airline: payload.airline,
            acReg: payload.acReg,
            flight: payload.flight,
            parkingStand: payload.parkingStand,
            job: payload.job,
            vacuum: payload.vacuum,
            startTime: payload.startTime,
            finishTime: payload.finishTime,
            status: payload.status,
            recapStatus: payload.recapStatus,
            updatedAt: serverTimestamp(),
          });
        } else {
          batch.set(entryRef, {
            ...payload,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
      }
    }

    for (const delId of deletedEntryIds) {
      const delRef = doc(db, `${reportPath}/entries/${delId}`);
      batch.delete(delRef);
    }

    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, reportPath);
  }
}

export async function recordSheetsSyncInCloud(
  uid: string,
  reportId: string,
  isoTimestamp: string
): Promise<void> {
  const reportPath = `users/${uid}/dailyReports/${reportId}`;
  try {
    const reportRef = doc(db, reportPath);
    const snap = await getDoc(reportRef);
    if (!snap.exists()) return;
    if (snap.data().status === 'archived') return;

    await updateDoc(reportRef, {
      sheetsSyncedAt: clampString(isoTimestamp, 40),
      status: 'ready',
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, reportPath);
  }
}

export async function archiveReportInCloud(
  uid: string,
  reportId: string
): Promise<void> {
  const reportPath = `users/${uid}/dailyReports/${reportId}`;
  try {
    await updateDoc(doc(db, reportPath), {
      status: 'archived',
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, reportPath);
  }
}

export async function deleteEntryFromCloud(
  uid: string,
  reportId: string,
  entryId: string
): Promise<void> {
  const entryPath = `users/${uid}/dailyReports/${reportId}/entries/${entryId}`;
  try {
    await deleteDoc(doc(db, entryPath));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, entryPath);
  }
}

/**
 * Deletes a non-archived daily report draft and all of its entries from Firestore.
 */
export async function deleteDailyReportFromCloud(
  uid: string,
  reportId: string
): Promise<void> {
  const reportPath = `users/${uid}/dailyReports/${reportId}`;
  const entriesPath = `${reportPath}/entries`;
  try {
    const reportRef = doc(db, reportPath);
    const reportSnap = await getDoc(reportRef);
    if (!reportSnap.exists()) return;
    if (reportSnap.data().status === 'archived') {
      throw new Error('Laporan yang sudah diarsipkan (terkunci) tidak dapat dihapus.');
    }

    const entriesSnap = await getDocs(
      query(collection(db, entriesPath), where('ownerId', '==', uid))
    );

    const entryDocs = entriesSnap.docs;
    const CHUNK_SIZE = 450;
    for (let i = 0; i < entryDocs.length; i += CHUNK_SIZE) {
      const batch = writeBatch(db);
      for (const entryDoc of entryDocs.slice(i, i + CHUNK_SIZE)) {
        batch.delete(entryDoc.ref);
      }
      await batch.commit();
    }

    await deleteDoc(reportRef);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, reportPath);
  }
}

export function subscribeUserSettings(
  uid: string,
  onData: (settings: UserSettings) => void,
  onError?: (err: Error) => void
) {
  const settingsPath = `users/${uid}/settings/preferences`;
  return onSnapshot(
    doc(db, settingsPath),
    (snap) => {
      if (!snap.exists()) {
        onData({ ...DEFAULT_SETTINGS });
        return;
      }
      const d = snap.data();
      onData({
        spreadsheetId: String(d.spreadsheetId ?? ''),
        spreadsheetTitle: String(d.spreadsheetTitle ?? ''),
        sheetName: String(d.sheetName ?? ''),
        appsScriptUrl: String(d.appsScriptUrl ?? ''),
        autoSaveEnabled:
          typeof d.autoSaveEnabled === 'boolean' ? d.autoSaveEnabled : true,
        autoSyncSheets:
          typeof d.autoSyncSheets === 'boolean' ? d.autoSyncSheets : false,
        whatsappPhone: String(d.whatsappPhone ?? ''),
        defaultGreeting: sanitizeGreeting(
          String(d.defaultGreeting ?? 'Selamat Malam')
        ),
      });
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.GET, settingsPath);
      } catch (wrapped) {
        onError?.(wrapped as Error);
      }
    }
  );
}

export async function saveUserSettingsToCloud(
  uid: string,
  settings: UserSettings
): Promise<void> {
  const settingsPath = `users/${uid}/settings/preferences`;
  const ref = doc(db, settingsPath);
  try {
    const snap = await getDoc(ref);
    const sanitized = {
      spreadsheetId: clampString(settings.spreadsheetId.trim(), 128),
      spreadsheetTitle: clampString(settings.spreadsheetTitle.trim(), 200),
      sheetName: clampString(settings.sheetName.trim(), 100),
      appsScriptUrl: clampString((settings.appsScriptUrl ?? '').trim(), 300),
      autoSaveEnabled: Boolean(settings.autoSaveEnabled),
      autoSyncSheets: Boolean(settings.autoSyncSheets),
      whatsappPhone: clampString(settings.whatsappPhone.trim(), 30),
      defaultGreeting: sanitizeGreeting(settings.defaultGreeting),
    };

    if (!snap.exists()) {
      await setDoc(ref, {
        ownerId: uid,
        ...sanitized,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        ...sanitized,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, settingsPath);
  }
}

export function subscribeCustomTemplates(
  uid: string,
  onData: (templates: CustomTemplates) => void,
  onError?: (err: Error) => void
) {
  const templatePath = `users/${uid}/templates/default`;
  return onSnapshot(
    doc(db, templatePath),
    (snap) => {
      if (!snap.exists()) {
        onData({ ...DEFAULT_TEMPLATES });
        return;
      }
      const d = snap.data();
      onData({
        startTemplate: String(d.startTemplate ?? DEFAULT_TEMPLATES.startTemplate),
        finishTemplate: String(
          d.finishTemplate ?? DEFAULT_TEMPLATES.finishTemplate
        ),
        cleaningHeaderTemplate: String(
          d.cleaningHeaderTemplate ?? DEFAULT_TEMPLATES.cleaningHeaderTemplate
        ),
        cleaningGroupTemplate: String(
          d.cleaningGroupTemplate ?? DEFAULT_TEMPLATES.cleaningGroupTemplate
        ),
        cleaningItemTemplate: String(
          d.cleaningItemTemplate ?? DEFAULT_TEMPLATES.cleaningItemTemplate
        ),
        cleaningFooterTemplate: String(
          d.cleaningFooterTemplate ?? DEFAULT_TEMPLATES.cleaningFooterTemplate
        ),
      });
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.GET, templatePath);
      } catch (wrapped) {
        onError?.(wrapped as Error);
      }
    }
  );
}

export async function saveCustomTemplatesToCloud(
  uid: string,
  templates: CustomTemplates
): Promise<void> {
  const templatePath = `users/${uid}/templates/default`;
  const ref = doc(db, templatePath);
  try {
    const snap = await getDoc(ref);
    const sanitized = {
      startTemplate: clampString(
        templates.startTemplate,
        2500,
        DEFAULT_TEMPLATES.startTemplate
      ),
      finishTemplate: clampString(
        templates.finishTemplate,
        2500,
        DEFAULT_TEMPLATES.finishTemplate
      ),
      cleaningHeaderTemplate: clampString(
        templates.cleaningHeaderTemplate,
        1000,
        DEFAULT_TEMPLATES.cleaningHeaderTemplate
      ),
      cleaningGroupTemplate: clampString(
        templates.cleaningGroupTemplate,
        1000,
        DEFAULT_TEMPLATES.cleaningGroupTemplate
      ),
      cleaningItemTemplate: clampString(
        templates.cleaningItemTemplate,
        1000,
        DEFAULT_TEMPLATES.cleaningItemTemplate
      ),
      cleaningFooterTemplate: clampString(
        templates.cleaningFooterTemplate,
        1000,
        DEFAULT_TEMPLATES.cleaningFooterTemplate
      ),
    };

    if (!snap.exists()) {
      await setDoc(ref, {
        ownerId: uid,
        ...sanitized,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        ...sanitized,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, templatePath);
  }
}
