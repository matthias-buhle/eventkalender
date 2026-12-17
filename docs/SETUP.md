# Einrichtung: von „liegt auf dem Rechner“ bis „läuft täglich“

Alle Schritte machst du einmal. Hinter jedem Schritt steht, woran du erkennst, dass er geklappt hat.
Befehle gibst du im Terminal im Projektordner ein (`E:\ClaudeCode\Eventcalender`).

## 1. GitHub-Konto anlegen (du)

Auf <https://github.com/signup> ein kostenloses Konto anlegen, E-Mail-Adresse bestätigen.
**Erwartet:** Du bist auf github.com angemeldet und hast eine Bestätigungs-Mail geöffnet.

## 2. Am Rechner anmelden (du)

```bash
gh auth login
```

Antworten: `GitHub.com` → `HTTPS` → `Login with a web browser`. Den angezeigten Code im Browser eingeben.

```bash
gh auth status
```

**Erwartet:** „Logged in to github.com account <dein Name>“.

## 3. Repository verbinden und hochladen

Das Repository `eventkalender` muss **öffentlich** sein (nötig für die kostenlose Veröffentlichung).
Es enthält keine Schlüssel oder Passwörter, nur Programmcode.

```bash
git status
git remote add origin https://github.com/<dein Name>/eventkalender.git
git push -u origin phase1:main
```

(Gibt es das Repository noch nicht: `gh repo create eventkalender --public --source . --remote origin --push`.)

**Erwartet:** `git status` zeigt „nothing to commit“; nach dem Push siehst du die Dateien im Browser unter
`https://github.com/<dein Name>/eventkalender`.

## 4. GitHub Pages einschalten

```bash
gh api --method POST repos/{owner}/{repo}/pages -f build_type=workflow
```

**Erwartet:** Eine Antwort mit `"build_type": "workflow"`.
(Alternativ im Browser: Repository → Settings → Pages → Source: **GitHub Actions**.)

## 5. Geheimen Zufallscode für die Adresse festlegen

```bash
node -e "console.log(require('crypto').randomBytes(9).toString('base64url'))"
```

Das Ergebnis (zwölf Zeichen) ist dein Code. Dann, mit deinem Code statt `<Code>`:

```bash
gh secret set SITE_CODE --body "<Code>"
```

**Erwartet:** „✓ Set Actions secret SITE_CODE for …“.
Der Code ist ein **Secret**, keine Variable: Nur so schwärzt GitHub ihn in den Actions-Protokollen, die bei diesem öffentlichen Repo jeder lesen kann (umgestellt am 17.12.2026).
Wichtig: Der Code ist nur eine Verschleierung der Adresse, **kein Schutz**. Wer die Adresse kennt, sieht den Kalender.
In dieser Phase stehen dort nur öffentliche Angaben aus den Quellen.

### Optional: zweiter Zugang mit eigenem Code (z. B. für einen Administrator)

Die Seite wird dann zusätzlich unter einem zweiten Code veröffentlicht, mit denselben Daten. Der Code aus Schritt 5 bleibt unverändert.

```bash
node -e "console.log(require('crypto').randomBytes(9).toString('base64url'))"
gh secret set SITE_CODE_ADMIN --body "<zweiter Code>"
```

Wirksam wird er mit dem nächsten Lauf von `daily.yml` oder `programm.yml`. **Sperren:** `gh secret delete SITE_CODE_ADMIN`, danach einen Lauf anstoßen (`gh workflow run daily.yml`); der Ordner fehlt dann auf der Seite.
Der Code muss mindestens 8 Zeichen aus `A-Z a-z 0-9 _ -` haben und sich von `SITE_CODE` unterscheiden, sonst wird er übersprungen.

### Optional: befristeter Zugang für Datenanbieter

Ein dritter Zugang mit eigenem Code für Anbieter, die sich den Kalender ansehen möchten. Er gilt nur, solange das heutige Datum (Berliner Zeit) **vor** dem Enddatum liegt; der erste Lauf an oder nach dem Enddatum veröffentlicht ihn nicht mehr. Ohne gültiges Enddatum wird er nie veröffentlicht.

```bash
gh secret set SITE_CODE_PARTNER --body "<dritter Code>"
gh variable set SITE_CODE_PARTNER_ENDE --body "2026-12-15"
```

Eingerichtet am 25.11.2026 mit Ende 2026-12-15, wirksam ab dem nächsten Lauf von `daily.yml` oder `programm.yml` nach dem Veröffentlichen der Workflow-Änderung. **Vorzeitig sperren:** `gh secret delete SITE_CODE_PARTNER`, danach `gh workflow run daily.yml`. Der Code gilt wie die anderen: nur eine Verschleierung der Adresse, kein Passwort.

## 6. Ticketmaster-Schlüssel (du)

1. Auf <https://developer.ticketmaster.com> registrieren und eine App anlegen.
2. Den „Consumer Key“ kopieren.
3. Hinterlegen (der Befehl fragt nach dem Schlüssel; füge ihn dort ein, nicht in einen Chat):

```bash
gh secret set TICKETMASTER_API_KEY
```

**Erwartet:** „✓ Set Actions secret TICKETMASTER_API_KEY“.
Ohne Schlüssel läuft alles, nur die Quelle Ticketmaster meldet „kein Schlüssel“.

## 7. Kontaktangabe für die Quellen (empfohlen)

Die Abrufe stellen sich als „Eventkalender-Ostsachsen“ vor. Mit einer Kontaktadresse können Betreiber dich erreichen, statt zu sperren:

```bash
gh variable set EVENTKALENDER_CONTACT --body "deine-mailadresse@example.org"
```

**Erwartet:** „✓ Created variable EVENTKALENDER_CONTACT“. Die Adresse erscheint in den Abrufen bei den Quellen, nicht auf der Seite.

## 7b. DeepL-Schlüssel für die Übersetzung tschechischer Termine (optional)

Titel und Beschreibung der Termine aus Tschechien (GoOut, Děčín) werden beim Bauen mit DeepL ins Deutsche übersetzt;
der Originaltitel steht dann am Anfang der Beschreibung („Originaltitel: …“).

1. Auf <https://www.deepl.com/pro-api> den Tarif **Developer** (kostenlos, einmalige Gutschrift von 1 Million Zeichen) anlegen.
2. Den Schlüssel unter <https://www.deepl.com/your-account/keys> kopieren (Gratis-Schlüssel enden auf `:fx`).
3. Hinterlegen (der Befehl fragt nach dem Schlüssel; füge ihn dort ein, nicht in einen Chat):

```bash
gh secret set DEEPL_API_KEY
```

Ohne Schlüssel, bei Fehlern oder wenn die Gutschrift aufgebraucht ist, bleibt der tschechische Originaltext stehen; der Lauf bricht nie ab.
Jede Übersetzung wird in `uebersetzungen.json` zwischengespeichert (liegt auf der veröffentlichten Seite, der Workflow holt sie
vor dem Bauen wieder ab), sodass derselbe Text nur einmal Zeichen kostet. Im Lauf-Protokoll steht eine Zeile „Übersetzung: …“ mit dem Verbrauch.
Einträge, die 90 Tage nicht mehr vorkamen, werden verworfen.

**Ortssuche:** Termine, deren Quelle nur die Region nennt („…, Raum Bautzen“) oder die gar keine Koordinaten haben, schlägt
der Lauf bei Nominatim (OpenStreetMap) nach, höchstens 400 Anfragen je Lauf, eine je 1,1 Sekunden, ohne Schlüssel und ohne
Kontaktangabe. Jede Antwort, auch „kein Treffer“, wird in `orte-cache.json` zwischengespeichert (liegt wie die Übersetzungen
auf der veröffentlichten Seite, beide Workflows reichen sie weiter), sodass keine Frage zweimal gestellt wird. Im Lauf-Protokoll
steht eine Zeile „Orte: …“. Einträge, die 120 Tage nicht mehr vorkamen, werden verworfen.

## 7c. Zugangsdaten für den Dresdner Veranstaltungskalender (du)

Die Dresden Marketing GmbH hat die Schnittstelle `veranstaltungen-api.dresden.de` erlaubt. Es gibt zwei Zugänge:

- **Nur-Lese-Schlüssel für die API v1** (per Mail am 02.12.2026). Den nutzt die Quelle, sobald er da ist.
- **API-Key und API-Secret für die API v2** (per Mail am 24.11.2026, Betreff „API-Zugang“). Die Anmeldung dort scheitert
  bisher an der Gegenseite („Client id was not found“, zuletzt am 02.12.2026). Der Weg bleibt im Programm für später.

Die Werte gehören an genau zwei Stellen, nie in den Chat, nie in eine Datei, die Git mitnimmt.

**1. Bei GitHub, für den täglichen Lauf.** Der Befehl fragt nach dem Wert; füge ihn dort ein:

```bash
gh secret set DRESDEN_API_LESEKEY
```

**Erwartet:** „✓ Set Actions secret DRESDEN_API_LESEKEY …“; `gh secret list` nennt den Namen danach.
Für die API v2 gehören auf dieselbe Weise `DRESDEN_API_KEY` und `DRESDEN_API_SECRET` dazu.

**2. Auf deinem Rechner, für einen Probeabruf.** Lege im Projektordner eine Datei mit dem Namen `.env` an
(der Punkt gehört dazu), mit deinen Werten hinter dem Gleichheitszeichen, ohne Anführungszeichen:

```
DRESDEN_API_LESEKEY=hier-der-lese-schluessel
DRESDEN_API_KEY=hier-den-key
DRESDEN_API_SECRET=hier-das-secret
```

Die Datei steht in `.gitignore`; Git lädt sie nie hoch. `npm run build` liest sie von selbst, wenn sie da ist.
**Prüfen:** `git status` darf die Datei `.env` nicht nennen.

**Was die Quelle macht:** Mit dem Nur-Lese-Schlüssel schickt sie ihn in der Kopfzeile `api-authorisation-key` mit
(nie in einer Adresse oder im Protokoll) und holt die Termine der nächsten 90 Tage, 100 je Seite (Seiten zu 500 brechen
mit HTTP 500 ab), dazu einmal die Liste der Kategorien. Ohne den Schlüssel meldet sie sich über die API v2 an (der Token
gilt 24 Stunden) und übernimmt dort nur Termine mit `open_data`. Sie **liest nur**. Keine Online-Termine; vom Veranstalter
nur der Name der Spielstätte und die Webseite, keine Ansprechperson, Mail oder Telefonnummer; keine Bilder.
Fehlen alle Zugangsdaten, meldet die Quelle „keine Zugangsdaten“ und der Lauf geht normal weiter.

**Probeabruf vom 02.12.2026 (API v1):** 3515 Termine in 90 Tagen, nach dem Filtern 3294 (803 verschiedene Titel),
fast alle mit Uhrzeit, Ende, Beschreibung und Koordinaten, 2354 mit Ticket-Link. Vor allem Dresden, Radebeul, Meißen,
Moritzburg. Ein Lizenzfeld gibt es nicht; nur die Bilder nennen Urheber (die übernimmt die Quelle nicht).
Auffällig: viele Ausstellungen mit einem Termin je Öffnungstag (bis zu 120 je Titel, „Dauerausstellungen“ 93),
130 Einträge laufen schon seit Monaten oder Jahren (bis 2029), 179 doppelte Termine, ein Jahr als „0202“.
Die Kategorien sind grob (10 Stück wie „Bühne & Musik“); gut die Hälfte bleibt bei der Art „sonstiges“.

**Eingeschaltet am 04.12.2026.** Dresden Marketing hat geantwortet: Alle benötigten Daten dürfen genutzt werden,
Quellenangabe „Dresden Elbland“ (so heißt die Quelle an jedem Termin und im Menü „Über“), die `robots.txt` gilt nur für
Suchmaschinen und Webcrawler. Entschieden: Einträge über mehr als 31 Tage (`maxTage`) und alles mit „Dauerausstellung“
im Titel bleiben weg; Ausstellungen mit einem Eintrag je Öffnungstag bleiben und werden über die Serien zu einer Karte.
Keine Ausweichadresse (`fallbackUrl` bleibt `null`): ein Termin ohne jeden Link entfällt. Probeabruf am 04.12.2026:
3335 Termine, nach dem neuen Filter rund 3000; 280 davon führt der Lauf mit Terminen anderer Quellen zusammen (vor allem
Staatsoperette, Blue Note, mvp.de), gut 70 bleiben mit abweichendem Titel doppelt (etwa
„Marie Chouinard, Sacre & Magnificat“ neben „Sacre & Magnificat“ von HELLERAU).
**Angekündigt:** Dresden Marketing passt die Nutzungsbedingungen für die Veranstalter an; bis die zugestimmt haben,
liefert die Schnittstelle eine Zeit lang deutlich weniger Termine. Das ist dann kein Fehler. Beschreibung der Schnittstelle:
<https://veranstaltungen-api.dresden.de/api/doc/v1> (v2: <https://veranstaltungen-api.dresden.de/api/doc/v2>).

## 8. Ersten Lauf starten

```bash
gh workflow run daily.yml
gh run watch
```

**Erwartet:** Beide Teile („build“ und „deploy“) werden grün. Das dauert etwa 10 bis 15 Minuten,
weil der Geflügelzüchterverband nur mit 10 Sekunden Abstand abgerufen wird. Danach läuft der Kalender täglich um 02:43 UTC (03:43 oder 04:43 Uhr bei uns) von selbst, GitHub kann geplante Läufe um Stunden verzögern oder ganz auslassen; dann den Lauf von Hand starten.
Fehlschlag? `gh run view --log-failed` zeigt den Grund. Steht „SITE_CODE fehlt“, Schritt 5 wiederholen.

## 9. Auf dem Handy öffnen

Adresse: `https://<dein Name>.github.io/eventkalender/<Code>/`

- **iPhone (Safari):** Teilen-Symbol → „Zum Home-Bildschirm“.
- **Android (Chrome):** Menü (⋮) → „App installieren“ oder „Zum Startbildschirm hinzufügen“.

**Erwartet:** Ein Symbol „Events“ auf dem Startbildschirm; es öffnet den Kalender ohne Browserleiste.
Im Flugmodus zeigt die App den zuletzt geladenen Stand.
Die Adresse gibst du nur persönlich weiter (WhatsApp), an Familie, Freunde und einige Mitglieder des Schönbacher Heimatvereins (höchstens 35 Personen). Jeder stellt seine Filter selbst ein; sie bleiben auf dem eigenen Handy gespeichert.

## 10. Prüfen, ob alle Quellen liefern

Die Fußzeile der Seite nennt Quellen, die ausgefallen sind („Quelle X seit <Datum> ohne Daten“).
Die Zahlen je Quelle stehen in `https://<dein Name>.github.io/eventkalender/<Code>/data/status.json`.
Der Stand der ersten Abnahme steht in `docs/quellen-probe.md`.

## Eine Quelle abschalten

In `sources.json` bei der Quelle `"enabled": false` setzen, speichern, dann:

```bash
git commit -am "Quelle abgeschaltet" && git push
gh workflow run daily.yml
```

**Erwartet:** Beim nächsten Lauf taucht die Quelle nicht mehr auf. Sagt ein Betreiber „Nein“, machst du das sofort.

## Programm und Daten getrennt veröffentlichen

Es gibt zwei Workflows (Reiter „Actions“ auf GitHub). Beide laufen nie gleichzeitig; der später gestartete wartet.
- **„Taeglich aktualisieren“** fragt alle Quellen ab (rund 25 Minuten) und veröffentlicht Daten und Programm. Läuft täglich um 02:43 UTC und auf Knopfdruck. Nötig bei Änderungen an `src/` (Quellen) und `sources.json`.
- **„Programm veröffentlichen“** (`.github/workflows/programm.yml`) veröffentlicht nur das Programm (alles unter `site/`) mit den **bereits vorhandenen** Daten. Dauert wenige Minuten. Startet von selbst, wenn etwas unter `site/` oder `package.json` auf `main` gepusht wird, und auf Knopfdruck („Run workflow“). „Stand: …“ bleibt dabei unverändert.
  - Er holt `events.json`, `status.json`, `places.json` und `uebersetzungen.json` von der laufenden Seite. Fehlt eine Datei oder ist `events.json` leer, bricht er ab und lässt die Seite unverändert.
  - Lokal die Versionsdatei erzeugen: `npm run versiondatei`.

## Wenn eine Quelle ausfällt

Fällt eine Quelle aus (Fehler oder unerwartet leere Antwort), bleiben ihre Termine vom **letzten guten Abruf** im Kalender stehen, solange sie nicht vorbei sind und der Abruf nicht länger als **14 Tage** zurückliegt (`MAX_UEBERNAHME_TAGE` in `src/build.js`). Danach verschwinden sie, damit nichts Überholtes stehen bleibt.
- In der Fußzeile der Seite steht dann: „Quelle … seit TT.MM.JJJJ nicht erreichbar, gezeigt werden die Termine vom letzten Abruf“. In `status.json` hat die Quelle `uebernommen: true`.
- Grundlage ist `data/rohdaten.json` (die Termine je Quelle vor dem Zusammenführen). Der Datenlauf holt sie vom letzten Stand, der Programm-Workflow lässt sie unverändert stehen. Es ist ein Hilfsfile, die Seite lädt es nicht.
- Eine **abgeschaltete** Quelle (`"enabled": false`, etwa nach einem Nein der Betreiber) wird nie übernommen; ihre Termine verschwinden mit dem nächsten Lauf.
- Der Schutz greift erst, wenn ein Datenlauf `rohdaten.json` einmal geschrieben hat; der erste Lauf nach der Einführung hat sie noch nicht.

## Menü „Über Bühnenlicht“

Der Knopf ☰ oben rechts öffnet ein Fenster mit Zweck der Seite, Quellenliste, Lizenzen, Datenschutz und Kontakt. Der Inhalt steht in `site/js/ueber.js`.
- **Kontaktadresse** (Rückfragen, Löschwünsche): `KONTAKT_MAIL`, derzeit `buehnenlicht@mbuhle.de`. Auf `null` gesetzt entfällt die Zeile.
- **Aufbau:** fünf aufklappbare Abschnitte (Wofür, Woher die Termine kommen, Lizenzen, Datenschutz, Kontakt); beim Öffnen ist nur „Wofür“ aufgeklappt. Die Quellen stehen nach `GRUPPEN` sortiert.
- **Anonyme Zählung der Seitenaufrufe:** `ZAEHLER_KURZNAME` in `site/js/zaehler.js` ist der Kurzname bei GoatCounter; leer heißt, es wird nicht gezählt. Die Seite lädt dann je Aufruf ein unsichtbares Zählbild, übertragen wird nur das Wort „start“ (nie die Adresse mit dem Zugangscode). Lokal (`localhost`) wird nicht gezählt. Alle Zugänge (auch Partner und Verwaltung) zählen zusammen; Werbeblocker und Aufrufe ohne Netz fehlen. Der Datenschutz-Satz im Menü richtet sich nach dem Kurznamen.
- **Neue Quelle** in `sources.json`: dazu gehört ein Eintrag in `QUELLEN` und in genau eine Gruppe in `GRUPPEN` in derselben Datei. `npm test` schlägt sonst fehl.
- **Versionsnummer:** steht oben in der Stand-Zeile („v1.4.0“) und unten im Menü („Version 1.4.0 (Commit) · gebaut am …“). Die Nummer kommt aus `package.json` (`version`, von Hand erhöhen, z. B. 1.5.0 bei neuen Funktionen, 1.4.1 bei Korrekturen). Commit und Datum schreibt jeder der beiden Workflows in `site/data/version.json` (Code in `src/version.js`).
- Das Fenster ist auch für die Auflagen von Ticketmaster und die Namensnennung bei CC BY-SA 4.0 (Touristinformation Sebnitz u. a.) da; beides nicht entfernen. Lizenz und Urheber stehen zusätzlich bei jedem Termin im Detailfenster (Feld `lizenz` am Termin, gesetzt von den Quellen sebnitz.org und der SaTourN-API); der Satz im Über-Fenster bleibt trotzdem Pflicht.

## Anfragen an die Quellen

Die Vorlagen liegen in `docs/anfragen/`. Du verschickst sie selbst, Claude versendet nichts.
Bis eine Antwort da ist, bleiben Görlitz und Augusto eingeschaltet (offene Bedingungen, wenige Abrufe am Tag, Link zurück zur Quelle).

## Was in dieser Phase noch nicht dabei ist

Nachtragen durch Freunde (Formular und Foto), KI-Auswertung samt 5-€-Grenze, Zeitungs-PDFs, Übersetzung der tschechischen Beschreibungen
und ein schickeres Aussehen. Das sind Plan 2 und 3.
