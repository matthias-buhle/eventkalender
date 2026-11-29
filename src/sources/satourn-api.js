import { makeEvent } from '../model.js';
import { berlinIso, imFenster, plusTage } from '../time.js';
import { CENTER, RADIUS_KM } from '../geo.js';
import { cleanText, detectStatus, normalizeArt, normalizePhone, shorten } from '../normalize.js';

const QUELLE = 'Tourismus Sachsen (Open Data)';

// Nur diese drei Lizenzen sind offen genug, um Termine zu übernehmen; alles andere wird übersprungen.
const LIZENZEN = {
  'https://creativecommons.org/licenses/by-sa/4.0/': 'CC BY-SA 4.0',
  'https://creativecommons.org/licenses/by/4.0/': 'CC BY 4.0',
  'https://creativecommons.org/publicdomain/zero/1.0/': 'CC0 1.0',
};

// Art aus dem Typ-Array der API (letztes Stück der Adresse); sonst entscheidet der Titel.
const TYP_ART = {
  TemporaryExhibition: 'schau',
  ChristmasMarket: 'markt',
  RegionalMarket: 'markt',
  HistoricalMarket: 'markt',
  MusicEvent: 'konzert',
  Party: 'party',
  DanceShow: 'party',
  Funfair: 'fest',
};

const liste = (wert) => (wert === undefined || wert === null ? [] : [].concat(wert));
const text = (wert) => (typeof wert === 'string' ? wert.trim() : '');

// Ab so vielen Einträgen je Datensatz in der Antwort ist die Terminliste voll, also an der Grenze abgeschnitten: das Ende der Serie ist dann unbekannt (terminlisteVoll).
export const TERMINE_JE_DATENSATZ = 30;

// Schlüssel eines Datensatzes: Kennung, sonst der Titel (derselbe Schlüssel für Zählung und sourceId).
const kennungVon = (e, titel) => text(liste(e.identifier)[0]) || titel;
const zahl = (wert) => (wert === null || wert === undefined || wert === '' || !Number.isFinite(Number(wert)) ? null : Number(wert));

/**
 * Lizenz aus der Adresse der Lizenz (Weißliste, genau die https-Adressen oben; ein angehängtes "deed.xx" und der
 * fehlende Schrägstrich am Ende stören nicht). Gibt null zurück, wenn die Lizenz nicht zu den drei offenen gehört.
 * Wird auch vom Sebnitzer Teil (satourn.js) genutzt, damit beide Teile dieselbe Weißliste anwenden.
 */
export function lizenzAus(roh, urheber) {
  const adresse = text(roh).replace(/\/?deed\.[a-z]{2}$/i, '');
  const schluessel = adresse.endsWith('/') ? adresse : `${adresse}/`;
  if (!Object.hasOwn(LIZENZEN, schluessel)) return null;
  return { name: LIZENZEN[schluessel], url: `${schluessel}deed.de`, urheber: urheber || null };
}

function artAus(typen, titel) {
  for (const typ of liste(typen)) {
    const art = TYP_ART[String(typ).split('/').pop()];
    if (art) return art;
  }
  return normalizeArt('', titel);
}

const mitUhrzeit = (start) => /T/.test(start) && !/T00:00:00/.test(start); // nur Datum oder Mitternacht: keine Uhrzeit

/**
 * Blendet die Quelle die Endzeit aus (hideEnd), fehlt im Format schemaorg auch der letzte Tag: ein Markt vom 27.11. bis
 * 22.12. stünde nur am 27.11. Das Format ET2014A nennt die Zeiträume; ein zweiter Abruf holt sie, nur wenn es
 * ganztägige Termine ohne Ende gibt, und nur durchgehende Zeiträume (ohne Wochentage und Wiederholregel) zählen.
 * Scheitert er, bleibt es beim Starttag.
 */
async function ergaenzeEnden(http, url, body) {
  const offen = (e) => typeof e?.startDate === 'string' && !e.endDate && !mitUhrzeit(e.startDate);
  if (!body.some(offen)) return body;
  let items;
  try {
    const adresse = new URL(url);
    adresse.searchParams.set('template', 'ET2014A.json');
    ({ items } = (await http.get(adresse.href, { as: 'json' })).body);
  } catch {
    return body;
  }
  const zeitraeume = new Map(liste(items).map((i) => [i?.global_id, liste(i?.timeIntervals)]));
  return body.map((e) => {
    if (!offen(e)) return e;
    const beginn = Date.parse(e.startDate);
    const passend = (zeitraeume.get(text(liste(e.identifier)[0])) ?? []).find((z) => !z.freq && !liste(z.weekdays).length
      && Date.parse(z.start) === beginn && text(z.end).slice(0, 10) > e.startDate.slice(0, 10));
    return passend ? { ...e, endDate: berlinIso(passend.end.slice(0, 10), null) } : e;
  });
}

function zuEvent(e, config, voll) {
  const titel = cleanText(e.name);
  const start = text(e.startDate);
  if (!titel || !start) return null;
  // Die API sucht im Umkreis; ein Eintrag ohne Koordinaten lässt sich nicht verorten (u. a. Testdatensätze im Feed).
  const ort = liste(e.location)[0] ?? {};
  const lat = zahl(ort.geo?.latitude);
  const lon = zahl(ort.geo?.longitude);
  if (lat === null || lon === null) return null;
  const urheber = e.author ?? {};
  const lizenz = lizenzAus(e.license, text(urheber.name));
  if (!lizenz) return null;

  const beschreibung = cleanText(e.description);
  const kennung = kennungVon(e, titel);
  const quelle = [e.url, urheber.url].map(text).find((u) => /^https?:\/\//.test(u)) ?? config.fallbackUrl;

  return makeEvent({
    sourceName: QUELLE,
    sourceId: `${kennung}:${start}`,
    sourceUrl: quelle,
    title: titel,
    art: artAus(e['@type'], titel),
    start,
    end: text(e.endDate) || null,
    hasTime: mitUhrzeit(start),
    placeName: [text(ort.name), text(ort.address?.addressLocality)].filter(Boolean).join(', '),
    lat,
    lon,
    contact: { phone: normalizePhone(urheber.telephone), url: text(urheber.url) || null, email: text(urheber.email) || null },
    ticketUrl: text(liste(e.offers)[0]?.url) || null,
    ticketStatus: detectStatus(`${titel} ${beschreibung.slice(0, 160)}`),
    description: shorten(beschreibung, 300) || null,
    lizenz,
    terminlisteVoll: voll,
  });
}

/**
 * SaTourN-Open-Data-API (Tourismus Sachsen): ein Abruf je Lauf für den Umkreis um Sebnitz, ein zweiter für fehlende
 * Enddaten (siehe ergaenzeEnden).
 * Jeder Eintrag ist ein einzelner Termin; das Zeitfenster filtert der Adapter selbst, weil die API
 * alle Termine eines gewählten Datensatzes liefert.
 */
export async function fetchApiEvents({ http, today, config }) {
  const letzterTag = plusTage(today, config.horizonDays ?? 90);
  const url = new URL(config.apiUrl);
  url.search = new URLSearchParams({
    experience: config.experience,
    type: 'Event',
    template: 'schemaorg',
    limit: String(config.limit),
    distance: String(RADIUS_KM * 1000),
    latitude: String(CENTER.lat),
    longitude: String(CENTER.lon),
    startdate: berlinIso(today, null),
    enddate: berlinIso(letzterTag, '23:59'),
  }).toString();

  const { body } = await http.get(url.href, { as: 'json' });
  if (!Array.isArray(body)) throw new Error('SaTourN-API: Antwort ist kein Array');

  // Fast so viele verschiedene Datensätze wie das Limit: die Antwort ist vermutlich abgeschnitten.
  const datensaetze = new Set(body.map((e) => liste(e?.identifier)[0] ?? e?.name));
  if (datensaetze.size >= Math.floor(config.limit * 0.9)) {
    throw new Error(`SaTourN-API: ${datensaetze.size} Datensätze nahe am limit ${config.limit}, Antwort vermutlich unvollständig`);
  }

  // Einträge je Datensatz über die ganze Antwort, vor dem Zeitfenster.
  const schluessel = (e) => kennungVon(e, cleanText(e.name));
  const proDatensatz = new Map();
  for (const e of body) {
    if (!e || typeof e !== 'object') continue;
    proDatensatz.set(schluessel(e), (proDatensatz.get(schluessel(e)) ?? 0) + 1);
  }

  const events = (await ergaenzeEnden(http, url, body))
    .filter((e) => e && typeof e === 'object' && typeof e.startDate === 'string' && imFenster(e.startDate, e.endDate ?? null, today, letzterTag))
    .map((e) => zuEvent(e, config, proDatensatz.get(schluessel(e)) >= TERMINE_JE_DATENSATZ))
    .filter(Boolean);

  // Eine Antwort ohne einen einzigen verwertbaren Termin ist ein Fehler, kein leeres Ergebnis: die Antwort ist auf
  // das Zeitfenster zugeschnitten und enthält im Normalbetrieb immer Termine. Sonst fiele der Lauf (Sebnitz liefert ja
  // weiter) nicht auf, und die 14-Tage-Übernahme der letzten guten Termine finge nie an. Das gilt für eine leere
  // Antwort ebenso wie für eine, deren Einträge alle herausfallen (z. B. weil sich das Lizenzformat ändert).
  if (events.length === 0) {
    throw new Error(body.length === 0
      ? 'SaTourN-API: leere Antwort, keine Termine'
      : `SaTourN-API: ${body.length} Einträge, aber keine Termine übrig (Lizenz, Koordinaten oder Zeitfenster prüfen)`);
  }
  return events;
}
