import { useState } from 'react';
import { Info as InfoIcon } from 'lucide-react';

// Kleine Erklärung zum Aufklappen (seit 2026-12-01): ⓘ neben einem Begriff, Text darunter.
// Aufklappen statt schwebender Blase, damit es am Handy nichts verdeckt.

export function InfoKnopf({ offen, onClick, hell }: { offen: boolean; onClick: () => void; hell?: boolean }) {
  return (
    <button type="button" onClick={onClick} aria-expanded={offen} aria-label={offen ? 'Erklärung schließen' : 'Erklärung anzeigen'}
      className={`inline-flex items-center justify-center align-middle min-h-[28px] min-w-[28px] -my-1 ${hell ? 'text-stone-300' : 'text-stone-400'}`}>
      <InfoIcon size={15} />
    </button>
  );
}

/** Überschrift mit ⓘ; der Erklärtext klappt darunter auf. */
export default function Info({ titel, children, hell, className = '' }: {
  titel: React.ReactNode; children: React.ReactNode; hell?: boolean; className?: string;
}) {
  const [offen, setOffen] = useState(false);
  return (
    <div className={className}>
      <div className="flex items-center gap-1">{titel}<InfoKnopf offen={offen} onClick={() => setOffen(!offen)} hell={hell} /></div>
      {offen && (
        <div className={`mt-2 text-xs leading-relaxed rounded-xl p-3 text-left ${hell ? 'bg-stone-700 text-stone-200' : 'bg-stone-100 text-stone-600'}`}>
          {children}
        </div>
      )}
    </div>
  );
}

export const TEXT_ZEUGNISNOTE = 'Die Zeugnisnote ist ein Vorschlag aus zwei Teilen: SoMi-Schnitt und Klausurschnitt, gewichtet mit dem Anteil aus den Einstellungen (z. B. 50 % / 50 %). Fehlt einer der beiden Teile, zählt der andere allein. Gerundet wird auf die ganze Note, genau x,5 geht zur schlechteren. Entscheiden musst du selbst.';
export const TEXT_QUARTAL = 'Ein Halbjahr hat zwei Quartale. SoMi-Noten bis zum Quartalsende zählen zum ersten (Quartal 1 bzw. 3), spätere zum zweiten. Das Ende wird gesetzt, wenn du das Quartal abschließt oder die SoMi-Quartalsnote nach WebUntis überträgst; du kannst es jederzeit ändern oder zurücksetzen.';
