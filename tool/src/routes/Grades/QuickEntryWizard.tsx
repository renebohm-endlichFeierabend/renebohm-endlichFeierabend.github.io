import { useState } from 'react';
import { X, SkipForward, Check } from 'lucide-react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useStore } from '../../data/store';
import { getCurrentSchoolYear, getCurrentTerm, GRADE_BUTTONS, btnGradeColor } from './gradeUtils';
import type { Grade } from '../../types';
import Tour, { TourKnopf, type TourSchritt } from '../../components/Tour';

const TOUR_SOMI_START: TourSchritt[] = [
  { ziel: 'bezeichnung', titel: 'Wofür ist die Note?', text: 'Zum Beispiel „Mitarbeit“ oder „Test Bruchrechnung“. Die Bezeichnung entscheidet, zu welcher SoMi-Art die Note zählt.' },
  { ziel: 'arten', titel: 'Deine SoMi-Arten', text: 'Ein Tipp setzt die Bezeichnung passend zu den Arten, die du für diesen Kurs festgelegt hast.' },
  { ziel: 'beobachtung', titel: 'Beobachtung', text: 'Für einen kurzen Eindruck aus der Stunde: Die Note zählt nur halb.' },
  { ziel: 'los', titel: 'Los geht’s', text: 'Danach kommen alle nacheinander, ein Tipp je Note.' },
];
const TOUR_KLAUSUR_START: TourSchritt[] = [
  { ziel: 'bezeichnung', titel: 'Name der Klausur', text: 'Zum Beispiel „1. Klassenarbeit“. Unter diesem Namen erscheint sie in Statistik und Notenspiegel.' },
  { ziel: 'los', titel: 'Los geht’s', text: 'Danach kommen alle nacheinander. Wer gefehlt hat, einfach überspringen.' },
];
const TOUR_EINGABE: TourSchritt[] = [
  { ziel: 'fortschritt', titel: 'Wer ist dran?', text: 'Oben siehst du, wie viele schon bewertet sind.' },
  { ziel: 'noten', titel: 'Note antippen', text: 'Ein Tipp trägt die Note ein und springt zum nächsten Kind. Plus und Minus sind eigene Knöpfe.' },
  { ziel: 'eigene', titel: 'Zwischennoten', text: 'Für Klausuren auch genaue Werte wie 2,4 eintippen.' },
  { ziel: 'weiter', titel: 'Zurück und Überspringen', text: 'Wer gefehlt hat, überspringst du. Nach dem letzten Kind wird alles gespeichert; das X oben bricht ab, ohne zu speichern.' },
];

interface QuickEntryWizardProps {
  type: 'somi' | 'exam';
}

export default function QuickEntryWizard({ type }: QuickEntryWizardProps) {
  const { classId } = useParams<{ classId: string }>();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { classes, setClasses } = useStore();

  const cls = classes.find((c) => c.id === classId);
  const [step, setStep] = useState<'label' | 'grading'>('label');
  const [label, setLabel] = useState('');
  const [currentIndex, setCurrentIndex] = useState(0);
  const [entered, setEntered] = useState<Record<string, number>>({});
  const [customGrade, setCustomGrade] = useState('');
  const [beobachtung, setBeobachtung] = useState(false);

  if (!cls) { navigate(`/grades/${classId}`); return null; }

  const isExam = type === 'exam';
  const termKey = searchParams.get('term') ?? `${getCurrentSchoolYear()}-${getCurrentTerm()}`;
  const students = cls.students;
  const currentStudent = students[currentIndex];
  const isLast = currentIndex === students.length - 1;
  const progress = students.length > 0 ? ((currentIndex + 1) / students.length) * 100 : 0;

  const selectGrade = (value: number) => {
    const updated = { ...entered, [currentStudent.id]: value };
    setEntered(updated);
    setCustomGrade('');
    if (isLast) finishEntry(updated);
    else setCurrentIndex(currentIndex + 1);
  };

  const skip = () => {
    if (isLast) finishEntry(entered);
    else setCurrentIndex(currentIndex + 1);
  };

  const back = () => {
    if (currentIndex > 0) setCurrentIndex(currentIndex - 1);
  };

  const finishEntry = (gradesMap: Record<string, number>) => {
    const date = new Date().toISOString();
    const field = isExam ? 'examGrades' : 'somiGrades';
    const defaultLabel = isExam ? 'Klausur' : 'Mündlich';
    const updated = classes.map((c) => {
      if (c.id !== cls.id) return c;
      return {
        ...c,
        students: c.students.map((s) => {
          if (gradesMap[s.id] === undefined) return s;
          const newGrade: Grade = {
            id: `${Date.now()}-${s.id}`,
            value: gradesMap[s.id],
            label: label.trim() || defaultLabel,
            date,
            termKey,
            ...(beobachtung && !isExam ? { weight: 0.5 } : {}),
          };
          return { ...s, [field]: [newGrade, ...(s[field] ?? [])] };
        }),
      };
    });
    setClasses(updated);
    navigate(`/grades/${classId}?term=${termKey}`);
  };

  const cancel = () => {
    if (Object.keys(entered).length > 0 && !confirm('Eingabe abbrechen?')) return;
    navigate(`/grades/${classId}?term=${termKey}`);
  };

  if (step === 'label') {
    return (
      <div>
        <div className="flex items-center gap-3 mb-6">
          <button onClick={() => navigate(`/grades/${classId}?term=${termKey}`)} className="p-2 -ml-2 text-stone-600 min-h-[44px] min-w-[44px] flex items-center justify-center">
            <X size={20} />
          </button>
          <h2 className="text-2xl font-light text-stone-800 font-display flex-1">
            {isExam ? 'Klausur eintragen' : 'SoMi-Tagesnote'}
          </h2>
          <TourKnopf id={isExam ? 'klausur-start' : 'somi-start'} />
        </div>
        <Tour id={isExam ? 'klausur-start' : 'somi-start'} schritte={isExam ? TOUR_KLAUSUR_START : TOUR_SOMI_START} />
        <div className="p-5 bg-white/60 rounded-2xl border border-stone-200/60 mb-4" data-tour="bezeichnung">
          <label className="block text-xs uppercase tracking-wider text-stone-500 mb-2">Bezeichnung</label>
          <input
            type="text"
            autoFocus
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && label.trim() && setStep('grading')}
            placeholder={isExam ? 'z.B. Klausur 1' : 'z.B. Stunde 15.11.'}
            className="w-full px-3 py-3 bg-stone-50 rounded-lg border border-stone-200 focus:outline-none focus:border-stone-400"
          />
          <p className="text-xs text-stone-500 mt-3">
            {isExam
              ? 'Schüler die gefehlt haben einfach überspringen'
              : `Wird für alle ${students.length} Schüler verwendet`}
          </p>
          {!isExam && cls.somiArten && cls.somiArten.length > 0 && (
            <div className="flex flex-wrap gap-2 mt-3" data-tour="arten">
              {cls.somiArten.map((a) => (
                <button key={a.name} type="button" onClick={() => setLabel(a.name)}
                  className={`px-3 py-1.5 rounded-full text-sm border min-h-[36px] ${label.trim() === a.name ? 'bg-stone-800 text-stone-50 border-stone-800' : 'bg-white text-stone-600 border-stone-300'}`}>
                  {a.name}
                </button>
              ))}
            </div>
          )}
          {!isExam && (
            <label className="flex items-center gap-3 mt-4 text-sm text-stone-700 min-h-[44px]" data-tour="beobachtung">
              <input type="checkbox" checked={beobachtung} onChange={(e) => setBeobachtung(e.target.checked)} className="w-5 h-5" />
              <span>Beobachtung aus dem Unterricht <span className="text-stone-500">(zählt halb)</span></span>
            </label>
          )}
        </div>
        <button
          onClick={() => setStep('grading')} data-tour="los"
          disabled={!label.trim()}
          className="w-full py-3 bg-stone-800 text-stone-50 rounded-2xl font-medium text-sm disabled:opacity-40 min-h-[52px]"
        >
          Los geht's →
        </button>
      </div>
    );
  }

  return (
    <div>
      <div className="flex items-center justify-between mb-4">
        <button onClick={cancel} className="p-2 -ml-2 text-stone-600 min-h-[44px] min-w-[44px] flex items-center justify-center">
          <X size={20} />
        </button>
        <div className="flex items-center gap-1">
          <div className="text-xs text-stone-500" data-tour="fortschritt">{currentIndex + 1} / {students.length}</div>
          <TourKnopf id="eingabe" />
        </div>
      </div>
      <Tour id="eingabe" schritte={TOUR_EINGABE} />

      <div className="h-1.5 bg-stone-200 rounded-full mb-6 overflow-hidden">
        <div className="h-full bg-stone-800 transition-all duration-300" style={{ width: `${progress}%` }} />
      </div>

      <div className="text-center mb-6">
        <div className="text-xs uppercase tracking-widest text-stone-400 mb-2">{label}{beobachtung && !isExam ? ' · zählt halb' : ''}</div>
        <h2 className="text-3xl font-light text-stone-800 font-display">{currentStudent.name}</h2>
        {entered[currentStudent.id] !== undefined && (
          <div className="mt-2 inline-block px-3 py-1 bg-stone-200 rounded-full text-xs text-stone-600">
            Eingetragen: {entered[currentStudent.id]}
          </div>
        )}
      </div>

      <div className="grid grid-cols-3 gap-2 mb-4" data-tour="noten">
        {GRADE_BUTTONS.map((g) => (
          <button
            key={g.display}
            onClick={() => selectGrade(g.value)}
            className={`py-5 rounded-2xl border-2 font-medium text-2xl font-display active:scale-95 transition-transform ${btnGradeColor(g.value)}`}
          >
            {g.display}
          </button>
        ))}
      </div>

      {isExam && (
        <div className="flex gap-2 mb-3" data-tour="eigene">
          <input
            type="text"
            inputMode="decimal"
            value={customGrade}
            onChange={(e) => setCustomGrade(e.target.value)}
            placeholder="Eigene Note (z.B. 2.4)"
            className="flex-1 px-3 py-2 bg-stone-50 rounded-lg border border-stone-200 focus:outline-none focus:border-stone-400 text-sm"
          />
          <button
            onClick={() => {
              const v = parseFloat(customGrade.replace(',', '.'));
              if (!isNaN(v) && v >= 1 && v <= 6) selectGrade(v);
              else alert('Bitte Note zwischen 1 und 6 eingeben');
            }}
            className="px-4 py-2 bg-stone-700 text-stone-50 rounded-lg text-sm font-medium min-h-[44px]"
          >
            OK
          </button>
        </div>
      )}

      <div className="flex gap-2" data-tour="weiter">
        <button
          onClick={back}
          disabled={currentIndex === 0}
          className="flex-1 py-3 bg-white border border-stone-200 rounded-2xl text-sm font-medium text-stone-700 disabled:opacity-40 min-h-[52px]"
        >
          ← Zurück
        </button>
        <button
          onClick={skip}
          className="flex-1 flex items-center justify-center gap-1 py-3 bg-white border border-stone-200 rounded-2xl text-sm font-medium text-stone-700 min-h-[52px]"
        >
          <SkipForward size={14} />Überspringen
        </button>
      </div>

      {isLast && Object.keys(entered).length > 0 && (
        <button
          onClick={() => finishEntry(entered)}
          className="w-full mt-3 py-3 bg-emerald-600 text-white rounded-2xl font-medium text-sm min-h-[52px]"
        >
          <Check size={16} className="inline mr-1" />
          Alle speichern ({Object.keys(entered).length})
        </button>
      )}
    </div>
  );
}
