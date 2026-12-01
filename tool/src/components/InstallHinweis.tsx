import { useEffect, useState } from 'react';
import { Download, X } from 'lucide-react';

// Hinweis „Als App installieren“ (seit 2026-11-30), je nach Gerät und Browser mit der passenden
// Anleitung. Nur in der öffentlichen Fassung (https); in der installierten App selbst unsichtbar.
// Wo der Browser es anbietet (Chrome, Edge, Samsung Internet), gibt es einen Knopf, der direkt
// den Installationsdialog öffnet (beforeinstallprompt).

const WEG = 'notenbuch-install-hinweis-weg';

interface InstallEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

function installiert(): boolean {
  return window.matchMedia('(display-mode: standalone)').matches
    || window.matchMedia('(display-mode: window-controls-overlay)').matches
    || (navigator as Navigator & { standalone?: boolean }).standalone === true;
}

type Geraet = 'ios' | 'android' | 'windows' | 'mac' | 'linux' | 'anders';
type Browser = 'safari' | 'chrome' | 'edge' | 'firefox' | 'samsung' | 'anders';

function erkennen(): { geraet: Geraet; browser: Browser } {
  const ua = navigator.userAgent;
  // iPadOS meldet sich als Mac; erkennbar am Touchscreen.
  const ios = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
  const geraet: Geraet = ios ? 'ios' : /Android/.test(ua) ? 'android' : /Windows/.test(ua) ? 'windows'
    : /Macintosh/.test(ua) ? 'mac' : /Linux|CrOS/.test(ua) ? 'linux' : 'anders';
  const browser: Browser = /SamsungBrowser/.test(ua) ? 'samsung' : /EdgA?|EdgiOS|Edg\//.test(ua) ? 'edge'
    : /Firefox|FxiOS/.test(ua) ? 'firefox' : /CriOS|Chrome|Chromium/.test(ua) ? 'chrome'
    : /Safari/.test(ua) ? 'safari' : 'anders';
  return { geraet, browser };
}

function anleitung(geraet: Geraet, browser: Browser): { titel: string; schritte: string[]; hinweis?: string } {
  if (geraet === 'ios') {
    const ipad = navigator.maxTouchPoints > 1 && /Macintosh|iPad/.test(navigator.userAgent);
    const wo = browser === 'safari' ? (ipad ? 'Es liegt oben rechts.' : 'Es liegt unten in der Leiste, ggf. erst auf „…“ tippen.') : 'Es liegt in der Adressleiste.';
    return {
      titel: ipad ? 'Auf dem iPad installieren' : 'Auf dem iPhone installieren',
      schritte: [
        `Auf das Teilen-Symbol tippen (Quadrat mit Pfeil nach oben). ${wo}`,
        'In der Liste nach unten wischen bzw. auf „Mehr“ tippen.',
        '„Zum Home-Bildschirm“ wählen, dann „Hinzufügen“.',
      ],
      hinweis: browser === 'safari' ? undefined
        : 'Fehlt der Eintrag, die Seite in Safari öffnen und dort hinzufügen.',
    };
  }
  if (geraet === 'android') {
    if (browser === 'samsung') return { titel: 'Auf dem Handy installieren', schritte: [
      'Unten auf das Menü (☰) tippen.', '„Seite hinzufügen zu“ → „Startbildschirm“ wählen.'] };
    if (browser === 'firefox') return { titel: 'Auf dem Handy installieren', schritte: [
      'Auf das Menü (⋮) tippen.', '„Installieren“ bzw. „Zum Startbildschirm hinzufügen“ wählen.'] };
    return { titel: 'Auf dem Handy installieren', schritte: [
      'Oben rechts auf das Menü (⋮) tippen.', '„App installieren“ bzw. „Zum Startbildschirm hinzufügen“ wählen.',
      'Mit „Installieren“ bestätigen.'] };
  }
  if (geraet === 'mac' && browser === 'safari') return { titel: 'Auf dem Mac installieren', schritte: [
    'In der Menüleiste „Ablage“ öffnen.', '„Zum Dock hinzufügen“ wählen.'] };
  if (browser === 'edge') return { titel: 'Am Computer installieren', schritte: [
    'Oben rechts auf „…“ klicken.', '„Apps“ → „Diese Website als App installieren“ wählen.',
    'Danach liegt das Notenbuch im Startmenü bzw. in der Taskleiste.'] };
  if (browser === 'chrome') return { titel: 'Am Computer installieren', schritte: [
    'Rechts in der Adressleiste auf das Installieren-Symbol klicken (Bildschirm mit Pfeil).',
    'Oder: Menü (⋮) → „App installieren“ (in neueren Versionen unter „Streamen, speichern und teilen“).',
    'Danach liegt das Notenbuch im Startmenü bzw. im Dock.'] };
  return { titel: 'Als App installieren', schritte: [
    'Firefox und manche andere Browser können keine Web-Apps installieren.',
    'Die Seite in Chrome oder Edge (Mac: Safari) öffnen und dort installieren.'] };
}

export default function InstallHinweis() {
  const [weg, setWeg] = useState(() => { try { return localStorage.getItem(WEG) === '1'; } catch { return false; } });
  const [offen, setOffen] = useState(false);
  const [ereignis, setEreignis] = useState<InstallEvent | null>(null);
  const [fertig, setFertig] = useState(installiert());

  useEffect(() => {
    const merken = (e: Event) => { e.preventDefault(); setEreignis(e as InstallEvent); };
    const installiertMelden = () => setFertig(true);
    window.addEventListener('beforeinstallprompt', merken);
    window.addEventListener('appinstalled', installiertMelden);
    return () => {
      window.removeEventListener('beforeinstallprompt', merken);
      window.removeEventListener('appinstalled', installiertMelden);
    };
  }, []);

  if (weg || fertig) return null;
  const { geraet, browser } = erkennen();
  const a = anleitung(geraet, browser);

  const ausblenden = () => { try { localStorage.setItem(WEG, '1'); } catch { /* egal */ } setWeg(true); };
  const installieren = async () => {
    if (!ereignis) { setOffen(true); return; }
    await ereignis.prompt();
    const { outcome } = await ereignis.userChoice;
    if (outcome === 'accepted') setFertig(true);
    setEreignis(null);
  };

  return (
    <div className="p-4 rounded-2xl border border-stone-200/60 bg-white/60 text-stone-800" data-tour="installieren">
      <div className="flex items-start gap-3">
        <div className="p-2 rounded-xl bg-stone-100 flex-shrink-0"><Download size={18} className="text-stone-700" /></div>
        <div className="flex-1">
          <div className="font-medium text-sm">Als App installieren</div>
          <div className="text-xs text-stone-500 mt-0.5">Mit Symbol auf dem Startbildschirm, im eigenen Fenster, auch offline.</div>
        </div>
        <button onClick={ausblenden} aria-label="Hinweis ausblenden" className="p-1 text-stone-400 min-h-[32px] min-w-[32px] flex items-center justify-center">
          <X size={16} />
        </button>
      </div>
      {offen ? (
        <div className="mt-3 text-sm">
          <div className="text-xs uppercase tracking-wider text-stone-500 mb-1.5">{a.titel}</div>
          <ol className="list-decimal pl-5 space-y-1 text-stone-700">{a.schritte.map((s) => <li key={s}>{s}</li>)}</ol>
          {a.hinweis && <p className="text-xs text-stone-500 mt-2">{a.hinweis}</p>}
          <p className="text-xs text-stone-500 mt-2">Die Daten bleiben auf diesem Gerät. Für alle Geräte mit demselben Stand
            in den Einstellungen OneDrive verbinden.</p>
        </div>
      ) : (
        <div className="mt-3 flex gap-2">
          <button onClick={installieren} className="flex-1 py-2.5 bg-stone-800 text-stone-50 rounded-xl text-sm font-medium min-h-[44px]">
            {ereignis ? 'Jetzt installieren' : 'So geht’s'}
          </button>
        </div>
      )}
    </div>
  );
}
