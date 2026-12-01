import { useCallback, useEffect, useLayoutEffect, useState } from 'react';
import { HelpCircle } from 'lucide-react';
import { COCKPIT } from '../data/serverSync';

// Geführte Tour mit Hervorhebung (seit 2026-12-01). Ein Schritt zeigt auf ein Element mit
// data-tour="<ziel>": Der Rest der Seite wird abgedunkelt, das Element bleibt hell, daneben eine
// Sprechblase. Fehlt ein Ziel (z. B. Knopf gerade nicht sichtbar), wird der Schritt übersprungen.
// Öffentliche Fassung: jede Tour startet beim ersten Besuch einmal von selbst. Cockpit: nur über „?“.
// Gemerkt wird je Gerät (localStorage), nicht im Notenbuch-Stand.

export interface TourSchritt {
  ziel: string;              // data-tour-Wert; '' = ohne Hervorhebung, Karte in der Mitte (z. B. Abschluss)
  titel: string;
  text: string;
  /** Zusätzlicher Knopf. Normal beendet er die Tour; mit pausieren: true blendet er sie nur aus,
   *  und sie macht beim nächsten Öffnen mit dem folgenden Schritt weiter (z. B. „Jetzt installieren“). */
  aktion?: { text: string; onClick: () => void; pausieren?: boolean };
}

const PRAEFIX = 'notenbuch-tour-';
const STAND = 'notenbuch-tourstand-';   // zuletzt gezeigter Schritt (ziel) einer unterbrochenen Tour
const START = 'notenbuch-tour-start';

function gesehen(id: string): boolean {
  try { return localStorage.getItem(PRAEFIX + id) === '1'; } catch { return true; }
}
function merke(id: string): void {
  try { localStorage.setItem(PRAEFIX + id, '1'); } catch { /* egal */ }
}
/** Alle Touren wieder auf „nicht gesehen“ (Einstellungen → Einführung zurücksetzen). */
export function tourenZuruecksetzen(): void {
  try {
    Object.keys(localStorage).filter((k) => k.startsWith(PRAEFIX) || k.startsWith(STAND)).forEach((k) => localStorage.removeItem(k));
  } catch { /* egal */ }
}
function standLesen(id: string): string | null {
  try { return localStorage.getItem(STAND + id); } catch { return null; }
}
function standMerken(id: string, zielName: string | null): void {
  try { if (zielName === null) localStorage.removeItem(STAND + id); else localStorage.setItem(STAND + id, zielName); } catch { /* egal */ }
}

export function starteTour(id: string): void {
  window.dispatchEvent(new CustomEvent(START, { detail: id }));
}

/** „?“-Knopf für den Seitenkopf. */
export function TourKnopf({ id }: { id: string }) {
  return (
    <button onClick={() => starteTour(id)} aria-label="Kurze Erklärung dieser Seite"
      className="p-2 text-stone-400 min-h-[44px] min-w-[44px] flex items-center justify-center">
      <HelpCircle size={20} />
    </button>
  );
}

const ziel = (name: string) => document.querySelector<HTMLElement>(`[data-tour="${name}"]`);
const da = (s: TourSchritt) => s.ziel === '' || !!ziel(s.ziel);

export default function Tour({ id, schritte, auto = true }: { id: string; schritte: TourSchritt[]; auto?: boolean }) {
  const [aktiv, setAktiv] = useState(false);
  const [index, setIndex] = useState(0);
  const [rect, setRect] = useState<DOMRect | null>(null);
  const vorhanden = schritte.filter(da);   // beim Rendern ermittelt
  const schritt = aktiv ? vorhanden[index] : undefined;

  const beenden = useCallback(() => { merke(id); standMerken(id, null); setAktiv(false); setIndex(0); }, [id]);
  const pausieren = useCallback((naechster: string | null) => {
    if (naechster) standMerken(id, naechster); else { merke(id); standMerken(id, null); }
    setAktiv(false); setIndex(0);
  }, [id]);

  // Von selbst beim ersten Besuch (nur öffentliche Fassung), kurz verzögert, damit die Seite steht.
  useEffect(() => {
    if (!auto || COCKPIT || gesehen(id)) return;
    const t = setTimeout(() => {
      const liste = schritte.filter(da);
      if (!liste.some((s) => s.ziel)) return;
      // Unterbrochene Tour (Seite verlassen, App installiert …): beim gemerkten Schritt weitermachen.
      const gemerkt = standLesen(id);
      const ab = gemerkt ? liste.findIndex((s) => s.ziel === gemerkt) : -1;
      setIndex(ab > 0 ? ab : 0); setAktiv(true);
    }, 600);
    return () => clearTimeout(t);
  }, [id, auto, schritte]);

  // Über den „?“-Knopf
  useEffect(() => {
    const h = (e: Event) => { if ((e as CustomEvent).detail === id) { setIndex(0); setAktiv(true); } };
    window.addEventListener(START, h);
    return () => window.removeEventListener(START, h);
  }, [id]);

  // Fortschritt merken, solange die Tour läuft (für den Fall, dass die Seite geschlossen wird)
  useEffect(() => { if (aktiv && schritt?.ziel) standMerken(id, schritt.ziel); }, [aktiv, schritt, id]);

  // Ziel ins Bild holen und Position verfolgen
  useLayoutEffect(() => {
    if (!schritt) { setRect(null); return; }
    if (!schritt.ziel) { setRect(null); return; }
    const el = ziel(schritt.ziel);
    if (!el) return;
    const reduziert = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    el.scrollIntoView({ block: 'center', behavior: reduziert ? 'auto' : 'smooth' });
    let rahmen = 0;
    const messen = () => { cancelAnimationFrame(rahmen); rahmen = requestAnimationFrame(() => setRect(el.getBoundingClientRect())); };
    messen();
    const nach = setTimeout(messen, 400);   // nach dem weichen Scrollen
    window.addEventListener('scroll', messen, true);
    window.addEventListener('resize', messen);
    return () => {
      clearTimeout(nach); cancelAnimationFrame(rahmen);
      window.removeEventListener('scroll', messen, true);
      window.removeEventListener('resize', messen);
    };
  }, [schritt]);

  useEffect(() => {
    if (!aktiv) return;
    const taste = (e: KeyboardEvent) => {
      if (e.key === 'Escape') beenden();
      if (e.key === 'ArrowRight') setIndex((i) => (i + 1 < vorhanden.length ? i + 1 : i));
      if (e.key === 'ArrowLeft') setIndex((i) => Math.max(0, i - 1));
    };
    window.addEventListener('keydown', taste);
    return () => window.removeEventListener('keydown', taste);
  }, [aktiv, beenden, vorhanden.length]);

  if (!aktiv || !schritt || (schritt.ziel && !rect)) return null;

  const rand = 8;
  const vw = window.innerWidth, vh = window.innerHeight;
  const breite = Math.min(340, vw - 32);
  const letzter = index === vorhanden.length - 1;
  const r = rect ?? new DOMRect(vw / 2, vh / 2, 0, 0);
  const links = Math.min(Math.max(16, r.left + r.width / 2 - breite / 2), vw - breite - 16);
  const unten = vh - r.bottom >= 200 || vh - r.bottom >= r.top;
  const blase: React.CSSProperties = !rect
    ? { left: links, width: breite, top: '50%', transform: 'translateY(-50%)' }
    : { left: links, width: breite, ...(unten ? { top: Math.min(r.bottom + rand + 10, vh - 190) } : { bottom: Math.min(vh - r.top + rand + 10, vh - 190) }) };

  return (
    <div className="fixed inset-0 z-50" role="dialog" aria-modal="true" aria-labelledby="tour-titel">
      {/* Abdunkeln mit Aussparung: ein großer Schatten um das hervorgehobene Feld; Klicks daneben werden abgefangen */}
      <div className="absolute inset-0" onClick={(e) => e.stopPropagation()} />
      {rect ? (
        <div className="absolute rounded-2xl pointer-events-none transition-all duration-200"
          style={{
            left: rect.left - rand, top: rect.top - rand, width: rect.width + 2 * rand, height: rect.height + 2 * rand,
            boxShadow: '0 0 0 9999px rgba(28, 25, 23, 0.62)', outline: '2px solid rgba(250, 250, 247, 0.9)',
          }} />
      ) : (
        <div className="absolute inset-0 pointer-events-none" style={{ background: 'rgba(28, 25, 23, 0.62)' }} />
      )}
      <div className="absolute bg-white rounded-2xl shadow-xl p-4 text-stone-800" style={blase}>
        <div className="text-[11px] uppercase tracking-wider text-stone-400 mb-1">{index + 1} von {vorhanden.length}</div>
        <div id="tour-titel" className="font-medium mb-1">{schritt.titel}</div>
        <p className="text-sm text-stone-600 leading-relaxed">{schritt.text}</p>
        {schritt.aktion && (
          <button onClick={() => { if (schritt.aktion!.pausieren) pausieren(vorhanden[index + 1]?.ziel ?? null); else beenden(); schritt.aktion!.onClick(); }}
            className="w-full mt-3 py-2.5 rounded-xl bg-stone-800 text-stone-50 text-sm font-medium min-h-[44px]">{schritt.aktion.text}</button>
        )}
        <div className="flex items-center gap-2 mt-3">
          <button onClick={beenden} className="text-xs text-stone-500 mr-auto min-h-[40px] px-1">Überspringen</button>
          {index > 0 && (
            <button onClick={() => setIndex(index - 1)} className="px-3 py-2 rounded-xl bg-stone-100 text-stone-700 text-sm min-h-[40px]">Zurück</button>
          )}
          <button autoFocus onClick={() => (letzter ? beenden() : setIndex(index + 1))}
            className={`px-4 py-2 rounded-xl text-sm font-medium min-h-[40px] ${schritt.aktion ? 'bg-stone-100 text-stone-700' : 'bg-stone-800 text-stone-50'}`}>
            {letzter ? (schritt.aktion ? 'Später' : 'Fertig') : 'Weiter'}
          </button>
        </div>
      </div>
    </div>
  );
}
