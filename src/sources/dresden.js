import { makeEvent } from '../model.js';
import { berlinIso, berlinIsoAt, imFenster, plusTage } from '../time.js';
import { cleanText, detectSorte, detectStatus, normalizeArt, shorten } from '../normalize.js';
import { HttpError } from '../http.js';

export const name = 'dresden';

// Namensnennung laut Dresden Marketing (Mail vom 04.12.2026): „Dresden Elbland“ als Quelle der gesamten Daten.
const QUELLE = 'Dresden Elbland';

/**
 * Dauerangebote sind keine Termine: Einträge über mehr als maxTage (Standard 31) Tage, etwa „Festung Xperience“
 * 2020–2029 oder ein ganzes Festivaljahr als ein Eintrag, und alles mit „Dauerausstellung“ im Titel.
 * Ausstellungen mit einem Eintrag je Öffnungstag bleiben; die fasst die Serienbildung zu einer Karte zusammen.
 */
const DAUERAUSSTELLUNG = /dauerausstellung/i;
const TAG_MS = 86_400_000;
function istDauerangebot(e, maxTage) {
  if (DAUERAUSSTELLUNG.test(e.title)) return true;
  return Boolean(e.end) && (Date.parse(e.end) - Date.parse(e.start)) / TAG_MS > maxTage;
}

/**
 * Die robots.txt des Hosts sperrt pauschal alles (gegen Suchmaschinen). Dresden Marketing GmbH hat den Abruf über die
 * Schnittstelle mit eigenen Zugangsdaten ausdrücklich erlaubt, deshalb ohne diese Prüfung; der Abstand je Host bleibt.
 */
const ERLAUBT = { robots: false };
const text = (wert) => (typeof wert === 'string' ? wert.trim() : '');

/**
 * Zugang zur Schnittstelle. Vorrang hat der Nur-Lese-Schlüssel für die API v1 (seit 02.12.2026, Kopfzeile
 * `api-authorisation-key`). Ohne ihn bleibt der Weg über die API v2 mit Key, Secret und Token.
 * Die Werte kommen nur aus der Umgebung und stehen nur im Kopf der Anfrage, nie in einer Adresse oder Meldung.
 */
async function zugang(http, config) {
  const leseKey = process.env.DRESDEN_API_LESEKEY;
  if (leseKey) {
    return { version: 1, pfad: '/api/v1/eventdates', headers: { 'api-authorisation-key': leseKey } };
  }
  const token = await holeToken(http, config);
  return { version: 2, pfad: '/api/v2/secure/eventdates', headers: { Authorization: `Bearer ${token}` } };
}

/**
 * Anmeldung für die API v2: Key und Secret gehen nur als JSON-Inhalt an die Token-Adresse.
 * Der Token gilt 24 Stunden; er wird je Lauf einmal geholt und nie in eine Adresse oder Meldung geschrieben.
 */
async function holeToken(http, config) {
  const apiKey = process.env.DRESDEN_API_KEY;
  const apiSecret = process.env.DRESDEN_API_SECRET;
  if (!apiKey || !apiSecret) throw new Error('keine Zugangsdaten (DRESDEN_API_LESEKEY, oder DRESDEN_API_KEY und DRESDEN_API_SECRET)');
  let antwort;
  try {
    antwort = await http.post(`${config.apiUrl}/oauth/v2/token`, { json: { apiKey, apiSecret }, as: 'json', ...ERLAUBT });
  } catch (err) {
    if (err instanceof HttpError && err.status < 500) throw new Error(`Dresden-API: Anmeldung abgelehnt (HTTP ${err.status}), Zugangsdaten prüfen`);
    throw err;
  }
  const token = text(antwort?.body?.access_token);
  if (!token) throw new Error('Dresden-API: Anmeldung ohne Token in der Antwort');
  return token;
}

/** Alle Termine im Zeitfenster, Seite für Seite. Passt die Liste nicht in maxPages Seiten, ist das ein Fehler. */
async function holeTermine(http, config, z, today) {
  const limit = config.limit ?? 500;
  const filter = JSON.stringify({
    end_date_from: berlinIso(today, null),
    start_date_to: berlinIso(plusTage(today, config.horizonDays ?? 90), '23:59'),
  });
  const termine = [];
  let gesamt = null;
  for (let nr = 0; nr < (config.maxPages ?? 40); nr++) {
    const url = new URL(z.pfad, config.apiUrl);
    url.search = new URLSearchParams({ offset: String(termine.length), limit: String(limit), include_event: 'true', filter }).toString();
    const { body } = await http.get(url.href, { as: 'json', headers: z.headers, ...ERLAUBT });
    if (!Array.isArray(body?.data)) throw new Error('Dresden-API: Antwort enthält keine Terminliste');
    termine.push(...body.data);
    // Ohne total_count gilt eine Seite, die kürzer als limit ist, als die letzte.
    gesamt = Number.isInteger(body.total_count) ? body.total_count : null;
    if (gesamt === null ? body.data.length < limit : termine.length >= gesamt) return termine;
    if (body.data.length === 0) break;
  }
  throw new Error(`Dresden-API: Liste unvollständig (${termine.length} von ${gesamt ?? 'unbekannt vielen'} Terminen gelesen), maxPages oder limit prüfen`);
}

const webAdresse = (wert) => (/^https?:\/\/\S+$/i.test(text(wert)) ? text(wert) : null);
const zahl = (wert) => (wert === null || wert === undefined || wert === '' || !Number.isFinite(Number(wert)) ? null : Number(wert));
const liste = (wert) => (Array.isArray(wert) ? wert : []);

/**
 * Zeitpunkt der Schnittstelle (ISO mit beliebigem Offset) als Berliner ISO-Zeit; unlesbar → null.
 * Tippfehler im Jahr (im Probeabruf etwa „0202-02-06“ statt 2027) gelten als unlesbar: Jahre vor 2000 kommen im
 * Kalender nicht vor und würden sonst als jahrhundertelang laufender Termin durchs Zeitfenster rutschen.
 */
function berliner(wert) {
  const roh = text(wert);
  if (!/^2\d{3}-/.test(roh)) return null;
  const ms = Date.parse(roh);
  return Number.isNaN(ms) ? null : berlinIsoAt(ms);
}

/**
 * Titel der Stichwörter und Kategorien als ein Text. Die API v1 liefert Kategorien nur als Nummern; die Titel dazu
 * kommen aus `kategorien` (Nummer → Titel). Nummern ohne bekannten Titel zählen nicht.
 */
function kategorieText(e, kategorien = new Map()) {
  return [...liste(e.categories), ...liste(e.tags)]
    .map((k) => text(typeof k === 'string' ? k : typeof k === 'number' ? kategorien.get(k) : k?.title))
    .filter(Boolean)
    .join(' ');
}

/**
 * Kategorienliste der API v1 (wenige Einträge wie „Bühne & Musik“, „Party & Tanz“). Fehlt sie, geht der Lauf weiter:
 * dann entscheidet bei der Art der Titel, wie bei Terminen ohne Kategorie.
 */
async function holeKategorien(http, config, z) {
  try {
    const { body } = await http.get(new URL('/api/v1/categories', config.apiUrl).href, { as: 'json', headers: z.headers, ...ERLAUBT });
    const eintraege = Array.isArray(body) ? body : liste(body?.data);
    return new Map(eintraege.filter((k) => Number.isInteger(k?.id) && text(k?.title)).map((k) => [k.id, text(k.title)]));
  } catch {
    return new Map();
  }
}

const TICKET = /ticket|karten|vorverkauf|buchen|booking/i;

/**
 * Sichere Links am Termin: der Ticket-Link (in der API v1 ein eigenes Feld ticket_link, sonst der erste Link mit
 * Ticket-Wort im Titel) und der erste andere Link.
 */
function linksVon(e) {
  const links = liste(e.event_links).map((l) => ({ href: webAdresse(l?.href), titel: text(l?.title) })).filter((l) => l.href);
  return {
    ticket: webAdresse(e.ticket_link?.href) ?? links.find((l) => TICKET.test(l.titel))?.href ?? null,
    seite: links.find((l) => !TICKET.test(l.titel))?.href ?? null,
  };
}

/** "Spielstätte, Stadt"; nennt die Spielstätte die Stadt schon, bleibt es bei der Spielstätte. */
function ortsname(ort) {
  const haus = cleanText(ort?.title);
  const stadt = cleanText(ort?.city);
  if (haus && stadt && haus.toLowerCase().includes(stadt.toLowerCase())) return haus;
  return [haus, stadt].filter(Boolean).join(', ');
}

/**
 * Ein Termin (EventDate) mit eingebetteter Veranstaltung → Event. Übernommen wird nur, was die Veranstaltung als
 * offene Daten kennzeichnet (open_data: true); Online-Termine und abgeschaltete Termine bleiben weg.
 * Vom Veranstalter wird nur die Webseite übernommen: Ansprechperson, Mail und Telefon stehen im Datensatz für die
 * Verwaltung des Kalenders und sind nicht zum Weitergeben gedacht.
 */
function zuEvent(d, config, z, kategorien) {
  const e = d?.event;
  if (!e || typeof e !== 'object' || d.enabled === false) return null;
  // Die API v2 kennzeichnet freigegebene Daten mit open_data; die API v1 hat das Feld nicht, dort gilt die Freigabe
  // des Nur-Lese-Schlüssels (Mail vom 02.12.2026).
  if ((z.version === 2 && e.open_data !== true) || e.is_online_event === true) return null;
  const titel = cleanText(e.title);
  const verlegt = d.is_rescheduled === true;
  const neu = verlegt ? berliner(d.rescheduled_start_date) : null;
  const start = neu ?? berliner(d.start_date);
  if (!titel || !start) return null;

  const placeName = ortsname(e.location);
  if (!placeName) return null;
  const { ticket, seite } = linksVon(e);
  const hostSeite = webAdresse(e.host?.url);
  const quelle = seite ?? ticket ?? hostSeite ?? webAdresse(config.fallbackUrl);
  if (!quelle) return null;

  const hasTime = !/T00:00:00/.test(start);
  const endeRoh = berliner(neu ? d.rescheduled_end_date : d.end_date);
  const ende = endeRoh && endeRoh > start && (hasTime || endeRoh.slice(0, 10) !== start.slice(0, 10)) ? endeRoh : null;
  const lat = zahl(e.location?.lat);
  const lon = zahl(e.location?.lng);
  const verortet = lat !== null && lon !== null && (lat !== 0 || lon !== 0);
  const katText = kategorieText(e, kategorien);
  const art = normalizeArt(katText, titel);
  const beschreibung = cleanText(e.description);

  return makeEvent({
    sourceName: QUELLE,
    sourceId: `${e.id ?? titel}:${d.id ?? start}`,
    sourceUrl: quelle,
    title: titel,
    art,
    genre: detectSorte(art, katText), // Hinweis für die Einsortierung, nur aus Stichwörtern und Kategorie
    start,
    end: ende,
    hasTime,
    placeName,
    lat: verortet ? lat : null,
    lon: verortet ? lon : null,
    contact: { url: hostSeite },
    ticketUrl: ticket,
    ticketStatus: d.is_cancelled === true ? 'abgesagt' : verlegt ? 'verlegt' : detectStatus(titel),
    description: shorten(beschreibung, 300) || null,
  });
}

/**
 * Veranstaltungskalender der Dresden Marketing GmbH (veranstaltungen-api.dresden.de, Zugang erteilt am 24.11.2026).
 * Mit dem Nur-Lese-Schlüssel (API v1) gibt es nur GET-Abrufe. Über die API v2 kommt ein POST für den Token dazu;
 * dieselben Zugangsdaten dürften dort auch schreiben, hier gibt es dafür bewusst keinen Code.
 */
export async function fetchEvents({ http, today, config }) {
  const z = await zugang(http, config);
  const termine = await holeTermine(http, config, z, today);
  const kategorien = z.version === 1 ? await holeKategorien(http, config, z) : new Map();
  const letzterTag = plusTage(today, config.horizonDays ?? 90);
  const events = termine
    .map((d) => zuEvent(d, config, z, kategorien))
    .filter((e) => e && imFenster(e.start, e.end, today, letzterTag) && !istDauerangebot(e, config.maxTage ?? 31));

  // Wie bei der SaTourN-API: im Zeitfenster gibt es im Normalbetrieb immer Termine. Bleibt keiner übrig, soll das
  // als Fehler auffallen (und die Übernahme der letzten guten Termine greifen), statt als leere Quelle durchzugehen.
  if (events.length === 0) {
    throw new Error(termine.length === 0
      ? 'Dresden-API: leere Antwort, keine Termine'
      : `Dresden-API: ${termine.length} Einträge, aber keine Termine übrig (open_data, Ort, Link oder Zeitfenster prüfen)`);
  }
  return events;
}
