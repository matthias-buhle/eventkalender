import { CENTER, distanceKm } from './geo.js';

/**
 * Feinsuche der Orte über Nominatim (OpenStreetMap): Termine, die den Mittelpunkt der Region ihrer Quelle tragen
 * (ortRegionKm), werden als "<Spielstätte>, <Region>" nachgeschlagen; Termine, denen auch die Titelsuche in build.js
 * keine Koordinaten gab, mit ihrem Ortsnamen (nur in Deutschland, mindestens zwei Wörter). Ohne Treffer bleiben sie ohne
 * Koordinaten („Ort nicht genau bekannt“ auf der Seite).
 * Zwei Sonderfälle: Nennt die Quelle die Postleitzahl (plzOrt), wird geprüft, ob die Koordinaten aus dem Ortsnamen dazu
 * passen; wenn nicht, gilt der Ort im Postleitzahlgebiet (die Anfrage "PLZ Ort" taugt nicht, Nominatim übergeht dann die
 * Zahl). Nennt eine landesweite Quelle einen Ort, den das Verzeichnis nicht kennt (ortSuche), wird er sachsenweit
 * gesucht; was fern liegt oder unauffindbar bleibt, sortiert build.js aus.
 * Jede Antwort, auch „kein Treffer“, wandert
 * in einen Zwischenspeicher, der von Lauf zu Lauf weitergereicht wird; dieselbe Frage wird so nie zweimal gestellt.
 * Bewusst fehlertolerant: keine Ausnahme verlässt ergaenzeOrte, ein Termin ohne Antwort bleibt, wie er war.
 *
 * Nicht über createPoliteClient: die robots.txt von nominatim.openstreetmap.org sperrt /search für alle Crawler, die
 * Programmierschnittstelle unterliegt aber der Nutzungsrichtlinie von Nominatim (höchstens 1 Anfrage je Sekunde,
 * kennzeichnender User-Agent, Ergebnisse zwischenspeichern), daher ein eigener Abruf mit 1100 ms Abstand.
 */

export const NOMINATIM = 'https://nominatim.openstreetmap.org/search';
const ABSTAND_MS = 1100;
const MAX_FEHLER_IN_FOLGE = 5;
/** Gesamtgrenzen für einen Lauf: danach wird nicht mehr gefragt, auch wenn die Fehler nicht in Folge kamen. */
const MAX_FEHLER_GESAMT = 20;
const MAX_DAUER_MS = 10 * 60_000;
const AUFBEWAHREN_TAGE = 120;
/** So weit darf ein Ort von der Mitte seines Postleitzahlgebiets liegen, um dazu zu passen. */
const PLZ_NAH_KM = 12;
const realSleep = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * Ein echter Abruf für ergaenzeOrte: GET mit User-Agent und Accept-Language: de, Zeitlimit; wirft bei HTTP-Fehlern
 * (auch 429 und 5xx), sonst die Antwort als JSON.
 * @param {{userAgent:string, timeoutMs?:number, fetchImpl?:typeof fetch}} opt
 * @returns {(url:string)=>Promise<any>}
 */
export function erzeugeAbruf({ userAgent, timeoutMs = 20000, fetchImpl = fetch }) {
  return async (url) => {
    const res = await fetchImpl(url, {
      headers: { 'User-Agent': userAgent, 'Accept-Language': 'de' },
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) throw new Error(`Nominatim HTTP ${res.status}`);
    return res.json();
  };
}

/** Adresse der Suche: nur Deutschland, nur im Kasten um Sebnitz (±1,1° Länge, ±0,7° Breite), ein Ergebnis. */
export function suchUrl(text) {
  const viewbox = [CENTER.lon - 1.1, CENTER.lat + 0.7, CENTER.lon + 1.1, CENTER.lat - 0.7].map((z) => z.toFixed(4)).join(',');
  const p = new URLSearchParams({ q: text, format: 'jsonv2', limit: '1', countrycodes: 'de', viewbox, bounded: '1' });
  return `${NOMINATIM}?${p}`;
}

const url = (felder) => `${NOMINATIM}?${new URLSearchParams({ format: 'jsonv2', limit: '1', countrycodes: 'de', ...felder })}`;
/** Ortsname in einem engen Kasten (±0,2° Länge, ±0,15° Breite) um die Mitte des Postleitzahlgebiets. */
const urlNahe = (name, { lat, lon }) => url({ q: name, viewbox: [lon - 0.2, lat + 0.15, lon + 0.2, lat - 0.15].map((z) => z.toFixed(4)).join(','), bounded: '1' });

/** Zerlegt "<Spielstätte>, Raum <Region>" bzw. "Raum <Region>" (siehe culturebase.js ortVon). */
function regionsteile(placeName) {
  const name = String(placeName ?? '').trim();
  const i = name.lastIndexOf(', Raum ');
  if (i >= 0) return { spielstaette: name.slice(0, i).trim(), region: name.slice(i + ', Raum '.length).trim() };
  if (name.startsWith('Raum ')) return { spielstaette: '', region: name.slice('Raum '.length).trim() };
  return null;
}

/**
 * Die Fragen an Nominatim für einen Termin, in der Reihenfolge, in der sie gestellt werden.
 * @param {import('./model.js').Event} e
 * @returns {string[]}
 */
export function suchtexteFuer(e) {
  if (e.ortRegionKm == null) {
    // Ganz ohne Ort: der Name, wie er ist. Ein einzelnes Wort ("Rathaus") träfe irgendeinen Ort im Suchkasten.
    const name = String(e.placeName ?? '').trim();
    return e.lat == null && e.country === 'DE' && /\s/.test(name) ? [name] : [];
  }
  if (e.lat == null || e.lon == null) return [];
  const teile = regionsteile(e.placeName);
  if (!teile || !teile.spielstaette || !teile.region) return [];
  return [`${teile.spielstaette}, ${teile.region}`];
}

/** Mittelpunkt und Radius, in dem ein Treffer für diesen Termin gilt. */
function annahme(e) {
  // Ohne Quellregion gilt jeder Treffer im Suchkasten; was jenseits des Gebiets liegt, sortiert build.js aus.
  if (e.ortRegionKm == null) return { mitte: CENTER, km: Infinity };
  return { mitte: { lat: e.lat, lon: e.lon }, km: e.ortRegionKm };
}

/** Wertet eine Nominatim-Antwort aus; wirft, wenn sie keine Liste ist. Ein Treffer zählt nur, wenn gilt(punkt) zustimmt. */
function auswerten(antwort, gilt) {
  if (!Array.isArray(antwort)) throw new Error('Nominatim: unerwartete Antwort');
  const lat = Number.parseFloat(antwort[0]?.lat);
  const lon = Number.parseFloat(antwort[0]?.lon);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return { lat: null, lon: null };
  return gilt({ lat, lon }) ? { lat, lon } : { lat: null, lon: null };
}

/** Ein brauchbarer Eintrag: Koordinaten als endliche Zahlen oder lat:null (endgültig kein Treffer). */
function gueltig(v) {
  if (!v || typeof v !== 'object') return false;
  return v.lat === null || (Number.isFinite(v.lat) && Number.isFinite(v.lon));
}

/** Liegt ein Treffer im Annahmeradius dieses Termins? Der Eintrag gilt je Suchtext, der Radius je Termin. */
function imRadius(punkt, e) {
  const { mitte, km } = annahme(e);
  return distanceKm(mitte, punkt) <= km;
}

/**
 * Schlägt die Orte der Termine nach (siehe oben und suchtexteFuer) und übernimmt brauchbare Treffer.
 * Statistik: treffer = mit frischer Antwort neu verortete Termine, ohneTreffer = frische Antworten ohne brauchbaren
 * Treffer, ausCache = aus dem mitgegebenen Zwischenspeicher beantwortete Fragen, fehler = gescheiterte Anfragen,
 * offen = Termine, deren Fragen wegen maxAnfragen, gehäufter Fehler (5 in Folge, 20 insgesamt) oder der Zeitgrenze
 * (10 Minuten für die ganze Suche) nicht gestellt wurden.
 * @param {import('./model.js').Event[]} events
 * @param {{abruf:(url:string)=>Promise<any>, cache?:Record<string,{lat:number|null, lon:number|null, zuletzt:string}>,
 *          heute:string, maxAnfragen?:number, sleep?:(ms:number)=>Promise<void>, jetzt?:()=>number}} opt
 */
export async function ergaenzeOrte(events, { abruf, cache = {}, heute, maxAnfragen = 400, sleep = realSleep, jetzt = Date.now }) {
  const beginn = jetzt();
  const alt = cache && typeof cache === 'object' ? cache : {};
  // Ohne Prototyp, damit Suchtexte wie "constructor" oder "__proto__" gewöhnliche Schlüssel sind.
  const neuerCache = Object.assign(Object.create(null), alt);
  const benutzt = new Set();
  const stats = { treffer: 0, ohneTreffer: 0, ausCache: 0, fehler: 0, offen: 0 };
  let anfragen = 0;
  let fehlerInFolge = 0;
  const genug = () => anfragen >= maxAnfragen || fehlerInFolge >= MAX_FEHLER_IN_FOLGE
    || stats.fehler >= MAX_FEHLER_GESAMT || jetzt() - beginn >= MAX_DAUER_MS;

  /** Eine Frage, aus dem Zwischenspeicher oder frisch; null, wenn sie nicht gestellt werden konnte. */
  async function frage(schluessel, adresse, gilt = () => true) {
    let eintrag = Object.hasOwn(neuerCache, schluessel) && gueltig(neuerCache[schluessel]) ? neuerCache[schluessel] : null;
    let frisch = false;
    if (eintrag) {
      // Eine in diesem Lauf schon gestellte Frage (zweiter Termin, gleicher Text) zählt nicht als Zwischenspeicher.
      if (Object.hasOwn(alt, schluessel)) stats.ausCache += 1;
    } else {
      if (genug()) {
        stats.offen += 1;
        return null;
      }
      try {
        if (anfragen > 0) await sleep(ABSTAND_MS);
        anfragen += 1;
        eintrag = { ...auswerten(await abruf(adresse), gilt), zuletzt: heute };
        fehlerInFolge = 0;
        frisch = true;
      } catch {
        stats.fehler += 1;
        fehlerInFolge += 1;
        return null; // nichts merken: beim nächsten Lauf wird erneut gefragt
      }
    }
    neuerCache[schluessel] = { ...eintrag, zuletzt: heute };
    benutzt.add(schluessel);
    const punkt = eintrag.lat != null && eintrag.lon != null ? { lat: eintrag.lat, lon: eintrag.lon } : null;
    return { punkt, frisch };
  }

  /** Die neue Lage eines Termins: { punkt, frisch }, punkt null = bleibt wie er ist; null = nichts zu erfahren. */
  async function lageFuer(e) {
    const [, plz, name] = /^(\d{5}) (.+)$/.exec(e.plzOrt ?? '') ?? [];
    if (plz) {
      const gebiet = await frage(`PLZ ${plz}`, url({ postalcode: plz }));
      if (!gebiet?.punkt) return gebiet;
      if (e.lat != null && distanceKm(gebiet.punkt, e) <= PLZ_NAH_KM) return null;
      const nah = (p) => distanceKm(gebiet.punkt, p) <= PLZ_NAH_KM;
      const ort = await frage(`${name} bei ${plz}`, urlNahe(name, gebiet.punkt), nah);
      return ort && { punkt: ort.punkt ?? gebiet.punkt, frisch: gebiet.frisch || ort.frisch };
    }
    if (e.ortSuche) return frage(`Ort ${e.ortSuche}`, url({ q: `${e.ortSuche}, Sachsen` }));
    const [text] = suchtexteFuer(e);
    if (!text) return null;
    const antwort = await frage(text, suchUrl(text), (p) => imRadius(p, e));
    // Auch ein Treffer aus dem Zwischenspeicher oder von einem anderen Termin dieses Laufs muss im eigenen Radius liegen;
    // sonst gilt er nur für diesen Termin als kein Treffer, der Eintrag bleibt.
    if (antwort?.punkt && !antwort.frisch && !imRadius(antwort.punkt, e)) return { punkt: null, frisch: false };
    return antwort;
  }

  const ergebnis = [];
  for (const e of events) {
    let lage = null;
    try { lage = await lageFuer(e); } catch { /* unbrauchbarer Termin: bleibt, wie er ist */ }
    if (lage?.frisch) stats[lage.punkt ? 'treffer' : 'ohneTreffer'] += 1;
    ergebnis.push(lage?.punkt ? { ...e, ...lage.punkt, country: 'DE', ortRegionKm: null } : e);
  }

  // Alte, in diesem Lauf nicht gebrauchte Einträge verwerfen, damit die Datei nicht endlos wächst.
  const grenze = Date.parse(`${heute}T00:00:00Z`) - AUFBEWAHREN_TAGE * 86_400_000;
  for (const [k, v] of Object.entries(neuerCache)) {
    if (benutzt.has(k)) continue;
    const zuletzt = Date.parse(v?.zuletzt ?? '');
    if (Number.isNaN(zuletzt) || zuletzt < grenze) delete neuerCache[k];
  }
  return { events: ergebnis, cache: Object.fromEntries(Object.entries(neuerCache)), stats };
}
