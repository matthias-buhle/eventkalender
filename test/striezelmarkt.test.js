import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { name, fetchEvents, leseZeitraum } from '../src/sources/striezelmarkt.js';

const SEITE = readFileSync(new URL('./fixtures/striezelmarkt.html', import.meta.url), 'utf8');
const URL_DE = 'https://striezelmarkt.dresden.de/de/';
const config = { enabled: true, url: URL_DE, horizonDays: 120 };

function fakeHttp(body = SEITE) {
  const abgerufen = [];
  return { abgerufen, get: async (url) => { abgerufen.push(url); return { status: 200, body, url }; } };
}
const holen = (today, body) => fetchEvents({ http: fakeHttp(body), today, config });

test('Quellenname ist striezelmarkt', () => {
  assert.equal(name, 'striezelmarkt');
});

test('striezelmarkt: ein Termin über den ganzen Zeitraum, mit Eröffnung und Schluss am letzten Tag', async () => {
  const [e, ...rest] = await holen('2026-12-04');
  assert.equal(rest.length, 0);
  assert.equal(e.title, 'Dresdner Striezelmarkt');
  assert.equal(e.art, 'markt');
  assert.equal(e.genre, 'weihnachtsmarkt');
  assert.equal(e.start, '2026-11-25T16:00:00+01:00');
  assert.equal(e.end, '2026-12-24T14:00:00+01:00');
  assert.equal(e.hasTime, true);
  assert.equal(e.placeName, 'Altmarkt, Dresden');
  assert.deepEqual(e.sources, [{ name: 'Dresdner Striezelmarkt', url: URL_DE }]);
});

test('striezelmarkt: keine Beschreibung und keine Bilder (nur Name, Zeitraum, Ort und Link sind erlaubt)', async () => {
  const [e] = await holen('2026-12-04');
  assert.equal(e.description, null);
  assert.equal(e.ticketUrl, null);
});

test('striezelmarkt: ein Abruf je Lauf', async () => {
  const http = fakeHttp();
  await fetchEvents({ http, today: '2026-12-04', config });
  assert.deepEqual(http.abgerufen, [URL_DE]);
});

test('striezelmarkt: nach dem Markt und weit vor dem Markt kein Termin', async () => {
  assert.deepEqual(await holen('2026-12-25'), []);
  assert.deepEqual(await holen('2026-06-01'), []);
});

test('striezelmarkt: ohne Öffnungszeiten ganztägig', async () => {
  const ohne = SEITE.replace(/<h3>Öffnungszeiten<\/h3>[\s\S]*?<\/p>/, '');
  const [e] = await holen('2026-12-04', ohne);
  assert.equal(e.hasTime, false);
  assert.equal(e.start.slice(0, 10), '2026-11-25');
  assert.equal(e.end.slice(0, 10), '2026-12-24');
});

test('striezelmarkt: ohne Zeitraum auf der Seite ist das ein Fehler', async () => {
  await assert.rejects(holen('2026-12-04', '<html><body><p>Wartungsarbeiten</p></body></html>'), /kein Zeitraum/);
});

test('striezelmarkt: Zeitraum über Neujahr beginnt im Vorjahr', () => {
  assert.deepEqual(leseZeitraum('27. Dezember bis 6. Januar 2027'), { von: '2026-12-27', bis: '2027-01-06' });
  assert.deepEqual(leseZeitraum('25. November bis 24. Dezember 2026'), { von: '2026-11-25', bis: '2026-12-24' });
});
