# Website auf dem eigenen Server (Hetzner)

Stand: 2026-11-07. Die Website läuft unter `https://endlich-feierabend-ki.de` (www leitet dorthin um) auf demselben Server
wie der Lerncoach (`coach.endlich-feierabend-ki.de`). GitHub bleibt Ablage für den Code. Bis die Domain auf den Server
zeigt, läuft parallel weiter GitHub Pages.

## Aufbau

| Was | Wo |
|---|---|
| Code (Klon dieses Repos, root) | `/opt/website` |
| Statische Seite (gebaut) | `/srv/website/current` → `releases/<zeit>-<commit>`, die letzten drei bleiben |
| Backend `server/websiteapi.py` | Dienst `website-api`, nur `127.0.0.1:8100`, Caddy leitet `/api/` dorthin |
| Python-Umgebung | `/opt/website-venv` |
| Einstellungen, SMTP-Zugang | `/etc/website/website.env` (640, nie ins Repo); Vorlage `deploy/website.env.vorlage` |
| Datenbank (SQLite) | `/var/lib/website` (Benutzer `website`, 700) |
| Sicherungen | `/var/backups/website`, jede Nacht 03:27, die letzten 14 |
| Caddy | `/etc/caddy/sites/website.caddy`, eingebunden per `import` in `/etc/caddy/Caddyfile` |

## Trennung vom Lerncoach

Auf dem Server liegen Daten von Kindern (Lerncoach). Die Website ist öffentlich und nimmt Eingaben an. Deshalb:

- eigener Systembenutzer `website` für das Backend, eigener Benutzer `website-build` nur zum Bauen;
- das Backend läuft in einer systemd-Sandbox (`website-api.service`): Dateisystem nur lesbar außer `/var/lib/website`,
  Lerncoach-Pfade (`/var/lib/lerncoach`, `/etc/lerncoach`, `/opt/lerncoach`, Sicherungen) unsichtbar, keine Rechte,
  Speicher begrenzt;
- `npm ci` (führt fremden Paketcode aus) läuft in einer eigenen Sandbox ohne Zugriff auf Lerncoach- und Website-Daten;
- getrennte Datenbanken, getrennte Schlüssel, getrennte Sicherungen.

Grenze: Beide laufen auf demselben Betriebssystem. Eine Lücke im Kernel oder in Caddy beträfe beide.

## Einrichten

```bash
bash /opt/website/server/deploy/setup.sh endlich-feierabend-ki.de        # klont das Repo, falls es fehlt
nano /etc/website/website.env    # SMTP_USER, SMTP_PASSWORD, MAIL_FROM (Postfach bei Strato)
systemctl restart website-api
/opt/website/server/deploy/web.sh testmail du@example.de
```

Ohne SMTP-Zugang nimmt das Backend keine Anmeldungen an, statt Adressen ohne Bestätigung zu sammeln.

Das `setup.sh` des Lerncoach schreibt `/etc/caddy/Caddyfile` neu und entfernt dabei die `import`-Zeile. Danach
`bash /opt/website/server/deploy/caddy-einbinden.sh endlich-feierabend-ki.de` aufrufen (macht `update.sh` auch).

## Alltag

```bash
/opt/website/server/deploy/update.sh       # sichern, git pull, bauen, Backend neu starten
/opt/website/server/deploy/web.sh zaehlen
/opt/website/server/deploy/web.sh export warteliste > warteliste.csv   # bestätigte Adressen mit Abmeldelink
/opt/website/server/deploy/web.sh loeschen adresse@example.de
journalctl -u website-api -n 50
```

## Anmeldung (Double-Opt-in)

Formular → `POST /api/anmelden` (Felder `email`, `liste`, `einwilligung=ja`, Honeypot `website`) → Mail mit Link →
Bestätigen per Knopf (`POST`, damit Link-Scanner nichts auslösen) → eingetragen. Unbestätigtes wird nach 72 h gelöscht.
Abmelden löscht den Eintrag vollständig. Gespeichert werden Adresse, Liste, Zeitpunkte und Wortlaut der Einwilligung,
**keine IP-Adressen**; der Dienst schreibt kein Zugriffsprotokoll. Neue Listen: `LISTEN` in `websiteapi.py`.

Test: `python -m pytest server/` (braucht `fastapi`, `python-multipart`, `httpx`, `pytest`).

## Kursshop (Kauf → Einschreibung im Moodle)

Stand 2026-12-01, Branch `kursshop` (auf `server-umzug` gebracht), **noch nicht ausgerollt, noch kein echter
Stripe-Test**. Sichtbar: Paket „Alle 4 Kurse“ und die Kurse 31, 36, 37, 39; „Alle 3 Kurse“ und das Abo sind
verborgen. Kostenlos: Kurse 38 und 40. Entscheidung bohm (20.11.):
Zahlung über **Stripe direkt** (Checkout, Billing, Kundenportal), nicht Digistore24.
Code: `server/kursshop.py` (in `create_app()` eingebunden), Zuordnung und Preise: `server/kursshop.json`, Tests:
`server/test_kursshop.py`. Keine neuen Pakete: Stripe und Moodle werden mit `urllib` aus der Standardbibliothek
angesprochen (je ein Formular-POST, dafür lohnt kein SDK).

`[U]` = ungeprüft, keine Rechtsberatung. Vor dem Live-Gang von einer fachkundigen Stelle prüfen lassen.

### Ablauf und Endpunkte

| Was | Wo |
|---|---|
| Kursliste | `/kurse/` (`kurse/index.html`): lädt die Liste von `GET /api/kauf/produkte` (JSON). Ohne JavaScript bleibt der statische Rückfall (sichtbare Bezahlkurse). Schalter wirken also mit einer env-Zeile + Neustart des Backends, ohne Neubau |
| Produktliste | `GET /api/kauf/produkte`: sichtbare Produkte (`sichtbar` in `kursshop.json`), Einstiegskurse nur mit `KURSSHOP_FREI_AKTIV=1` |
| Bestellseite | `GET /api/kauf/bestellen?produkt=…`: Preis, zwei Pflicht-Häkchen, Knopf „Zahlungspflichtig bestellen“ |
| Weiter zu Stripe | `POST /api/kauf/bestellen`: prüft den Stripe-Preis gegen `kursshop.json`, legt die Bestellung `offen` an (Zeitpunkt und Wortlaut der Zustimmung, noch **ohne** Mailadresse), 303 zu Stripe Checkout |
| Erfolg / Abbruch | `/kurse/danke.html`, `/kurse/abbruch.html` (statisch) |
| Webhook | `POST /api/kauf/stripe` |
| Kündigung (§ 312k BGB) | Link „Verträge hier kündigen“ im Fuß jeder Seite → `/vertraege-kuendigen.html` (Formular, Knopf „Jetzt kündigen“) → `POST /api/kuendigen` → Bestätigungsseite (druckbar, mit Datum/Uhrzeit) und Eingangsbestätigung per Mail |
| Zustand | `GET /api/health` zeigt `kursshop: {aktiv, stripe, webhook, moodle}` (nur ja/nein) |

Webhook-Ereignisse (Signatur: Header `Stripe-Signature`, HMAC-SHA256 über `t.payload`, 5 Minuten Toleranz,
mehrere `v1` erlaubt; jede Event-ID wird gespeichert und nur einmal erfolgreich verarbeitet, zusätzlich prüft jede
Bestellung ihren Status):

| Ereignis | Wirkung |
|---|---|
| `checkout.session.completed`, `checkout.session.async_payment_succeeded` | bezahlt → Moodle-Konto per E-Mail suchen, sonst anlegen; Einzelkurs: `enrol_manual_enrol_users` (roleid 5); Abo: Kohorte `abo-alle-kurse`; Bestätigungsmail. Unbezahlt (z. B. Lastschrift) → `zahlung_ausstehend` |
| `invoice.paid` | Abo verlängert → Kohorte sicherstellen, `bezahlt_bis` merken (erste Rechnung: Freischaltung macht der Checkout) |
| `customer.subscription.updated` | `canceled`/`unpaid`/`incomplete_expired` → aus Kohorte entfernen; `cancel_at_period_end` → Status `gekuendigt` (Zugang bis Periodenende) |
| `customer.subscription.deleted` | aus Kohorte entfernen (`core_cohort_delete_cohort_members`) |
| `charge.refunded` (vollständig), `charge.dispute.created` | Einzelkurs: austragen (`enrol_manual_unenrol_users`, Standard an; schlägt es fehl oder ist `KURSSHOP_AUSTRAGEN=0`: Mail an bohm mit Benutzer, Kurs und Link). Abo: in Stripe **sofort** kündigen (`DELETE /v1/subscriptions/…`), dann aus der Kohorte entfernen, Mail an bohm. Teilerstattung: nur Mail |

**Doppelkauf:** Hat dasselbe Moodle-Konto einen Kurs schon über einen aktiven Kauf aus dem Shop, meldet der Webhook
„Doppelt gekauft“ bzw. „Teilweise schon gekauft“ an `KURSSHOP_ADMIN_MAIL` (keine automatische Erstattung). Eine
Erstattung trägt nur aus Kursen aus, die nicht über einen anderen aktiven Einzelkauf gebucht sind. Einschreibungen
von Hand kennt der Shop nicht. **Admin-Adressen:** Admin-Konten sieht der Webservice nicht; Kauf mit so einer Adresse
endet in „Klärung“ (Mail nennt die Ursache).

Antworten an Stripe: 200 (erledigt oder „Klärung nötig“, dann Mail an `KURSSHOP_ADMIN_MAIL`), 503 bei vorübergehenden
Fehlern (Moodle/Stripe nicht erreichbar, SMTP fehlt) → Stripe wiederholt bis zu 3 Tage. Nach einer Klärung:
`web.sh kauf-nachholen EF-…`.

**Moodle-Konten.** Moodle verschickt seit 20.11.2026 Mails (über Strato). Empfohlen deshalb
`MOODLE_CREATEPASSWORD=1`: Moodle schickt die Zugangsdaten selbst, unsere Mail nennt nur Benutzername und
Login-Link, bei vorhandenen Konten den Link „Passwort vergessen“. Mit `MOODLE_CREATEPASSWORD=0` (alter Weg): Neue Konten bekommen ein zufälliges Startpasswort
(16 Zeichen, erfüllt die Standard-Passwortregeln) mit `createpassword=0` und der Präferenz
`auth_forcepasswordchange=1` (in `core_user_create_users` → `preferences`, keine weitere Funktion nötig). Das
Passwort steht nur in der Bestätigungsmail der Website (mit Benutzername und Login-Link), nie im Log, nie in der
Datenbank (der Test prüft das). Benutzername = E-Mail-Adresse (unerlaubte Zeichen ersetzt). Vorhandene Konten
bekommen nur den Login-Link und den Hinweis „antworte auf diese Mail“.
Name fürs Konto: Rechnungsname aus Stripe. Die Mail weist auf den Community-Bereich der Moodle-Startseite hin.

### Was root in `/etc/website/website.env` eintragen muss

Die Vorlage `deploy/website.env.vorlage` enthält alle neuen Zeilen; eine bestehende `.env` wird **nicht**
überschrieben, die Zeilen also von Hand ergänzen:

| Variable | Wert |
|---|---|
| `STRIPE_SECRET_KEY` | zuerst der **Test**-Schlüssel `sk_test_…` (besser: eingeschränkter Schlüssel `rk_test_…` mit Schreibrecht auf Checkout Sessions und Subscriptions, Leserecht auf Prices und Charges) |
| `STRIPE_WEBHOOK_SECRET` | `whsec_…` des Webhook-Endpunkts (von bohm aus dem Dashboard) |
| `STRIPE_PRICE_MOODLE_KURSE_MIT_KI`, `STRIPE_PRICE_KURS_DIFFERENZIEREN`, `STRIPE_PRICE_KURS_ELTERNBRIEFE`, `STRIPE_PRICE_PAKET_ALLE_3`, `STRIPE_PRICE_PAKET_ALLE_4`, `STRIPE_PRICE_PAKET_ALLE_5`, `STRIPE_PRICE_KURS_KLAUSUREN`, `STRIPE_PRICE_KURS_UNTERRICHT_PLANEN` (`STRIPE_PRICE_ABO_ALLE_KURSE` erst, wenn das Abo sichtbar wird) | Preis-IDs `price_…` |
| `MOODLE_KURSSHOP_TOKEN` | aus `/var/lib/moodle-kursbau/.kursshop-token` |
| `MOODLE_ABO_KOHORTE_ID` | `1` (ID der Kohorte `abo-alle-kurse` laut root; zum Entfernen nötig, `core_cohort_delete_cohort_members` will die ID) |
| `KURSSHOP_ADMIN_MAIL` | Adresse von bohm für Meldungen |
| `KURSSHOP_AKTIV` | `1` erst, wenn `web.sh kauf-pruefen` ohne Fehler durchläuft |
| Schalter | `KURSSHOP_FREI_AKTIV=1` (zeigt Kurse 38 und 40), `MOODLE_CREATEPASSWORD=1`, `KURSSHOP_AUSTRAGEN=1` (Standard), `KURSSHOP_AUFBEWAHRUNG_BUCHUNG_JAHRE=8`, `KURSSHOP_AUFBEWAHRUNG_SONST_JAHRE=3`, optional `STRIPE_PORTAL_LOGIN_URL` |

Mit `MOODLE_CREATEPASSWORD=1` steht in unserer Mail statt des Startpassworts „Deine Zugangsdaten kommen per Mail
von Moodle“. Beide Schalter wirken nach `systemctl restart website-api`.

Danach `update.sh` (baut `kurse/` mit, schreibt die Caddy-Datei neu: `/api/kauf/stripe` darf bis 1 MB groß sein,
der Rest von `/api/` bleibt bei 16 KB) und `web.sh kauf-pruefen` (zeigt Testmodus/Live, Moodle-Funktionen, ob die
Stripe-Preise zu `kursshop.json` passen und ob die Kohorten-ID fehlt; ändert nichts).

### Was bohm im Stripe-Dashboard einrichtet (zuerst im Testmodus)

1. Produkte und Preise anlegen: Einzelkurs als einmaliger Preis, Abo als monatlich wiederkehrender Preis, Währung
   EUR, Betrag wie in `kursshop.json` (sonst lehnt die Bestellseite ab). Preis-IDs an root.
2. Webhook: Entwickler → Webhooks → Endpunkt hinzufügen, URL
   `https://endlich-feierabend-ki.de/api/kauf/stripe`, Ereignisse: `checkout.session.completed`,
   `checkout.session.async_payment_succeeded`, `invoice.paid`, `customer.subscription.updated`,
   `customer.subscription.deleted`, `charge.refunded`, `charge.dispute.created`. API-Version: Standard des Kontos
   (der Code liest alte und neue Form der Rechnungs-/Abo-Felder). Signaturschlüssel `whsec_…` an root.
3. Rechnungen: Einstellungen → Billing → Rechnungsvorlage: Standard-Fußzeile
   „Nach § 19 Abs. 1 UStG wird keine Umsatzsteuer berechnet.“ (für **Abo**-Rechnungen; beim Einzelkauf setzt der
   Code die Fußzeile selbst über `invoice_creation`). Firmenname, Anschrift, Rechnungsnummern-Präfix eintragen.
   Belege/Rechnungen per Mail an Kundschaft: Einstellungen → Kunden-E-Mails „Erfolgreiche Zahlungen“ einschalten.
4. Kundenportal (Einstellungen → Billing → Kundenportal) aktivieren: Zahlungsmethode ändern, Rechnungen ansehen,
   Kündigung zum Periodenende. Den Login-Link (`https://billing.stripe.com/p/login/…`) an root
   (`STRIPE_PORTAL_LOGIN_URL`). Das Portal ersetzt die Kündigungsseite **nicht** (siehe [U] unten).
5. Zahlungsmethoden: Karte reicht zum Start. Lastschrift/SEPA geht auch (Freischaltung erst bei
   `async_payment_succeeded`, kann Tage dauern).
6. Erst nach erfolgreichem Test: dasselbe im Live-Modus, Live-Schlüssel an root.

### Testen (Testmodus, ohne echtes Geld)

- Lokal ohne Stripe: `python -m pytest server/` (Stripe und Moodle nachgestellt; 36 Tests: Bestellseite,
  Signatur, Idempotenz, alle Ereignisarten, Erstattung mit/ohne Schalter, Abo-Ablauf, Kündigung, HTTP-Schicht,
  Abgleich `kurse/index.html` ↔ `kursshop.json`).
- Mit Stripe-Testmodus: auf `/kurse/` kaufen, Testkarte `4242 4242 4242 4242`, beliebiges künftiges Datum,
  beliebige Prüfziffer; Rechnungsadresse in Deutschland. Erwartet: Mail mit Zugangsdaten, Konto und Einschreibung
  im Moodle (Kurs 31 bzw. Kohorte). Abgelehnte Karte: `4000 0000 0000 0002`.
- Ereignisse einzeln (Stripe CLI): `stripe listen --forward-to https://endlich-feierabend-ki.de/api/kauf/stripe`
  (oder im Dashboard „Testereignis senden“), dann z. B. `stripe trigger customer.subscription.deleted`,
  `stripe trigger charge.refunded`, `stripe trigger charge.dispute.created`. Achtung: `stripe trigger` erzeugt
  eigene Objekte ohne unsere `bestellnr`; der Webhook antwortet dann mit „ignoriert“. Das prüft Signatur und
  Erreichbarkeit. Für die echte Wirkung erst über `/kurse/` ein Testabo kaufen und es dann im Dashboard kündigen
  bzw. die Testzahlung erstatten.
- Mit `stripe listen` ist das Signaturgeheimnis das der CLI-Sitzung (`whsec_…` aus der Ausgabe), nicht das des
  Dashboard-Endpunkts.
- Moodle: nach dem ersten Testkauf prüfen, ob beim ersten Login ein Passwortwechsel verlangt wird
  (`auth_forcepasswordchange`) [ungeprüft gegen unser Moodle]. Testkonten danach löschen.
- Verwaltung: `web.sh kauf-liste`, `web.sh kauf-kuendigungen`, `journalctl -u website-api`.

### [U] Rechtliches, Länder, Belege (ungeprüft, keine Rechtsberatung)

- **Widerrufsrecht (§ 356 Abs. 5 BGB):** Pflicht-Häkchen auf unserer Bestellseite vor der Weiterleitung, Wortlaut
  in `kursshop.py` (`WIDERRUF_TEXT`, Version `WIDERRUF_VERSION`). Zeitpunkt in DB (`widerruf_zustimmung_am`) und
  Stripe-Metadaten; Wortlaut und Zeitpunkt stehen in der Bestätigungsmail (als Bestätigung nach § 312f BGB gedacht).
  Für das Abo ebenso.
- **Button-Lösung (§ 312j Abs. 3 BGB):** Unser Knopf heißt „Zahlungspflichtig bestellen“. Bei Stripe heißt der
  letzte Knopf „Bezahlen“ bzw. „Abonnieren“ (nicht änderbar); daneben steht per `custom_text` der Hinweis, dass
  damit zahlungspflichtig bestellt wird. Ob dieser zweistufige Ablauf genügt, ist ungeprüft.
- **Kündigungsbutton (§ 312k BGB):** „Verträge hier kündigen“ im Fuß jeder Seite (nicht in `video-upgrade.html`,
  die hat keinen Fuß), Bestätigungsseite mit Name, E-Mail, Vertrag, Bestellnummer, Art (ordentlich/außerordentlich),
  Grund, Zeitpunkt, Knopf „Jetzt kündigen“, danach druckbare Seite mit Datum/Uhrzeit und sofortige
  Eingangsbestätigung per Mail. Ordentlich zum nächstmöglichen Zeitpunkt wird automatisch in Stripe umgesetzt
  (`cancel_at_period_end`); außerordentlich, mit Datum oder ohne passenden Vertrag: Mail an bohm, Bearbeitung von
  Hand. Ohne Login: Wer eine fremde Adresse eingibt, kündigt deren Abo zum Periodenende; die Bestätigung geht aber
  an genau diese Adresse, und die Kündigung lässt sich im Dashboard zurücknehmen. Das Stripe-Kundenportal allein
  genügt vermutlich nicht.
- **Nur Kundschaft in Deutschland:** Stripe Checkout kann das Rechnungsland **nicht** beschränken (eine Länderliste
  gibt es nur für Lieferadressen). Umgesetzt: Pflicht-Häkchen „Wohnsitz in Deutschland, Privatperson“,
  Rechnungsadresse ist Pflicht, und der Webhook meldet bohm jeden Kauf mit Rechnungsland ≠ DE (freigeschaltet wird
  trotzdem; bohm entscheidet über Erstattung). Härter ginge es nur mit Radar-Regeln (z. B. Kartenland ≠ DE
  blockieren; je nach Stripe-Tarif kostenpflichtig, ungeprüft). Hintergrund: Kleinunternehmer; bei Verkäufen an
  Privatleute in anderen EU-Ländern greift die Lieferschwelle (10.000 € EU-weit), dazu Steuerberatung fragen.
- **Belege:** Einzelkauf: Stripe-Rechnung mit Fußzeile „Nach § 19 Abs. 1 UStG wird keine Umsatzsteuer berechnet.“
  (`invoice_creation`). Abo-Rechnungen: Fußzeile im Dashboard (Aufgabe bohm, s. o.). Pflichtangaben einer Rechnung
  (Name/Anschrift, Steuernummer, fortlaufende Nummer) im Stripe-Konto hinterlegen, ungeprüft. Stripe-Gebühren und
  Buchhaltung: siehe `UEBERGABE-POSTFACH-BUCHHALTUNG.md`.
- **Rechtstexte:** AGB, Widerrufsbelehrung und Datenschutz (Abschnitt 3 Stripe/Bestelldaten) am 01.12.2026 nach
  Freigabe bohm ersetzt; Shop durchgehend „Sie“. `WIDERRUF_VERSION` 2026-12-01 (Häkchen 2 nennt AGB/Widerruf).
  Nebentätigkeit Teil B (Verkauf) muss genehmigt sein, bevor `KURSSHOP_AKTIV=1` im Live-Modus.

### Gespeicherte Daten

`kauf_bestellungen`: Bestellnummer, Produkt, Status, Zustimmung (Zeit, Version, Wortlaut), nach der Zahlung
E-Mail, Rechnungsland, Betrag, Stripe-IDs, Moodle-Benutzer-ID und -name; **kein** Name, **kein** Passwort, keine
IP-Adressen. Offene (nie bezahlte) Bestellungen werden nach 7 Tagen gelöscht. `kauf_ereignisse`: Event-ID, Typ,
Ergebnis (nach 90 Tagen gelöscht, nur IDs). `kauf_kuendigungen`: die Kündigungserklärung (Nachweis).

Aufbewahrung (Einschätzung, keine Rechtsauskunft [U]): abgeschlossene Bestellungen/Zahlungen 8 Jahre nach Ende
(`KURSSHOP_AUFBEWAHRUNG_BUCHUNG_JAHRE`, angelehnt an die Frist für Buchungsbelege), Kündigungen und Übriges 3 Jahre
(`KURSSHOP_AUFBEWAHRUNG_SONST_JAHRE`, regelmäßige Verjährung). Laufende Abos bleiben. Gelöscht wird in
`aufraeumen()`, das `websiteapi.aufraeumen()` mit aufruft (Anmeldungen, Webhooks und die nächtliche Sicherung).
Die Belege selbst liegen bei Stripe bzw. in der Buchhaltung.

### Offen

- Preise und Texte: Bei Änderung `kursshop.json` und den statischen Rückfall in `kurse/index.html` anpassen;
  der Test vergleicht sie. Der Preis muss zum Stripe-Preis passen.
- Abo (4,99 €/Monat) ist ausgeblendet (`sichtbar: false`): keine Anzeige, keine Bestellseite; Webhooks, Kohorte und
  Kündigung funktionieren. Einblenden: `sichtbar: true`, Preis-ID eintragen, statischen Rückfall ergänzen.
- „Kostenlos starten“ (Kurse 38 und 40): sichtbar mit `KURSSHOP_FREI_AKTIV=1`. Der Link führt in den Kurs;
  ohne Konto leitet Moodle zur Anmeldung mit Selbstregistrierung.
- Ungeprüft gegen das echte Moodle: `preferences`/`auth_forcepasswordchange` beim Anlegen, Verhalten von
  `core_cohort_add_cohort_members` bei schon vorhandenem Mitglied (Code erwartet: nur Warnung).
- Schullizenzen / B2B: nicht gebaut.

## Offen

- Datenschutzerklärung (`impressum.html`): Abschnitte Hosting und Warteliste sind ein Entwurf, rechtlich prüfen.
- AV-Verträge mit Hetzner und Strato.
- Die beiden Formulare in `ki-kickstart.html` gehören zum Kauf über Digistore24 und sind nicht angebunden.
- Kursshop: siehe Abschnitt „Kursshop“ oben.
- Instagram-Routine (Repo KI-Fortbildung) holt Medien aus `assets/social/` über die GitHub-Pages-Adresse; beim
  Abschalten von Pages auf die neue Domain umstellen.
- Versand eines Newsletters an die Liste: noch nicht gebaut (Export als CSV ist vorhanden).

## Paket „Alle 3 Kurse“ (bohm 27.11.2026)

Ein Paket ist ein Einzelkauf (`art: einzelkurs`) mit `enthaelt` (Produktschlüssel). Ein Kauf schreibt in alle
enthaltenen Moodle-Kurse ein (`kurs_ids`), eine Erstattung oder Rückbuchung trägt aus allen aus. Die Ersparnis
(„Du sparst 11 €“) wird aus den Einzelpreisen berechnet; auf `/kurse/` steht das Paket vor den Einzelkursen. Eine
Anrechnung bereits gekaufter Einzelkurse gibt es nicht (Hinweis in `paket_hinweis`). Sichtbar erst, wenn alle drei
Kurse abgenommen sind: dann `sichtbar: true` und den statischen Rückfall in `kurse/index.html` ergänzen.

**Seit 28.11.2026 (bohm):** Paket „Alle 4 Kurse“ für 45 € (`paket-alle-4`, Moodle 31, 36, 37, 39) ersetzt „Alle 3 Kurse“
(`paket-alle-3`: sichtbar false, bleibt aktiv, damit Webhooks und Erstattungen alter Käufe funktionieren).
Klausurkurs einzeln 19 € (`klausuren-mit-ki`, Moodle 39). „Moodle-Kurse mit KI“ schreibt in den Produktkurs 31 ein
(nicht 32 = Testkurs der Kurswerkstatt); der Shop öffnet erst mit KURSSHOP_AKTIV und Stripe live.

**Seit 03.12.2026 (bohm):** Kurs „Unterricht planen mit KI“ einzeln 19 € (`unterricht-planen-mit-ki`, Moodle 43,
`STRIPE_PRICE_KURS_UNTERRICHT_PLANEN`). Paket „Alle 5 Kurse“ für 55 € (`paket-alle-5`, Moodle 31, 36, 37, 39, 43,
`STRIPE_PRICE_PAKET_ALLE_5`, Ersparnis 33 €) ersetzt „Alle 4 Kurse“ (`paket-alle-4`: sichtbar false, bleibt aktiv für
Webhooks und Erstattungen alter Käufe).

## Bewertungen (seit 2026-12-17)

Startseite Abschnitt `#bewertungen` und Zeile auf den Kurskarten in `/kurse/`, Daten aus `assets/bewertungen.json`
(`assets/bewertungen.js`, `assets/bewertungen.css`). Bei 0 Bewertungen bleibt alles ausgeblendet; die Note je Kurs erscheint
erst ab 5 Bewertungen dieses Kurses, die Gesamtnote zählt alle Sterne ohne Auswahl. Aktualisieren: in der Kurswerkstatt
`bauen/bewertungen.py` (liest die Moodle-Rückmeldebögen), dann hier
`python server/bewertungen.py ~/bewertungen/bewertungen-JJJJ-MM-TT.json`, prüfen, committen, ausrollen mit `update.sh`.
In `bewertungen.json` landen nur Zahlen und höchstens 4 selbst freigegebene Sätze (Vorname/Fach/Schulform nur bei
„Ja, mit Angaben“). Tests: `server/test_bewertungen.py`.
