import { useNavigate } from 'react-router-dom';
import { Users } from 'lucide-react';
import Header from '../components/Header';

// Platzhalter (Wunsch bohm 2026-12-04): Bereich für Klassenleitungen kommt später.
export default function Klassenlehrer() {
  const navigate = useNavigate();
  return (
    <div>
      <Header title="Klassenlehrer*in" onBack={() => navigate('/')} />
      <div className="p-6 rounded-2xl border border-stone-200 bg-white text-center">
        <div className="inline-flex p-3 rounded-xl bg-stone-100 mb-3"><Users size={26} className="text-stone-700" /></div>
        <h3 className="font-display text-xl text-stone-800 mb-1">Kommt bald</h3>
        <p className="text-sm text-stone-600">Hier entsteht ein Bereich für Klassenleitungen. Er ist noch in Arbeit.
          Wünsche und Ideen gern an <a className="underline" href="mailto:weiter@lfsm.de?subject=Notenbuch%3A%20Klassenlehrer*in">weiter@lfsm.de</a>.</p>
      </div>
    </div>
  );
}
