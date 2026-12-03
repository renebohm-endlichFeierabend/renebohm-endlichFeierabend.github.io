import type { AppData } from '../types';

// Abgleich über das OneDrive des Schulkontos (seit 2026-11-30). Anmeldung per OAuth 2.0
// Authorization Code mit PKCE als Single-Page-App (ohne Bibliothek, ohne Geheimnis), volle
// Weiterleitung statt Popup, damit es auch in installierten Web-Apps auf iPad/Android geht.
// Die Daten liegen als eine Datei im App-Ordner des eigenen OneDrive (Apps/<App-Name>/).
//
// Recht: Files.ReadWrite (nur die eigenen Dateien). Files.ReadWrite.AppFolder wäre enger, gilt
// laut Microsoft-Doku aber verlässlich nur für private Konten.
//
// Refresh-Tokens für Single-Page-Apps gelten bei Microsoft höchstens 24 Stunden. Danach wird
// einmal still (prompt=none) neu angemeldet; klappt das nicht, zeigt die App „Neu anmelden“.

export const ONEDRIVE_CLIENT_ID = '1c5f1da4-1fb8-46b1-a079-b6629589a1d3';   // App-Registrierung „Feierabend-Notenbuch“ im LFSM-Tenant (03.12.2026)
const TENANT = 'lfsm.de';
const AUTHORITY = `https://login.microsoftonline.com/${TENANT}/oauth2/v2.0`;
const SCOPE = 'openid profile offline_access Files.ReadWrite';
const DATEI = 'https://graph.microsoft.com/v1.0/me/drive/special/approot:/notenbuch.json:';
const SPEICHER = 'notenbuch-onedrive';          // localStorage: Anmeldung (keine Noten)
const PKCE = 'notenbuch-onedrive-pkce';         // sessionStorage: Prüfwert während der Weiterleitung
const STILL_VERSUCHT = 'notenbuch-onedrive-still';
export const ERSTABGLEICH = 'notenbuch-onedrive-erst';   // nach einer Anmeldung von Hand: bei zwei Ständen fragen

export const ONEDRIVE_EINGERICHTET = !ONEDRIVE_CLIENT_ID.includes('FEHLT');

export interface OneDriveAnmeldung {
  konto: string;
  accessToken: string;
  ablauf: number;              // ms, Access-Token
  refreshToken: string;
  refreshAblauf: number;       // ms, höchstens 24 h
  eTag?: string;               // Stand der Datei beim letzten Abgleich
}

export class AnmeldungNoetig extends Error {
  constructor() { super('Anmeldung bei Microsoft nötig'); }
}

function redirectUri(): string {
  return location.origin + location.pathname;   // z. B. https://…github.io/tool/ (HashRouter: Pfad bleibt fest)
}

function lade(): OneDriveAnmeldung | null {
  try { return JSON.parse(localStorage.getItem(SPEICHER) || 'null'); } catch { return null; }
}

function speichere(a: OneDriveAnmeldung | null): void {
  try {
    if (a) localStorage.setItem(SPEICHER, JSON.stringify(a)); else localStorage.removeItem(SPEICHER);
  } catch { /* privater Modus: dann eben nur für diese Sitzung */ }
}

export function anmeldung(): OneDriveAnmeldung | null {
  return lade();
}

function zufall(laenge = 32): string {
  const b = crypto.getRandomValues(new Uint8Array(laenge));
  return btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

async function challenge(verifier: string): Promise<string> {
  const h = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)));
  return btoa(String.fromCharCode(...h)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** Leitet zur Microsoft-Anmeldung weiter. still=true: ohne Rückfrage (prompt=none). */
export async function anmelden(still = false): Promise<void> {
  const verifier = zufall(48);
  const state = zufall(16);
  sessionStorage.setItem(PKCE, JSON.stringify({ verifier, state, still }));
  const p = new URLSearchParams({
    client_id: ONEDRIVE_CLIENT_ID, response_type: 'code', redirect_uri: redirectUri(),
    scope: SCOPE, state, code_challenge: await challenge(verifier), code_challenge_method: 'S256',
    response_mode: 'query',
  });
  const alt = lade();
  if (still) p.set('prompt', 'none');
  if (alt?.konto) p.set('login_hint', alt.konto);
  location.assign(`${AUTHORITY}/authorize?${p}`);
}

async function tokenAnfrage(params: Record<string, string>): Promise<OneDriveAnmeldung> {
  const res = await fetch(`${AUTHORITY}/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: ONEDRIVE_CLIENT_ID, scope: SCOPE, ...params }),
  });
  const j = await res.json();
  if (!res.ok) throw new Error(j.error_description?.split('\r\n')[0] || j.error || `Token: ${res.status}`);
  let konto = lade()?.konto ?? '';
  if (j.id_token) {
    try {
      const teil = j.id_token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
      const claims = JSON.parse(decodeURIComponent(escape(atob(teil))));
      konto = claims.preferred_username || claims.email || konto;
    } catch { /* Kontoname ist nur Anzeige */ }
  }
  const jetzt = Date.now();
  return {
    konto, accessToken: j.access_token, ablauf: jetzt + (j.expires_in - 120) * 1000,
    refreshToken: j.refresh_token,
    // SPA-Refresh-Tokens: 24 h ab der ersten Anmeldung; beim Erneuern bleibt die Frist bestehen.
    refreshAblauf: params.grant_type === 'refresh_token' ? (lade()?.refreshAblauf ?? jetzt) : jetzt + 23.5 * 3600 * 1000,
    eTag: lade()?.eTag,
  };
}

/**
 * Beim Start aufrufen: Kommt die Seite gerade von der Microsoft-Anmeldung zurück, wird der Code
 * eingelöst. Gibt zurück, ob eine Rückkehr verarbeitet wurde, und ggf. eine Fehlermeldung.
 */
export async function rueckkehrVerarbeiten(): Promise<{ verarbeitet: boolean; fehler?: string }> {
  const q = new URLSearchParams(location.search);
  if (!q.has('code') && !q.has('error')) return { verarbeitet: false };
  const gemerkt = JSON.parse(sessionStorage.getItem(PKCE) || 'null');
  sessionStorage.removeItem(PKCE);
  history.replaceState(null, '', redirectUri() + location.hash);
  if (!gemerkt || q.get('state') !== gemerkt.state) return { verarbeitet: true, fehler: 'Anmeldung passt nicht zu diesem Gerät, bitte noch einmal.' };
  if (q.has('error')) {
    // Stiller Versuch gescheitert (login_required o. Ä.): kein Fehler, nur Knopf „Neu anmelden“.
    return { verarbeitet: true, fehler: gemerkt.still ? undefined : (q.get('error_description') || q.get('error') || '').split('\n')[0] };
  }
  try {
    const a = await tokenAnfrage({ grant_type: 'authorization_code', code: q.get('code')!, redirect_uri: redirectUri(), code_verifier: gemerkt.verifier });
    speichere(a);
    sessionStorage.removeItem(STILL_VERSUCHT);
    if (!gemerkt.still) sessionStorage.setItem(ERSTABGLEICH, '1');
    return { verarbeitet: true };
  } catch (e) {
    return { verarbeitet: true, fehler: e instanceof Error ? e.message : String(e) };
  }
}

/** Gültiges Access-Token; erneuert mit dem Refresh-Token. Wirft AnmeldungNoetig, wenn beides abgelaufen ist. */
async function token(): Promise<OneDriveAnmeldung> {
  const a = lade();
  if (!a) throw new AnmeldungNoetig();
  if (Date.now() < a.ablauf) return a;
  if (Date.now() < a.refreshAblauf && a.refreshToken) {
    try {
      const neu = await tokenAnfrage({ grant_type: 'refresh_token', refresh_token: a.refreshToken });
      speichere(neu);
      return neu;
    } catch { /* abgelaufen oder widerrufen */ }
  }
  throw new AnmeldungNoetig();
}

/** Einmal je Sitzung still neu anmelden (kurze Weiterleitung), wenn die 24 h um sind. */
export async function stillErneuern(): Promise<boolean> {
  if (!lade() || sessionStorage.getItem(STILL_VERSUCHT)) return false;
  sessionStorage.setItem(STILL_VERSUCHT, '1');
  await anmelden(true);
  return true;
}

export function abmelden(): void {
  speichere(null);
}

async function graph(url: string, init: RequestInit = {}): Promise<Response> {
  const a = await token();
  return fetch(url, { ...init, headers: { Authorization: `Bearer ${a.accessToken}`, ...(init.headers || {}) } });
}

/** Liest die Datei. null, wenn es sie noch nicht gibt. */
export async function holeAusOneDrive(): Promise<{ daten: AppData; eTag: string } | null> {
  const meta = await graph(`${DATEI}?select=eTag,id`);
  if (meta.status === 404) return null;
  if (!meta.ok) throw new Error(`OneDrive: ${meta.status}`);
  const { eTag } = await meta.json();
  const inhalt = await graph(`${DATEI}/content`);
  if (!inhalt.ok) throw new Error(`OneDrive: ${inhalt.status}`);
  return { daten: await inhalt.json(), eTag };
}

/** Schreibt die Datei. Mit eTag nur, wenn sie seitdem niemand geändert hat (sonst 'konflikt'). */
export async function schreibeInOneDrive(daten: AppData, eTag: string | null): Promise<'ok' | 'konflikt'> {
  const res = await graph(`${DATEI}/content`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', ...(eTag ? { 'If-Match': eTag } : { 'If-None-Match': '*' }) },
    body: JSON.stringify(daten),
  });
  if (res.status === 412 || res.status === 409) return 'konflikt';
  if (!res.ok) throw new Error(`OneDrive: ${res.status}`);
  const j = await res.json();
  const a = lade();
  if (a) speichere({ ...a, eTag: j.eTag });
  return 'ok';
}
