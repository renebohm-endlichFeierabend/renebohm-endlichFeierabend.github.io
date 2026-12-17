"""Tests für server/bewertungen.py (nur erfundene Daten)."""
import json
from pathlib import Path

import bewertungen as B

KONFIG = json.loads((Path(__file__).parent / "kursshop.json").read_text(encoding="utf-8"))


def roh(n_klausur=6, stimmen=None):
    return {"stand": "2026-12-20", "bewertungen": n_klausur + 2, "mittel": 4.4,
            "verteilung": {"1": 0, "2": 0, "3": 1, "4": 2, "5": n_klausur - 1},
            "je_kurs": {"39": {"kurs": "Klausuren und Erwartungshorizonte mit KI", "antworten": n_klausur, "bewertungen": n_klausur, "mittel": 4.5},
                        "44": {"kurs": "AIS.chat in 30 Minuten", "antworten": 2, "bewertungen": 2, "mittel": 4.0},
                        "36": {"kurs": "Ein Arbeitsblatt, drei Niveaus", "antworten": 3, "bewertungen": 3, "mittel": 3.0}},
            "freigegebene_stimmen": stimmen or []}


def test_leer_zeigt_nichts():
    e = B.aufbereiten({"stand": "2026-12-17", "bewertungen": 0, "mittel": None, "verteilung": {}, "je_kurs": {},
                       "freigegebene_stimmen": [{"kurs": "x", "satz": "Test", "angaben": ""}]}, KONFIG)
    assert e["bewertungen"] == 0 and e["mittel"] is None and e["stimmen"] == []


def test_note_je_kurs_erst_ab_fuenf():
    e = B.aufbereiten(roh(), KONFIG)
    assert e["je_produkt"]["klausuren-mit-ki"] == {"bewertungen": 6, "mittel": 4.5}
    assert e["je_produkt"]["differenzieren-mit-ki"] == {"bewertungen": 3, "mittel": None}
    assert e["kurse_mit_bewertung"] == 3 and e["mittel"] == 4.4


def test_stimmen_neueste_zuerst_hoechstens_vier_und_wortlich():
    st = [{"kurs": "Klausuren und Erwartungshorizonte mit KI", "satz": f"Satz {i}", "angaben": ""} for i in range(6)]
    st.append({"kurs": "Klausuren und Erwartungshorizonte mit KI", "satz": "x" * 500, "angaben": ""})
    e = B.aufbereiten(roh(stimmen=st), KONFIG)
    assert [s["satz"] for s in e["stimmen"]] == ["Satz 5", "Satz 4", "Satz 3", "Satz 2"]
    assert e["stimmen"][0]["kurs"] == "Klausuren und Erwartungshorizonte mit KI"


def test_nur_oeffentliche_felder():
    st = [{"kurs": "AIS.chat in 30 Minuten", "satz": "Gut", "angaben": "Anna, Mathe, Gymnasium", "sterne": 5}]
    e = B.aufbereiten(roh(stimmen=st), KONFIG)
    assert set(e["stimmen"][0]) == {"satz", "angaben", "kurs"}
    assert "antworten" not in json.dumps(e)
