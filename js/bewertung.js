// Züge einordnen wie auf chess.com. Grundlage ist die Gewinnchance des
// Ziehenden vor dem Zug (bester Zug laut Engine) und danach:
//   Verlust < 0,5 % oder der Engine-Zug → ★ Bester Zug, < 2 % → 👍 Exzellent,
//   < 5 % → ✓ Gut, < 10 % → ?! Ungenauigkeit, < 20 % → ? Fehler, sonst ?? Patzer.
// Dazu zählt der Verlust in Centibauern (≤ 15 / 40 / 90 / 200 / 450): In einer
// längst entschiedenen Stellung ändert sich die Gewinnchance kaum, ein
// weggestellter Turm soll trotzdem nicht als bester Zug gelten. Es gilt das
// schlechtere der beiden Urteile.
// !! Brillant: bester (oder exzellenter) Zug, der eine Figur opfert, ohne danach
//    schlechter zu stehen, und die Stellung war nicht ohnehin gewonnen.
// !  Großartig: der Engine-Zug, und der zweitbeste Zug wäre mindestens 15 %
//    schlechter gewesen (der einzige gute Zug).

import { legaleZuege, angegriffen, kopie, ergebnis } from './regeln.js';

export const ARTEN = {
  brillant: { zeichen: '!!', name: 'Brillant' },
  grossartig: { zeichen: '!', name: 'Großartig' },
  bester: { zeichen: '★', name: 'Bester Zug' },
  exzellent: { zeichen: '👍', name: 'Exzellent' },
  gut: { zeichen: '✓', name: 'Gut' },
  ungenau: { zeichen: '?!', name: 'Ungenauigkeit' },
  fehler: { zeichen: '?', name: 'Fehler' },
  patzer: { zeichen: '??', name: 'Patzer' },
};

// Gewinnchance für Weiß (0 … 1): { ende } am Partieende, { matt } oder { wert } in Centibauern
export function chanceWeiss(b) {
  if (b.ende) return b.ende === '1-0' ? 1 : b.ende === '0-1' ? 0 : 0.5;
  if (b.matt) return b.matt > 0 ? 1 : 0;
  return 1 / (1 + Math.exp(-0.00368208 * b.wert));
}
const chance = (b, farbe) => (farbe === 'w' ? chanceWeiss(b) : 1 - chanceWeiss(b));
// Centibauern aus Sicht der Farbe; Matt in n als ±(10000 − 10 n)
function centi(b, farbe) {
  const w = b.ende ? (b.ende === '1-0' ? 10000 : b.ende === '0-1' ? -10000 : 0)
    : b.matt ? Math.sign(b.matt) * (10000 - 10 * Math.abs(b.matt)) : Math.max(-10000, Math.min(10000, b.wert));
  return farbe === 'w' ? w : -w;
}
const STUFEN = ['bester', 'exzellent', 'gut', 'ungenau', 'fehler', 'patzer'];

// Bewertung einer Stellung, die schon zu Ende ist (Matt, Patt, Remis) — sonst null
export function endBewertung(s) {
  const e = ergebnis(s);
  if (!e) return null;
  return { ende: e === 'matt' ? (s.amZug === 'w' ? '0-1' : '1-0') : '½-½' };
}

const WERT = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 100 };

// Opfer: Die gezogene Figur (kein Bauer, kein König) kann danach geschlagen werden,
// von einer billigeren Figur oder weil sie ungedeckt ist, und der Zug hat nicht
// selbst schon mindestens so viel geschlagen.
export function istOpfer(vorher, zug, nachher) {
  const f = vorher.brett[zug.von];
  if (!f || f.t === 'p' || f.t === 'k') return false;
  const wert = WERT[nachher.brett[zug.nach].t];
  const geschlagen = zug.schlag != null ? WERT[vorher.brett[zug.schlag].t] : 0;
  if (geschlagen >= wert) return false;
  const schlaeger = legaleZuege(nachher).filter(m => m.nach === zug.nach).map(m => WERT[nachher.brett[m.von].t]);
  if (!schlaeger.length) return false;
  if (Math.min(...schlaeger) < wert) return true;
  const ohne = kopie(nachher);
  ohne.brett[zug.nach] = null;               // gedeckt = eigene Figur sieht das (leere) Feld
  return !angegriffen(ohne, zug.nach, f.c);
}

// vorher/nachher: Stellungen, zug: Zug aus regeln.js; iv/in: Engine-Bewertungen
// der beiden Stellungen ({ wert, matt, von, nach, zweit? }, Sicht von Weiß).
// Liefert { art, verlust, besser: { von, nach } | null } oder null ohne Bewertung.
export function klassifiziere(vorher, zug, nachher, iv, inach) {
  const farbe = vorher.amZug;
  const danachB = endBewertung(nachher) || inach;
  if (!iv || iv.von == null || !danachB) return null;
  const vor = chance(iv, farbe), danach = chance(danachB, farbe);
  const verlust = Math.max(0, vor - danach);
  const cpVerlust = Math.max(0, centi(iv, farbe) - centi(danachB, farbe));
  const engineZug = iv.von === zug.von && iv.nach === zug.nach;
  const nachChance = verlust < 0.005 ? 0 : verlust < 0.02 ? 1 : verlust < 0.05 ? 2 : verlust < 0.10 ? 3 : verlust < 0.20 ? 4 : 5;
  const nachCenti = cpVerlust <= 15 ? 0 : cpVerlust <= 40 ? 1 : cpVerlust <= 90 ? 2 : cpVerlust <= 200 ? 3 : cpVerlust <= 450 ? 4 : 5;
  let art = engineZug ? 'bester' : STUFEN[Math.max(nachChance, nachCenti)];
  if ((art === 'bester' || art === 'exzellent') && danach >= 0.5 && vor < 0.97 && istOpfer(vorher, zug, nachher)) art = 'brillant';
  else if (art === 'bester' && engineZug && iv.zweit != null && vor - chance({ wert: iv.zweit }, farbe) >= 0.15) art = 'grossartig';
  const gut = art === 'bester' || art === 'brillant' || art === 'grossartig';
  return { art, verlust, besser: gut ? null : { von: iv.von, nach: iv.nach } };
}
