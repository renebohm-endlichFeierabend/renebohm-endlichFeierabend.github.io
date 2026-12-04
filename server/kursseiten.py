"""Kursseiten /kurse/<kurs>.html und Kursfelder in kursshop.json aus den Quellen der Kurswerkstatt erzeugen.

Auftrag bohm 2026-12-04 („Texte ok, B gleich“): Lehrkräfte sollen einen Kurs ansehen können, bevor sie buchen. Eine Quelle:
- `server/kursshop.json` bekommt je Kurs die Felder `dauer`, `inhalt` (Modultitel, ohne Start und Abschluss) und `seite`;
  Pakete bekommen als `inhalt` die Titel der enthaltenen Kurse. Gleiches für die kostenlosen Kurse (`kostenlos`, Zuordnung über
  die Moodle-Kurs-ID).
- Je sichtbarem Einzelkurs und kostenlosem Kurs eine statische Seite (Kopf und Fuß aus `kurse/index.html`).

Quellen (nur lesen): `<kurswerkstatt>/kurse/<kurs>/steckbrief.md` (Abschnitt „Am Ende haben Sie …“, Zeilen „Dauer“ und
„Geräte“) und `<kurswerkstatt>/kurse/<kurs>/module/*.md` (Kopf `titel`, `kernidee`). Markierungen [B]/[E]/[U] und
HTML-Kommentare werden entfernt. Wiederholbar; Ergebnis wird committet, auf dem Server läuft das Skript nicht.

Aufruf: python server/kursseiten.py [--kurswerkstatt ~/dev/kurswerkstatt]
"""

import argparse
import html
import json
import re
from pathlib import Path

WURZEL = Path(__file__).resolve().parent.parent
KONFIG = WURZEL / "server" / "kursshop.json"
VORLAGE = WURZEL / "kurse" / "index.html"
# kostenlose Kurse: Moodle-Kurs-ID → Ordner der Kurswerkstatt
FREI_ORDNER = {38: "chatgpt-einstieg", 40: "ki-arbeitsplatz"}
MARKER = re.compile(r"\s*\[(?:B|E|U)\]")


def _sauber(text: str) -> str:
    text = re.sub(r"<!--.*?-->", "", text, flags=re.S)
    return " ".join(MARKER.sub("", text).split())


def _kopf(pfad: Path) -> dict:
    t = pfad.read_text(encoding="utf-8")
    m = re.match(r"---\n(.*?)\n---", t, re.S)
    out = {}
    for zeile in (m.group(1).splitlines() if m else []):
        k = re.match(r'^(\w+):\s*"?(.*?)"?\s*(?:#.*)?$', zeile)
        if k:
            out[k.group(1)] = k.group(2)
    return out


def _punkt(steckbrief: str, name: str) -> str:
    """Wert einer Aufzählungszeile „- **Name:** …“ samt eingerückter Folgezeilen."""
    m = re.search(rf"^- \*\*{name}:\*\*(.*(?:\n  .*)*)", steckbrief, re.M)
    return _sauber(m.group(1)) if m else ""


def kurs_daten(ordner: Path) -> dict:
    steck = (ordner / "steckbrief.md").read_text(encoding="utf-8")
    ende = re.search(r"^## Am Ende haben Sie …\n(.*?)(?:\n\n|\n## )", steck, re.S | re.M)
    ziel = _sauber(ende.group(1)) if ende else ""
    ziel = re.sub(r"^…\s*", "", ziel)
    dauer_lang = _punkt(steck, "Dauer")
    dauer = re.split(r",\s|\s\(|:|;", dauer_lang)[0].strip().rstrip(".")
    geraete = _punkt(steck, "Geräte")
    module = []
    for m in sorted((ordner / "module").glob("*.md")):
        k = _kopf(m)
        nr = int(k.get("modul", "0") or 0)
        titel = k.get("titel", "")
        if nr == 0 or titel.lower().startswith("abschluss"):
            continue
        module.append({"titel": titel, "kernidee": k.get("kernidee", "")})
    return {"ziel": ziel, "dauer": dauer, "geraete": geraete, "module": module}


def _inline(text: str) -> str:
    """**fett** → <strong>, sonst maskiert."""
    teile = re.split(r"\*\*(.+?)\*\*", text)
    return "".join(f"<strong>{html.escape(t)}</strong>" if i % 2 else html.escape(t) for i, t in enumerate(teile))


def _rahmen() -> tuple[str, str]:
    t = VORLAGE.read_text(encoding="utf-8")
    kopf = t[:t.index("</nav>") + len("</nav>")]
    kopf = re.sub(r"<style>.*?</style>", "<style>{STIL}</style>", kopf, count=1, flags=re.S)
    kopf = re.sub(r"<!--.*?-->", "<!-- erzeugt von server/kursseiten.py aus kursshop.json und der Kurswerkstatt, nicht von Hand ändern -->",
                  kopf, count=1, flags=re.S)
    fuss = t[t.index('<footer class="ef-footer">'):t.index("<script>")]
    skript = t[t.rindex("<script>"):]
    return kopf, fuss + skript


STIL = """
  .page-hero{background:linear-gradient(160deg,#0B2240,#0D3A6B);color:var(--on-dark);padding:72px 0 64px;}
  .page-hero h1{color:#fff;hyphens:auto;overflow-wrap:break-word;} .page-hero .lead{color:var(--on-dark-soft);margin:18px 0 26px;max-width:680px;}
  .page-hero .fakten{display:flex;flex-wrap:wrap;gap:10px;margin-bottom:26px;}
  .page-hero .fakten span{background:rgba(255,255,255,.12);border-radius:999px;padding:6px 14px;font-size:15px;}
  .ziel{background:var(--gruen-tint);border:1px solid #C9E3D2;border-radius:var(--r-lg);padding:26px 30px;}
  .ziel h2{color:var(--gruen-deep);font-size:24px;margin-bottom:8px;} .ziel p{margin:0;color:#2C5A3E;}
  .module{counter-reset:m;list-style:none;padding:0;margin:0;display:grid;gap:14px;}
  .module li{counter-increment:m;background:var(--card,#fff);border:1px solid var(--line,#E7DFCF);border-radius:var(--r-lg);
    padding:18px 22px 18px 64px;position:relative;}
  .module li::before{content:counter(m);position:absolute;left:20px;top:18px;width:30px;height:30px;border-radius:50%;
    background:var(--ink);color:#fff;font-family:var(--display);font-weight:700;display:flex;align-items:center;justify-content:center;}
  .module h3{font-size:19px;margin:0 0 4px;} .module p{margin:0;color:var(--text-soft);font-size:15.5px;}
  .buchen{display:flex;flex-wrap:wrap;gap:16px;align-items:center;margin-top:34px;}
  .buchen .preis{font-family:var(--display);font-weight:800;font-size:30px;color:var(--ink);}
  .zurueck{display:inline-block;margin-top:26px;color:var(--ink);font-weight:600;}
  @media (max-width:680px){.page-hero{padding:56px 0 48px;} .ziel{padding:22px;} .module li{padding:16px 18px 16px 58px;}}
"""


def seite(titel: str, beschreibung: str, d: dict, preis: str | None, link: str, kostenlos: bool) -> str:
    kopf, fuss = _rahmen()
    kopf = kopf.replace("{STIL}", STIL).replace("<title>Kurse · Endlich Feierabend</title>",
                                                f"<title>{html.escape(titel)} · Endlich Feierabend</title>")
    kopf = re.sub(r'<meta name="description" content="[^"]*">',
                  f'<meta name="description" content="{html.escape(beschreibung[:155])}">', kopf, count=1)
    fakten = [x for x in (d["dauer"], "Kostenlos" if kostenlos else (f"{preis} einmalig" if preis else ""),
                          "Im Moodle, im eigenen Tempo") if x]
    knopf = (f'<a href="{html.escape(link)}" class="btn btn--primary btn--lg">Kostenlos starten <svg><use href="#i-arrow"/></svg></a>'
             if kostenlos else
             f'<a href="{html.escape(link)}" class="btn btn--primary btn--lg">Jetzt buchen <svg><use href="#i-arrow"/></svg></a>')
    module = "\n".join(f"      <li><h3>{html.escape(m['titel'])}</h3>"
                       + (f"<p>{html.escape(m['kernidee'])}</p>" if m["kernidee"] else "") + "</li>" for m in d["module"])
    geraete = (f'<p class="muted" style="margin-top:18px;"><strong>Geräte:</strong> {_inline(d["geraete"])}</p>'
               if d["geraete"] else "")
    preis_html = "" if kostenlos else f'<span class="preis">{html.escape(preis or "")}</span>'
    mitte = f"""

<section class="page-hero">
  <div class="container">
    <div class="eyebrow on-dark">{'Kostenloser Kurs' if kostenlos else 'Online-Kurs im Moodle'}</div>
    <h1>{html.escape(titel)}</h1>
    <p class="lead">{html.escape(beschreibung)}</p>
    <div class="fakten">{''.join(f'<span>{html.escape(f)}</span>' for f in fakten)}</div>
    {knopf}
  </div>
</section>

<section class="section">
  <div class="container" style="max-width:860px;">
    <div class="ziel"><h2>Am Ende haben Sie …</h2><p>… {_inline(d['ziel'])}</p></div>
    {geraete}
    <div class="section-head" style="margin-top:48px;"><div class="eyebrow">Was drin ist</div><h2>Die Module</h2></div>
    <ol class="module">
{module}
    </ol>
    <div class="buchen">{preis_html}{knopf}</div>
    <a class="zurueck" href="/kurse/">← Alle Kurse</a>
  </div>
</section>

"""
    return kopf + mitte + fuss


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--kurswerkstatt", type=Path, default=Path.home() / "dev" / "kurswerkstatt")
    args = ap.parse_args()
    quellen = args.kurswerkstatt / "kurse"
    konfig = json.loads(KONFIG.read_text(encoding="utf-8"))
    import kursshop  # noqa: PLC0415 – Preisformat wie im Shop

    produkte = konfig["produkte"]
    geschrieben = []
    for key, p in produkte.items():
        if p.get("enthaelt"):
            p["inhalt"] = [produkte[k]["titel"] for k in p["enthaelt"]]
            p.pop("seite", None)
            continue
        ordner = quellen / key
        if p.get("art") != "einzelkurs" or not ordner.is_dir():
            continue
        d = kurs_daten(ordner)
        p["dauer"], p["inhalt"], p["seite"] = d["dauer"], [m["titel"] for m in d["module"]], f"/kurse/{key}.html"
        if p.get("sichtbar", True):
            (WURZEL / "kurse" / f"{key}.html").write_text(
                seite(p["titel"], p["beschreibung"], d, kursshop.euro(p["preis_cent"]), f"/api/kauf/bestellen?produkt={key}",
                      False), encoding="utf-8")
            geschrieben.append(key)
    moodle = konfig.get("moodle_url", "").rstrip("/")
    for f in konfig.get("kostenlos", []):
        key = FREI_ORDNER.get(f["moodle_kurs_id"])
        if not key:
            continue
        d = kurs_daten(quellen / key)
        f["dauer"], f["inhalt"], f["seite"] = d["dauer"], [m["titel"] for m in d["module"]], f"/kurse/{key}.html"
        (WURZEL / "kurse" / f"{key}.html").write_text(
            seite(f["titel"], f["beschreibung"], d, None, f"{moodle}/course/view.php?id={f['moodle_kurs_id']}", True),
            encoding="utf-8")
        geschrieben.append(key)
    KONFIG.write_text(json.dumps(konfig, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print("Kursseiten:", ", ".join(geschrieben))


if __name__ == "__main__":
    main()
