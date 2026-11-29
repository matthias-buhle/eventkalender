// Zählt Seitenaufrufe anonym über ein unsichtbares Zählbild bei GoatCounter, ohne fremdes Skript und ohne Cookies.
// Übertragen wird nur das feste Wort "start": nie die Adresse der Seite (sie enthält den Zugangscode), nie Filter
// oder Suche. Ohne Kurznamen wird nicht gezählt; der Datenschutz-Hinweis in ueber.js richtet sich danach.

export const ZAEHLER_KURZNAME = 'buehnenlicht';

/** Adresse des Zählbilds oder null, wenn nicht gezählt wird (kein Kurzname, nicht die veröffentlichte Seite). */
export function zaehlAdresse(kurzname, host, zufall) {
  if (!/^[a-z0-9-]+$/i.test(kurzname || '')) return null;
  if (!String(host ?? '').endsWith('.github.io')) return null;
  // rnd wertet GoatCounter nicht aus; es verhindert nur, dass der Browser das Bild aus dem Zwischenspeicher nimmt.
  return `https://${kurzname}.goatcounter.com/count?p=%2Fstart&rnd=${encodeURIComponent(zufall)}`;
}

/** Lädt das Zählbild in das übergebene Bild-Element; gibt zurück, ob gezählt wird. */
export function zaehleAufruf(bild, host, kurzname = ZAEHLER_KURZNAME) {
  const adresse = zaehlAdresse(kurzname, host, Math.random().toString(36).slice(2));
  if (!adresse) return false;
  bild.referrerPolicy = 'no-referrer'; // vor src, sonst ginge die Herkunft schon mit
  bild.src = adresse;
  return true;
}
