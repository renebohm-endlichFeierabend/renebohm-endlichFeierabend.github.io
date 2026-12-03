import { useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Download, PenLine, Smartphone, Sparkles, ChevronRight, ArrowLeft, Cloud, Upload } from 'lucide-react';
import { useStore } from '../data/store';
import { leseNamensliste, schuelerAus, beispielklasse } from '../data/klassenvorlagen';
import { leseBackup, backupFrage } from '../data/backup';
import { anmelden as onedriveAnmelden, ONEDRIVE_EINGERICHTET } from '../data/onedriveSync';
import type { Class } from '../types';
import { erkennen, anleitung, installiert } from '../components/InstallHinweis';
import { COCKPIT } from '../data/serverSync';

// Einführung beim ersten Öffnen der öffentlichen Fassung (seit 2026-12-01): Name, dann die Wahl,
// wie die erste Klasse ins Notenbuch kommt. Erscheint nur, solange es keine Daten gibt und sie
// nicht übersprungen wurde (settings.willkommenErledigt).

type Schritt = 'name' | 'wahl' | 'selbst' | 'geraet';

function Karte({ icon, titel, text, onClick, empfohlen }: {
  icon: React.ReactNode; titel: string; text: string; onClick: () => void; empfohlen?: boolean;
}) {
  return (
    <button onClick={onClick}
      className={`w-full flex items-center gap-4 p-4 rounded-2xl border text-left transition-all active:scale-[0.98] min-h-[76px] ${
        empfohlen ? 'bg-white border-stone-800/70 shadow-sm' : 'bg-white/60 border-stone-200/60'}`}>
      <div className="p-2.5 rounded-xl bg-stone-100 flex-shrink-0">{icon}</div>
      <div className="flex-1">
        <div className="font-medium text-stone-800 flex items-center gap-2">{titel}
          {empfohlen && <span className="text-[10px] uppercase tracking-wider bg-stone-800 text-stone-50 rounded px-1.5 py-0.5">empfohlen</span>}
        </div>
        <div className="text-xs text-stone-500 mt-0.5">{text}</div>
      </div>
      <ChevronRight size={18} className="text-stone-400 flex-shrink-0" />
    </button>
  );
}

export default function Willkommen() {
  const navigate = useNavigate();
  const { settings, setSettings, classes, saveData, onedriveKonto, onedriveHinweis, syncStatus, syncNow } = useStore();
  // Kommt die Seite von der Microsoft-Anmeldung zurück (Konto oder Meldung da), gleich beim Schritt „anderes Gerät“ bleiben.
  const [schritt, setSchritt] = useState<Schritt>(
    onedriveKonto || onedriveHinweis ? 'geraet' : settings.lehrerName ? 'wahl' : 'name');
  const [name, setName] = useState(settings.lehrerName ?? '');
  const [klasse, setKlasse] = useState('');
  const [namenText, setNamenText] = useState('');
  const [meldung, setMeldung] = useState('');
  const dateiRef = useRef<HTMLInputElement>(null);
  const namen = leseNamensliste(namenText);
  // iPhone/iPad: Die App auf dem Home-Bildschirm übernimmt nichts aus Safari. Deshalb vorher installieren.
  const geraet = erkennen();
  const iosImBrowser = !COCKPIT && geraet.geraet === 'ios' && !installiert();
  const [iosOffen, setIosOffen] = useState(false);

  const fertig = { ...settings, lehrerName: name.trim() || settings.lehrerName, willkommenErledigt: true };
  const klasseAnlegen = async (k: Class) => {
    await saveData({ classes: [...classes, k], settings: fertig });
    navigate(`/grades/${k.id}`);
  };

  const zurueck = (ziel: Schritt) => (
    <button onClick={() => setSchritt(ziel)} className="flex items-center gap-1 text-sm text-stone-500 mb-4 min-h-[44px]">
      <ArrowLeft size={16} />zurück
    </button>
  );

  if (schritt === 'name') {
    return (
      <div className="pt-6">
        <div className="text-xs uppercase tracking-wider text-stone-500 mb-2">Willkommen</div>
        <h1 className="text-3xl font-light tracking-tight text-stone-800 font-display mb-2">Feierabend-Notenbuch</h1>
        <p className="text-sm text-stone-600 mb-6">Noten, SoMi und Klassenarbeiten an einem Ort, mit Übertrag nach WebUntis.
          In zwei Minuten ist deine erste Klasse drin.</p>
        <label className="block text-xs uppercase tracking-wider text-stone-500 mb-1.5" htmlFor="wk-name">Wie sollen wir dich nennen?</label>
        <input id="wk-name" value={name} onChange={(e) => setName(e.target.value)} autoFocus maxLength={40}
          placeholder="z. B. Anna oder Herr Meier"
          className="w-full px-3 py-3 bg-white rounded-xl border border-stone-200 focus:outline-none focus:border-stone-400 text-base" />
        <button onClick={() => { if (name.trim()) setSettings({ ...settings, lehrerName: name.trim() }); setSchritt('wahl'); }}
          className="w-full mt-4 py-3 bg-stone-800 text-stone-50 rounded-xl font-medium min-h-[48px]">
          {name.trim() ? 'Weiter' : 'Ohne Namen weiter'}
        </button>
        <p className="text-xs text-stone-400 mt-4">Alles bleibt auf deinem Gerät, solange du keinen Abgleich (OneDrive) einrichtest.</p>
        {iosImBrowser && (
          <div className="mt-5 p-4 rounded-2xl bg-amber-50 border border-amber-200 text-sm text-amber-900">
            <b>Tipp fürs iPhone und iPad:</b> Erst als App installieren, dann einrichten. Die App auf dem Home-Bildschirm
            übernimmt nichts, was du hier in Safari einträgst.
            {iosOffen ? (
              <ol className="list-decimal pl-5 mt-2 space-y-1">{anleitung('ios', geraet.browser).schritte.map((x) => <li key={x}>{x}</li>)}</ol>
            ) : (
              <button onClick={() => setIosOffen(true)} className="block mt-2 underline min-h-[32px]">So geht’s</button>
            )}
          </div>
        )}
      </div>
    );
  }

  if (schritt === 'selbst') {
    return (
      <div className="pt-2">
        {zurueck('wahl')}
        <h1 className="text-2xl font-light text-stone-800 font-display mb-4">Klasse selbst anlegen</h1>
        <label className="block text-xs uppercase tracking-wider text-stone-500 mb-1.5" htmlFor="wk-klasse">Name der Klasse</label>
        <input id="wk-klasse" value={klasse} onChange={(e) => setKlasse(e.target.value)} autoFocus placeholder="z. B. 8a Deutsch"
          className="w-full px-3 py-3 bg-white rounded-xl border border-stone-200 focus:outline-none focus:border-stone-400" />
        <label className="block text-xs uppercase tracking-wider text-stone-500 mb-1.5 mt-4" htmlFor="wk-namen">Schülerinnen und Schüler (freiwillig)</label>
        <textarea id="wk-namen" value={namenText} onChange={(e) => setNamenText(e.target.value)} rows={7}
          placeholder={'Eine Person je Zeile, z. B. aus Excel kopiert:\nMeier, Anna\nTom Schulz'}
          className="w-full px-3 py-2 bg-white rounded-xl border border-stone-200 focus:outline-none focus:border-stone-400 text-sm" />
        <p className="text-xs text-stone-500 mt-1">
          {namen.length ? `${namen.length} erkannt, z. B. ${namen.slice(0, 2).join('; ')}` : 'Du kannst Namen auch später ergänzen.'}
        </p>
        <button disabled={!klasse.trim()}
          onClick={() => klasseAnlegen({ id: Date.now().toString(), name: klasse.trim(), students: schuelerAus(namen), createdAt: Date.now() })}
          className="w-full mt-4 py-3 bg-stone-800 text-stone-50 rounded-xl font-medium disabled:opacity-40 min-h-[48px]">
          Klasse anlegen
        </button>
      </div>
    );
  }

  if (schritt === 'geraet') {
    return (
      <div className="pt-2">
        {zurueck('wahl')}
        <h1 className="text-2xl font-light text-stone-800 font-display mb-2">Daten von einem anderen Gerät</h1>
        <p className="text-sm text-stone-600 mb-4">Du nutzt das Notenbuch schon woanders? Hol dir den Stand hierher.</p>
        {(onedriveKonto || onedriveHinweis) && (
          <div className="mb-4 p-3 rounded-xl border border-stone-200 bg-white text-sm" role="status">
            {onedriveKonto && <p className="text-stone-700">Mit OneDrive verbunden als <b>{onedriveKonto}</b>.
              {syncStatus === 'syncing' ? ' Hole den Stand …' : ''}</p>}
            {onedriveHinweis && onedriveHinweis !== 'anmelden' && <p className="text-red-600 mt-1">{onedriveHinweis}</p>}
            {onedriveHinweis === 'anmelden' && <p className="text-red-600 mt-1">Die Anmeldung ist abgelaufen. Bitte noch einmal verbinden.</p>}
            {onedriveKonto && syncStatus !== 'syncing' && (
              <button onClick={() => syncNow()} className="mt-2 text-sm text-stone-700 underline min-h-[44px]">Noch einmal versuchen</button>
            )}
          </div>
        )}
        <div className="space-y-3">
          {ONEDRIVE_EINGERICHTET && (
            <Karte icon={<Cloud size={22} className="text-stone-700" />} titel="Mit OneDrive verbinden"
              text="Wenn du dort schon abgleichst: Anmelden mit dem Schulkonto, der Stand kommt von selbst."
              onClick={async () => { await saveData({ settings: { ...settings, lehrerName: name.trim() || settings.lehrerName } }); onedriveAnmelden(false); }} />
          )}
          <Karte icon={<Upload size={22} className="text-stone-700" />} titel="Backup-Datei einspielen"
            text="Auf dem anderen Gerät: Einstellungen → Backup → Exportieren. Die Datei hier auswählen."
            onClick={() => dateiRef.current?.click()} />
          <input ref={dateiRef} type="file" accept="application/json,.json" className="hidden"
            onChange={async (e) => {
              const f = e.target.files?.[0];
              if (!f) return;
              try {
                const d = await leseBackup(f);
                if (!confirm(backupFrage(d))) return;
                await saveData({ ...d, settings: { ...d.settings, willkommenErledigt: true } });
                navigate('/');
              } catch (err) {
                setMeldung(err instanceof Error ? err.message : String(err));
              } finally {
                if (dateiRef.current) dateiRef.current.value = '';
              }
            }} />
        </div>
        {meldung && <p className="text-sm text-red-600 mt-3">{meldung}</p>}
      </div>
    );
  }

  return (
    <div className="pt-6">
      <h1 className="text-3xl font-light tracking-tight text-stone-800 font-display mb-1">
        {name.trim() ? `Hallo ${name.trim()}` : 'Los geht’s'}
      </h1>
      <p className="text-sm text-stone-600 mb-5">Wie soll deine erste Klasse ins Notenbuch kommen?</p>
      <div className="space-y-3">
        <Karte empfohlen icon={<Download size={22} className="text-stone-700" />} titel="Aus WebUntis holen"
          text="Mit deinem WebUntis-Konto anmelden und deine Kurse auswählen. Schülerlisten und eingetragene Klassenarbeiten kommen mit."
          onClick={() => { setSettings({ ...settings, lehrerName: name.trim() || settings.lehrerName }); navigate('/grades/webuntis-klassen'); }} />
        <Karte icon={<PenLine size={22} className="text-stone-700" />} titel="Selbst anlegen"
          text="Namen eintippen oder als Liste einfügen, z. B. aus Excel."
          onClick={() => setSchritt('selbst')} />
        <Karte icon={<Smartphone size={22} className="text-stone-700" />} titel="Von einem anderen Gerät"
          text="Über OneDrive oder eine Backup-Datei."
          onClick={() => setSchritt('geraet')} />
        <Karte icon={<Sparkles size={22} className="text-stone-700" />} titel="Erst mal ausprobieren"
          text="Beispielklasse mit erfundenen Namen und ein paar Noten. Mit einem Tipp wieder gelöscht."
          onClick={() => klasseAnlegen(beispielklasse())} />
      </div>
      <button onClick={() => setSettings(fertig)} className="w-full mt-5 text-sm text-stone-500 min-h-[44px]">
        Ohne Klasse starten
      </button>
    </div>
  );
}
