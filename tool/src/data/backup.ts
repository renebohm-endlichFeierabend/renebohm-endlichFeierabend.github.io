import type { AppData } from '../types';
import { normalizeAppData } from './db';

/** Liest eine Backup-Datei des Notenbuchs. Wirft bei falschem Format. */
export async function leseBackup(file: File): Promise<AppData> {
  const parsed = JSON.parse(await file.text());
  if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.classes) || !Array.isArray(parsed.todos)) {
    throw new Error('Datei ist kein Notenbuch-Backup.');
  }
  return normalizeAppData(parsed);
}

export function backupFrage(data: AppData): string {
  const stand = new Date(data.lastModified).toLocaleString('de-DE');
  return `Backup vom ${stand} einspielen?\n\n${data.classes.length} Klassen, ${data.todos.length} Aufgaben, ${data.videos.length} Videos.\n` +
    `ACHTUNG: Die aktuellen Daten auf diesem Gerät werden ersetzt.`;
}
