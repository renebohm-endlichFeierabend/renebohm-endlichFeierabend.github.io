import { useMemo, useState } from 'react';
import { MessageCircle, FileText, Plus, Trash2, ChevronRight, BarChart3, Upload, Copy, Lock, Award } from 'lucide-react';
import { istOberstufe, mitPunkten } from './ZeugnisAbschluss';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import Header from '../../components/Header';
import { useStore } from '../../data/store';
import { getCurrentSchoolYear, getCurrentTerm, getTermData, formatGrade, gradeColorClass, roundToGrade } from './gradeUtils';
import { quartalsnote, zeitraumName, somiQuartale } from './somi';
import { leseNamensliste, schuelerAus } from '../../data/klassenvorlagen';
import Tour, { TourKnopf, type TourSchritt } from '../../components/Tour';
import { COCKPIT } from '../../data/serverSync';
import { anmelden as onedriveAnmelden, ONEDRIVE_EINGERICHTET } from '../../data/onedriveSync';

const TOUR_KLASSE: TourSchritt[] = [
  { ziel: 'halbjahr', titel: 'Halbjahr', text: 'Jede Note gehört zu einem Halbjahr. Hier wechselst du zwischen den Halbjahren; neue Noten landen im gewählten.' },
  { ziel: 'somi-arten', titel: 'Sonstige Leistungen', text: 'Lege fest, welche Arten es in diesem Kurs gibt (Mitarbeit, Test, Video …) und wie stark sie im SoMi-Schnitt zählen, z. B. Mitarbeit 60 % und Test 40 %. Über „Gewichtung ändern“ jederzeit anpassbar. Ohne Einstellung zählt jede SoMi-Note gleich.' },
  { ziel: 'somi-tag', titel: 'SoMi-Tag', text: 'Nach der Stunde: Bezeichnung wählen, dann alle nacheinander mit einem Tipp bewerten. Wer gefehlt hat, wird übersprungen.' },
  { ziel: 'klausur', titel: 'Klausur', text: 'Die Noten einer Klassenarbeit oder Klausur für alle auf einmal eintragen, auch mit Zwischennoten wie 2,4.' },
  { ziel: 'quartal', titel: 'Quartal abschließen', text: 'Am Quartalsende entscheidest du je Kind die SoMi-Quartalsnote; vorgeschlagen wird die nächste Notenstufe. Noten danach zählen zum nächsten Quartal.' },
  { ziel: 'zeugnis', titel: 'Zeugnisnoten', text: 'Am Halbjahresende: Vorschlag aus SoMi und Klassenarbeiten, du entscheidest je Kind die Zeugnisnote. In der Oberstufe mit Tendenz und Punkten.' },
  { ziel: 'statistik', titel: 'Statistik', text: 'Notenspiegel und Schnitt je Klausur, zum Beispiel für die Genehmigung einer Klassenarbeit.' },
  { ziel: 'webuntis', titel: 'Nach WebUntis', text: 'Noten mit einem Tipp in WebUntis eintragen, nach Anmeldung mit deinem WebUntis-Konto. Der WebUntis-Code ist der Weg über ein Lesezeichen direkt in WebUntis.' },
  { ziel: 'schueler', titel: 'Einzelne Kinder', text: 'Antippen zeigt alle Noten, Beobachtungen und Notizen. Rechts steht der Vorschlag für die Zeugnisnote aus SoMi und Klassenarbeiten.' },
  { ziel: 'hinzufuegen', titel: 'Kinder ergänzen', text: 'Einzeln oder als Liste einfügen, eine Person je Zeile. Mit „Aus WebUntis“ in der Klassenliste lässt sich die Liste auch später abgleichen.' },
];

// Abschluss der Klassen-Tour (öffentliche Fassung): OneDrive anbieten, sobald es eingerichtet ist, sonst an das Backup erinnern.
const ABSCHLUSS_ONEDRIVE: TourSchritt = {
  ziel: '', titel: 'Geschafft! Noch ein Tipp',
  text: 'Verbinde das Notenbuch mit deinem Schul-OneDrive. Dann hast du auf Handy, PC und iPad denselben Stand, und deine Noten sind gesichert, falls ein Gerät verloren geht.',
  aktion: { text: 'Mit Schulkonto verbinden', onClick: () => onedriveAnmelden(false) },
};
const ABSCHLUSS_BACKUP: TourSchritt = {
  ziel: '', titel: 'Geschafft! Noch ein Tipp',
  text: 'Deine Noten liegen nur auf diesem Gerät. Sichere sie ab und zu unter Einstellungen → Backup → Exportieren.',
};

export default function ClassOverview() {
  const { classId } = useParams<{ classId: string }>();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { classes, setClasses, settings, onedriveKonto } = useStore();
  const tourSchritte = useMemo(() => COCKPIT || onedriveKonto ? TOUR_KLASSE
    : [...TOUR_KLASSE, ONEDRIVE_EINGERICHTET ? ABSCHLUSS_ONEDRIVE : ABSCHLUSS_BACKUP], [onedriveKonto]);

  const cls = classes.find((c) => c.id === classId);
  const [showAddStudent, setShowAddStudent] = useState(false);
  const [studentName, setStudentName] = useState('');

  if (!cls) { navigate('/grades'); return null; }

  const defaultTermKey = `${getCurrentSchoolYear()}-${getCurrentTerm()}`;
  const activeTermKey = searchParams.get('term') ?? defaultTermKey;

  const allTermKeys = new Set([activeTermKey]);
  cls.students.forEach((s) => {
    [...(s.somiGrades ?? []), ...(s.examGrades ?? [])].forEach((g) => {
      if (g.termKey) allTermKeys.add(g.termKey);
    });
  });
  const sortedTerms = Array.from(allTermKeys).sort().reverse();

  // Ein Name oder eine ganze Liste (eine Person je Zeile, z. B. aus Excel), siehe leseNamensliste.
  const neueNamen = leseNamensliste(studentName);
  const addStudent = () => {
    if (!neueNamen.length) return;
    const vorhanden = new Set(cls.students.map((s) => s.name.toLowerCase()));
    const neue = schuelerAus(neueNamen.filter((n) => !vorhanden.has(n.toLowerCase())));
    setClasses(classes.map((c) => c.id === cls.id
      ? { ...c, students: [...c.students, ...neue].sort((a, b) => a.name.localeCompare(b.name, 'de')) } : c));
    setStudentName('');
    setShowAddStudent(false);
  };

  const deleteStudent = (sid: string) => {
    if (confirm('Schüler wirklich löschen?')) {
      setClasses(classes.map((c) => c.id === cls.id ? { ...c, students: c.students.filter((s) => s.id !== sid) } : c));
    }
  };

  const setTerm = (tk: string) => setSearchParams({ term: tk });

  return (
    <div>
      <Header
        title={cls.name}
        subtitle={`${cls.students.length} Schüler`}
        onBack={() => navigate('/grades')}
        action={<TourKnopf id="klasse" />}
      />
      <Tour id="klasse" schritte={tourSchritte} />

      {cls.beispiel && (
        <div className="mb-4 p-3 rounded-xl bg-amber-50 border border-amber-200 text-sm text-amber-900 flex items-start gap-3">
          <div className="flex-1">Das ist eine <b>Beispielklasse</b> mit erfundenen Namen. Probier alles aus, es geht nichts kaputt.</div>
          <button onClick={() => { if (confirm('Beispielklasse löschen?')) { setClasses(classes.filter((c) => c.id !== cls.id)); navigate('/grades'); } }}
            className="text-xs underline flex-shrink-0 min-h-[32px]">Löschen</button>
        </div>
      )}

      <div className="mb-4" data-tour="halbjahr">
        <label className="block text-xs uppercase tracking-wider text-stone-500 mb-2">Halbjahr</label>
        <div className="flex gap-2 overflow-x-auto pb-1">
          {sortedTerms.map((tk) => {
            const parts = tk.split('-');
            const year = parts[0];
            const term = parts[1];
            const isActive = tk === activeTermKey;
            return (
              <button
                key={tk}
                onClick={() => setTerm(tk)}
                className={`flex-shrink-0 px-4 py-2 rounded-full text-xs font-medium min-h-[36px] ${
                  isActive ? 'bg-stone-800 text-stone-50' : 'bg-white border border-stone-200 text-stone-600'
                }`}
              >
                {year} · {term}. HJ
              </button>
            );
          })}
        </div>
      </div>

      {cls.students.length > 0 && !cls.somiArten && (
        <button onClick={() => navigate(`/grades/${cls.id}/somi`)} data-tour="somi-arten"
          className="w-full text-left p-4 mb-4 rounded-2xl bg-amber-50 border border-amber-200 text-amber-900">
          <div className="text-sm font-medium">Sonstige Leistungen festlegen</div>
          <div className="text-xs mt-1">Welche Arten gibt es in diesem Kurs (Test, Mitarbeit, Video …) und wie stark zählen sie im SoMi-Schnitt?</div>
        </button>
      )}

      {cls.students.length > 0 && (
        <div className="grid grid-cols-2 gap-2 mb-4">
          <button
            onClick={() => navigate(`/grades/${cls.id}/quick-somi?term=${activeTermKey}`)} data-tour="somi-tag"
            className="flex flex-col items-center gap-1 p-4 bg-stone-800 text-stone-50 rounded-2xl min-h-[72px]"
          >
            <MessageCircle size={20} />
            <span className="text-xs font-medium">SoMi-Tag</span>
          </button>
          <button
            onClick={() => navigate(`/grades/${cls.id}/add-exam?term=${activeTermKey}`)} data-tour="klausur"
            className="flex flex-col items-center gap-1 p-4 bg-white border border-stone-300 text-stone-700 rounded-2xl min-h-[72px]"
          >
            <FileText size={20} />
            <span className="text-xs font-medium">Klausur</span>
          </button>
        </div>
      )}

      {cls.students.length > 0 && (
        <button
          onClick={() => navigate(`/grades/${cls.id}/quartal?term=${activeTermKey}`)} data-tour="quartal"
          className="w-full flex items-center justify-center gap-2 p-3 mb-2 bg-white border border-stone-200 text-stone-700 rounded-2xl min-h-[48px]"
        >
          <Lock size={16} /><span className="text-xs font-medium">
            {cls.students.some((st) => quartalsnote(st, activeTermKey)) ? `${zeitraumName(activeTermKey, 'q1')}: Noten ansehen/ändern` : `${zeitraumName(activeTermKey, 'q1')} abschließen`}
          </span>
        </button>
      )}

      {cls.students.length > 0 && (
        <button
          onClick={() => navigate(`/grades/${cls.id}/zeugnis?term=${activeTermKey}`)} data-tour="zeugnis"
          className="w-full flex items-center justify-center gap-2 p-3 mb-2 bg-white border border-stone-200 text-stone-700 rounded-2xl min-h-[48px]"
        >
          <Award size={16} /><span className="text-xs font-medium">
            {cls.students.some((st) => st.zeugnisnoten?.[activeTermKey]) ? 'Zeugnisnoten ansehen/ändern' : 'Zeugnisnoten festlegen'}
          </span>
        </button>
      )}

      {cls.students.length > 0 && (
        <button
          onClick={() => navigate(`/grades/${cls.id}/stats?term=${activeTermKey}`)} data-tour="statistik"
          className="w-full flex items-center justify-center gap-2 p-3 mb-4 bg-white border border-stone-200 text-stone-700 rounded-2xl min-h-[48px]"
        >
          <BarChart3 size={16} /><span className="text-xs font-medium">Statistik &amp; Notenspiegel</span>
        </button>
      )}

      {cls.somiArten && cls.somiArten.length > 0 && (
        <button onClick={() => navigate(`/grades/${cls.id}/somi`)} data-tour="somi-arten" className="w-full text-xs text-stone-500 mb-3 underline-offset-2 hover:underline">
          SoMi: {cls.somiArten.map((a) => a.name).join(', ')} · Gewichtung ändern
        </button>
      )}

      {cls.students.length > 0 && (
        <div className="grid grid-cols-2 gap-2 mb-4" data-tour="webuntis">
          {(
            <button
              onClick={() => navigate(`/grades/${cls.id}/webuntis?term=${activeTermKey}`)}
              className="flex items-center justify-center gap-2 p-3 bg-white border border-stone-200 text-stone-700 rounded-2xl min-h-[48px]"
            >
              <Upload size={16} /><span className="text-xs font-medium">Nach WebUntis</span>
            </button>
          )}
          <button
            onClick={() => navigate(`/grades/${cls.id}/webuntis-code?term=${activeTermKey}`)}
            className="flex items-center justify-center gap-2 p-3 bg-white border border-stone-200 text-stone-700 rounded-2xl min-h-[48px]"
          >
            <Copy size={16} /><span className="text-xs font-medium">WebUntis-Code</span>
          </button>
        </div>
      )}

      <div className="space-y-2 mb-4">
        {cls.students.length === 0 && !showAddStudent && (
          <div className="text-center py-12 text-stone-400">
            <p className="text-sm">Noch keine Schülerinnen und Schüler</p>
            <div className="flex flex-col gap-2 mt-4 max-w-xs mx-auto">
              <button onClick={() => navigate(`/grades/import?klasse=${cls.id}`)}
                className="py-2.5 rounded-xl bg-stone-800 text-stone-50 text-sm font-medium min-h-[44px]">Aus WebUntis holen</button>
              <button onClick={() => setShowAddStudent(true)}
                className="py-2.5 rounded-xl bg-white border border-stone-300 text-stone-700 text-sm min-h-[44px]">Namen eintippen oder als Liste einfügen</button>
            </div>
          </div>
        )}
        {cls.students.map((student, nr) => {
          const data = getTermData(student, activeTermKey, settings.somiWeight, cls.somiArten);
          const qn = quartalsnote(student, activeTermKey);
          return (
            <div key={student.id} data-tour={nr === 0 ? 'schueler' : undefined} className="flex items-center gap-2 p-4 bg-white/60 rounded-2xl border border-stone-200/60">
              <button
                onClick={() => navigate(`/grades/${cls.id}/student/${student.id}?term=${activeTermKey}`)}
                className="flex-1 flex items-center gap-3 text-left min-w-0 min-h-[44px]"
              >
                <div className="flex-1 min-w-0">
                  <div className="font-medium text-stone-800 truncate">{student.name}</div>
                  <div className="text-xs text-stone-500 flex flex-wrap gap-x-2">
                    <span className="whitespace-nowrap">SoMi: {formatGrade(data.somiAvg)}</span>
                    {qn && <span className="whitespace-nowrap text-stone-700 font-medium">· {zeitraumName(activeTermKey, 'q1').replace('Quartal ', 'Q')}: {qn.note}</span>}
                    <span className="whitespace-nowrap">· Kl: {formatGrade(data.examAvg)}</span>
                    {student.zeugnisnoten?.[activeTermKey] && <span className="whitespace-nowrap text-stone-800 font-medium">· Zeugnis: {mitPunkten(student.zeugnisnoten[activeTermKey].note, istOberstufe(cls))}</span>}
                  </div>
                  {somiQuartale(student, cls, activeTermKey).filter((q) => !(qn && q.zeitraum === 'q1')).length > 0 && (
                    <div className="text-xs text-cyan-700 flex flex-wrap gap-x-2" aria-label="SoMi-Quartalsnoten">
                      {somiQuartale(student, cls, activeTermKey).filter((q) => !(qn && q.zeitraum === 'q1')).map((q) => (
                        <span key={q.zeitraum}>SoMi {q.name.replace('Quartal ', 'Q')}: {formatGrade(q.wert)} ({q.stufe})</span>
                      ))}
                    </div>
                  )}
                </div>
                {data.finalGrade !== null && (
                  <div className={`px-3 py-2 rounded-xl flex-shrink-0 ${gradeColorClass(data.finalGrade)}`}>
                    <div className="text-lg font-medium leading-none font-display">{formatGrade(data.finalGrade)}</div>
                    <div className="text-[9px] uppercase tracking-wider mt-0.5">Vorschlag {roundToGrade(data.finalGrade)}</div>
                  </div>
                )}
                <ChevronRight size={14} className="text-stone-400 flex-shrink-0" />
              </button>
              <button
                onClick={() => deleteStudent(student.id)}
                className="p-2 text-stone-400 min-h-[44px] min-w-[44px] flex items-center justify-center"
              >
                <Trash2 size={15} />
              </button>
            </div>
          );
        })}
      </div>

      {showAddStudent ? (
        <div className="p-4 bg-white rounded-2xl border border-stone-300 space-y-3">
          <textarea
            autoFocus
            rows={3}
            value={studentName}
            onChange={(e) => setStudentName(e.target.value)}
            placeholder={'Name, oder mehrere: eine Person je Zeile\n(z. B. aus Excel oder WebUntis kopiert)'}
            className="w-full px-3 py-2 bg-stone-50 rounded-lg border border-stone-200 focus:outline-none focus:border-stone-400 text-sm"
          />
          {neueNamen.length > 1 && <p className="text-xs text-stone-500">{neueNamen.length} Namen erkannt</p>}
          <div className="flex gap-2">
            <button onClick={addStudent} disabled={!neueNamen.length} className="flex-1 py-2 bg-stone-800 text-stone-50 rounded-lg font-medium text-sm disabled:opacity-40">
              {neueNamen.length > 1 ? `${neueNamen.length} hinzufügen` : 'Hinzufügen'}
            </button>
            <button onClick={() => { setShowAddStudent(false); setStudentName(''); }} className="px-4 py-2 text-stone-500 text-sm">
              Abbrechen
            </button>
          </div>
        </div>
      ) : (
        <button
          onClick={() => setShowAddStudent(true)} data-tour="hinzufuegen"
          className="w-full flex items-center justify-center gap-2 py-3 border-2 border-dashed border-stone-300 rounded-2xl text-stone-500 min-h-[52px]"
        >
          <Plus size={18} /><span className="text-sm font-medium">Schüler hinzufügen</span>
        </button>
      )}
    </div>
  );
}
