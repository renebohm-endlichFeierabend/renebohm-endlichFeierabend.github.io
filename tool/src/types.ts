export interface Grade {
  id: string;
  value: number;
  label: string;
  date: string;
  termKey: string;
  weight?: number; // Gewicht im SoMi-Schnitt, Standard 1; Unterrichtsbeobachtung 0.5
}

export interface Student {
  id: string;
  name: string;
  somiGrades: Grade[];
  examGrades: Grade[];
  notes?: string;
  observations?: Observation[];
  /** Entschiedene SoMi-Quartalsnoten (Quartal 1 bzw. 3), Schlüssel = termKey des Halbjahres.
   *  Gesetzt beim Abschließen des Quartals oder beim Übertragen der SoMi-Quartalsnote nach WebUntis. */
  quartalsnoten?: Record<string, Quartalsnote>;
  /** Entschiedene Zeugnisnote je Halbjahr (termKey), seit 2026-12-01. schnitt = Vorschlagswert beim Festlegen. */
  zeugnisnoten?: Record<string, Quartalsnote>;
}

export interface Quartalsnote {
  note: string;          // entschiedene Note, z. B. „2-“
  schnitt: number | null; // berechneter SoMi-Schnitt zum Zeitpunkt der Entscheidung
  datum: string;         // ISO-Zeitpunkt der Entscheidung
}

export interface Observation {
  id: string;
  date: string; // YYYY-MM-DD
  text: string;
  tag: 'positiv' | 'neutral' | 'hinweis';
}

export interface SomiArt {
  name: string;    // z. B. „Test“; Noten zählen dazu, wenn ihre Bezeichnung so beginnt
  gewicht: number; // Schieberegler 0–100, relativ zu den anderen Arten des Kurses
}

export interface Class {
  id: string;
  name: string;
  students: Student[];
  createdAt: number;
  somiArten?: SomiArt[]; // fehlt = noch nicht eingerichtet (alle SoMi-Noten zählen gleich)
  /** Ende des ersten Quartals je Halbjahr (termKey → ISO-Zeitpunkt oder Datum JJJJ-MM-TT, einschließlich).
   *  Automatisch gesetzt, wenn die SoMi-Quartalsnote übertragen wird; von Hand änderbar. Fehlt es,
   *  zählt alles zum ersten Quartal des Halbjahres. */
  quartalsende?: Record<string, string>;
  /** Beispielklasse aus der Einführung (erfundene Namen), mit einem Tipp löschbar. */
  beispiel?: boolean;
}

export interface Todo {
  id: string;
  text: string;
  category: 'school' | 'business';   // 'business' wird als „Privat“ angezeigt (seit 2026-12-04), Wert bleibt wegen gespeicherter Daten
  priority: 'high' | 'medium' | 'low';
  dueDate: string | null;
  withReminder: boolean;
  done: boolean;
  doneAt: number | null;
  createdAt: number;
  source?: string;
}

export interface Video {
  id: string;
  url: string;
  title: string;
  category: 'yoga' | 'meditation' | 'andere';
  thumbnail?: string;
  duration?: string;
  notes?: string;
  watchedCount: number;
  lastWatched?: number;
  addedAt: number;
}

export interface MeditationSession {
  id: string;
  durationSeconds: number;
  type: 'silent' | 'guided';
  intervalBells?: number[];
  startedAt: number;
  completedAt: number | null;
  notes?: string;
}

export interface PlannedExam {
  id: string;
  classId: string;
  title: string;
  date: string; // YYYY-MM-DD, Termin der Arbeit
  correctionDue: string | null; // YYYY-MM-DD
  todoId?: string; // verknüpfte Korrektur-Aufgabe
}

export interface FeierabendEntry {
  id: string;
  date: string; // YYYY-MM-DD
  highlight: string;
  note: string;
  tomorrowTodoIds: string[];
}

export interface YogaUebung {
  id: string;
  block: string;
  name: string;
  sanskrit: string;
  sekunden: number; // Grunddauer der Haltung (je Seite, wenn beidseitig)
  beidseitig: boolean;
  standard: boolean; // im Grund-Flow vorausgewählt
  anleitung: string;
  bild: string; // relativ zur App, z. B. yoga/tadasana.webp
  quelle: { urheber: string; lizenz: string; lizenzUrl: string; seite: string };
}

export interface YogaFlow {
  id: string;
  name: string;
  uebungen: string[]; // ausgewählte Übungs-IDs
  tempo: 'kurz' | 'normal' | 'lang';
  erstellt: number;
  zuletzt?: number;
}

export interface AppSettings {
  somiWeight: number; // Anteil SoMi an der Zeugnisnote, 0–100
  lehrerName?: string; // Anrede auf der Startseite („Hallo …“), aus der Einführung
  willkommenErledigt?: boolean; // Einführung beim ersten Öffnen abgeschlossen oder übersprungen
}

export interface AppData {
  version: number;
  lastModified: string;
  classes: Class[];
  todos: Todo[];
  videos: Video[];
  meditationSessions: MeditationSession[];
  plannedExams: PlannedExam[];
  feierabendLogs: FeierabendEntry[];
  yogaFlows: YogaFlow[];
  settings: AppSettings;
}

export interface DriveConfig {
  clientId: string;
  accessToken?: string;
  tokenExpiry?: number;
  userEmail?: string;
  fileId?: string;
}
