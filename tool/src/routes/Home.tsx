import { GraduationCap, CheckSquare, Settings, ChevronRight, Cloud, CalendarClock, Moon, Users } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useMemo } from 'react';
import { useStore } from '../data/store';
import { COCKPIT } from '../data/serverSync';
import { toDateKey } from '../data/dates';
import TodayPanel from '../components/TodayPanel';
import InstallHinweis from '../components/InstallHinweis';
import Willkommen from './Willkommen';
import Tour, { TourKnopf, type TourSchritt } from '../components/Tour';
import { installierenAnstossen } from '../components/InstallHinweis';

const TOUR_START: TourSchritt[] = [
  { ziel: 'noten', titel: 'Noten', text: 'Deine Klassen und Kurse. Dort trägst du SoMi und Klausuren ein, schließt Quartale ab und überträgst nach WebUntis.' },
  { ziel: 'klassenarbeiten', titel: 'Klassenarbeiten', text: 'Termine planen und eine Frist für die Korrektur setzen. Die Korrektur erscheint dann als Aufgabe.' },
  { ziel: 'aufgaben', titel: 'Aufgaben', text: 'Deine ToDos mit Fälligkeit, damit nichts im Kopf bleiben muss.' },
  { ziel: 'installieren', titel: 'Als App installieren', text: 'Mit einem Symbol auf dem Startbildschirm öffnet sich das Notenbuch wie eine App, im eigenen Fenster und auch offline. „So geht’s“ zeigt die Schritte für dein Gerät. Die Tour macht danach hier weiter.',
    aktion: { text: 'Jetzt installieren', onClick: installierenAnstossen, pausieren: true } },
  { ziel: 'einstellungen', titel: 'Einstellungen', text: 'Abgleich zwischen Geräten über OneDrive, Backup und wie stark SoMi und Klausuren in die Zeugnisnote eingehen.' },
];
import { hatInhalt } from '../data/serverSync';

interface ModuleCardProps {
  icon: React.ReactNode;
  title: string;
  subtitle: string;
  onClick: () => void;
  badge?: React.ReactNode;
  tour?: string;
}

function ModuleCard({ icon, title, subtitle, onClick, badge, tour }: ModuleCardProps) {
  return (
    <button
      onClick={onClick} data-tour={tour}
      className="w-full flex items-center gap-4 p-5 rounded-2xl border bg-white/60 border-stone-200/60 text-stone-800 transition-all active:scale-[0.98] min-h-[80px]"
    >
      <div className="p-2.5 rounded-xl bg-stone-100 flex-shrink-0">{icon}</div>
      <div className="flex-1 text-left">
        <div className="font-medium font-display text-lg">{title}</div>
        <div className="text-xs text-stone-500 mt-0.5">{subtitle}</div>
      </div>
      {badge && <div className="flex-shrink-0">{badge}</div>}
      <ChevronRight size={18} className="text-stone-400 flex-shrink-0" />
    </button>
  );
}

export default function Home() {
  const navigate = useNavigate();
  const { classes, todos, videos, meditationSessions, plannedExams, yogaFlows, driveConfig, onedriveKonto, syncStatus, settings, feierabendLogs } = useStore();

  // Abschluss der Start-Tour: sagen, wo es weitergeht (jede Seite hat ihre eigene Tour)
  const startSchritte = useMemo<TourSchritt[]>(() => [...TOUR_START, classes.length ? {
    ziel: '', titel: 'Weiter in deiner Klasse',
    text: 'Jede Seite erklärt sich beim ersten Öffnen selbst. Öffne jetzt eine Klasse: Dort geht es weiter mit SoMi-Tag, Klausuren, Quartal und Zeugnisnoten.',
    aktion: { text: 'Zu meinen Klassen', onClick: () => navigate('/grades') },
  } : {
    ziel: '', titel: 'Als Nächstes: deine Klassen',
    text: 'Hol deine Kurse aus WebUntis, mit Schülerlisten und Klassenarbeiten. Danach erklärt die Klassenseite den Rest.',
    aktion: { text: 'Kurse aus WebUntis holen', onClick: () => navigate('/grades/webuntis-klassen') },
  }], [classes.length, navigate]);

  const leer = !hatInhalt({ classes, todos, videos, meditationSessions, plannedExams, feierabendLogs, yogaFlows });
  if (!COCKPIT && leer && !settings.willkommenErledigt) return <Willkommen />;
  const anrede = settings.lehrerName || (COCKPIT ? 'René' : '');

  const openTodos = todos.filter((t) => !t.done).length;

  return (
    <div className="space-y-3">
      <div className="mb-6 flex items-start justify-between">
        <div>
          <h1 className="text-3xl font-light tracking-tight text-stone-800 font-display">{anrede ? `Hallo ${anrede}` : 'Hallo'}</h1>
          <p className="text-stone-500 text-sm mt-1">Was möchtest du heute tun?</p>
        </div>
        <div className="flex items-center gap-2">
          {(driveConfig || onedriveKonto || COCKPIT) && (
            <div className={`w-2 h-2 rounded-full mt-1 ${
              syncStatus === 'idle' ? 'bg-emerald-400' :
              syncStatus === 'syncing' ? 'bg-amber-400 animate-pulse' :
              syncStatus === 'error' ? 'bg-red-400' : 'bg-stone-300'
            }`} title={syncStatus} />
          )}
          <TourKnopf id="start" />
          <button onClick={() => navigate('/settings')} data-tour="einstellungen" className="p-2 text-stone-400 min-h-[44px] min-w-[44px] flex items-center justify-center">
            {(driveConfig || onedriveKonto) && !COCKPIT ? <Cloud size={20} /> : <Settings size={20} />}
          </button>
        </div>
      </div>

      {!COCKPIT && <InstallHinweis />}
      <Tour id="start" schritte={startSchritte} />

      <TodayPanel />

      <ModuleCard
        icon={<GraduationCap size={22} className="text-stone-700" />}
        title="Noten"
        subtitle={`${classes.length} ${classes.length === 1 ? 'Klasse' : 'Klassen'}`}
        onClick={() => navigate('/grades')}
        tour="noten"
      />
      <ModuleCard
        icon={<CalendarClock size={22} className="text-stone-700" />}
        title="Klassenarbeiten"
        subtitle={`${plannedExams.filter((e) => e.date >= toDateKey()).length} anstehend`}
        onClick={() => navigate('/exams')}
        tour="klassenarbeiten"
      />
      <ModuleCard
        icon={<CheckSquare size={22} className="text-stone-700" />}
        title="Aufgaben"
        subtitle={`${openTodos} offen`}
        onClick={() => navigate('/todos')}
        tour="aufgaben"
        badge={openTodos > 0 ? (
          <div className="w-6 h-6 rounded-full bg-stone-800 text-stone-50 flex items-center justify-center text-xs font-medium">
            {openTodos > 99 ? '99+' : openTodos}
          </div>
        ) : undefined}
      />
      <ModuleCard
        icon={<Users size={22} className="text-stone-700" />}
        title="Klassenlehrer*in"
        subtitle="Kommt bald"
        onClick={() => navigate('/klassenlehrer')}
      />
      <ModuleCard
        icon={<Moon size={22} className="text-stone-700" />}
        title="Feierabend-Check"
        subtitle="Tag abschließen, morgen vorbereiten"
        onClick={() => navigate('/feierabend')}
      />
    </div>
  );
}
