"""Bewertungen aus den Moodle-Kursen für die Website aufbereiten: assets/bewertungen.json.

Auftrag bohm 2026-12-17 („gefällt mir“ zum Entwurf; Variante A Website, Variante B Shop-Karte erst ab 5 Bewertungen).
Eingabe: das Ergebnis von `bauen/bewertungen.py` der Kurswerkstatt (`~/bewertungen/bewertungen-JJJJ-MM-TT.json`), das alle
abgegebenen Sterne ohne Auswahl zählt. Hierher kommt nur, was öffentlich sein darf:
- Gesamtnote, Anzahl und Verteilung über alle Kurse (immer alle Sterne, keine Auswahl),
- je Shop-Produkt (Zuordnung über moodle_kurs_id in kursshop.json) Anzahl und Note, die Note nur ab MIN_KURS Bewertungen,
- höchstens MAX_STIMMEN Sätze, die die Person selbst freigegeben hat, wörtlich, die zuletzt abgegebenen zuerst;
  Vorname/Fach/Schulform nur bei der Freigabe „Ja, mit Angaben“.
Bei 0 Bewertungen blendet die Website alles aus (assets/bewertungen.js). Wiederholbar; Ergebnis wird committet.

Aufruf: python server/bewertungen.py ~/bewertungen/bewertungen-2026-12-17.json
"""

import argparse
import json
from pathlib import Path

WURZEL = Path(__file__).resolve().parent.parent
KONFIG = WURZEL / "server" / "kursshop.json"
ZIEL = WURZEL / "assets" / "bewertungen.json"
MIN_KURS = 5        # Note je Kurs erst ab so vielen Bewertungen
MAX_STIMMEN = 4
MAX_SATZ = 400      # längere Sätze werden nicht gezeigt (nicht gekürzt: wörtlich oder gar nicht)


def kurs_zuordnung(konfig: dict) -> dict[int, dict]:
    """Moodle-Kurs-ID → {produkt, titel} für Einzelkurse und kostenlose Kurse."""
    out = {}
    for key, p in konfig.get("produkte", {}).items():
        if p.get("moodle_kurs_id") and not p.get("enthaelt"):
            out[int(p["moodle_kurs_id"])] = {"produkt": key, "titel": p["titel"]}
    for f in konfig.get("kostenlos", []):
        out.setdefault(int(f["moodle_kurs_id"]), {"produkt": None, "titel": f["titel"]})
    return out


def aufbereiten(roh: dict, konfig: dict) -> dict:
    zuo = kurs_zuordnung(konfig)
    je_produkt = {}
    for kid, v in (roh.get("je_kurs") or {}).items():
        z = zuo.get(int(kid))
        if not z or not z["produkt"]:
            continue
        n = int(v.get("bewertungen") or 0)
        je_produkt[z["produkt"]] = {"bewertungen": n, "mittel": v.get("mittel") if n >= MIN_KURS else None}
    titel_von_name = {}
    for kid, v in (roh.get("je_kurs") or {}).items():
        z = zuo.get(int(kid))
        titel_von_name[v.get("kurs")] = z["titel"] if z else v.get("kurs")
    stimmen = []
    for s in reversed(roh.get("freigegebene_stimmen") or []):
        satz = " ".join(str(s.get("satz") or "").split())
        if not satz or len(satz) > MAX_SATZ:
            continue
        stimmen.append({"satz": satz, "angaben": " ".join(str(s.get("angaben") or "").split())[:80],
                        "kurs": titel_von_name.get(s.get("kurs"), s.get("kurs") or "")})
        if len(stimmen) >= MAX_STIMMEN:
            break
    n = int(roh.get("bewertungen") or 0)
    vert = {str(k): int((roh.get("verteilung") or {}).get(str(k), (roh.get("verteilung") or {}).get(k, 0)) or 0)
            for k in range(1, 6)}
    return {"_hinweis": "erzeugt von server/bewertungen.py aus der Auswertung der Moodle-Rückmeldebögen, nicht von Hand ändern",
            "stand": roh.get("stand"), "bewertungen": n, "mittel": roh.get("mittel") if n else None,
            "verteilung": vert, "kurse_mit_bewertung": sum(1 for v in (roh.get("je_kurs") or {}).values() if v.get("bewertungen")),
            "min_kurs": MIN_KURS, "je_produkt": je_produkt, "stimmen": stimmen if n else []}


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("auswertung", type=Path)
    a = ap.parse_args()
    roh = json.loads(a.auswertung.read_text(encoding="utf-8"))
    erg = aufbereiten(roh, json.loads(KONFIG.read_text(encoding="utf-8")))
    ZIEL.write_text(json.dumps(erg, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    print(f"{ZIEL.relative_to(WURZEL)}: {erg['bewertungen']} Bewertungen, {len(erg['stimmen'])} Stimmen")


if __name__ == "__main__":
    main()
