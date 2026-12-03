import { create } from 'zustand';
import type { AppData, Class, Todo, Video, MeditationSession, DriveConfig, PlannedExam, FeierabendEntry, AppSettings, YogaFlow } from '../types';
import { loadAppData, saveAppData, loadDriveConfig, saveDriveConfig, clearDriveConfig, normalizeAppData, DEFAULT_SETTINGS } from './db';
import { syncToDrive, loadFromDrive } from './driveSync';
import { COCKPIT, holeVomServer, schreibeAufServer, hatInhalt } from './serverSync';
import {
  anmeldung as onedriveAnmeldung, rueckkehrVerarbeiten, holeAusOneDrive, schreibeInOneDrive, stillErneuern,
  abmelden as onedriveAbmelden, AnmeldungNoetig, ERSTABGLEICH,
} from './onedriveSync';

interface AppStore extends AppData {
  loading: boolean;
  driveConfig: DriveConfig | null;
  syncStatus: 'idle' | 'syncing' | 'error' | 'offline';
  pendingSync: boolean;
  onedriveKonto: string | null;      // angemeldetes Schulkonto (OneDrive-Abgleich), sonst null
  onedriveHinweis: string;           // '' | 'anmelden' | Fehlermeldung

  init: () => Promise<void>;
  setClasses: (classes: Class[]) => void;
  setTodos: (todos: Todo[]) => void;
  setVideos: (videos: Video[]) => void;
  setMeditationSessions: (sessions: MeditationSession[]) => void;
  setPlannedExams: (plannedExams: PlannedExam[]) => void;
  setFeierabendLogs: (logs: FeierabendEntry[]) => void;
  setYogaFlows: (flows: YogaFlow[]) => void;
  setSettings: (settings: AppSettings) => void;
  saveData: (data: Partial<AppData>) => Promise<void>;
  connectDrive: (config: DriveConfig) => Promise<void>;
  disconnectDrive: () => Promise<void>;
  syncNow: () => Promise<void>;
  disconnectOneDrive: () => void;
}

let syncTimeout: ReturnType<typeof setTimeout> | null = null;

export const useStore = create<AppStore>((set, get) => ({
  loading: true,
  version: 1,
  lastModified: new Date().toISOString(),
  classes: [],
  todos: [],
  videos: [],
  meditationSessions: [],
  plannedExams: [],
  feierabendLogs: [],
  yogaFlows: [],
  settings: DEFAULT_SETTINGS,
  driveConfig: null,
  syncStatus: 'idle',
  pendingSync: false,
  onedriveKonto: null,
  onedriveHinweis: '',

  init: async () => {
    const [data, driveConfig] = await Promise.all([loadAppData(), loadDriveConfig()]);
    if (COCKPIT) {
      // Der Server ist die Quelle. Lokal (IndexedDB) bleibt nur Zwischenspeicher für
      // den Fall, dass der Server gerade nicht erreichbar ist.
      set({ ...data, driveConfig: null });
      await get().syncNow();
      set({ loading: false });
      const nachholen = () => { if (document.visibilityState === 'visible') get().syncNow(); };
      document.addEventListener('visibilitychange', nachholen);
      window.addEventListener('online', nachholen);
      return;
    }
    const rueck = await rueckkehrVerarbeiten();
    set({ ...data, driveConfig: driveConfig ?? null, loading: false,
          onedriveKonto: onedriveAnmeldung()?.konto ?? null, onedriveHinweis: rueck.fehler ?? '' });

    if (onedriveAnmeldung()) {
      if (navigator.onLine) await get().syncNow();
      const nachholen = () => { if (document.visibilityState === 'visible') get().syncNow(); };
      document.addEventListener('visibilitychange', nachholen);
      window.addEventListener('online', nachholen);
    } else if (driveConfig?.accessToken && navigator.onLine) {
      get().syncNow();
    }
  },

  setClasses: (classes) => get().saveData({ classes }),
  setTodos: (todos) => get().saveData({ todos }),
  setVideos: (videos) => get().saveData({ videos }),
  setMeditationSessions: (sessions) => get().saveData({ meditationSessions: sessions }),
  setPlannedExams: (plannedExams) => get().saveData({ plannedExams }),
  setFeierabendLogs: (feierabendLogs) => get().saveData({ feierabendLogs }),
  setYogaFlows: (yogaFlows) => get().saveData({ yogaFlows }),
  setSettings: (settings) => get().saveData({ settings }),

  saveData: async (partial) => {
    const current = get();
    const updated: AppData = {
      version: current.version,
      lastModified: new Date().toISOString(),
      classes: partial.classes ?? current.classes,
      todos: partial.todos ?? current.todos,
      videos: partial.videos ?? current.videos,
      meditationSessions: partial.meditationSessions ?? current.meditationSessions,
      plannedExams: partial.plannedExams ?? current.plannedExams,
      feierabendLogs: partial.feierabendLogs ?? current.feierabendLogs,
      yogaFlows: partial.yogaFlows ?? current.yogaFlows,
      settings: partial.settings ?? current.settings,
    };
    set(updated);
    await saveAppData(updated);

    if (COCKPIT) {
      set({ pendingSync: true });
      if (syncTimeout) clearTimeout(syncTimeout);
      syncTimeout = setTimeout(() => get().syncNow(), 1500);
      return;
    }
    if (get().onedriveKonto) {
      set({ pendingSync: true });
      if (syncTimeout) clearTimeout(syncTimeout);
      syncTimeout = setTimeout(() => get().syncNow(), 2000);
      return;
    }
    if (get().driveConfig?.accessToken) {
      if (syncTimeout) clearTimeout(syncTimeout);
      syncTimeout = setTimeout(() => get().syncNow(), 5000);
    }
  },

  disconnectOneDrive: () => {
    onedriveAbmelden();
    set({ onedriveKonto: null, onedriveHinweis: '', syncStatus: 'idle' });
  },

  connectDrive: async (config) => {
    await saveDriveConfig(config);
    set({ driveConfig: config });
    get().syncNow();
  },

  disconnectDrive: async () => {
    await clearDriveConfig();
    set({ driveConfig: null, syncStatus: 'idle' });
  },

  syncNow: async () => {
    if (COCKPIT) {
      set({ syncStatus: 'syncing' });
      try {
        const lokal = aktuellerStand(get());
        const server = await holeVomServer();
        if (hatInhalt(lokal) && (!server || lokal.lastModified > server.lastModified)) {
          // Lokal neuer (auch nach einem Schließen vor dem Hochladen): hochladen.
          await schreibeAufServer(lokal);
        } else if (server && (server.lastModified > lokal.lastModified || !hatInhalt(lokal))) {
          // Server neuer, oder dieses Gerät ist leer: Ein leerer Stand ersetzt nie den Server.
          const neu = normalizeAppData(server);
          set(neu);
          await saveAppData(neu);
        }
        set({ syncStatus: 'idle', pendingSync: false });
      } catch {
        set({ syncStatus: navigator.onLine ? 'error' : 'offline' });
      }
      return;
    }
    if (get().onedriveKonto) {
      await onedriveAbgleich(get, set);
      return;
    }
    const { driveConfig } = get();
    if (!driveConfig?.accessToken || !navigator.onLine) {
      set({ syncStatus: 'offline' });
      return;
    }

    set({ syncStatus: 'syncing' });
    try {
      const remoteData = await loadFromDrive(driveConfig);
      const localData: AppData = {
        version: get().version,
        lastModified: get().lastModified,
        classes: get().classes,
        todos: get().todos,
        videos: get().videos,
        meditationSessions: get().meditationSessions,
        plannedExams: get().plannedExams,
        feierabendLogs: get().feierabendLogs,
        yogaFlows: get().yogaFlows,
        settings: get().settings,
      };

      if (remoteData && remoteData.lastModified > localData.lastModified) {
        const useRemote = window.confirm(
          `Die Drive-Daten sind neuer (${new Date(remoteData.lastModified).toLocaleString('de-DE')}).\n` +
          `Lokale Daten: ${new Date(localData.lastModified).toLocaleString('de-DE')}\n\n` +
          `Drive-Version übernehmen?`
        );
        if (useRemote) {
          const normalized = normalizeAppData(remoteData);
          set(normalized);
          await saveAppData(normalized);
        } else {
          await syncToDrive(driveConfig, localData);
        }
      } else {
        await syncToDrive(driveConfig, localData);
      }
      set({ syncStatus: 'idle' });
    } catch {
      set({ syncStatus: 'error' });
    }
  },
}));

function aktuellerStand(s: AppStore): AppData {
  return {
    version: s.version,
    lastModified: s.lastModified,
    classes: s.classes,
    todos: s.todos,
    videos: s.videos,
    meditationSessions: s.meditationSessions,
    plannedExams: s.plannedExams,
    feierabendLogs: s.feierabendLogs,
    yogaFlows: s.yogaFlows,
    settings: s.settings,
  };
}

type Get = () => AppStore;
type Set = (teil: Partial<AppStore>) => void;

/** Abgleich mit der Datei im OneDrive: der neuere Stand (lastModified) gewinnt, ein leerer nie. */
async function onedriveAbgleich(get: Get, set: Set, versuch = 0): Promise<void> {
  if (!navigator.onLine) { set({ syncStatus: 'offline' }); return; }
  set({ syncStatus: 'syncing' });
  try {
    const lokal = aktuellerStand(get());
    const remote = await holeAusOneDrive();
    let nehmeRemote = !!remote && (remote.daten.lastModified > lokal.lastModified || !hatInhalt(lokal));
    const erst = sessionStorage.getItem(ERSTABGLEICH);
    sessionStorage.removeItem(ERSTABGLEICH);
    if (erst && remote && hatInhalt(lokal) && hatInhalt(remote.daten) && remote.daten.lastModified !== lokal.lastModified) {
      // Erste Verbindung dieses Geräts, und beide Seiten haben Daten: nicht still entscheiden.
      nehmeRemote = window.confirm(
        `Im OneDrive liegt schon ein Notenbuch (Stand ${new Date(remote.daten.lastModified).toLocaleString('de-DE')}, ` +
        `${remote.daten.classes?.length ?? 0} Klassen).\nAuf diesem Gerät: Stand ${new Date(lokal.lastModified).toLocaleString('de-DE')}, ` +
        `${lokal.classes.length} Klassen.\n\nOK: den Stand aus OneDrive übernehmen (dieses Gerät wird ersetzt).\n` +
        `Abbrechen: den Stand dieses Geräts nach OneDrive hochladen.`);
      if (!nehmeRemote) lokal.lastModified = new Date().toISOString();
    }
    if (remote && nehmeRemote) {
      const neu = normalizeAppData(remote.daten);
      set(neu);
      await saveAppData(neu);
    } else if (hatInhalt(lokal) && (!remote || lokal.lastModified !== remote.daten.lastModified)) {
      if (lokal.lastModified !== get().lastModified) { set({ lastModified: lokal.lastModified }); await saveAppData(lokal); }
      const ergebnis = await schreibeInOneDrive(lokal, remote?.eTag ?? null);
      if (ergebnis === 'konflikt') {
        // Ein anderes Gerät hat zwischendurch geschrieben: neu lesen und noch einmal entscheiden.
        if (versuch < 2) return onedriveAbgleich(get, set, versuch + 1);
        throw new Error('OneDrive-Datei wurde gleichzeitig geändert');
      }
    }
    const leerBeideSeiten = !hatInhalt(lokal) && (!remote || !hatInhalt(remote.daten));   // auch: Datei da, aber ohne Klassen
    set({ syncStatus: 'idle', pendingSync: false,
          onedriveHinweis: leerBeideSeiten ? `Im OneDrive von ${get().onedriveKonto ?? 'diesem Konto'} liegt noch kein Notenbuch mit Klassen. `
            + 'Auf dem anderen Gerät zuerst unter Einstellungen „Mit OneDrive verbinden“.' : '' });
  } catch (e) {
    if (e instanceof AnmeldungNoetig) {
      if (await stillErneuern()) return;          // kurze Weiterleitung zur Microsoft-Anmeldung
      set({ syncStatus: 'error', onedriveHinweis: 'anmelden' });
      return;
    }
    set({ syncStatus: navigator.onLine ? 'error' : 'offline', onedriveHinweis: e instanceof Error ? e.message : String(e) });
  }
}
