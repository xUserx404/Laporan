import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { User } from 'firebase/auth';
import {
  Calendar,
  Check,
  Cloud,
  CloudOff,
  Code2,
  FileSpreadsheet,
  FolderClock,
  Lock,
  LogOut,
  Menu,
  Moon,
  Pencil,
  Plane,
  Plus,
  RefreshCw,
  Save,
  Settings,
  SlidersHorizontal,
  Sun,
  Trash2,
  X,
} from 'lucide-react';
import {
  AircraftEntry,
  AirlineType,
  CustomTemplates,
  DailyReportMeta,
  DEFAULT_META,
  EntryValidationIssue,
  GreetingType,
  UserSettings,
} from './types';
import {
  buildDailyCsv,
  formatIndonesianDate,
  getTodayIsoDate,
} from './lib/templates';
import { validateEntries } from './lib/validation';
import {
  clearGoogleAccessToken,
  getGoogleAccessToken,
  initAuth,
  logoutGoogle,
  signInWithGoogleWorkspace,
} from './lib/firebase';
import {
  archiveReportInCloud,
  deleteDailyReportFromCloud,
  recordSheetsSyncInCloud,
  saveCustomTemplatesToCloud,
  saveDailyReportToCloud,
  saveUserSettingsToCloud,
  subscribeCustomTemplates,
  subscribeDailyReportDetail,
  subscribeDailyReportsList,
  subscribeUserSettings,
} from './lib/firestoreSync';
import {
  appendDailyLogToSheets,
  appendDailyLogViaAppsScript,
  createDailyLogSpreadsheet,
  fetchSpreadsheetMetadata,
  getMonthlySheetName,
  isValidAppsScriptUrl,
  MONTHLY_SHEET_MODE,
  resolveTargetSheetName,
  SheetsAuthExpiredError,
  SpreadsheetInfo,
  testAppsScriptConnection,
} from './lib/googleSheets';
import {
  createBlankEntry,
  createEntryId,
  createReportId,
  createSampleShiftEntries,
  deleteLocalDrafts,
  listLocalDraftMetas,
  loadAllLocalDrafts,
  loadLocalDraft,
  loadLocalSettings,
  loadLocalTemplates,
  loadThemePreference,
  saveLocalDraft,
  saveLocalSettings,
  saveLocalTemplates,
  saveThemePreference,
} from './lib/localDrafts';
import { AircraftTable } from './components/AircraftTable';
import { ReportPreviewPanel } from './components/ReportPreviewPanel';
import { ReminderBanner } from './components/ReminderBanner';
import { SheetsSettingsView } from './components/SheetsSettingsView';
import { HistoryView } from './components/HistoryView';
import { TemplateEditorView } from './components/TemplateEditorView';
import { ScriptExportView } from './components/ScriptExportView';
import { GoogleSignInButton } from './components/GoogleSignInButton';
import { ConfirmModal } from './components/ConfirmModal';

type NavSection = 'workspace' | 'templates' | 'scripts' | 'history' | 'sheets';

type PendingConfirm =
  | { kind: 'syncSheets'; mode: 'oauth' | 'appsScript' }
  | { kind: 'createSheet'; title: string }
  | { kind: 'archiveReport' }
  | { kind: 'deleteReports'; reports: DailyReportMeta[] }
  | null;

export default function App() {
  // Theme state (Dark mode default for night shift visibility)
  const [theme, setTheme] = useState<'dark' | 'light'>(() => loadThemePreference());

  // Navigation & mobile drawer
  const [activeNav, setActiveNav] = useState<NavSection>('workspace');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  // Auth & Workspace token state
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [hasSheetsToken, setHasSheetsToken] = useState(false);

  // Active shift report ID & state (decoupled from dateStr so date can be edited in place)
  const [activeReportId, setActiveReportId] = useState<string>(() => {
    const existing = listLocalDraftMetas();
    return existing[0]?.id ?? getTodayIsoDate();
  });
  const [meta, setMeta] = useState<DailyReportMeta>(() => {
    const existing = listLocalDraftMetas();
    if (existing[0]) return existing[0];
    const today = getTodayIsoDate();
    return {
      ...DEFAULT_META,
      id: today,
      dateStr: today,
    };
  });
  const [entries, setEntries] = useState<AircraftEntry[]>([]);
  const [selectedEntryId, setSelectedEntryId] = useState<string | null>(null);
  const [editingEntryIds, setEditingEntryIds] = useState<Set<string>>(new Set());

  // History list, settings & custom templates
  const [cloudReports, setCloudReports] = useState<DailyReportMeta[]>([]);
  const [localReports, setLocalReports] = useState<DailyReportMeta[]>(() =>
    listLocalDraftMetas()
  );
  const [settings, setSettings] = useState<UserSettings>(() => loadLocalSettings());
  const [templates, setTemplates] = useState<CustomTemplates>(() =>
    loadLocalTemplates()
  );
  const [availableTabs, setAvailableTabs] = useState<string[]>([]);

  // Save & sync UI state
  const [isDirty, setIsDirty] = useState(false);
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved' | 'error'>(
    'idle'
  );
  const [lastSavedLabel, setLastSavedLabel] = useState<string>('');
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);
  const [pendingConfirm, setPendingConfirm] = useState<PendingConfirm>(null);
  const [sidebarEditDrafts, setSidebarEditDrafts] = useState(false);

  // Refs to coordinate real-time snapshots without clobbering active typing
  const isDirtyRef = useRef(false);
  const deletedEntryIdsRef = useRef<Set<string>>(new Set());
  const autoSaveTimerRef = useRef<number | null>(null);
  const cloudMetaExistsRef = useRef(false);
  const suppressSampleFallbackRef = useRef(false);

  useEffect(() => {
    isDirtyRef.current = isDirty;
  }, [isDirty]);

  // Apply Tailwind v4 `.dark` class on <html>
  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    saveThemePreference(theme);
  }, [theme]);

  // Initialize Firebase Auth listener
  useEffect(() => {
    const unsub = initAuth((authUser, token) => {
      setUser(authUser);
      setHasSheetsToken(Boolean(token));
      setAuthReady(true);
    });
    return () => unsub();
  }, []);

  // Load initial local draft when signed out or before cloud arrives
  const loadReportFromLocal = useCallback(
    (reportId: string, allowSampleFallback: boolean) => {
      const existingDraft = loadLocalDraft(reportId);
      if (existingDraft) {
        setMeta(existingDraft.meta);
        setEntries(existingDraft.entries);
        setSelectedEntryId(existingDraft.entries[0]?.id ?? null);
        setIsDirty(false);
        return;
      }

      const allDrafts = loadAllLocalDrafts();
      const isVeryFirstLaunch =
        allowSampleFallback && Object.keys(allDrafts).length === 0;

      const starterEntries = isVeryFirstLaunch ? createSampleShiftEntries() : [];
      const freshMeta: DailyReportMeta = {
        ...DEFAULT_META,
        id: reportId,
        dateStr: getTodayIsoDate(),
        greeting: settings.defaultGreeting,
        entryCount: starterEntries.length,
      };
      setMeta(freshMeta);
      setEntries(starterEntries);
      setSelectedEntryId(starterEntries[0]?.id ?? null);
      if (starterEntries[0]) {
        setEditingEntryIds(new Set([starterEntries[0].id]));
      }
      setIsDirty(false);

      if (isVeryFirstLaunch) {
        saveLocalDraft({ meta: freshMeta, entries: starterEntries });
        setLocalReports(listLocalDraftMetas());
      }
    },
    [settings.defaultGreeting]
  );

  // Local mode report loader when user is not signed in
  useEffect(() => {
    if (!authReady) return;
    if (user) return;
    deletedEntryIdsRef.current.clear();
    loadReportFromLocal(activeReportId, !suppressSampleFallbackRef.current);
  }, [authReady, user, activeReportId, loadReportFromLocal]);

  // Cloud subscriptions when authenticated
  useEffect(() => {
    if (!authReady || !user) return;

    const unsubList = subscribeDailyReportsList(
      user.uid,
      (list) => setCloudReports(list),
      (err) => {
        setStatusMessage({ type: 'error', text: err.message });
      }
    );

    const unsubSettings = subscribeUserSettings(
      user.uid,
      (cloudSettings) => {
        setSettings(cloudSettings);
        saveLocalSettings(cloudSettings);
      },
      (err) => {
        setStatusMessage({ type: 'error', text: err.message });
      }
    );

    const unsubTemplates = subscribeCustomTemplates(
      user.uid,
      (cloudTemplates) => {
        setTemplates(cloudTemplates);
        saveLocalTemplates(cloudTemplates);
      },
      (err) => {
        setStatusMessage({ type: 'error', text: err.message });
      }
    );

    return () => {
      unsubList();
      unsubSettings();
      unsubTemplates();
    };
  }, [authReady, user]);

  // Active report real-time cloud detail subscription
  useEffect(() => {
    if (!authReady || !user) return;

    deletedEntryIdsRef.current.clear();
    cloudMetaExistsRef.current = false;

    const unsubDetail = subscribeDailyReportDetail(
      user.uid,
      activeReportId,
      (cloudMeta) => {
        if (isDirtyRef.current) return;
        if (cloudMeta) {
          cloudMetaExistsRef.current = true;
          setMeta(cloudMeta);
        } else {
          cloudMetaExistsRef.current = false;
          const localDraft = loadLocalDraft(activeReportId);
          if (localDraft) {
            setMeta(localDraft.meta);
            setEntries(
              localDraft.entries.map((e) => ({ ...e, persistedInCloud: false }))
            );
            setSelectedEntryId(localDraft.entries[0]?.id ?? null);
          } else {
            setMeta({
              ...DEFAULT_META,
              id: activeReportId,
              dateStr: getTodayIsoDate(),
              greeting: settings.defaultGreeting,
            });
          }
        }
      },
      (cloudEntries) => {
        if (isDirtyRef.current) return;
        if (cloudEntries.length > 0 || cloudMetaExistsRef.current) {
          setEntries(cloudEntries);
          setSelectedEntryId((prev) =>
            prev && cloudEntries.some((e) => e.id === prev)
              ? prev
              : cloudEntries[0]?.id ?? null
          );
        } else {
          const localDraft = loadLocalDraft(activeReportId);
          if (localDraft && localDraft.entries.length > 0) {
            setEntries(
              localDraft.entries.map((e) => ({ ...e, persistedInCloud: false }))
            );
            setSelectedEntryId(localDraft.entries[0]?.id ?? null);
          } else {
            setEntries([]);
            setSelectedEntryId(null);
          }
        }
      },
      (err) => {
        setStatusMessage({ type: 'error', text: err.message });
      }
    );

    return () => unsubDetail();
  }, [authReady, user, activeReportId, settings.defaultGreeting]);

  // Validation summary computed live
  const validation = useMemo(() => validateEntries(entries), [entries]);

  const isArchived = meta.status === 'archived';

  // Combined reports list keyed by report.id (cloud takes priority when signed in)
  const mergedHistory = useMemo(() => {
    const map = new Map<string, DailyReportMeta>();
    for (const r of localReports) {
      map.set(r.id, r);
    }
    if (user) {
      for (const r of cloudReports) {
        map.set(r.id, r);
      }
    }
    return Array.from(map.values()).sort((a, b) => {
      const dateCmp = b.dateStr.localeCompare(a.dateStr);
      if (dateCmp !== 0) return dateCmp;
      return (b.updatedAtMs ?? 0) - (a.updatedAtMs ?? 0);
    });
  }, [cloudReports, localReports, user]);

  // Persist current report (local + cloud if signed in)
  const persistCurrentReport = useCallback(
    async (
      targetMeta: DailyReportMeta,
      targetEntries: AircraftEntry[],
      showToast = false
    ) => {
      if (targetMeta.status === 'archived') return;

      const updatedMeta: DailyReportMeta = {
        ...targetMeta,
        entryCount: targetEntries.length,
        updatedAtMs: Date.now(),
      };

      // Always save local draft immediately for instant offline safety
      saveLocalDraft({ meta: updatedMeta, entries: targetEntries });
      setLocalReports(listLocalDraftMetas());

      const nowTime = new Date().toLocaleTimeString('id-ID', {
        hour: '2-digit',
        minute: '2-digit',
      });

      if (!user) {
        setIsDirty(false);
        setSaveState('saved');
        setLastSavedLabel(`Draf lokal · ${nowTime}`);
        if (showToast) {
          setStatusMessage({
            type: 'success',
            text: 'Draf tersimpan di perangkat lokal. Masuk dengan Google untuk sinkronisasi cloud real-time.',
          });
        }
        return;
      }

      setSaveState('saving');
      try {
        const deletedIds = Array.from(deletedEntryIdsRef.current);
        await saveDailyReportToCloud(user.uid, updatedMeta, targetEntries, deletedIds);
        deletedEntryIdsRef.current.clear();
        setEntries((prev) => prev.map((e) => ({ ...e, persistedInCloud: true })));
        setIsDirty(false);
        setSaveState('saved');
        setLastSavedLabel(`Tersinkron ke Cloud · ${nowTime}`);
        if (showToast) {
          setStatusMessage({
            type: 'success',
            text: `Laporan ${formatIndonesianDate(updatedMeta.dateStr)} tersimpan aman di Cloud.`,
          });
        }
      } catch (err) {
        setSaveState('error');
        setStatusMessage({
          type: 'error',
          text:
            err instanceof Error
              ? `Gagal menyimpan ke Cloud: ${err.message}`
              : 'Gagal menyimpan ke Cloud.',
        });
      }
    },
    [user]
  );

  // Debounced Auto-Save effect
  useEffect(() => {
    if (!isDirty || isArchived) return;

    // Instant local draft backup on every edit
    saveLocalDraft({
      meta: { ...meta, entryCount: entries.length },
      entries,
    });
    setLocalReports(listLocalDraftMetas());

    if (!settings.autoSaveEnabled) return;

    if (autoSaveTimerRef.current) {
      window.clearTimeout(autoSaveTimerRef.current);
    }

    autoSaveTimerRef.current = window.setTimeout(() => {
      void persistCurrentReport(meta, entries, false);
    }, 900);

    return () => {
      if (autoSaveTimerRef.current) {
        window.clearTimeout(autoSaveTimerRef.current);
      }
    };
  }, [isDirty, isArchived, meta, entries, settings.autoSaveEnabled, persistCurrentReport]);

  // Entry edit mode & mutation handlers
  const handleToggleEditEntry = (id: string) => {
    setEditingEntryIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  const handleExpandAllEdit = () => {
    setEditingEntryIds(new Set(entries.map((e) => e.id)));
  };

  const handleCollapseAllEdit = () => {
    setEditingEntryIds(new Set());
  };

  const handleAddEntry = (airline: AirlineType) => {
    if (isArchived) return;
    const next = createBlankEntry(airline, entries.length);
    setEntries((prev) => [...prev, next]);
    setSelectedEntryId(next.id);
    setEditingEntryIds((prev) => new Set(prev).add(next.id));
    setIsDirty(true);
  };

  const handleDuplicateEntry = (id: string) => {
    if (isArchived) return;
    const source = entries.find((e) => e.id === id);
    if (!source) return;
    const copy: AircraftEntry = {
      ...source,
      id: createEntryId(),
      sortOrder: entries.length,
      acReg: 'PK-',
      persistedInCloud: false,
    };
    setEntries((prev) => [...prev, copy]);
    setSelectedEntryId(copy.id);
    setEditingEntryIds((prev) => new Set(prev).add(copy.id));
    setIsDirty(true);
  };

  const handleUpdateEntry = (id: string, patch: Partial<AircraftEntry>) => {
    if (isArchived) return;
    setEntries((prev) =>
      prev.map((e) => (e.id === id ? { ...e, ...patch } : e))
    );
    setIsDirty(true);
  };

  const handleDeleteEntry = (id: string) => {
    if (isArchived) return;
    const target = entries.find((e) => e.id === id);
    if (target?.persistedInCloud) {
      deletedEntryIdsRef.current.add(id);
    }
    setEditingEntryIds((prev) => {
      const next = new Set(prev);
      next.delete(id);
      return next;
    });
    setEntries((prev) => {
      const next = prev
        .filter((e) => e.id !== id)
        .map((e, i) => ({ ...e, sortOrder: i }));
      if (selectedEntryId === id) {
        setSelectedEntryId(next[0]?.id ?? null);
      }
      return next;
    });
    setIsDirty(true);
  };

  const handleLoadSampleShift = () => {
    if (isArchived) return;
    const sample = createSampleShiftEntries();
    setEntries(sample);
    setSelectedEntryId(sample[0]?.id ?? null);
    setEditingEntryIds(new Set([sample[0].id]));
    setIsDirty(true);
  };

  const handleMetaUpdate = (patch: Partial<DailyReportMeta>) => {
    if (isArchived) return;
    setMeta((prev) => ({ ...prev, ...patch }));
    setIsDirty(true);
  };

  const handleJumpToIssue = (issue: EntryValidationIssue) => {
    setSelectedEntryId(issue.entryId);
    setEditingEntryIds((prev) => new Set(prev).add(issue.entryId));
    window.setTimeout(() => {
      const el = document.getElementById(`${issue.field}-${issue.entryId}`);
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
        el.focus();
      }
    }, 60);
  };

  const handleSaveTemplates = async (nextTemplates: CustomTemplates) => {
    setTemplates(nextTemplates);
    saveLocalTemplates(nextTemplates);
    if (user) {
      try {
        await saveCustomTemplatesToCloud(user.uid, nextTemplates);
        setStatusMessage({
          type: 'success',
          text: 'Format template diperbarui dan disinkronkan ke Cloud.',
        });
      } catch (err) {
        setStatusMessage({
          type: 'error',
          text:
            err instanceof Error
              ? err.message
              : 'Gagal menyimpan template ke Cloud.',
        });
      }
    } else {
      setStatusMessage({
        type: 'success',
        text: 'Format template tersimpan di perangkat lokal.',
      });
    }
  };

  // Settings update (local + cloud)
  const handleUpdateSettings = async (patch: Partial<UserSettings>) => {
    const next = { ...settings, ...patch };
    setSettings(next);
    saveLocalSettings(next);
    if (user) {
      try {
        await saveUserSettingsToCloud(user.uid, next);
      } catch (err) {
        setStatusMessage({
          type: 'error',
          text:
            err instanceof Error
              ? err.message
              : 'Gagal menyimpan pengaturan ke Cloud.',
        });
      }
    }
  };

  // Google Sign-In (Firebase Auth + Sheets OAuth token)
  const handleGoogleSignIn = async () => {
    setBusyAction('auth');
    setStatusMessage(null);
    try {
      const res = await signInWithGoogleWorkspace();
      setUser(res.user);
      setHasSheetsToken(Boolean(res.accessToken));
      setStatusMessage({
        type: 'success',
        text: `Berhasil masuk sebagai ${res.user.email}. Sinkronisasi Cloud & Google Sheets aktif.`,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      const host = typeof window !== 'undefined' ? window.location.hostname : 'localhost';
      setStatusMessage({
        type: 'error',
        text: msg.includes('auth/unauthorized-domain')
          ? `Domain "${host}" belum terdaftar di Firebase Authentication. Tambahkan "${host}" di Firebase Console → Authentication → Settings → Authorized domains.`
          : msg
            ? `Login Google dibatalkan atau gagal: ${msg}`
            : 'Login Google gagal.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleLogout = async () => {
    await logoutGoogle();
    setUser(null);
    setHasSheetsToken(false);
    setCloudReports([]);
    setStatusMessage({
      type: 'success',
      text: 'Anda telah keluar. Aplikasi beralih ke mode draf lokal.',
    });
  };

  // Connect existing Google Sheets (read-only metadata inspection — no mutation)
  const handleConnectExistingSpreadsheet = async (
    spreadsheetId: string
  ): Promise<SpreadsheetInfo | null> => {
    const token = getGoogleAccessToken();
    if (!token) {
      setHasSheetsToken(false);
      setStatusMessage({
        type: 'error',
        text: 'Silakan otorisasi Google Sheets terlebih dahulu dengan tombol Sign in with Google.',
      });
      return null;
    }

    setBusyAction('connectSheet');
    setStatusMessage(null);
    try {
      const info = await fetchSpreadsheetMetadata(token, spreadsheetId);
      setAvailableTabs(info.sheetNames);
      const monthlyTab = getMonthlySheetName(meta.dateStr);
      await handleUpdateSettings({
        spreadsheetId: info.spreadsheetId,
        spreadsheetTitle: info.spreadsheetTitle,
        sheetName: MONTHLY_SHEET_MODE,
      });
      setStatusMessage({
        type: 'success',
        text: `Terhubung ke "${info.spreadsheetTitle}" (Mode sheet per bulan aktif: ${monthlyTab}).`,
      });
      return info;
    } catch (err) {
      if (err instanceof SheetsAuthExpiredError) {
        clearGoogleAccessToken();
        setHasSheetsToken(false);
      }
      setStatusMessage({
        type: 'error',
        text:
          err instanceof Error
            ? err.message
            : 'Gagal membaca metadata Google Sheets.',
      });
      return null;
    } finally {
      setBusyAction(null);
    }
  };

  const handleSaveAndTestAppsScript = async (
    url: string,
    sheetName: string
  ) => {
    setStatusMessage(null);
    if (!isValidAppsScriptUrl(url)) {
      setStatusMessage({
        type: 'error',
        text: 'URL tidak valid. Pastikan Anda menyalin URL Web App Google Apps Script (berawalan https://script.google.com/macros/s/ dan berakhiran /exec).',
      });
      return;
    }

    setBusyAction('testAppsScript');
    try {
      await handleUpdateSettings({
        appsScriptUrl: url,
        sheetName: sheetName || MONTHLY_SHEET_MODE,
      });
      const res = await testAppsScriptConnection(url);
      setStatusMessage({
        type: 'success',
        text: `${res.message} URL tersimpan di perangkat Anda.`,
      });
    } catch (err) {
      setStatusMessage({
        type: 'error',
        text:
          err instanceof Error
            ? `URL tersimpan, namun tes koneksi gagal: ${err.message}`
            : 'Gagal menguji koneksi Apps Script.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  // Executed ONLY after user confirms in ConfirmModal
  const executeConfirmedAction = async () => {
    if (!pendingConfirm) return;
    const action = pendingConfirm;

    if (action.kind === 'createSheet') {
      const token = getGoogleAccessToken();
      if (!token) {
        setPendingConfirm(null);
        setHasSheetsToken(false);
        setStatusMessage({
          type: 'error',
          text: 'Sesi Google Sheets belum aktif. Silakan klik Sign in with Google.',
        });
        return;
      }

      setBusyAction('createSheet');
      try {
        const info = await createDailyLogSpreadsheet(
          token,
          action.title,
          meta.dateStr
        );
        setAvailableTabs(info.sheetNames);
        await handleUpdateSettings({
          spreadsheetId: info.spreadsheetId,
          spreadsheetTitle: info.spreadsheetTitle,
          sheetName: MONTHLY_SHEET_MODE,
        });
        setStatusMessage({
          type: 'success',
          text: `Spreadsheet baru "${info.spreadsheetTitle}" berhasil dibuat dengan tab bulanan "${info.sheetNames[0]}".`,
        });
      } catch (err) {
        if (err instanceof SheetsAuthExpiredError) {
          clearGoogleAccessToken();
          setHasSheetsToken(false);
        }
        setStatusMessage({
          type: 'error',
          text:
            err instanceof Error
              ? err.message
              : 'Gagal membuat spreadsheet baru.',
        });
      } finally {
        setBusyAction(null);
        setPendingConfirm(null);
      }
      return;
    }

    if (action.kind === 'syncSheets') {
      if (action.mode === 'appsScript') {
        setBusyAction('syncSheets');
        try {
          if (isDirty) {
            await persistCurrentReport(meta, entries, false);
          }

          const result = await appendDailyLogViaAppsScript(
            settings.appsScriptUrl,
            meta,
            entries,
            settings.sheetName
          );

          const nowIso = new Date().toISOString();
          setMeta((prev) => ({
            ...prev,
            sheetsSyncedAt: nowIso,
            status: prev.status === 'archived' ? 'archived' : 'ready',
          }));

          if (user) {
            await recordSheetsSyncInCloud(user.uid, meta.id, nowIso);
          } else {
            saveLocalDraft({
              meta: { ...meta, sheetsSyncedAt: nowIso, status: 'ready' },
              entries,
            });
            setLocalReports(listLocalDraftMetas());
          }

          setStatusMessage({
            type: 'success',
            text: `${result.appendedRows} baris log harian berhasil dikirim ke Google Sheets via Apps Script (Sheet: ${result.sheetName}).`,
          });
        } catch (err) {
          setStatusMessage({
            type: 'error',
            text:
              err instanceof Error
                ? err.message
                : 'Gagal mengirim log harian via Apps Script.',
          });
        } finally {
          setBusyAction(null);
          setPendingConfirm(null);
        }
        return;
      }

      const token = getGoogleAccessToken();
      if (!token) {
        setPendingConfirm(null);
        setHasSheetsToken(false);
        setActiveNav('sheets');
        setStatusMessage({
          type: 'error',
          text: 'Sesi Google Sheets perlu diperbarui. Klik Otorisasi Google Sheets atau gunakan URL Apps Script.',
        });
        return;
      }

      setBusyAction('syncSheets');
      try {
        // Ensure latest edits are saved to cloud before appending to Sheets
        if (isDirty) {
          await persistCurrentReport(meta, entries, false);
        }

        const result = await appendDailyLogToSheets(
          token,
          settings.spreadsheetId,
          settings.sheetName,
          meta,
          entries
        );
        setAvailableTabs(result.sheetNames);

        const nowIso = new Date().toISOString();
        setMeta((prev) => ({
          ...prev,
          sheetsSyncedAt: nowIso,
          status: prev.status === 'archived' ? 'archived' : 'ready',
        }));

        if (user) {
          await recordSheetsSyncInCloud(user.uid, meta.id, nowIso);
        } else {
          saveLocalDraft({
            meta: { ...meta, sheetsSyncedAt: nowIso, status: 'ready' },
            entries,
          });
          setLocalReports(listLocalDraftMetas());
        }

        setStatusMessage({
          type: 'success',
          text: `${result.appendedRows} baris log harian berhasil ditambahkan ke "${settings.spreadsheetTitle}" (Sheet: ${result.sheetName}).`,
        });
      } catch (err) {
        if (err instanceof SheetsAuthExpiredError) {
          clearGoogleAccessToken();
          setHasSheetsToken(false);
        }
        setStatusMessage({
          type: 'error',
          text:
            err instanceof Error
              ? err.message
              : 'Gagal menyimpan log harian ke Google Sheets.',
        });
      } finally {
        setBusyAction(null);
        setPendingConfirm(null);
      }
      return;
    }

    if (action.kind === 'archiveReport') {
      setBusyAction('archive');
      try {
        if (isDirty) {
          await persistCurrentReport(meta, entries, false);
        }
        if (user) {
          await archiveReportInCloud(user.uid, meta.id);
        }
        setMeta((prev) => ({ ...prev, status: 'archived' }));
        saveLocalDraft({
          meta: { ...meta, status: 'archived' },
          entries,
        });
        setLocalReports(listLocalDraftMetas());
        setStatusMessage({
          type: 'success',
          text: `Laporan ${formatIndonesianDate(meta.dateStr)} telah diarsipkan (terkunci).`,
        });
      } catch (err) {
        setStatusMessage({
          type: 'error',
          text:
            err instanceof Error ? err.message : 'Gagal mengarsipkan laporan.',
        });
      } finally {
        setBusyAction(null);
        setPendingConfirm(null);
      }
      return;
    }

    if (action.kind === 'deleteReports') {
      const deletable = action.reports.filter((r) => r.status !== 'archived');
      if (deletable.length === 0) {
        setPendingConfirm(null);
        return;
      }

      const targetIds = deletable.map((r) => r.id);
      const targetIdSet = new Set(targetIds);

      setBusyAction('deleteReports');
      try {
        if (targetIdSet.has(activeReportId)) {
          if (autoSaveTimerRef.current) {
            window.clearTimeout(autoSaveTimerRef.current);
            autoSaveTimerRef.current = null;
          }
          setIsDirty(false);
          isDirtyRef.current = false;
        }

        if (user) {
          for (const report of deletable) {
            await deleteDailyReportFromCloud(user.uid, report.id);
          }
        }

        deleteLocalDrafts(targetIds);
        setLocalReports(listLocalDraftMetas());
        setCloudReports((prev) => prev.filter((r) => !targetIdSet.has(r.id)));

        if (targetIdSet.has(activeReportId)) {
          suppressSampleFallbackRef.current = true;
          const remaining = mergedHistory.filter((r) => !targetIdSet.has(r.id));
          if (remaining[0]) {
            setActiveReportId(remaining[0].id);
          } else {
            const newId = createReportId();
            const freshMeta: DailyReportMeta = {
              ...DEFAULT_META,
              id: newId,
              dateStr: getTodayIsoDate(),
              greeting: settings.defaultGreeting,
              entryCount: 0,
            };
            setMeta(freshMeta);
            setEntries([]);
            setSelectedEntryId(null);
            setEditingEntryIds(new Set());
            setActiveReportId(newId);
          }
        }

        setStatusMessage({
          type: 'success',
          text:
            deletable.length === 1
              ? `Draf ${formatIndonesianDate(deletable[0].dateStr)} berhasil dihapus.`
              : `${deletable.length} draf berhasil dihapus.`,
        });
      } catch (err) {
        setStatusMessage({
          type: 'error',
          text:
            err instanceof Error ? err.message : 'Gagal menghapus draf.',
        });
      } finally {
        setBusyAction(null);
        setPendingConfirm(null);
      }
    }
  };

  // Trigger Google Sheets sync with validation + confirmation dialog (Apps Script or OAuth)
  const handleRequestSyncSheets = (preferredMode?: 'appsScript' | 'oauth') => {
    setStatusMessage(null);
    if (entries.length === 0) {
      setStatusMessage({
        type: 'error',
        text: 'Tambahkan minimal 1 pesawat sebelum menyimpan log ke Google Sheets.',
      });
      return;
    }
    if (validation.errorCount > 0) {
      setStatusMessage({
        type: 'error',
        text: `Masih ada ${validation.errorCount} kesalahan / kolom wajib kosong. Lengkapi data terlebih dahulu agar log spreadsheet akurat.`,
      });
      return;
    }

    const canUseAppsScript = isValidAppsScriptUrl(settings.appsScriptUrl);
    const canUseOAuth = Boolean(user && hasSheetsToken && settings.spreadsheetId);

    if (preferredMode === 'appsScript') {
      if (canUseAppsScript) {
        setPendingConfirm({ kind: 'syncSheets', mode: 'appsScript' });
        return;
      }
      setActiveNav('sheets');
      setStatusMessage({
        type: 'error',
        text: 'Tempel URL Web App Google Apps Script (/exec) terlebih dahulu di bawah ini.',
      });
      return;
    }

    if (preferredMode === 'oauth') {
      if (canUseOAuth) {
        setPendingConfirm({ kind: 'syncSheets', mode: 'oauth' });
        return;
      }
      setActiveNav('sheets');
      setStatusMessage({
        type: 'error',
        text: 'Silakan masuk dengan Google dan hubungkan spreadsheet terlebih dahulu.',
      });
      return;
    }

    if (canUseAppsScript) {
      setPendingConfirm({ kind: 'syncSheets', mode: 'appsScript' });
      return;
    }

    if (canUseOAuth) {
      setPendingConfirm({ kind: 'syncSheets', mode: 'oauth' });
      return;
    }

    setActiveNav('sheets');
    setStatusMessage({
      type: 'error',
      text: 'Belum ada koneksi Google Sheets. Tempel URL Web App Apps Script (cocok untuk Android APK tanpa login) atau masuk dengan Google di bawah ini.',
    });
  };

  const handleDownloadCsv = () => {
    if (entries.length === 0) {
      setStatusMessage({
        type: 'error',
        text: 'Belum ada data pesawat untuk diekspor ke CSV.',
      });
      return;
    }
    const csv = buildDailyCsv(entries, meta);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `cleaning-report-${meta.dateStr}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleManualSave = async () => {
    await persistCurrentReport(meta, entries, true);
    const canUseAppsScript = isValidAppsScriptUrl(settings.appsScriptUrl);
    const canUseOAuth = Boolean(settings.spreadsheetId && hasSheetsToken);
    if (
      settings.autoSyncSheets &&
      (canUseAppsScript || canUseOAuth) &&
      entries.length > 0 &&
      validation.errorCount === 0 &&
      validation.isReadyForFinish
    ) {
      setPendingConfirm({
        kind: 'syncSheets',
        mode: canUseAppsScript ? 'appsScript' : 'oauth',
      });
    }
  };

  const handleSelectReport = (reportId: string) => {
    if (!reportId) return;
    if (isDirty && !isArchived) {
      void persistCurrentReport(meta, entries, false);
    }
    setActiveReportId(reportId);
    setActiveNav('workspace');
    setMobileMenuOpen(false);
  };

  const handleCreateNewReport = () => {
    if (isDirty && !isArchived) {
      void persistCurrentReport(meta, entries, false);
    }
    const newId = createReportId();
    const freshMeta: DailyReportMeta = {
      ...DEFAULT_META,
      id: newId,
      dateStr: getTodayIsoDate(),
      greeting: settings.defaultGreeting,
      entryCount: 0,
    };
    saveLocalDraft({ meta: freshMeta, entries: [] });
    setLocalReports(listLocalDraftMetas());
    setMeta(freshMeta);
    setEntries([]);
    setSelectedEntryId(null);
    setEditingEntryIds(new Set());
    setIsDirty(false);
    setActiveReportId(newId);
    setActiveNav('workspace');
    setMobileMenuOpen(false);
  };

  // Confirmation modal props calculation
  const confirmModalConfig = useMemo(() => {
    if (!pendingConfirm) return null;
    if (pendingConfirm.kind === 'createSheet') {
      return {
        title: 'Konfirmasi Buat Spreadsheet Baru',
        description:
          'Aplikasi akan membuat file Google Sheets baru di akun Google Anda dengan tab otomatis per bulan.',
        details: [
          { label: 'Judul File', value: pendingConfirm.title },
          {
            label: 'Tab Awal',
            value: `${getMonthlySheetName(meta.dateStr)} (Otomatis per bulan)`,
          },
          { label: 'Kolom Header', value: '13 Kolom Standar' },
        ],
        confirmLabel: 'Buat Spreadsheet',
        variant: 'primary' as const,
      };
    }
    if (pendingConfirm.kind === 'syncSheets') {
      const qgCount = entries.filter((e) => e.airline === 'Citilink').length;
      const gaCount = entries.filter((e) => e.airline === 'Garuda').length;
      const isAppsScript = pendingConfirm.mode === 'appsScript';
      const targetTab = resolveTargetSheetName(meta.dateStr, settings.sheetName);
      const isAutoMonthly =
        !settings.sheetName ||
        settings.sheetName === MONTHLY_SHEET_MODE ||
        settings.sheetName === 'Log Harian Cleaning';
      return {
        title: 'Konfirmasi Simpan Log ke Google Sheets',
        description: isAppsScript
          ? 'Baris pengerjaan pesawat berikut akan dikirim langsung ke Web App Google Apps Script Anda untuk ditambahkan ke tab bulanan Google Sheets.'
          : 'Baris pengerjaan pesawat berikut akan ditambahkan ke tab bulanan spreadsheet Google Sheets Anda (tab baru dibuat otomatis jika belum ada).',
        details: [
          {
            label: isAppsScript ? 'Metode Kirim' : 'Spreadsheet',
            value: isAppsScript
              ? 'Google Apps Script Web App (Tanpa Login)'
              : settings.spreadsheetTitle || settings.spreadsheetId,
          },
          {
            label: 'Tab Sheet',
            value: isAutoMonthly ? `${targetTab} (Per Bulan)` : targetTab,
          },
          { label: 'Tanggal Shift', value: formatIndonesianDate(meta.dateStr) },
          {
            label: 'Jumlah Baris',
            value: `${entries.length} pesawat (${qgCount} Citilink, ${gaCount} Garuda)`,
          },
        ],
        confirmLabel: 'Simpan ke Google Sheets',
        variant: 'primary' as const,
      };
    }
    if (pendingConfirm.kind === 'deleteReports') {
      const count = pendingConfirm.reports.length;
      const single = pendingConfirm.reports[0];
      return {
        title: count === 1 ? 'Hapus Draf Laporan?' : `Hapus ${count} Draf Laporan?`,
        description:
          'Draf yang dihapus akan hilang dari perangkat ini dan dari sinkronisasi Cloud. Data yang sudah disimpan ke Google Sheets tidak akan terhapus.',
        details:
          count === 1 && single
            ? [
                { label: 'Tanggal Draf', value: formatIndonesianDate(single.dateStr) },
                { label: 'Jumlah Pesawat', value: `${single.entryCount} pesawat` },
              ]
            : [
                { label: 'Total Draf Dipilih', value: `${count} draf` },
                {
                  label: 'Tanggal Terbaru',
                  value: single ? formatIndonesianDate(single.dateStr) : '-',
                },
              ],
        confirmLabel: count === 1 ? 'Hapus Draf' : `Hapus ${count} Draf`,
        variant: 'danger' as const,
      };
    }
    return {
      title: 'Arsipkan & Kunci Laporan Shift?',
      description:
        'Laporan yang diarsipkan akan bersifat permanen (read-only) dan tidak dapat diubah kembali untuk menjaga integritas arsip harian.',
      details: [
        { label: 'Tanggal', value: formatIndonesianDate(meta.dateStr) },
        { label: 'Total Pesawat', value: `${entries.length} pesawat` },
      ],
      confirmLabel: 'Arsipkan Sekarang',
      variant: 'danger' as const,
    };
  }, [pendingConfirm, entries, meta.dateStr, settings]);

  const navItems: { id: NavSection; label: string; icon: React.ReactNode }[] = [
    {
      id: 'workspace',
      label: 'Input & Laporan',
      icon: <Plane className="h-4 w-4 shrink-0" />,
    },
    {
      id: 'templates',
      label: 'Editor Template',
      icon: <SlidersHorizontal className="h-4 w-4 shrink-0" />,
    },
    {
      id: 'scripts',
      label: 'Script GAS / Python',
      icon: <Code2 className="h-4 w-4 shrink-0" />,
    },
    {
      id: 'history',
      label: 'Riwayat & Draf',
      icon: <FolderClock className="h-4 w-4 shrink-0" />,
    },
    {
      id: 'sheets',
      label: 'Sheets & Pengaturan',
      icon: <Settings className="h-4 w-4 shrink-0" />,
    },
  ];

  const pageTitle =
    activeNav === 'workspace'
      ? 'Input & Laporan'
      : activeNav === 'templates'
        ? 'Editor Format Template'
        : activeNav === 'scripts'
          ? 'Backend Script (GAS & Python)'
          : activeNav === 'history'
            ? 'Riwayat & Draf'
            : 'Sheets & Pengaturan';

  const sidebarContent = (
    <div className="flex flex-col h-full">
      {/* Brand Wordmark */}
      <div className="h-14 px-5 flex items-center justify-between border-b border-slate-200 dark:border-slate-800 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="h-7 w-7 rounded-lg bg-sky-600 flex items-center justify-center text-white shrink-0">
            <Plane className="h-4 w-4" />
          </div>
          <span className="text-sm font-bold tracking-tight text-slate-900 dark:text-white whitespace-nowrap truncate">
            GDPS PLM Bot
          </span>
        </div>
        <button
          type="button"
          onClick={() => setMobileMenuOpen(false)}
          aria-label="Tutup menu"
          className="lg:hidden rounded-md p-1.5 text-slate-500 hover:text-slate-900 dark:hover:text-white"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Primary Navigation */}
      <nav className="p-3 space-y-1">
        {navItems.map((item) => {
          const active = activeNav === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                setActiveNav(item.id);
                setMobileMenuOpen(false);
              }}
              className={`w-full flex items-center gap-2.5 rounded-lg px-3 py-2 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                active
                  ? 'bg-sky-600/10 dark:bg-sky-500/15 text-sky-700 dark:text-sky-300'
                  : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800/60 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              {item.icon}
              <span>{item.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Recent Drafts Quick List */}
      <div className="px-3 pt-4 pb-2 flex-1 overflow-y-auto">
        <div className="px-3 flex items-center justify-between gap-2 mb-2">
          <p className="text-xs font-semibold text-slate-500 dark:text-slate-400 truncate">
            Draf &amp; Shift Terbaru
          </p>
          <div className="flex items-center gap-2 shrink-0">
            {mergedHistory.length > 0 && (
              <button
                type="button"
                onClick={() => setSidebarEditDrafts((prev) => !prev)}
                className={`inline-flex items-center gap-1 text-[11px] font-semibold whitespace-nowrap cursor-pointer ${
                  sidebarEditDrafts
                    ? 'text-red-600 dark:text-red-400 hover:underline'
                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                }`}
              >
                {sidebarEditDrafts ? (
                  'Selesai'
                ) : (
                  <>
                    <Pencil className="h-3 w-3" />
                    Edit
                  </>
                )}
              </button>
            )}
            <button
              type="button"
              onClick={handleCreateNewReport}
              className="inline-flex items-center gap-1 text-[11px] font-semibold text-sky-600 dark:text-sky-400 hover:underline whitespace-nowrap cursor-pointer"
            >
              <Plus className="h-3 w-3" />
              Baru
            </button>
          </div>
        </div>
        {mergedHistory.length === 0 ? (
          <p className="px-3 text-xs text-slate-400 dark:text-slate-500">
            Belum ada riwayat tersimpan.
          </p>
        ) : (
          <div className="space-y-0.5">
            {mergedHistory.slice(0, 7).map((item) => {
              const selected = item.id === activeReportId && activeNav === 'workspace';
              const isLocked = item.status === 'archived';
              return (
                <div
                  key={item.id}
                  className={`flex items-center gap-1 rounded-lg transition-colors ${
                    selected
                      ? 'bg-slate-200/70 dark:bg-slate-800 text-slate-900 dark:text-white'
                      : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800/50'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => handleSelectReport(item.id)}
                    className="flex-1 min-w-0 text-left px-3 py-2 cursor-pointer"
                  >
                    <div className="text-xs font-medium truncate">
                      {formatIndonesianDate(item.dateStr)}
                    </div>
                    <div className="mt-0.5 flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-500 tabular-nums">
                      <span>{item.entryCount} pesawat</span>
                      <span aria-hidden="true">·</span>
                      <span>
                        {item.status === 'archived'
                          ? 'Arsip'
                          : item.status === 'ready'
                            ? 'Siap'
                            : 'Draf'}
                      </span>
                    </div>
                  </button>

                  {sidebarEditDrafts && !isLocked && (
                    <button
                      type="button"
                      onClick={() =>
                        setPendingConfirm({
                          kind: 'deleteReports',
                          reports: [item],
                        })
                      }
                      title="Hapus draf ini"
                      aria-label={`Hapus draf ${formatIndonesianDate(item.dateStr)}`}
                      className="mr-1.5 p-1.5 rounded-md text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/50 transition-colors shrink-0 cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Footer: Theme & Account */}
      <div className="p-3 border-t border-slate-200 dark:border-slate-800 space-y-2.5 shrink-0">
        {/* Dark/Light Mode Switch */}
        <button
          type="button"
          onClick={() => setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'))}
          className="w-full flex items-center justify-between rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0D141F] px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800/70 transition-colors cursor-pointer"
        >
          <span className="inline-flex items-center gap-2">
            {theme === 'dark' ? (
              <Moon className="h-3.5 w-3.5 text-sky-400" />
            ) : (
              <Sun className="h-3.5 w-3.5 text-amber-500" />
            )}
            <span>{theme === 'dark' ? 'Mode Gelap Aktif' : 'Mode Terang Aktif'}</span>
          </span>
          <span className="text-[11px] text-slate-400">Ubah</span>
        </button>

        {/* Cloud Auth Account Section */}
        {user ? (
          <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0D141F] p-2.5 space-y-2">
            <div className="flex items-center gap-2 min-w-0">
              <Cloud className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
              <div className="min-w-0">
                <p className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                  {user.displayName || 'Operator GDPS'}
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                  {user.email}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={handleLogout}
              className="w-full inline-flex items-center justify-center gap-1.5 rounded-md border border-slate-200 dark:border-slate-700 px-2.5 py-1.5 text-[11px] font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-200/60 dark:hover:bg-slate-800 transition-colors cursor-pointer"
            >
              <LogOut className="h-3 w-3" />
              Keluar Akun
            </button>
          </div>
        ) : (
          <div className="space-y-1.5">
            <div className="flex items-center gap-1.5 px-1 text-[11px] text-slate-500 dark:text-slate-400">
              <CloudOff className="h-3.5 w-3.5 shrink-0" />
              <span>Mode Draf Lokal</span>
            </div>
            <GoogleSignInButton
              onClick={handleGoogleSignIn}
              loading={busyAction === 'auth'}
              label="Sign in with Google"
              className="w-full"
            />
          </div>
        )}
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex bg-slate-50 dark:bg-[#0B111A] text-slate-900 dark:text-slate-100">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:w-64 lg:flex-col lg:fixed lg:inset-y-0 border-r border-slate-200 dark:border-slate-800 bg-white dark:bg-[#101722] z-30">
        {sidebarContent}
      </aside>

      {/* Mobile Drawer Sidebar */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-40 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-950/60"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative w-72 max-w-[85vw] bg-white dark:bg-[#101722] border-r border-slate-200 dark:border-slate-800 z-10">
            {sidebarContent}
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0 lg:pl-64">
        {/* Top Header Bar (Clean SaaS Breadcrumb + 2 Primary Actions) */}
        <header className="sticky top-0 z-20 h-14 border-b border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-[#0E1520]/95 backdrop-blur-xs px-4 sm:px-6 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Buka navigasi"
              className="lg:hidden rounded-lg p-2 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <Menu className="h-4 w-4" />
            </button>
            <div className="flex items-center gap-2 text-sm min-w-0">
              <span className="text-slate-400 dark:text-slate-500 hidden sm:inline whitespace-nowrap">
                PT. GDPS Sta. PLM
              </span>
              <span className="text-slate-300 dark:text-slate-700 hidden sm:inline">
                /
              </span>
              <h1 className="font-semibold text-slate-900 dark:text-white truncate">
                {pageTitle}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={isArchived || saveState === 'saving'}
              onClick={handleManualSave}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#162030] px-3 py-2 text-xs font-semibold text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-[#1E2B3E] transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
            >
              {saveState === 'saving' ? (
                <RefreshCw className="h-3.5 w-3.5 animate-spin" />
              ) : saveState === 'saved' && !isDirty ? (
                <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
              ) : (
                <Save className="h-3.5 w-3.5" />
              )}
              <span className="hidden sm:inline">
                {saveState === 'saving' ? 'Menyimpan...' : 'Simpan Draf'}
              </span>
            </button>

            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() => handleRequestSyncSheets()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-sky-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-sky-700 transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
            >
              <FileSpreadsheet className="h-3.5 w-3.5" />
              <span>Simpan ke Sheets</span>
            </button>
          </div>
        </header>

        {/* Main Viewport */}
        <main className="flex-1 p-4 sm:p-6 max-w-[1600px] w-full mx-auto space-y-5">
          {/* Global feedback toast banner */}
          {statusMessage && activeNav !== 'sheets' && (
            <div
              className={`rounded-xl border px-4 py-3 flex items-center justify-between gap-3 text-xs sm:text-sm ${
                statusMessage.type === 'success'
                  ? 'border-emerald-200 dark:border-emerald-900/70 bg-emerald-50/70 dark:bg-emerald-950/25 text-emerald-800 dark:text-emerald-300'
                  : 'border-red-200 dark:border-red-900/70 bg-red-50/70 dark:bg-red-950/25 text-red-800 dark:text-red-300'
              }`}
            >
              <span>{statusMessage.text}</span>
              <button
                type="button"
                onClick={() => setStatusMessage(null)}
                aria-label="Tutup pesan"
                className="p-1 opacity-70 hover:opacity-100 cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          {activeNav === 'workspace' && (
            <>
              {/* Shift Context Toolbar (Date, Greeting, Auto-save toggle, Cloud status) */}
              <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121A26] px-5 py-4">
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                  {/* Date & Greeting metadata controls */}
                  <div className="flex flex-wrap items-center gap-3">
                    <div className="flex items-center gap-2">
                      <Calendar className="h-4 w-4 text-slate-400 shrink-0" />
                      <input
                        type="date"
                        aria-label="Ubah Tanggal Draf Ini"
                        title="Ubah tanggal draf ini tanpa membuat laporan baru"
                        disabled={isArchived}
                        value={meta.dateStr}
                        onChange={(e) => {
                          if (e.target.value) {
                            handleMetaUpdate({ dateStr: e.target.value });
                          }
                        }}
                        className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0D141F] px-2.5 py-1.5 text-xs font-mono text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-sky-500/30 disabled:opacity-50"
                      />
                    </div>

                    <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      {formatIndonesianDate(meta.dateStr)}
                    </div>

                    <span
                      aria-hidden="true"
                      className="hidden sm:inline text-slate-300 dark:text-slate-700"
                    >
                      ·
                    </span>

                    <select
                      aria-label="Sapaan Shift"
                      disabled={isArchived}
                      value={meta.greeting}
                      onChange={(e) =>
                        handleMetaUpdate({
                          greeting: e.target.value as GreetingType,
                        })
                      }
                      className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0D141F] px-2.5 py-1.5 text-xs font-medium text-slate-800 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-sky-500/30 disabled:opacity-50"
                    >
                      <option value="Selamat Malam">Selamat Malam</option>
                      <option value="Selamat Pagi">Selamat Pagi</option>
                      <option value="Selamat Siang">Selamat Siang</option>
                      <option value="Selamat Sore">Selamat Sore</option>
                    </select>
                  </div>

                  {/* Auto-save toggle, sync metadata & Archive action */}
                  <div className="flex flex-wrap items-center gap-3 text-xs">
                    <button
                      type="button"
                      onClick={() =>
                        handleUpdateSettings({
                          autoSaveEnabled: !settings.autoSaveEnabled,
                        })
                      }
                      className="inline-flex items-center gap-2 text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                    >
                      <span
                        className={`inline-flex h-4 w-7 items-center rounded-full transition-colors ${
                          settings.autoSaveEnabled
                            ? 'bg-sky-600'
                            : 'bg-slate-300 dark:bg-slate-700'
                        }`}
                      >
                        <span
                          className={`inline-block h-3 w-3 transform rounded-full bg-white transition-transform ${
                            settings.autoSaveEnabled
                              ? 'translate-x-3.5'
                              : 'translate-x-0.5'
                          }`}
                        />
                      </span>
                      <span className="font-medium whitespace-nowrap">
                        Simpan Otomatis
                      </span>
                    </button>

                    <span
                      aria-hidden="true"
                      className="text-slate-300 dark:text-slate-700"
                    >
                      ·
                    </span>

                    <span className="text-slate-500 dark:text-slate-400 tabular-nums whitespace-nowrap">
                      {saveState === 'saving'
                        ? 'Menyimpan...'
                        : isDirty
                          ? 'Perubahan belum disimpan'
                          : lastSavedLabel ||
                            (user ? 'Cloud Sync siap' : 'Draf lokal aktif')}
                    </span>

                    {meta.sheetsSyncedAt && (
                      <>
                        <span
                          aria-hidden="true"
                          className="text-slate-300 dark:text-slate-700"
                        >
                          ·
                        </span>
                        <span className="text-emerald-700 dark:text-emerald-400 font-medium whitespace-nowrap">
                          Log Sheets tersimpan
                        </span>
                      </>
                    )}

                    {isArchived ? (
                      <span className="inline-flex items-center gap-1 font-semibold text-amber-700 dark:text-amber-400 whitespace-nowrap">
                        <Lock className="h-3.5 w-3.5" />
                        Arsip Terkunci
                      </span>
                    ) : (
                      entries.length > 0 &&
                      validation.isReadyForFinish && (
                        <button
                          type="button"
                          onClick={() =>
                            setPendingConfirm({ kind: 'archiveReport' })
                          }
                          className="inline-flex items-center gap-1 font-medium text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white whitespace-nowrap cursor-pointer"
                        >
                          <Lock className="h-3.5 w-3.5" />
                          Arsipkan
                        </button>
                      )
                    )}
                  </div>
                </div>
              </section>

              {/* Validation & Missing Field Reminder Banner */}
              <ReminderBanner
                validation={validation}
                entryCount={entries.length}
                onJumpToIssue={handleJumpToIssue}
              />

              {/* Main 2-Column Split: Dynamic Aircraft Table + Live Exact WhatsApp Preview */}
              <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
                <div className="xl:col-span-7 space-y-5 min-w-0">
                  <AircraftTable
                    entries={entries}
                    selectedEntryId={selectedEntryId}
                    editingEntryIds={editingEntryIds}
                    validation={validation}
                    isArchived={isArchived}
                    onSelectEntry={setSelectedEntryId}
                    onToggleEditEntry={handleToggleEditEntry}
                    onExpandAllEdit={handleExpandAllEdit}
                    onCollapseAllEdit={handleCollapseAllEdit}
                    onAddEntry={handleAddEntry}
                    onDuplicateEntry={handleDuplicateEntry}
                    onUpdateEntry={handleUpdateEntry}
                    onDeleteEntry={handleDeleteEntry}
                    onLoadSampleShift={handleLoadSampleShift}
                  />
                </div>

                <div className="xl:col-span-5 xl:sticky xl:top-20 min-w-0">
                  <ReportPreviewPanel
                    meta={meta}
                    entries={entries}
                    templates={templates}
                    validation={validation}
                    selectedEntryId={selectedEntryId}
                    whatsappPhone={settings.whatsappPhone}
                    onSelectEntry={setSelectedEntryId}
                    onOpenTemplateEditor={() => setActiveNav('templates')}
                  />
                </div>
              </div>
            </>
          )}

          {activeNav === 'templates' && (
            <TemplateEditorView
              templates={templates}
              meta={meta}
              entries={entries}
              isArchived={isArchived}
              onSaveTemplates={handleSaveTemplates}
              onUpdateMeta={handleMetaUpdate}
            />
          )}

          {activeNav === 'scripts' && (
            <ScriptExportView
              templates={templates}
              settings={settings}
              meta={meta}
            />
          )}

          {activeNav === 'history' && (
            <HistoryView
              reports={mergedHistory}
              activeReportId={activeReportId}
              onSelectReport={handleSelectReport}
              onCreateNewReport={handleCreateNewReport}
              onRequestDeleteReports={(reportsToDelete) =>
                setPendingConfirm({
                  kind: 'deleteReports',
                  reports: reportsToDelete,
                })
              }
            />
          )}

          {activeNav === 'sheets' && (
            <SheetsSettingsView
              isSignedIn={Boolean(user)}
              hasSheetsToken={hasSheetsToken}
              userEmail={user?.email ?? null}
              activeDateStr={meta.dateStr}
              settings={settings}
              availableTabs={availableTabs}
              busyAction={busyAction}
              statusMessage={statusMessage}
              onSignIn={handleGoogleSignIn}
              onUpdateSettings={handleUpdateSettings}
              onSaveAndTestAppsScript={handleSaveAndTestAppsScript}
              onOpenScriptExport={() => setActiveNav('scripts')}
              onRequestCreateSpreadsheet={(title) =>
                setPendingConfirm({ kind: 'createSheet', title })
              }
              onConnectExistingSpreadsheet={handleConnectExistingSpreadsheet}
              onRequestSyncToday={handleRequestSyncSheets}
              onDownloadCsv={handleDownloadCsv}
            />
          )}
        </main>
      </div>

      {/* Mandatory Confirmation Modal for Google Sheets Mutations & Archiving */}
      {confirmModalConfig && (
        <ConfirmModal
          open={Boolean(pendingConfirm)}
          title={confirmModalConfig.title}
          description={confirmModalConfig.description}
          details={confirmModalConfig.details}
          confirmLabel={confirmModalConfig.confirmLabel}
          variant={confirmModalConfig.variant}
          busy={busyAction !== null}
          onConfirm={executeConfirmedAction}
          onCancel={() => setPendingConfirm(null)}
        />
      )}
    </div>
  );
}
