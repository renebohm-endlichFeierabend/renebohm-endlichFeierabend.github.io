import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Check, Download, Loader2 } from 'lucide-react';
import Header from '../../components/Header';
import WebUntisAnmeldung from '../../components/WebUntisAnmeldung';
import { useStore } from '../../data/store';
import { brauchtAnmeldung, wuKurse, wuSchueler, wuMatrix, kursMerken, type Kurs, type WuMatrix } from '../../data/webuntisApi';
import { neueId } from '../../data/klassenvorlagen';
import { addDays, dayDiff, toDateKey } from '../../data/dates';
import { GRADE_BUTTONS } from './gradeUtils';
import { vorschlagName } from './WebUntisImport';
import type { Class, Grade, PlannedExam, Student, Todo } from '../../types';
import Tour, { TourKnopf, type TourSchritt } from '../../components/Tour';

const TOUR_WU_ANMELDEN: TourSchritt[] = [
  { ziel: 'wu-anmeldung', titel: 'Bei WebUntis anmelden', text: 'Mit deinem normalen WebUntis-Benutzernamen und Passwort. Sie bleiben nur in diesem Fenster und gehen über die Brücke der Schule direkt an WebUntis; gespeichert wird nichts.' },
];
const TOUR_WU_KURSE: TourSchritt[] = [
  { ziel: 'wu-kurse', titel: 'Deine Kurse', text: 'Das ist dein Unterricht laut WebUntis. Alles, was noch nicht im Notenbuch ist, ist vorgewählt. Nimm heraus, was du nicht brauchst.' },
  { ziel: 'wu-uebernehmen', titel: 'Übernehmen', text: 'Je Kurs entsteht eine Klasse mit Schülerliste. Klassenarbeiten aus WebUntis landen unter „Klassenarbeiten“, vorhandene Noten kommen mit: Klassenarbeiten und Klausuren als KA-Note, Tests, Referate usw. als SoMi-Note, dazu die SoMi-Quartalsnoten.' },
  { ziel: 'wu-abgleich', titel: 'Später abgleichen', text: 'Kommt jemand neu in einen Kurs, gleichst du hier eine vorhandene Klasse mit WebUntis ab. Es wird nie jemand gelöscht.' },
];

// Mehrere Kurse auf einmal aus WebUntis übernehmen (seit 2026-12-01, Einstieg der Einführung):
// je gewähltem Unterricht eine Klasse mit Schülerliste, dazu die in WebUntis angelegten Prüfungen
// (Klassenarbeiten/Klausuren) als „Klassenarbeiten“ und, wo schon vorhanden, deren Noten.
// Dazu die SoMi-Quartalsnoten (Notenart „SoMi 1.Quartal“ bzw. „SoMi 3.Quartal“) als entschiedene Quartalsnote;
// ihr Datum wird das Quartalsende der Klasse. Quartal 2/4 ist die Halbjahresnote und bleibt außen vor.

function termKeyFuer(datum: string): string {
  const d = new Date(`${datum}T12:00:00`);
  const m = d.getMonth(), y = d.getFullYear();
  const sj = m >= 7 ? `${y}/${String(y + 1).slice(2)}` : `${y - 1}/${String(y).slice(2)}`;
  return `${sj}-${m >= 7 || m <= 0 ? 1 : 2}`;
}

function notenwert(note: string): number | null {
  const t = note.trim();
  const knopf = GRADE_BUTTONS.find((g) => g.display === t);
  if (knopf) return knopf.value;
  const z = parseFloat(t.replace(',', '.'));
  return Number.isFinite(z) && z >= 1 && z <= 6 ? z : null;
}

interface Ergebnis { name: string; schueler: number; arbeiten: number; noten: number; somi: number; quartal: number; fehler?: string }

export default function WebUntisKlassen() {
  const navigate = useNavigate();
  const { classes, plannedExams, todos, settings, saveData } = useStore();
  const [angemeldet, setAngemeldet] = useState(!brauchtAnmeldung());
  const [kurse, setKurse] = useState<Kurs[] | null>(null);
  const [gewaehlt, setGewaehlt] = useState<Set<number>>(new Set());
  const [fehler, setFehler] = useState('');
  const [laeuft, setLaeuft] = useState('');
  const [ergebnis, setErgebnis] = useState<Ergebnis[] | null>(null);

  const vorhandeneNamen = useMemo(() => new Set(classes.map((c) => c.name.toLowerCase())), [classes]);
  const schonDa = (k: Kurs) => vorhandeneNamen.has(vorschlagName({ klassen: k.klassen, fach: k.fachname }).toLowerCase());

  useEffect(() => {
    if (!angemeldet) return;
    wuKurse().then((j) => {
      setKurse(j.kurse);
      setGewaehlt(new Set(j.kurse.filter((k) => !schonDa(k)).map((k) => k.lsId)));
    }).catch((e) => setFehler(String(e.message || e) || 'WebUntis ist nicht erreichbar.'));
  }, [angemeldet]); // eslint-disable-line react-hooks/exhaustive-deps

  const umschalten = (id: number) => {
    const n = new Set(gewaehlt);
    if (n.has(id)) n.delete(id); else n.add(id);
    setGewaehlt(n);
  };

  const uebernehmen = async () => {
    if (!kurse) return;
    const auswahl = kurse.filter((k) => gewaehlt.has(k.lsId));
    const neueKlassen: Class[] = [];
    const neueArbeiten: PlannedExam[] = [];
    const neueTodos: Todo[] = [];
    const bericht: Ergebnis[] = [];
    for (const [i, k] of auswahl.entries()) {
      const name = vorschlagName({ klassen: k.klassen, fach: k.fachname });
      setLaeuft(`${i + 1} von ${auswahl.length}: ${name}`);
      try {
        const { schueler } = await wuSchueler(k.lsId);
        const aktiv = schueler.filter((s) => !s.austritt);
        const idZuSchueler = new Map<number, Student>();
        const students: Student[] = aktiv.map((s) => {
          const st: Student = { id: neueId(), name: `${s.nachname}, ${s.vorname}`, somiGrades: [], examGrades: [] };
          idZuSchueler.set(s.id, st);
          return st;
        }).sort((a, b) => a.name.localeCompare(b.name, 'de'));
        const klasse: Class = { id: `${Date.now()}-${k.lsId}`, name, students, createdAt: Date.now() };

        // Prüfungen und vorhandene Noten (eine Klasse ohne Schüler hat keine Matrix: dann eben ohne)
        let arbeiten = 0, noten = 0, somi = 0, quartal = 0;
        try {
          const m = await wuMatrix<WuMatrix>(k.lsId);
          for (const p of m.pruefungen.filter((x) => x.datum)) {
            const zukunft = dayDiff(p.datum) >= 0;
            const examId = `wu-${k.lsId}-${p.examId}`;
            const arbeit: PlannedExam = {
              id: examId, classId: klasse.id, title: p.name || p.art, date: p.datum,
              correctionDue: zukunft ? toDateKey(addDays(new Date(`${p.datum}T00:00:00`), 14)) : null,
            };
            if (zukunft) {
              const todo: Todo = {
                id: `${examId}-korrektur`, text: `Korrektur: ${arbeit.title} (${name})`, category: 'school', priority: 'high',
                dueDate: `${arbeit.correctionDue}T23:59:00`, withReminder: false, done: false, doneAt: null,
                createdAt: Date.now(), source: `exam:${examId}`,
              };
              arbeit.todoId = todo.id;
              neueTodos.push(todo);
            }
            neueArbeiten.push(arbeit);
            arbeiten++;
            for (const zeile of m.schueler) {
              const st = idZuSchueler.get(zeile.id);
              if (!st) continue;
              for (const n of zeile.noten.filter((x) => x.examId === p.examId)) {
                const wert = notenwert(n.note);
                if (wert == null) continue;
                const g: Grade = { id: neueId(), value: wert, label: arbeit.title, date: p.datum, termKey: termKeyFuer(p.datum) };
                st.examGrades.push(g);
                noten++;
              }
            }
          }
          // SoMi-Quartalsnoten (erstes Quartal des Halbjahres: 1 bzw. 3)
          const enden = new Map<string, Map<string, number>>();   // termKey → Datum → Anzahl
          for (const zeile of m.schueler) {
            const st = idZuSchueler.get(zeile.id);
            if (!st) continue;
            for (const n of zeile.noten) {
              const q = /somi\D*([1-4])/i.exec(n.art)?.[1];
              if (!q || !(q === '1' || q === '3') || !n.datum || !n.note.trim()) continue;
              const tk = termKeyFuer(n.datum);
              st.quartalsnoten = { ...(st.quartalsnoten ?? {}), [tk]: { note: n.note.trim(), schnitt: null, datum: `${n.datum}T12:00:00.000Z` } };
              const z = enden.get(tk) ?? new Map<string, number>();
              z.set(n.datum, (z.get(n.datum) ?? 0) + 1);
              enden.set(tk, z);
              quartal++;
            }
          }
          // Alle übrigen Noten (seit 2026-12-02): frei eingetragene Klausuren der Oberstufe (Notenart
          // „1. Klausur“ ohne angelegte Prüfung) als KA-Note, alles andere (Test, Referat …) als SoMi-Note.
          for (const zeile of m.schueler) {
            const st = idZuSchueler.get(zeile.id);
            if (!st) continue;
            for (const n of zeile.noten) {
              if (n.examId || /somi\D*[1-4]/i.test(n.art) || !n.datum) continue;
              const wert = notenwert(n.note);
              if (wert == null) continue;
              const g: Grade = { id: neueId(), value: wert, label: n.art, date: n.datum, termKey: termKeyFuer(n.datum) };
              if (/klausur|klassenarbeit/i.test(n.art)) { st.examGrades.push(g); noten++; }
              else { st.somiGrades.push(g); somi++; }
            }
          }
          for (const [tk, z] of enden) {
            const haeufigstes = [...z.entries()].sort((a, b) => b[1] - a[1] || b[0].localeCompare(a[0]))[0][0];
            klasse.quartalsende = { ...(klasse.quartalsende ?? {}), [tk]: haeufigstes };
          }
        } catch { /* ohne Prüfungen weiter */ }
        neueKlassen.push(klasse);
        kursMerken(klasse.id, k.lsId);
        bericht.push({ name, schueler: students.length, arbeiten, noten, somi, quartal });
      } catch (e) {
        bericht.push({ name, schueler: 0, arbeiten: 0, noten: 0, somi: 0, quartal: 0, fehler: String((e as Error).message || e) });
      }
    }
    await saveData({
      classes: [...classes, ...neueKlassen],
      plannedExams: [...plannedExams, ...neueArbeiten],
      todos: [...neueTodos, ...todos],
      settings: { ...settings, willkommenErledigt: true },
    });
    setLaeuft('');
    setErgebnis(bericht);
  };

  if (ergebnis) {
    const ok = ergebnis.filter((e) => !e.fehler);
    return (
      <div>
        <Header title="Aus WebUntis" subtitle="Fertig" onBack={() => navigate('/grades')} />
        <div className="p-4 rounded-2xl bg-emerald-50 text-emerald-800 text-sm flex gap-2 mb-4">
          <Check size={18} className="flex-shrink-0" />{ok.length} {ok.length === 1 ? 'Klasse' : 'Klassen'} angelegt.
        </div>
        <ul className="space-y-2 mb-4">
          {ergebnis.map((e) => (
            <li key={e.name} className="p-3 bg-white/70 rounded-xl border border-stone-200/60 text-sm">
              <div className="font-medium text-stone-800">{e.name}</div>
              <div className={`text-xs ${e.fehler ? 'text-red-600' : 'text-stone-500'}`}>
                {e.fehler ? `Nicht übernommen: ${e.fehler}`
                  : `${e.schueler} Schülerinnen und Schüler · ${e.arbeiten} Klassenarbeit${e.arbeiten === 1 ? '' : 'en'}${e.noten ? ` · ${e.noten} KA-Note${e.noten === 1 ? '' : 'n'}` : ''}${e.somi ? ` · ${e.somi} SoMi-Note${e.somi === 1 ? '' : 'n'}` : ''}${e.quartal ? ` · ${e.quartal} SoMi-Quartalsnote${e.quartal === 1 ? '' : 'n'}` : ''}`}
              </div>
            </li>
          ))}
        </ul>
        <button onClick={() => navigate(ok.length === 1 ? `/grades/${classes.find((c) => c.name === ok[0].name)?.id ?? ''}` : '/grades')}
          className="w-full py-3 bg-stone-800 text-stone-50 rounded-2xl font-medium min-h-[52px]">
          {ok.length === 1 ? 'Zur Klasse' : 'Zu meinen Klassen'}
        </button>
      </div>
    );
  }

  return (
    <div>
      <Header title="Aus WebUntis" subtitle="Deine Kurse übernehmen" onBack={() => navigate(-1)}
        action={<TourKnopf id={kurse ? 'wu-kurse' : 'wu-anmelden'} />} />
      {!angemeldet && <Tour id="wu-anmelden" schritte={TOUR_WU_ANMELDEN} />}
      {kurse && kurse.length > 0 && <Tour id="wu-kurse" schritte={TOUR_WU_KURSE} />}
      {fehler && <div className="mb-4 p-3 rounded-xl bg-red-50 text-red-700 text-sm">{fehler}</div>}
      {!angemeldet && (
        <>
          <p className="text-sm text-stone-600 mb-3">Melde dich mit deinem WebUntis-Konto an. Danach wählst du, welche deiner Kurse ins Notenbuch kommen.
            Schülerlisten, Klassenarbeiten und alle in WebUntis eingetragenen Noten werden mit übernommen.</p>
          <div data-tour="wu-anmeldung"><WebUntisAnmeldung onFertig={() => setAngemeldet(true)} /></div>
        </>
      )}
      {angemeldet && !kurse && !fehler && <div className="text-sm text-stone-500 flex items-center gap-2"><Loader2 size={16} className="animate-spin" />Deine Kurse werden geladen…</div>}
      {kurse && (
        <>
          <p className="text-sm text-stone-600 mb-3">Welche Kurse sollen ins Notenbuch? Je Kurs entsteht eine Klasse mit Schülerliste und Klassenarbeiten.</p>
          {kurse.length === 0 && <p className="text-sm text-stone-500">In WebUntis ist dir kein Unterricht zugeordnet.</p>}
          <ul className="space-y-2 mb-4" data-tour="wu-kurse">
            {kurse.map((k) => {
              const da = schonDa(k);
              const an = gewaehlt.has(k.lsId);
              return (
                <li key={k.lsId}>
                  <label className={`flex items-center gap-3 p-3 rounded-xl border min-h-[52px] ${an ? 'bg-white border-stone-800/60' : 'bg-white/60 border-stone-200/60'}`}>
                    <input type="checkbox" className="w-5 h-5 flex-shrink-0" checked={an} onChange={() => umschalten(k.lsId)} disabled={!!laeuft} />
                    <span className="flex-1 min-w-0">
                      <span className="block text-sm font-medium text-stone-800">{vorschlagName({ klassen: k.klassen, fach: k.fachname })}</span>
                      <span className="block text-xs text-stone-500 truncate">{k.fachname} · {k.gruppe}{da ? ' · schon im Notenbuch' : ''}</span>
                    </span>
                  </label>
                </li>
              );
            })}
          </ul>
          <button onClick={uebernehmen} disabled={!gewaehlt.size || !!laeuft} data-tour="wu-uebernehmen"
            className="w-full flex items-center justify-center gap-2 py-3 bg-stone-800 text-stone-50 rounded-2xl font-medium disabled:opacity-40 min-h-[52px]">
            {laeuft ? <><Loader2 size={16} className="animate-spin" />{laeuft}</> : <><Download size={16} />{gewaehlt.size} {gewaehlt.size === 1 ? 'Kurs' : 'Kurse'} übernehmen</>}
          </button>
          <button onClick={() => navigate('/grades/import')} data-tour="wu-abgleich" className="w-full mt-3 text-xs text-stone-500 underline min-h-[40px]">
            Einen Kurs mit einer vorhandenen Klasse abgleichen oder Code einfügen
          </button>
        </>
      )}
    </div>
  );
}
