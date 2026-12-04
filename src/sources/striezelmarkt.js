import * as cheerio from 'cheerio';
import { makeEvent } from '../model.js';
import { berlinIso, plusTage } from '../time.js';
import { cleanText } from '../normalize.js';

export const name = 'striezelmarkt';

const QUELLE = 'Dresdner Striezelmarkt';
const TITEL = 'Dresdner Striezelmarkt';
const ORT = 'Altmarkt, Dresden';

const MONATE = {
  januar: 1, februar: 2, märz: 3, maerz: 3, april: 4, mai: 5, juni: 6,
  juli: 7, august: 8, september: 9, oktober: 10, november: 11, dezember: 12,
};
const MONAT = Object.keys(MONATE).join('|');
const ZEITRAUM = new RegExp(`(\\d{1,2})\\.\\s*(${MONAT})\\s*(\\d{4})?\\s*(?:bis|–|-)\\s*(\\d{1,2})\\.\\s*(${MONAT})\\s*(\\d{4})`, 'i');

const tag = (jahr, monat, t) => `${jahr}-${String(monat).padStart(2, '0')}-${String(t).padStart(2, '0')}`;
const uhr = (stunde, minute) => `${String(stunde).padStart(2, '0')}:${minute ?? '00'}`;

/** "25. November bis 24. Dezember 2026" → erster und letzter Tag; reicht der Zeitraum über Neujahr, beginnt er im Vorjahr. */
export function leseZeitraum(text) {
  const m = ZEITRAUM.exec(text);
  if (!m) return null;
  const [, t1, m1, j1, t2, m2, j2] = m;
  const monat1 = MONATE[m1.toLowerCase()];
  const monat2 = MONATE[m2.toLowerCase()];
  const jahr2 = Number(j2);
  const jahr1 = j1 ? Number(j1) : (monat1 > monat2 ? jahr2 - 1 : jahr2);
  return { von: tag(jahr1, monat1, t1), bis: tag(jahr2, monat2, t2) };
}

/**
 * Öffnungszeit eines bestimmten Tages aus den Zeilen unter „Öffnungszeiten“, etwa „25. November (Eröffnung): 16 bis
 * 21 Uhr“ oder „24. Dezember: 10 bis 14 Uhr“. Zeilen mit „bis“ zwischen zwei Tagen gelten nicht für einen Einzeltag.
 */
function zeitAm(zeilen, tagIso) {
  const [, monat, t] = tagIso.split('-').map(Number);
  const name = Object.keys(MONATE).find((k) => MONATE[k] === monat && k !== 'maerz');
  const kopf = new RegExp(`^${t}\\.\\s*${name}\\b[^:]*:\\s*(\\d{1,2})(?:[.:](\\d{2}))?\\s*bis\\s*(\\d{1,2})(?:[.:](\\d{2}))?\\s*Uhr`, 'i');
  for (const z of zeilen) {
    const m = kopf.exec(z);
    if (m) return { auf: uhr(m[1], m[2]), zu: uhr(m[3], m[4]) };
  }
  return null;
}

/** Zeitraum aus dem Kopf der Seite, Öffnungszeiten aus dem gleichnamigen Abschnitt. */
export function leseSeite(html) {
  const $ = cheerio.load(html);
  const kopf = cleanText($('.element_hero').first().text()) || cleanText($('body').text());
  const zeitraum = leseZeitraum(kopf);
  if (!zeitraum) return null;
  const h = $('h1, h2, h3, h4').filter((_, el) => /^öffnungszeiten$/i.test(cleanText($(el).text()))).first();
  const absatz = h.length ? h.nextAll('p').first() : null;
  const zeilen = absatz?.length
    ? (absatz.html() ?? '').split(/<br\s*\/?>/i).map((s) => cleanText(s)).filter(Boolean)
    : [];
  return { ...zeitraum, erster: zeitAm(zeilen, zeitraum.von), letzter: zeitAm(zeilen, zeitraum.bis) };
}

/**
 * Dresdner Striezelmarkt auf dem Altmarkt (striezelmarkt.dresden.de, Landeshauptstadt Dresden). Erlaubnis des
 * Presseamts vom 03.12.2026 auf eine Anfrage, die nennt: Name des Marktes, Zeitraum, Ort und Link; keine Texte, keine
 * Bilder; einmal täglich. Ein Abruf je Lauf, ein Termin über den ganzen Zeitraum.
 * Ist der Markt vorbei oder liegt er noch außerhalb des Zeitfensters, gibt es keinen Termin; fehlt der Zeitraum auf
 * der Seite ganz, ist das ein Fehler (dann hat sich die Seite geändert).
 */
export async function fetchEvents({ http, today, config }) {
  const { body } = await http.get(config.url, { as: 'text' });
  const seite = leseSeite(body);
  if (!seite) throw new Error('Striezelmarkt: kein Zeitraum auf der Seite gefunden');
  const letzterTag = plusTage(today, config.horizonDays ?? 120);
  if (seite.bis < today || seite.von > letzterTag) return [];
  const mitZeit = Boolean(seite.erster && seite.letzter);
  return [makeEvent({
    sourceName: QUELLE,
    sourceId: `striezelmarkt-${seite.von}`,
    sourceUrl: config.url,
    title: TITEL,
    art: 'markt',
    genre: 'weihnachtsmarkt',
    start: berlinIso(seite.von, mitZeit ? seite.erster.auf : null),
    end: berlinIso(seite.bis, mitZeit ? seite.letzter.zu : null),
    hasTime: mitZeit,
    placeName: ORT,
    contact: { url: config.url },
    description: null,
  })];
}
