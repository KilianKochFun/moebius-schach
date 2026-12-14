import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startStellung, legaleZuege, ziehe, idx, ergebnis } from '../js/regeln.js';
import { klassifiziere, istOpfer, chanceWeiss } from '../js/bewertung.js';

const zug = (s, v, n) => legaleZuege(s).find(m => m.von === v && m.nach === n);
const leer = (...figuren) => {
  const s = startStellung();
  s.brett = Array(64).fill(null);
  for (const [feld, t, c] of figuren) s.brett[idx('abcdefgh'.indexOf(feld[0]), Number(feld[1]) - 1)] = { t, c, o: 1, bewegt: true };
  return s;
};

test('Gewinnchance: 0 → 50 %, Matt → 0 oder 1, Partieende', () => {
  assert.equal(chanceWeiss({ wert: 0 }), 0.5);
  assert.ok(chanceWeiss({ wert: 300 }) > 0.7 && chanceWeiss({ wert: -300 }) < 0.3);
  assert.equal(chanceWeiss({ matt: 3 }), 1);
  assert.equal(chanceWeiss({ matt: -2 }), 0);
  assert.equal(chanceWeiss({ ende: '½-½' }), 0.5);
});

test('Stufen nach Verlust an Gewinnchance (Weiß zieht e4)', () => {
  const s = startStellung(), m = zug(s, 12, 28), t = ziehe(s, m);
  const vorher = { wert: 400, von: 0, nach: 63 };          // Engine wollte Ta1×h8
  const art = w => klassifiziere(s, m, t, vorher, { wert: w }).art;
  assert.equal(art(400), 'bester');
  assert.equal(art(370), 'exzellent');
  assert.equal(art(340), 'gut');
  assert.equal(art(290), 'ungenau');
  assert.equal(art(200), 'fehler');
  assert.equal(art(-200), 'patzer');
  assert.deepEqual(klassifiziere(s, m, t, vorher, { wert: 120 }).besser, { von: 0, nach: 63 });
  // der Engine-Zug selbst ist „Bester Zug“, auch wenn die Bewertung danach etwas anders ist
  const r = zug(s, 0, 63);
  assert.equal(klassifiziere(s, r, ziehe(s, r), vorher, { wert: 380 }).art, 'bester');
});

test('entschiedene Stellung: eine Figur wegstellen ist kein bester Zug, nur weil alles verloren ist', () => {
  const s = startStellung(), m = zug(s, 12, 28), t = ziehe(s, m);
  // Weiß steht −15 (praktisch verloren) und danach −20: Gewinnchance fast gleich, aber 5 Bauern weg
  assert.equal(klassifiziere(s, m, t, { wert: -1500, von: 0, nach: 63 }, { wert: -2000 }).art, 'patzer');
  assert.equal(klassifiziere(s, m, t, { wert: -1500, von: 0, nach: 63 }, { wert: -1510 }).art, 'bester');
  // Matt in 2 statt Matt in 1 ist kein Fehler
  assert.equal(klassifiziere(s, m, t, { matt: 1, von: 0, nach: 63 }, { matt: 2 }).art, 'bester');
});

test('„!“: Engine-Zug, und der zweitbeste wäre viel schlechter', () => {
  const s = startStellung(), m = zug(s, 0, 63), t = ziehe(s, m);
  assert.equal(klassifiziere(s, m, t, { wert: 100, von: 0, nach: 63, zweit: -250 }, { wert: 100 }).art, 'grossartig');
  assert.equal(klassifiziere(s, m, t, { wert: 100, von: 0, nach: 63, zweit: 60 }, { wert: 100 }).art, 'bester');
});

test('„!!“: Opfer, das die Engine für das Beste hält', () => {
  const s = leer(['e1', 'k', 'w'], ['b1', 'r', 'w'], ['e8', 'k', 'b'], ['c6', 'p', 'b']);
  const m = zug(s, idx(1, 0), idx(1, 4));                  // Tb1–b5: der Bauer c6 kann schlagen
  const t = ziehe(s, m);
  assert.ok(istOpfer(s, m, t));
  assert.equal(klassifiziere(s, m, t, { wert: 150, von: m.von, nach: m.nach }, { wert: 150 }).art, 'brillant');
  // derselbe Zug, aber danach schlechter: kein „!!“
  assert.notEqual(klassifiziere(s, m, t, { wert: 150, von: m.von, nach: m.nach }, { wert: -400 }).art, 'brillant');
  // kein Opfer: Turm auf ein sicheres Feld
  const sicher = zug(s, idx(1, 0), idx(1, 2));
  assert.ok(!istOpfer(s, sicher, ziehe(s, sicher)));
});

test('Matt setzen ist bester Zug (Bewertung danach = Partieende)', () => {
  // Matt-in-1-Stellung aus Zufallspartien suchen
  let saat = 3; const z = () => (saat = (saat * 1103515245 + 12345) & 0x7fffffff) / 0x80000000;
  for (let g = 0; g < 40; g++) {
    let s = startStellung();
    for (let ply = 0; ply < 160 && !ergebnis(s); ply++) {
      const l = legaleZuege(s);
      const matt = l.find(m => ergebnis(ziehe(s, m)) === 'matt');
      if (matt) {
        const art = klassifiziere(s, matt, ziehe(s, matt), { matt: 1 * (s.amZug === 'w' ? 1 : -1), von: matt.von, nach: matt.nach }, null).art;
        assert.equal(art, 'bester');
        return;
      }
      const schlaege = l.filter(m => m.schlag != null);
      const wahl = schlaege.length && z() < 0.6 ? schlaege : l;
      s = ziehe(s, wahl[Math.floor(z() * wahl.length)]);
    }
  }
  assert.fail('keine Matt-Stellung gefunden');
});
