"""Kursshop: Bestellen → Stripe-Webhook → Moodle, Erstattung, Kündigung. Stripe und Moodle sind nachgestellt,
es gibt keine echten Aufrufe. Aufruf: python -m pytest server/"""
import hashlib
import hmac
import json
import logging
import os
import re
import sqlite3
import sys
import time

import pytest

sys.path.insert(0, os.path.dirname(__file__))

WEBHOOK_SECRET = "whsec_nur_fuer_tests"
KOHORTE_ID = 7


class FakeMoodle:
    def __init__(self):
        self.users = {}            # id -> dict
        self.enrol = set()         # (userid, courseid)
        self.kohorte = set()       # userid
        self.aufrufe = []
        self.fehler = None         # Ausnahme, die beim nächsten Aufruf geworfen wird
        self.naechste_id = 100

    def __call__(self, funktion, **params):
        self.aufrufe.append((funktion, params))
        if self.fehler:
            f, self.fehler = self.fehler, None
            raise f
        if funktion == "core_user_get_users_by_field":
            wert = params["values"][0]
            return [u for u in self.users.values() if u[params["field"]] == wert]
        if funktion == "core_user_create_users":
            u = dict(params["users"][0], id=self.naechste_id)
            self.naechste_id += 1
            self.users[u["id"]] = u
            return [{"id": u["id"], "username": u["username"]}]
        if funktion == "enrol_manual_enrol_users":
            for e in params["enrolments"]:
                assert e["roleid"] == 5
                self.enrol.add((e["userid"], e["courseid"]))
            return None
        if funktion == "enrol_manual_unenrol_users":
            for e in params["enrolments"]:
                self.enrol.discard((e["userid"], e["courseid"]))
            return None
        if funktion == "core_cohort_add_cohort_members":
            m = params["members"][0]
            assert m["cohorttype"] == {"type": "idnumber", "value": "abo-alle-kurse"}
            self.kohorte.add(m["usertype"]["value"])
            return {"warnings": []}
        if funktion == "core_cohort_delete_cohort_members":
            m = params["members"][0]
            assert m["cohortid"] == KOHORTE_ID
            self.kohorte.discard(m["userid"])
            return None
        raise AssertionError(f"unerwartete Moodle-Funktion {funktion}")


class FakeStripe:
    def __init__(self):
        self.aufrufe = []

    def __call__(self, methode, pfad, daten=None, idempotenz=None):
        self.aufrufe.append((methode, pfad, daten, idempotenz))
        if methode == "GET" and pfad.startswith("/v1/prices/"):
            pid = pfad.rsplit("/", 1)[1]
            abo = pid == "price_abo"
            return {"id": pid, "active": True, "currency": "eur", "unit_amount": 499 if abo else 2900,
                    "type": "recurring" if abo else "one_time"}
        if methode == "POST" and pfad == "/v1/checkout/sessions":
            return {"id": f"cs_test_{len(self.aufrufe)}", "url": "https://checkout.stripe.com/c/pay/cs_test"}
        if methode == "DELETE" and pfad.startswith("/v1/subscriptions/"):
            return {"id": pfad.rsplit("/", 1)[1], "status": "canceled"}
        if methode == "POST" and pfad.startswith("/v1/subscriptions/"):
            return {"id": pfad.rsplit("/", 1)[1], "cancel_at_period_end": True,
                    "items": {"data": [{"current_period_end": 1798761600}]}}
        raise AssertionError(f"unerwarteter Stripe-Aufruf {methode} {pfad}")


@pytest.fixture
def shop(tmp_path, monkeypatch):
    monkeypatch.setenv("WEBSITE_DB", str(tmp_path / "t.db"))
    for k, v in dict(WEBSITE_SECRET="x" * 40, SITE_URL="https://beispiel.de", SMTP_HOST="h", SMTP_USER="u",
                     SMTP_PASSWORD="p", MAIL_FROM="info@beispiel.de", KURSSHOP_AKTIV="1",
                     STRIPE_SECRET_KEY="sk_test_platzhalter", STRIPE_WEBHOOK_SECRET=WEBHOOK_SECRET,
                     MOODLE_KURSSHOP_TOKEN="platzhalter", STRIPE_PRICE_MOODLE_KURSE_MIT_KI="price_einzel",
                     STRIPE_PRICE_ABO_ALLE_KURSE="price_abo", MOODLE_ABO_KOHORTE_ID=str(KOHORTE_ID),
                     KURSSHOP_ADMIN_MAIL="verwaltung@beispiel.de").items():
        monkeypatch.setenv(k, v)
    for k in ("KURSSHOP_AUSTRAGEN", "MOODLE_CREATEPASSWORD", "STRIPE_PORTAL_LOGIN_URL", "KURSSHOP_FREI_AKTIV",
              "KURSSHOP_AUFBEWAHRUNG_BUCHUNG_JAHRE", "KURSSHOP_AUFBEWAHRUNG_SONST_JAHRE"):
        monkeypatch.delenv(k, raising=False)
    import websiteapi
    import kursshop
    from fastapi.testclient import TestClient

    mails = []
    monkeypatch.setattr(websiteapi, "mail_senden",
                        lambda an, betreff, text, abmeldelink=None: mails.append((an, betreff, text)))
    moodle, stripe = FakeMoodle(), FakeStripe()
    monkeypatch.setattr(kursshop, "moodle_aufruf", moodle)
    monkeypatch.setattr(kursshop, "stripe_anfrage", stripe)
    kursshop._preis_cache.clear()

    class S:
        pass
    s = S()
    s.c, s.mails, s.moodle, s.stripe, s.k, s.db = TestClient(websiteapi.create_app()), mails, moodle, stripe, kursshop, tmp_path / "t.db"
    s.kunde = lambda: [m for m in mails if m[0] != "verwaltung@beispiel.de"]
    s.admin = lambda: [m for m in mails if m[0] == "verwaltung@beispiel.de"]
    return s


def senden(s, event, secret=WEBHOOK_SECRET, t=None):
    roh = json.dumps(event).encode()
    t = int(time.time()) if t is None else t
    sig = hmac.new(secret.encode(), f"{t}.".encode() + roh, hashlib.sha256).hexdigest()
    return s.c.post("/api/kauf/stripe", content=roh, headers={"Stripe-Signature": f"t={t},v1={sig}",
                                                               "Content-Type": "application/json"})


def abo_bestellung(s):
    """Das Abo ist auf /kurse/ ausgeblendet (sichtbar: false); Bestellung wie aus einem früheren Checkout."""
    import kursshop
    nr, t = kursshop.neue_bestellnr(), int(time.time())
    return nr, kursshop.checkout_daten(nr, "abo-alle-kurse", kursshop.produkte()["abo-alle-kurse"], "price_abo", t)


def bestellen(s, produkt="moodle-kurse-mit-ki"):
    r = s.c.post("/api/kauf/bestellen", data={"produkt": produkt, "widerruf": "ja", "wohnsitz": "ja"},
                 follow_redirects=False)
    assert r.status_code == 303 and r.headers["location"].startswith("https://checkout.stripe.com/")
    daten = s.stripe.aufrufe[-1][2]
    return daten["metadata"]["bestellnr"], daten


def checkout_event(nr, daten, eid="evt_1", email="max@beispiel.de", land="DE", paid="paid"):
    abo = daten["mode"] == "subscription"
    return {"id": eid, "type": "checkout.session.completed", "data": {"object": {
        "id": "cs_test_x" + eid, "object": "checkout.session", "mode": daten["mode"], "payment_status": paid,
        "client_reference_id": nr, "metadata": daten["metadata"], "amount_total": 499 if abo else 2900,
        "customer": "cus_1", "subscription": "sub_1" if abo else None, "payment_intent": None if abo else "pi_1",
        "customer_details": {"email": email, "name": "Max Mustermann", "address": {"country": land}}}}}


def zeilen(s, sql):
    with sqlite3.connect(s.db) as con:
        con.row_factory = sqlite3.Row
        return con.execute(sql).fetchall()


# --------------------------------------------------------------------------- Bestellseite

def test_bestellseite_und_checkout(shop):
    r = shop.c.get("/api/kauf/bestellen?produkt=moodle-kurse-mit-ki")
    assert r.status_code == 200 and "Zahlungspflichtig bestellen" in r.text and "29,00 €" in r.text
    assert "§ 19 Abs. 1 UStG" in r.text and 'name="widerruf"' in r.text
    assert shop.c.get("/api/kauf/bestellen?produkt=gibtsnicht").status_code == 404
    # ohne Häkchen keine Weiterleitung, keine Bestellung
    r = shop.c.post("/api/kauf/bestellen", data={"produkt": "moodle-kurse-mit-ki", "wohnsitz": "ja"}, follow_redirects=False)
    assert r.status_code == 400 and zeilen(shop, "SELECT * FROM kauf_bestellungen") == []

    nr, daten = bestellen(shop)
    assert re.fullmatch(r"EF-\d{8}-[0-9A-F]{8}", nr)
    assert daten["mode"] == "payment" and daten["locale"] == "de" and daten["client_reference_id"] == nr
    assert daten["invoice_creation"]["invoice_data"]["footer"] == "Nach § 19 Abs. 1 UStG wird keine Umsatzsteuer berechnet."
    assert daten["metadata"]["widerruf_version"] and int(daten["metadata"]["widerruf_zustimmung_ts"]) > 0
    assert daten["billing_address_collection"] == "required"
    assert shop.stripe.aufrufe[-1][3] == f"checkout-{nr}"  # Idempotency-Key
    (b,) = zeilen(shop, "SELECT * FROM kauf_bestellungen")
    assert b["status"] == "offen" and b["email"] is None and b["widerruf_zustimmung_am"] > 0
    assert "Widerrufsrecht verliere" in b["widerruf_text"]

    # Abo ist ausgeblendet: keine Bestellseite, technisch aber vollständig
    assert shop.c.get("/api/kauf/bestellen?produkt=abo-alle-kurse").status_code == 404
    _, abo = abo_bestellung(shop)
    assert abo["mode"] == "subscription" and "invoice_creation" not in abo
    assert abo["subscription_data"]["metadata"]["bestellnr"]


def test_shop_geschlossen_und_falscher_preis(shop, monkeypatch):
    monkeypatch.setenv("KURSSHOP_AKTIV", "0")
    assert shop.c.get("/api/kauf/bestellen?produkt=moodle-kurse-mit-ki").status_code == 503
    monkeypatch.setenv("KURSSHOP_AKTIV", "1")
    monkeypatch.setenv("STRIPE_PRICE_MOODLE_KURSE_MIT_KI", "price_abo")  # Abo-Preis an Einzelkurs: passt nicht
    r = shop.c.post("/api/kauf/bestellen", data={"produkt": "moodle-kurse-mit-ki", "widerruf": "ja", "wohnsitz": "ja"},
                    follow_redirects=False)
    assert r.status_code == 503 and zeilen(shop, "SELECT * FROM kauf_bestellungen") == []


# --------------------------------------------------------------------------- Signatur

def test_signatur(shop):
    k = shop.k
    roh = b'{"id":"evt_x"}'
    t = 1_700_000_000
    sig = hmac.new(b"geheim", f"{t}.".encode() + roh, hashlib.sha256).hexdigest()
    assert k.signatur_ok(roh, f"t={t},v1={sig}", "geheim", jetzt_s=t + 10)
    assert k.signatur_ok(roh, f"t={t},v1=abc,v1={sig},v0=egal", "geheim", jetzt_s=t)  # mehrere v1 (Schlüsselwechsel)
    assert not k.signatur_ok(roh, f"t={t},v1={sig}", "geheim", jetzt_s=t + 301)       # zu alt
    assert not k.signatur_ok(roh + b" ", f"t={t},v1={sig}", "geheim", jetzt_s=t)       # Inhalt verändert
    assert not k.signatur_ok(roh, f"t={t},v1={sig}", "anders", jetzt_s=t)
    assert not k.signatur_ok(roh, "", "geheim") and not k.signatur_ok(roh, "t=abc,v1=00", "geheim")

    ev = {"id": "evt_sig", "type": "invoice.paid", "data": {"object": {}}}
    assert senden(shop, ev, secret="whsec_falsch").status_code == 400
    assert senden(shop, ev, t=int(time.time()) - 3600).status_code == 400
    assert shop.c.post("/api/kauf/stripe", content=b"{}").status_code == 400
    assert senden(shop, ev).status_code == 200


def test_webhook_ohne_secret(shop, monkeypatch):
    monkeypatch.delenv("STRIPE_WEBHOOK_SECRET")
    assert senden(shop, {"id": "evt_1", "type": "x", "data": {}}).status_code == 503


# --------------------------------------------------------------------------- Einzelkurs

def test_einzelkurs_neues_konto_idempotent(shop, caplog):
    caplog.set_level(logging.DEBUG)
    nr, daten = bestellen(shop)
    ev = checkout_event(nr, daten, email="Max@Beispiel.de")
    r = senden(shop, ev)
    assert r.status_code == 200 and r.json()["ergebnis"] == "freigeschaltet"

    (u,) = shop.moodle.users.values()
    assert u["email"] == "max@beispiel.de" and u["username"] == "max@beispiel.de"
    assert u["firstname"] == "Max" and u["lastname"] == "Mustermann" and "createpassword" not in u
    assert u["preferences"] == [{"type": "auth_forcepasswordchange", "value": "1"}]
    pw = u["password"]
    assert len(pw) == 16 and re.search(r"[A-Z]", pw) and re.search(r"[a-z]", pw) and re.search(r"\d", pw) \
        and re.search(r"[^A-Za-z0-9]", pw)
    assert shop.moodle.enrol == {(u["id"], 31)}

    (kunde,) = shop.kunde()
    assert kunde[0] == "max@beispiel.de" and nr in kunde[1]
    text = kunde[2]
    assert pw in text and "Benutzername:  max@beispiel.de" in text and "/login/index.php" in text
    assert "course/view.php?id=31" in text and "Fragen & Antworten" in text and "Zeig dein Ergebnis" in text
    assert "Widerrufsrecht" in text and "§ 19 Abs. 1 UStG" in text
    # Passwort nie im Log, nie in der Datenbank
    assert pw not in caplog.text
    with open(shop.db, "rb") as f:
        assert pw.encode() not in f.read()
    assert all(pw not in str(tuple(z)) for t in ("kauf_bestellungen", "kauf_ereignisse")
               for z in zeilen(shop, f"SELECT * FROM {t}"))
    (b,) = zeilen(shop, "SELECT * FROM kauf_bestellungen")
    assert b["status"] == "aktiv" and b["moodle_userid"] == u["id"] and b["stripe_payment_intent"] == "pi_1"
    assert b["zugang_mail_am"] and b["land"] == "DE"

    # dasselbe Ereignis erneut: nichts passiert
    n_moodle, n_mails = len(shop.moodle.aufrufe), len(shop.mails)
    assert senden(shop, ev).json()["status"] == "schon verarbeitet"
    # anderes Ereignis zur selben Bestellung (z. B. async_payment_succeeded): auch nichts
    ev2 = dict(ev, id="evt_2", type="checkout.session.async_payment_succeeded")
    assert "schon bearbeitet" in senden(shop, ev2).json()["ergebnis"]
    assert len(shop.moodle.aufrufe) == n_moodle and len(shop.mails) == n_mails


def test_einzelkurs_vorhandenes_konto(shop):
    shop.moodle.users[5] = {"id": 5, "username": "erika", "email": "erika@beispiel.de"}
    nr, daten = bestellen(shop)
    assert senden(shop, checkout_event(nr, daten, email="erika@beispiel.de")).status_code == 200
    assert not any(f == "core_user_create_users" for f, _ in shop.moodle.aufrufe)
    assert shop.moodle.enrol == {(5, 31)}
    text = shop.kunde()[0][2]
    assert "schon ein Konto" in text and "erika" in text and "Startpasswort" not in text
    assert "Antworten Sie einfach" in text and "forgot_password" not in text


def test_vorhandenes_konto_passwort_vergessen_ueber_moodle(shop, monkeypatch):
    monkeypatch.setenv("MOODLE_CREATEPASSWORD", "1")  # Moodle verschickt Mails
    shop.moodle.users[5] = {"id": 5, "username": "erika", "email": "erika@beispiel.de"}
    nr, daten = bestellen(shop)
    senden(shop, checkout_event(nr, daten, email="erika@beispiel.de"))
    assert "/login/forgot_password.php" in shop.kunde()[0][2]


def test_createpassword_schalter(shop, monkeypatch):
    monkeypatch.setenv("MOODLE_CREATEPASSWORD", "1")
    nr, daten = bestellen(shop)
    senden(shop, checkout_event(nr, daten))
    (u,) = shop.moodle.users.values()
    assert u["createpassword"] == 1 and "password" not in u and "preferences" not in u
    assert "Startpasswort" not in shop.kunde()[0][2]


def test_moodle_nicht_erreichbar_wird_wiederholt(shop):
    nr, daten = bestellen(shop)
    ev = checkout_event(nr, daten)
    shop.moodle.fehler = shop.k.VoruebergehenderFehler("Moodle weg")
    assert senden(shop, ev).status_code == 503
    assert shop.kunde() == []
    assert senden(shop, ev).status_code == 200  # Stripe wiederholt
    assert len(shop.moodle.enrol) == 1 and len(shop.kunde()) == 1
    (e,) = zeilen(shop, "SELECT * FROM kauf_ereignisse")
    assert e["erledigt"] == 1 and e["versuche"] == 2


def test_ohne_smtp_keine_freischaltung(shop, monkeypatch):
    nr, daten = bestellen(shop)
    monkeypatch.setenv("SMTP_PASSWORD", "")
    assert senden(shop, checkout_event(nr, daten)).status_code == 503
    assert shop.moodle.users == {}


def test_ausstehende_zahlung_und_ausland(shop):
    nr, daten = bestellen(shop)
    assert senden(shop, checkout_event(nr, daten, paid="unpaid")).json()["ergebnis"] == "wartet auf Zahlungseingang"
    assert shop.moodle.enrol == set()
    ev = checkout_event(nr, daten, eid="evt_2", land="AT")
    ev["type"] = "checkout.session.async_payment_succeeded"
    assert senden(shop, ev).json()["ergebnis"] == "freigeschaltet"
    assert any("außerhalb Deutschlands" in m[1] for m in shop.admin())


def test_fremde_sitzung_ignoriert(shop):
    ev = {"id": "evt_f", "type": "checkout.session.completed", "data": {"object": {"metadata": {}}}}
    assert "ignoriert" in senden(shop, ev).json()["ergebnis"]


def test_erstattung_einzelkurs_schalter_aus(shop, monkeypatch):
    monkeypatch.setenv("KURSSHOP_AUSTRAGEN", "0")
    nr, daten = bestellen(shop)
    senden(shop, checkout_event(nr, daten))
    charge = {"id": "ch_1", "object": "charge", "payment_intent": "pi_1", "customer": "cus_1", "refunded": True,
              "amount_refunded": 2900}
    # Schalter aus: nicht austragen, Mail an Verwaltung
    r = senden(shop, {"id": "evt_r1", "type": "charge.refunded", "data": {"object": charge}})
    assert r.status_code == 200 and len(shop.moodle.enrol) == 1
    assert not any(f == "enrol_manual_unenrol_users" for f, _ in shop.moodle.aufrufe)
    assert any("Bitte austragen" in m[1] and "user/index.php?id=31" in m[2] for m in shop.admin())
    assert zeilen(shop, "SELECT status FROM kauf_bestellungen")[0][0] == "erstattet"


def test_erstattung_standard_austragen_und_dispute(shop, monkeypatch):
    nr, daten = bestellen(shop)
    senden(shop, checkout_event(nr, daten))
    dispute = {"id": "dp_1", "object": "dispute", "charge": "ch_1", "payment_intent": "pi_1"}
    assert senden(shop, {"id": "evt_d", "type": "charge.dispute.created", "data": {"object": dispute}}).status_code == 200
    assert shop.moodle.enrol == set()
    # Teilerstattung: nur melden
    nr2, daten2 = bestellen(shop)
    ev = checkout_event(nr2, daten2, eid="evt_3")
    ev["data"]["object"]["payment_intent"] = "pi_2"
    senden(shop, ev)
    teil = {"id": "ch_2", "payment_intent": "pi_2", "refunded": False, "amount_refunded": 500}
    assert "Teilerstattung" in senden(shop, {"id": "evt_t", "type": "charge.refunded", "data": {"object": teil}}).json()["ergebnis"]
    assert len(shop.moodle.enrol) == 1


# --------------------------------------------------------------------------- Abo

def abo_kaufen(shop):
    nr, daten = abo_bestellung(shop)
    assert senden(shop, checkout_event(nr, daten, eid="evt_abo")).json()["ergebnis"] == "freigeschaltet"
    (u,) = shop.moodle.users.values()
    assert shop.moodle.kohorte == {u["id"]} and shop.moodle.enrol == set()
    return nr, u


def test_abo_ablauf(shop):
    nr, u = abo_kaufen(shop)
    assert "vertraege-kuendigen.html" in shop.kunde()[0][2]
    # erste Rechnung (kann auch vor dem Checkout kommen) und Verlängerung
    inv = {"id": "in_1", "object": "invoice", "billing_reason": "subscription_cycle",
           "parent": {"subscription_details": {"subscription": "sub_1"}},
           "lines": {"data": [{"period": {"start": 1, "end": 1798761600}}]}}
    shop.moodle.kohorte.clear()  # z. B. von Hand entfernt: Verlängerung stellt die Mitgliedschaft wieder her
    assert senden(shop, {"id": "evt_i", "type": "invoice.paid", "data": {"object": inv}}).status_code == 200
    assert shop.moodle.kohorte == {u["id"]}
    assert zeilen(shop, "SELECT bezahlt_bis FROM kauf_bestellungen")[0][0] == 1798761600
    # Kündigung im Stripe-Kundenportal (zum Periodenende), dann Ende
    sub = {"id": "sub_1", "object": "subscription", "status": "active", "cancel_at_period_end": True,
           "current_period_end": 1798761600}
    senden(shop, {"id": "evt_u", "type": "customer.subscription.updated", "data": {"object": sub}})
    assert zeilen(shop, "SELECT status FROM kauf_bestellungen")[0][0] == "gekuendigt"
    assert shop.moodle.kohorte == {u["id"]}
    sub = dict(sub, status="canceled")
    assert senden(shop, {"id": "evt_del", "type": "customer.subscription.deleted", "data": {"object": sub}}).status_code == 200
    assert shop.moodle.kohorte == set()
    assert zeilen(shop, "SELECT status FROM kauf_bestellungen")[0][0] == "beendet"


def test_abo_zahlungsausfall_und_erstattung(shop):
    nr, u = abo_kaufen(shop)
    sub = {"id": "sub_1", "status": "unpaid"}
    senden(shop, {"id": "evt_u", "type": "customer.subscription.updated", "data": {"object": sub}})
    assert shop.moodle.kohorte == set()

    shop.moodle.users.clear()
    nr2, daten = abo_bestellung(shop)
    ev = checkout_event(nr2, daten, eid="evt_abo2", email="anna@beispiel.de")
    ev["data"]["object"].update(customer="cus_2", subscription="sub_2")
    senden(shop, ev)
    (u2,) = shop.moodle.users.values()
    assert u2["id"] in shop.moodle.kohorte
    charge = {"id": "ch_9", "payment_intent": "pi_9", "customer": "cus_2", "refunded": True, "amount_refunded": 499}
    r = senden(shop, {"id": "evt_r", "type": "charge.refunded", "data": {"object": charge}})
    assert u2["id"] not in shop.moodle.kohorte
    assert ("DELETE", "/v1/subscriptions/sub_2") in [(a[0], a[1]) for a in shop.stripe.aufrufe]  # sofort, nicht zum Periodenende
    assert "sofort gekündigt" in r.json()["ergebnis"]
    # das folgende subscription.deleted ändert nichts mehr
    n = len(shop.moodle.aufrufe)
    senden(shop, {"id": "evt_del2", "type": "customer.subscription.deleted", "data": {"object": {"id": "sub_2"}}})
    assert len(shop.moodle.aufrufe) == n
    # Teilerstattung beim Abo: nur Mail
    charge = {"id": "ch_8", "payment_intent": "pi_8", "customer": "cus_2", "refunded": False, "amount_refunded": 100}
    assert "nur gemeldet" in senden(shop, {"id": "evt_t2", "type": "charge.refunded", "data": {"object": charge}}).json()["ergebnis"]


def test_abo_ohne_kohorten_id(shop, monkeypatch):
    nr, u = abo_kaufen(shop)
    monkeypatch.delenv("MOODLE_ABO_KOHORTE_ID")
    senden(shop, {"id": "evt_del", "type": "customer.subscription.deleted", "data": {"object": {"id": "sub_1"}}})
    assert shop.moodle.kohorte == {u["id"]}  # nicht automatisch möglich
    assert any("aus Kohorte entfernen" in m[1] for m in shop.admin())


# --------------------------------------------------------------------------- Kündigung

def kuendigung(shop, **felder):
    daten = {"name": "Max Mustermann", "email": "max@beispiel.de", "vertrag": "abo-alle-kurse",
             "art": "ordentlich", "zeitpunkt": "naechstmoeglich"}
    daten.update(felder)
    return shop.c.post("/api/kuendigen", data=daten)


def test_kuendigung_abo(shop):
    nr, u = abo_kaufen(shop)
    vorher = len(shop.kunde())
    r = kuendigung(shop)
    assert r.status_code == 200 and "Kündigung eingegangen" in r.text and "Eingegangen am" in r.text
    methode, pfad, daten, _ = shop.stripe.aufrufe[-1]
    assert (methode, pfad, daten) == ("POST", "/v1/subscriptions/sub_1", {"cancel_at_period_end": True})
    (b,) = zeilen(shop, "SELECT * FROM kauf_bestellungen")
    assert b["status"] == "gekuendigt" and b["kuendigung_zum"] == 1798761600
    (mail,) = shop.kunde()[vorher:]
    assert mail[0] == "max@beispiel.de" and "Eingangsbestätigung" in mail[1]
    assert "ordentliche Kündigung" in mail[2] and "Eingegangen am" in mail[2] and nr in mail[2]
    assert shop.moodle.kohorte == {u["id"]}  # Zugang bis zum Periodenende
    (k,) = zeilen(shop, "SELECT * FROM kauf_kuendigungen")
    assert k["bestaetigung_gesendet"] == 1 and nr in k["ergebnis"]


def test_kuendigung_unbekannt_und_ausserordentlich(shop):
    r = kuendigung(shop, email="niemand@beispiel.de")
    assert r.status_code == 200
    assert "keinen laufenden Vertrag" in shop.kunde()[-1][2]
    assert any("bitte bearbeiten" in m[1] for m in shop.admin())
    abo_kaufen(shop)
    n = len(shop.stripe.aufrufe)
    kuendigung(shop, art="ausserordentlich", grund="Umzug ins Ausland")
    assert len(shop.stripe.aufrufe) == n  # außerordentlich: von Hand
    assert "Umzug ins Ausland" in shop.kunde()[-1][2]


def test_kuendigung_eingaben(shop):
    assert kuendigung(shop, email="kaputt").status_code == 400
    assert kuendigung(shop, name="").status_code == 400
    assert kuendigung(shop, art="sofort").status_code == 400
    assert kuendigung(shop, zeitpunkt="datum", datum="2000-01-01").status_code == 400
    assert kuendigung(shop, vertrag="gibtsnicht").status_code == 400
    assert zeilen(shop, "SELECT * FROM kauf_kuendigungen") == []


# --------------------------------------------------------------------------- Statische Seiten

def test_kursseite_passt_zur_konfiguration(shop):
    """Statischer Rückfall in kurse/index.html (ohne JavaScript) = sichtbare Produkte aus kursshop.json."""
    wurzel = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    with open(os.path.join(wurzel, "kurse", "index.html"), encoding="utf-8") as f:
        seite = f.read()
    for key, p in shop.k.produkte().items():
        if p.get("sichtbar", True):
            assert f"/api/kauf/bestellen?produkt={key}" in seite, key
            assert shop.k.euro(p["preis_cent"]).replace(" ", "&nbsp;") in seite and p["titel"] in seite
        else:
            assert f"produkt={key}" not in seite, key
    assert "/api/kauf/produkte" in seite and 'id="frei-bereich" hidden' in seite
    with open(os.path.join(wurzel, "vertraege-kuendigen.html"), encoding="utf-8") as f:
        k = f.read()
    assert 'action="/api/kuendigen"' in k and "Jetzt kündigen" in k
    for wert in shop.k.vertragsauswahl():
        assert f'value="{wert}"' in k


def test_produktliste_und_frei_schalter(shop, monkeypatch):
    d = shop.c.get("/api/kauf/produkte").json()
    # Paket zuerst, paket-alle-3 und Abo ausgeblendet
    assert [p["produkt"] for p in d["kaufbar"]] == ["paket-alle-5", "moodle-kurse-mit-ki", "differenzieren-mit-ki",
                                                    "elternbriefe-einfache-sprache", "klausuren-mit-ki",
                                                    "unterricht-planen-mit-ki"]
    assert d["kaufbar"][0]["ersparnis"] == "33 €" and d["kaufbar"][0]["preis"] == "55,00 €"
    assert not any(p["platzhalter"] for p in d["kaufbar"])
    assert d["kostenlos"] == [] and d["buchung_offen"] is True
    monkeypatch.setenv("KURSSHOP_FREI_AKTIV", "1")
    d = shop.c.get("/api/kauf/produkte").json()
    assert [f["link"].rsplit("=", 1)[1] for f in d["kostenlos"]] == ["38", "40"]
    assert shop.c.get("/api/health").json()["kursshop"]["frei"] is True


def test_austragen_fehlgeschlagen_meldet(shop):
    nr, daten = bestellen(shop)
    senden(shop, checkout_event(nr, daten))
    shop.moodle.fehler = shop.k.Klaerung("Moodle enrol_manual_unenrol_users: accessexception")
    charge = {"id": "ch_1", "payment_intent": "pi_1", "customer": "cus_1", "refunded": True, "amount_refunded": 2900}
    r = senden(shop, {"id": "evt_r", "type": "charge.refunded", "data": {"object": charge}})
    assert r.status_code == 200 and "fehlgeschlagen" in r.json()["ergebnis"]
    assert any("Bitte austragen" in m[1] and "accessexception" in m[2] for m in shop.admin())


def test_createpassword_mailtext(shop, monkeypatch):
    monkeypatch.setenv("MOODLE_CREATEPASSWORD", "1")
    nr, daten = bestellen(shop)
    senden(shop, checkout_event(nr, daten))
    assert "Ihre Zugangsdaten kommen in einer eigenen Mail von Moodle" in shop.kunde()[0][2]


def test_aufbewahrung(shop, monkeypatch):
    import websiteapi
    from contextlib import closing
    jetzt = int(time.time())
    jahr = 365 * 24 * 3600
    with closing(shop.k.db()) as con:
        def bestellung_alt(nr, status, wann):
            con.execute("INSERT INTO kauf_bestellungen (bestellnr, produkt, art, status, angelegt_am, "
                        "widerruf_zustimmung_am, widerruf_version, widerruf_text, bezahlt_am, beendet_am, "
                        "aktualisiert_am) VALUES (?, 'moodle-kurse-mit-ki', 'einzelkurs', ?, ?, ?, 'v', 't', ?, ?, ?)",
                        (nr, status, wann, wann, wann, wann if status != "aktiv" else None, wann))
        bestellung_alt("ALT-ERSTATTET", "erstattet", jetzt - 9 * jahr)
        bestellung_alt("ALT-AKTIV", "aktiv", jetzt - 9 * jahr)       # läuft noch: bleibt
        bestellung_alt("JUNG-ERSTATTET", "erstattet", jetzt - 7 * jahr)
        for nr_, alter in ((1, 4), (2, 2)):
            con.execute("INSERT INTO kauf_kuendigungen (eingegangen_am, name, email, vertrag, art, zeitpunkt) "
                        "VALUES (?, 'N', 'n@beispiel.de', 'sonstiges', 'ordentlich', 'naechstmoeglich')",
                        (jetzt - alter * jahr,))
        websiteapi.aufraeumen(con)  # vorhandener Mechanismus ruft den Kursshop mit auf
        assert sorted(r[0] for r in con.execute("SELECT bestellnr FROM kauf_bestellungen")) == ["ALT-AKTIV", "JUNG-ERSTATTET"]
        assert con.execute("SELECT COUNT(*) FROM kauf_kuendigungen").fetchone()[0] == 1
        monkeypatch.setenv("KURSSHOP_AUFBEWAHRUNG_BUCHUNG_JAHRE", "5")
        monkeypatch.setenv("KURSSHOP_AUFBEWAHRUNG_SONST_JAHRE", "1")
        websiteapi.aufraeumen(con)
        assert [r[0] for r in con.execute("SELECT bestellnr FROM kauf_bestellungen")] == ["ALT-AKTIV"]
        assert con.execute("SELECT COUNT(*) FROM kauf_kuendigungen").fetchone()[0] == 0


# --------------------------------------------------------------------------- HTTP-Schicht (lokaler Scheinserver)

def test_formular_kodierung():
    import kursshop
    paare = kursshop.formular({"line_items": [{"price": "p", "quantity": 1}], "a": {"b": True}, "leer": None})
    assert paare == [("line_items[0][price]", "p"), ("line_items[0][quantity]", "1"), ("a[b]", "true")]


def test_moodle_http(monkeypatch):
    import threading
    import urllib.parse
    from http.server import BaseHTTPRequestHandler, HTTPServer
    import kursshop

    empfangen = []

    class H(BaseHTTPRequestHandler):
        def do_POST(self):
            daten = urllib.parse.parse_qs(self.rfile.read(int(self.headers["Content-Length"])).decode())
            empfangen.append((self.path, daten))
            antwort = ({"exception": "x", "errorcode": "invalidparameter", "message": "kaputt"}
                       if daten["wsfunction"] == ["fehler"] else [{"id": 3}])
            body = json.dumps(antwort).encode()
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.end_headers()
            self.wfile.write(body)

        def log_message(self, *a):
            pass

    srv = HTTPServer(("127.0.0.1", 0), H)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    try:
        monkeypatch.setenv("MOODLE_URL", f"http://127.0.0.1:{srv.server_port}")
        monkeypatch.setenv("MOODLE_KURSSHOP_TOKEN", "tok")
        assert kursshop.moodle_aufruf("core_user_get_users_by_field", field="email", values=["a@b.de"]) == [{"id": 3}]
        pfad, daten = empfangen[0]
        assert pfad == "/webservice/rest/server.php" and daten["wstoken"] == ["tok"]
        assert daten["moodlewsrestformat"] == ["json"] and daten["values[0]"] == ["a@b.de"]
        with pytest.raises(kursshop.Klaerung, match="invalidparameter"):
            kursshop.moodle_aufruf("fehler")
    finally:
        srv.shutdown()
        srv.server_close()
    with pytest.raises(kursshop.VoruebergehenderFehler):
        kursshop.moodle_aufruf("core_webservice_get_site_info")  # Server ist weg


# --------------------------------------------------------------------------- Paket „Alle 5 Kurse“ (bohm 03.12.2026, vorher „Alle 4“/„Alle 3“)

def test_paket_einschreiben_erstatten_und_liste(shop, monkeypatch):
    import kursshop
    for k in ("STRIPE_PRICE_PAKET_ALLE_5", "STRIPE_PRICE_KURS_DIFFERENZIEREN", "STRIPE_PRICE_KURS_ELTERNBRIEFE",
              "STRIPE_PRICE_KURS_KLAUSUREN", "STRIPE_PRICE_KURS_UNTERRICHT_PLANEN"):
        monkeypatch.setenv(k, "price_einzel")
    p = kursshop.produkte()["paket-alle-5"]
    assert kursshop.kurs_ids(p) == [31, 36, 37, 39, 43]
    assert kursshop.ersparnis_cent(p) == 2900 + 1200 + 900 + 1900 + 1900 - 5500 == 3300
    nr, t = kursshop.neue_bestellnr(), int(time.time())
    daten = kursshop.checkout_daten(nr, "paket-alle-5", p, "price_einzel", t)
    assert senden(shop, checkout_event(nr, daten, eid="evt_paket")).json()["ergebnis"] == "freigeschaltet"
    (u,) = shop.moodle.users.values()
    assert shop.moodle.enrol == {(u["id"], k) for k in (31, 36, 37, 39, 43)}
    (kunde,) = shop.kunde()
    assert all(f"course/view.php?id={k}" in kunde[2] for k in (31, 36, 37, 39, 43)) and "Paket" in kunde[2]
    # Erstattung trägt aus allen fünf aus
    ch = {"id": "ch_9", "payment_intent": "pi_1", "refunded": True, "amount_refunded": 5500}
    r = senden(shop, {"id": "evt_r", "type": "charge.refunded", "data": {"object": ch}}).json()["ergebnis"]
    assert "allen Kursen" in r and shop.moodle.enrol == set()
    # Sichtbar: steht vor den Einzelkursen, mit Ersparnis und Hinweis
    d = shop.c.get("/api/kauf/produkte").json()
    assert d["kaufbar"][0]["produkt"] == "paket-alle-5" and d["kaufbar"][0]["ersparnis"] == "33 €"
    assert "Anrechnung" in d["kaufbar"][0]["hinweis"]
    seite = shop.c.get("/api/kauf/bestellen?produkt=paket-alle-5").text
    assert "Sie sparen 33,00 €" in seite and "Unterricht planen" in seite and "allen Kursen des Pakets" in seite
    assert "einzeln vielleicht günstiger" in seite and '<a href="/kurse/">Alle Kurse einzeln ansehen</a>' in seite


def test_altes_paket_verborgen_aber_aktiv(shop):
    import kursshop
    p = kursshop.konfig()["produkte"]["paket-alle-3"]
    assert p.get("sichtbar") is False and "paket-alle-3" in kursshop.produkte() and "paket-alle-3" not in kursshop.kaufbar()
    assert kursshop.produkte()["klausuren-mit-ki"]["moodle_kurs_id"] == 39
    p4 = kursshop.konfig()["produkte"]["paket-alle-4"]
    assert p4.get("sichtbar") is False and "paket-alle-4" in kursshop.produkte() and "paket-alle-4" not in kursshop.kaufbar()
    assert kursshop.produkte()["unterricht-planen-mit-ki"]["moodle_kurs_id"] == 43


# --------------------------------------------------------------------------- Doppelkauf, Admin-Adresse (Testkauf 01.12.2026)

def _kauf(shop, eid, pi, produkt="moodle-kurse-mit-ki"):
    nr, daten = bestellen(shop, produkt) if produkt == "moodle-kurse-mit-ki" else _ohne_seite(produkt)
    ev = checkout_event(nr, daten, eid=eid)
    ev["data"]["object"]["payment_intent"] = pi
    assert senden(shop, ev).json()["ergebnis"] == "freigeschaltet"
    return nr


def _ohne_seite(produkt):
    import kursshop
    nr = kursshop.neue_bestellnr()
    return nr, kursshop.checkout_daten(nr, produkt, kursshop.produkte()[produkt], "price_x", int(time.time()))


def test_doppelkauf_meldet_und_erstattung_behaelt_kurs(shop):
    _kauf(shop, "evt_a", "pi_a")
    assert not any("gekauft" in m[1] for m in shop.admin())
    nr2 = _kauf(shop, "evt_b", "pi_b")
    (meldung,) = [m for m in shop.admin() if "Doppelt gekauft" in m[1]]
    assert nr2 in meldung[1] and "erstatten" in meldung[2]
    (u,) = shop.moodle.users.values()
    ch = {"id": "ch_b", "payment_intent": "pi_b", "refunded": True, "amount_refunded": 2900}
    r = senden(shop, {"id": "evt_rb", "type": "charge.refunded", "data": {"object": ch}}).json()["ergebnis"]
    assert "nicht ausgetragen" in r and shop.moodle.enrol == {(u["id"], 31)}
    # Erstattung des ersten Kaufs trägt dann wirklich aus
    ch = {"id": "ch_a", "payment_intent": "pi_a", "refunded": True, "amount_refunded": 2900}
    senden(shop, {"id": "evt_ra", "type": "charge.refunded", "data": {"object": ch}})
    assert shop.moodle.enrol == set()


def test_paket_nach_einzelkurs_teilweise_und_erstattung(shop):
    _kauf(shop, "evt_a", "pi_a")                       # Kurs 31
    _kauf(shop, "evt_p", "pi_p", "paket-alle-4")       # 31, 36, 37, 39
    assert any("Teilweise schon gekauft" in m[1] for m in shop.admin())
    (u,) = shop.moodle.users.values()
    ch = {"id": "ch_p", "payment_intent": "pi_p", "refunded": True, "amount_refunded": 4500}
    r = senden(shop, {"id": "evt_rp", "type": "charge.refunded", "data": {"object": ch}}).json()["ergebnis"]
    assert "36, 37, 39" in r and shop.moodle.enrol == {(u["id"], 31)}


def test_admin_adresse_klaerung_nennt_ursache(shop, monkeypatch):
    import kursshop
    nr, daten = bestellen(shop)
    echt = kursshop.moodle_aufruf

    def moodle(funktion, **params):  # Admin-Konto: für den Webservice unsichtbar, Anlegen scheitert
        if funktion == "core_user_create_users":
            raise kursshop.Klaerung("Moodle core_user_create_users: invalidparameter Ungültiger Parameterwert")
        return echt(funktion, **params)
    monkeypatch.setattr(kursshop, "moodle_aufruf", moodle)
    assert senden(shop, checkout_event(nr, daten)).status_code == 200
    assert any("Admin-Konto" in m[2] for m in shop.admin())
    assert zeilen(shop, "SELECT status FROM kauf_bestellungen")[0][0] == "klaerung"


# --------------------------------------------------------------------------- AGB, Widerruf, Sie (Freigabe bohm 01.12.2026)

def test_bestellseite_haekchen_agb_und_sie(shop):
    seite = shop.c.get("/api/kauf/bestellen?produkt=moodle-kurse-mit-ki").text
    assert 'href="/impressum.html#agb"' in seite and 'href="/impressum.html#widerruf"' in seite
    assert "habe die" in seite and "Verbraucher/in" in seite
    assert "geben Sie bei unserem Zahlungsdienstleister" in seite
    assert " du " not in seite and "deine " not in seite.lower().replace("zeig dein ergebnis", "")
    assert shop.k.WIDERRUF_VERSION == "2026-12-01"


def test_mail_sie_und_widerruf_link(shop):
    nr, daten = bestellen(shop)
    senden(shop, checkout_event(nr, daten))
    text = shop.kunde()[0][2]
    assert "impressum.html#widerruf" in text and "impressum.html#agb" in text
    assert "Ihre Bestellung" in text and " du " not in text and "deine " not in text.lower().replace("zeig dein ergebnis", "")


def test_rechtstexte_neu():
    wurzel = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    with open(os.path.join(wurzel, "impressum.html"), encoding="utf-8") as f:
        seite = f.read()
    assert "Digistore" not in seite and "inkl. MwSt" not in seite and "Mehrwertsteuer" not in seite
    assert "§ 19 Abs. 1 UStG" in seite and "Stripe Payments Europe" in seite and 'id="kursshop"' in seite
    assert "mindestens jedoch für drei Jahre" in seite and "Muster-Widerrufsformular" in seite


# --------------------------------------------------------------------------- Kursliste fürs Notenbuch, Kursseiten (bohm 2026-12-04)

def test_kursliste_cors_nur_fuer_notenbuch_und_kursfelder(shop):
    r = shop.c.get("/api/kauf/produkte", headers={"Origin": "https://notenbuch.endlich-feierabend-ki.de"})
    assert r.headers.get("access-control-allow-origin") == "https://notenbuch.endlich-feierabend-ki.de"
    assert "access-control-allow-credentials" not in r.headers and "Origin" in r.headers.get("vary", "")
    fremd = shop.c.get("/api/kauf/produkte", headers={"Origin": "https://example.org"})
    assert "access-control-allow-origin" not in fremd.headers
    d = r.json()
    k = {p["produkt"]: p for p in d["kaufbar"]}
    assert k["klausuren-mit-ki"]["dauer"] and k["klausuren-mit-ki"]["inhalt"] and k["klausuren-mit-ki"]["seite"] == "/kurse/klausuren-mit-ki.html"
    assert k["paket-alle-5"]["inhalt"][-1] == "Unterricht planen mit KI" and k["paket-alle-5"]["seite"] == ""


def test_kursseiten_passen_zur_konfiguration(shop):
    """Jede sichtbare Kursseite existiert, nennt Titel, Preis und Buchungslink und enthält keine internen Markierungen."""
    wurzel = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    with open(os.path.join(wurzel, "kurse", "index.html"), encoding="utf-8") as f:
        liste = f.read()
    for key, p in shop.k.produkte().items():
        if not p.get("sichtbar", True) or not p.get("seite"):
            continue
        with open(os.path.join(wurzel, p["seite"].lstrip("/")), encoding="utf-8") as f:
            seite = f.read()
        assert p["titel"] in seite and f"/api/kauf/bestellen?produkt={key}" in seite
        assert shop.k.euro(p["preis_cent"]) in seite
        assert "[E]" not in seite and "[U]" not in seite and "[B]" not in seite
        assert all(m in seite for m in p["inhalt"])
        assert f'id="{key}"' in liste and f'href="{p["seite"]}"' in liste
