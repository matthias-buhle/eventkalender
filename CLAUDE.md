# Bühnenlicht (Eventkalender)

Veranstaltungskalender als statische Web-App (PWA), Umkreis 75 km um die Sächsische Schweiz (`src/geo.js`).
Ein täglicher GitHub-Actions-Lauf holt Termine aus 33 Quellen, ordnet sie ein und veröffentlicht sie auf
GitHub Pages unter einer Adresse mit Zufallscode. Das Repository ist **öffentlich**.

## Befehle

| Zweck | Befehl |
|---|---|
| Tests (node:test, rund 1.000) | `npm test` |
| Seite lokal ansehen | `node scripts/serve.js 8080` (in `.claude/launch.json` als `site`) |
| Datenlauf mit Netzzugriff auf alle Quellen | `npm run build` – **nur mit OK**, siehe unten |
| Versionsdatei schreiben | `npm run versiondatei` |

Node 24, ES-Module (`"type": "module"`), keine Build-Werkzeuge für die Seite.

## Aufbau

- `src/build.js` – Datenlauf: Quellen abrufen → normalisieren → einordnen (`rubriken.js`, `unterpunkte.js`) →
  aussortieren (`aussortieren.js`) → Doppelungen (`dedupe.js`) → Ortssuche (`ortssuche.js`, Nominatim) →
  Übersetzen (`uebersetzen.js`, DeepL) → Serien (`serien.js`) → `site/data/*.json`.
- `src/sources/*.js` – ein Adapter je Quelle: `export const name` und `export async function fetchEvents({ http, config })`.
  Registrierung in `src/sources/index.js`, Einstellungen und `enabled` in `sources.json`.
- `src/http.js` – höflicher HTTP-Client (robots.txt, Pausen). Kein eigener Fetch in Adaptern.
- `site/` – die App (`index.html`, `js/*.js`, `style.css`, `sw.js`). `site/data/` ist nicht im Git.
- `test/` – je Modul bzw. Quelle eine `*.test.js`, Mitschnitte in `test/fixtures/`.
  Neue Quelle: Mitschnitt mit `scripts/capture-fixture.js`, dann Test gegen den Mitschnitt, ohne Netz.
- `.github/workflows/` – `daily.yml` (Datenlauf, täglich 02:43 UTC), `programm.yml` (nur Seite, bei Push auf `site/**`),
  `deepl-test.yml`. Beide Veröffentlichungs-Workflows holen die letzten Daten von der veröffentlichten Seite.
- `docs/SETUP.md` – Einrichtung und Begründungen der Entscheidungen; `docs/anfragen/` – Erlaubnisstand je Quelle.

## Regeln

- **Veröffentlichen nur mit OK:** kein Push, kein Merge nach `main`, kein `npm run build` und kein von Hand gestarteter
  Workflow ohne ausdrückliches OK. Am Ende der Arbeit fragen. Ändern sich Datenfelder, nach dem Programmlauf auch
  den Datenlauf (`gh workflow run daily.yml`) starten, sonst läuft die neue Seite auf alten Daten.
- **Öffentliches Repo:** keine Namen von Personen, Anschriften, Telefonnummern oder privaten Mailadressen in Dateien,
  Commits, Kommentaren oder `sources.json`-Hinweisen. Funktion oder Einrichtung nennen. Entwürfe mit Anrede und
  Signatur nur lokal in `reports/` (per `.git/info/exclude` ignoriert, ebenso `research_notes/`).
- **Zugangscodes** (`SITE_CODE`, `SITE_CODE_ADMIN`, `SITE_CODE_PARTNER`) sind GitHub-**Secrets**, nie Variablen,
  damit sie in den öffentlichen Protokollen geschwärzt sind. Codes nie in Dateien, Ausgaben oder Antworten
  wiederholen, auch nicht in Pfaden. Die Codes sind an Nutzer verteilt: nicht ändern ohne ausdrücklichen Auftrag.
- **Keine Handpflege:** Lösungen dürfen keine dauerhaft von Hand gepflegten Listen verlangen. Orte, Rubriken und
  Unterpunkte werden automatisch zugeordnet.
- **Quellen:** Mehrere Quellen haben nur einem nicht öffentlichen Kalender zugestimmt. Neue Quelle erst bauen, wenn
  Erlaubnis oder freie Nutzung belegt ist (robots.txt, Impressum, `docs/anfragen/`). Erlaubnisanfragen verschickt
  der Projektinhaber selbst; Claude schreibt nur Entwürfe.
- **Keine persönlichen Daten an fremde Dienste**, auch nicht im User-Agent (Nominatim, Quellen).
- **Git-Historie** wurde am 27.11.2026 bereinigt: nie alte Stände, Sicherungs-Bundles oder Reflog-Einträge
  zurückholen und pushen.
- Getroffene Entscheidungen zur Einsortierung (Rubriken, Unterpunkte, Serien) stehen in `docs/SETUP.md` und im
  Projektgedächtnis; nicht erneut abfragen.
