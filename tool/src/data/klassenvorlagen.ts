import type { Class, Grade, Student } from '../types';
import { getCurrentTermKey } from '../routes/Grades/gradeUtils';
import { toDateKey } from './dates';

export const neueId = () => (crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`);

/**
 * Namensliste aus einem Textfeld (z. B. aus Excel oder einer Mail kopiert): eine Person je Zeile.
 * „Nachname, Vorname“ bleibt, „Nachname<Tab>Vorname“ (zwei Excel-Spalten) und „Vorname Nachname“
 * werden zu „Nachname, Vorname“ wie in WebUntis. Nummern am Zeilenanfang fallen weg, Doppelte auch.
 */
export function leseNamensliste(text: string): string[] {
  const gesehen = new Set<string>();
  const aus: string[] = [];
  for (const roh of text.split(/\r?\n/)) {
    let z = roh.replace(/^\s*\d+[.)]?\s+/, '').trim();
    if (!z) continue;
    if (z.includes('\t')) {
      const [nach, vor] = z.split('\t').map((t) => t.trim()).filter(Boolean);
      z = vor ? `${nach}, ${vor}` : nach;
    } else if (!z.includes(',')) {
      const teile = z.split(/\s+/);
      if (teile.length >= 2) z = `${teile[teile.length - 1]}, ${teile.slice(0, -1).join(' ')}`;
    } else {
      z = z.split(',').map((t) => t.trim()).filter(Boolean).slice(0, 2).join(', ');
    }
    const k = z.toLowerCase();
    if (z && !gesehen.has(k)) { gesehen.add(k); aus.push(z); }
  }
  return aus;
}

export function schuelerAus(namen: string[]): Student[] {
  return namen.map((name) => ({ id: neueId(), name, somiGrades: [], examGrades: [] }))
    .sort((a, b) => a.name.localeCompare(b.name, 'de'));
}

// Erfundene Namen für die Beispielklasse (keine echten Schülerinnen und Schüler).
const BEISPIEL_NAMEN = [
  'Albers, Mia', 'Brandt, Noah', 'Celik, Elif', 'Dorn, Paul', 'Engel, Lea', 'Fischer, Ben',
  'Gruber, Hanna', 'Haas, Emil', 'Ivanova, Sofia', 'Jansen, Luis', 'Kowalski, Ida', 'Lorenz, Finn',
];
// Notenmuster je Kind (Mitarbeit, Mitarbeit, Test, Klassenarbeit), damit die Statistik etwas zeigt.
const MUSTER = [[2, 2, 1, 2], [3, 3, 4, 3], [2, 1, 2, 1], [4, 3, 3, 4], [1, 2, 1, 2], [3, 4, 3, 3],
  [2, 3, 2, 3], [3, 2, 3, 2], [1, 1, 2, 1], [4, 4, 5, 4], [2, 2, 3, 2], [3, 3, 2, 3]];

/** Beispielklasse mit SoMi-Arten, ein paar Noten und einer Klassenarbeit im laufenden Halbjahr. */
export function beispielklasse(): Class {
  const term = getCurrentTermKey();
  const tag = (vorTagen: number) => { const d = new Date(); d.setDate(d.getDate() - vorTagen); return toDateKey(d); };
  const g = (value: number, label: string, vorTagen: number): Grade => ({ id: neueId(), value, label, date: tag(vorTagen), termKey: term });
  return {
    id: `beispiel-${Date.now()}`,
    name: 'Beispielklasse 7b',
    createdAt: Date.now(),
    beispiel: true,
    somiArten: [{ name: 'Mitarbeit', gewicht: 60 }, { name: 'Test', gewicht: 40 }],
    students: BEISPIEL_NAMEN.map((name, i) => {
      const [m1, m2, t, ka] = MUSTER[i];
      return {
        id: neueId(), name,
        somiGrades: [g(m1, 'Mitarbeit', 21), g(m2, 'Mitarbeit', 7), g(t, 'Test', 14)],
        examGrades: [g(ka, '1. Klassenarbeit', 10)],
      };
    }),
  };
}
