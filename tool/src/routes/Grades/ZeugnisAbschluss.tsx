import { useMemo, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { Check, Award } from 'lucide-react';
import Header from '../../components/Header';
import Info, { TEXT_ZEUGNISNOTE } from '../../components/Info';
import { useStore } from '../../data/store';
import { getCurrentSchoolYear, getCurrentTerm, getTermData } from './gradeUtils';
import { SKALA, zuStufe } from './somi';
import type { Class } from '../../types';

// Zeugnisnoten eines Halbjahres festlegen (seit 2026-12-01): je Kind der Vorschlag aus SoMi und
// Klassenarbeiten (Gewichtung aus den Einstellungen), die Lehrkraft entscheidet. Sekundarstufe I:
// ganze Noten; Oberstufe (Klassenname mit EF, Q1, Q2): Notenstufen mit Tendenz und Punkten.

export const istOberstufe = (cls: Class) => /\b(EF|Q1|Q2)\b/i.test(cls.name);
const PUNKTE: Record<string, number> = Object.fromEntries(
  ['1+', '1', '1-', '2+', '2', '2-', '3+', '3', '3-', '4+', '4', '4-', '5+', '5', '5-', '6'].map((n, i) => [n, i === 15 ? 0 : 15 - i]));
export const mitPunkten = (note: string, oberstufe: boolean) => (oberstufe && note in PUNKTE ? `${note} (${PUNKTE[note]} P.)` : note);

/** Vorschlag: Sek I ganze Note (genau x,5 → beide zur Wahl), Oberstufe nächste Notenstufe. */
function vorschlag(wert: number | null, oberstufe: boolean): { note: string | null; wahl: [string, string] | null } {
  if (wert == null) return { note: null, wahl: null };
  if (oberstufe) return zuStufe(wert);
  const w = Math.min(6, Math.max(1, wert));
  if (Math.abs(w - Math.floor(w) - 0.5) < 1e-6) return { note: null, wahl: [String(Math.floor(w)), String(Math.ceil(w))] };
  return { note: String(Math.round(w)), wahl: null };
}

export default function ZeugnisAbschluss() {
  const { classId } = useParams<{ classId: string }>();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { classes, setClasses, settings } = useStore();
  const cls = classes.find((c) => c.id === classId);
  const termKey = searchParams.get('term') ?? `${getCurrentSchoolYear()}-${getCurrentTerm()}`;
  const hj = termKey.split('-')[1];
  const ober = cls ? istOberstufe(cls) : false;

  const zeilen = useMemo(() => {
    if (!cls) return [];
    return cls.students.map((s) => {
      const d = getTermData(s, termKey, settings.somiWeight, cls.somiArten);
      return { s, d, vorschlag: vorschlag(d.finalGrade, ober), gespeichert: s.zeugnisnoten?.[termKey] ?? null };
    });
  }, [cls, termKey, settings.somiWeight, ober]);

  const [wahl, setWahl] = useState<Record<string, string>>(() =>
    Object.fromEntries(zeilen.map((z) => [z.s.id, z.gespeichert?.note ?? z.vorschlag.note ?? ''])));
  const [fertig, setFertig] = useState(false);

  if (!cls) { navigate('/grades'); return null; }

  const offen = zeilen.filter((z) => z.vorschlag.wahl && !wahl[z.s.id]);
  const mitNote = zeilen.filter((z) => wahl[z.s.id]);
  const abweichend = zeilen.filter((z) => wahl[z.s.id] && z.vorschlag.note && wahl[z.s.id] !== z.vorschlag.note);
  const optionen = ober ? SKALA.map(([, n]) => n) : ['1', '2', '3', '4', '5', '6'];
  const fmt = (v: number | null) => (v == null ? '–' : v.toFixed(2).replace('.', ','));

  const speichern = () => {
    if (offen.length && !window.confirm(`${offen.length} Grenzfälle sind noch nicht entschieden und bekommen keine Note. Trotzdem speichern?`)) return;
    const jetzt = new Date().toISOString();
    setClasses(classes.map((c) => c.id !== cls.id ? c : {
      ...c,
      students: c.students.map((s) => {
        const z = zeilen.find((x) => x.s.id === s.id);
        const note = wahl[s.id] ?? '';
        const zn = { ...(s.zeugnisnoten ?? {}) };
        if (note) zn[termKey] = { note, schnitt: z?.d.finalGrade ?? null, datum: jetzt }; else delete zn[termKey];
        return { ...s, zeugnisnoten: zn };
      }),
    }));
    setFertig(true);
  };

  return (
    <div>
      <Header title={`Zeugnisnoten ${hj}. Halbjahr`} subtitle={cls.name} onBack={() => navigate(`/grades/${cls.id}?term=${termKey}`)} />
      <div className="mb-4 p-4 bg-white/80 rounded-2xl border border-stone-200/60 text-xs text-stone-600 space-y-1">
        <Info titel={<div>Vorschlag aus SoMi ({settings.somiWeight} %) und Klassenarbeiten ({100 - settings.somiWeight} %).</div>}>{TEXT_ZEUGNISNOTE}</Info>
        <div>{ober ? 'Oberstufe: Notenstufen mit Tendenz, in Klammern die Punkte.' : 'Ganze Noten. Liegt der Schnitt genau auf x,5, entscheidest du.'} Gespeichert wird deine Note.</div>
        <div className="text-stone-500">In WebUntis trägst du die Zeugnisnoten wie bisher selbst ein; dieser Schritt hält deine Entscheidung im Notenbuch fest.</div>
        {zeilen.some((z) => z.gespeichert) && <div className="text-amber-800">Für dieses Halbjahr gibt es schon Zeugnisnoten. Speichern überschreibt sie.</div>}
      </div>

      {fertig ? (
        <div className="space-y-3">
          <div className="p-4 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-sm flex gap-2">
            <Check size={18} className="shrink-0" />
            <span>{mitNote.length} Zeugnisnoten gespeichert{abweichend.length ? `, davon ${abweichend.length} abweichend vom Vorschlag` : ''}.</span>
          </div>
          <button onClick={() => navigate(`/grades/${cls.id}?term=${termKey}`)} className="w-full p-3 rounded-2xl bg-stone-800 text-stone-50 min-h-[48px]">Zur Klasse</button>
        </div>
      ) : (
        <>
          <div className="space-y-1 mb-28">
            {zeilen.map((z) => {
              const w = wahl[z.s.id] ?? '';
              const anders = w && z.vorschlag.note && w !== z.vorschlag.note;
              return (
                <div key={z.s.id} className={`flex items-center gap-2 p-2 rounded-xl border ${w ? 'bg-white border-stone-300' : 'bg-stone-50 border-stone-200/60'}`}>
                  <div className="flex-1 min-w-0">
                    <div className="text-sm truncate">{z.s.name}</div>
                    <div className="text-[11px] text-stone-500 truncate">
                      SoMi {fmt(z.d.somiAvg)} · KA {fmt(z.d.examAvg)} · Ø {fmt(z.d.finalGrade)}
                      {z.vorschlag.note && <> · Vorschlag {mitPunkten(z.vorschlag.note, ober)}</>}
                      {z.vorschlag.wahl && !w && <span className="text-amber-700"> · genau dazwischen, bitte entscheiden</span>}
                      {anders && <span className="text-sky-700"> · abweichend</span>}
                    </div>
                  </div>
                  {z.vorschlag.wahl && z.vorschlag.wahl.map((n) => (
                    <button key={n} onClick={() => setWahl({ ...wahl, [z.s.id]: n })}
                      className={`px-2.5 py-1.5 rounded-lg border text-sm ${w === n ? 'bg-stone-800 text-stone-50 border-stone-800' : 'bg-amber-50 border-amber-300 text-amber-900'}`}>{n}</button>
                  ))}
                  <select aria-label={`Zeugnisnote ${z.s.name}`} className="p-1.5 rounded-lg border border-stone-300 bg-white text-sm" value={w}
                    onChange={(e) => setWahl({ ...wahl, [z.s.id]: e.target.value })}>
                    <option value="">–</option>
                    {optionen.map((n) => <option key={n} value={n}>{mitPunkten(n, ober)}</option>)}
                  </select>
                </div>
              );
            })}
          </div>
          <div className="fixed bottom-0 left-0 right-0 p-4 bg-gradient-to-t from-stone-100 via-stone-100/95 to-transparent">
            <button onClick={speichern} disabled={!mitNote.length}
              className="w-full max-w-xl mx-auto flex items-center justify-center gap-2 p-4 rounded-2xl bg-stone-800 text-stone-50 disabled:opacity-40 min-h-[56px]">
              <Award size={18} /> {mitNote.length} {mitNote.length === 1 ? 'Zeugnisnote' : 'Zeugnisnoten'} speichern
            </button>
            {offen.length > 0 && <div className="text-center text-[11px] text-amber-800 mt-1">{offen.length} Grenzfälle noch offen</div>}
          </div>
        </>
      )}
    </div>
  );
}
