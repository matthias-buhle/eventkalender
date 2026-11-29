import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ZAEHLER_KURZNAME, zaehlAdresse, zaehleAufruf } from '../site/js/zaehler.js';

const HOST = 'beispiel.github.io';

test('der eingetragene Kurzname ergibt auf der veröffentlichten Seite die Zähladresse', () => {
  assert.equal(ZAEHLER_KURZNAME, 'buehnenlicht');
  assert.equal(zaehlAdresse(ZAEHLER_KURZNAME, HOST, 'z'), 'https://buehnenlicht.goatcounter.com/count?p=%2Fstart&rnd=z');
});

/** Ein Bild-Ersatz, der die Reihenfolge der Zuweisungen merkt. */
function bildMitProtokoll() {
  const protokoll = [];
  return {
    protokoll,
    set referrerPolicy(wert) { protokoll.push(['referrerPolicy', wert]); },
    set src(wert) { protokoll.push(['src', wert]); },
  };
}

test('Zählbild: übertragen werden nur das feste Wort "start" und ein Zufallswert gegen den Zwischenspeicher', () => {
  const url = new URL(zaehlAdresse('beispielzaehler', HOST, 'abc123'));
  assert.equal(url.origin, 'https://beispielzaehler.goatcounter.com');
  assert.equal(url.pathname, '/count');
  assert.deepEqual([...url.searchParams], [['p', '/start'], ['rnd', 'abc123']]);
});

test('ohne gültigen Kurznamen wird nicht gezählt', () => {
  for (const kurzname of ['', undefined, null, 'a.b', 'a/b', 'https://x.goatcounter.com', 'x y']) {
    assert.equal(zaehlAdresse(kurzname, HOST, 'z'), null, String(kurzname));
  }
});

test('gezählt wird nur auf der veröffentlichten Seite, nicht lokal oder anderswo', () => {
  for (const host of ['localhost', '127.0.0.1', '', undefined, 'github.io.example.org']) {
    assert.equal(zaehlAdresse('beispielzaehler', host, 'z'), null, String(host));
  }
});

test('Aufruf: die Herkunftsangabe wird abgeschaltet, bevor das Bild geladen wird', () => {
  const bild = bildMitProtokoll();
  assert.equal(zaehleAufruf(bild, HOST, 'beispielzaehler'), true);
  assert.deepEqual(bild.protokoll.map(([feld]) => feld), ['referrerPolicy', 'src']);
  assert.equal(bild.protokoll[0][1], 'no-referrer');
  assert.ok(bild.protokoll[1][1].startsWith('https://beispielzaehler.goatcounter.com/count?p=%2Fstart&rnd='));
});

test('Aufruf ohne Kurznamen lädt nichts', () => {
  const bild = bildMitProtokoll();
  assert.equal(zaehleAufruf(bild, HOST, ''), false);
  assert.deepEqual(bild.protokoll, []);
});
