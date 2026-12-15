import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startStellung, legaleZuege, ziehe, imSchach, ergebnis, MOEBIUS, ZYLINDER, wuerfleNaht } from '../js/regeln.js';
import { besterZug, _test as E } from '../js/engine.js';

// fester Zufall, damit Fehler reproduzierbar sind
function zufall(saat) { return () => { saat = (saat * 1103515245 + 12345) & 0x7fffffff; return saat / 0x80000000; }; }
const schluessel = m => `${m.von}-${m.nach}-${m.umwandlung ? 1 : 0}`;

// Zufallspartien (Schläge bevorzugt, damit es zu Umwandlungen, en passant und
// Überquerungen kommt) und in jeder Stellung: dieselben legalen Züge, dasselbe
// Schach, und jeder Zug der Engine ergibt genau die Stellung von regeln.js.
function pruefe(s, zaehler, wo = '') {
  const regel = legaleZuege(s);
  E.laden(s);
  const engine = E.legale();
  assert.deepEqual(engine.map(schluessel).sort(), regel.map(schluessel).sort(), `Züge ${wo}`);
  assert.equal(E.imSchach(0), imSchach(s), `Schach ${wo}`);
  for (const m of regel) {
    E.laden(s);
    E.mache(0, engine.find(x => x.von === m.von && x.nach === m.nach).m);
    E.laden(ziehe(s, m), 2);
    assert.deepEqual(E.zustand(1), E.zustand(2), `Stellung nach ${m.von}→${m.nach} ${wo}`);
    if (m.umwandlung) zaehler.umwandlung++;
    if (m.ep) zaehler.ep++;
    if (m.rochade) zaehler.rochade++;
    if (m.gespiegelt) zaehler.gekippt++;
  }
  zaehler.stellungen++;
  return regel;
}

function vergleiche(naht, partien, saat) {
  const z = zufall(saat);
  const zaehler = { stellungen: 0, umwandlung: 0, ep: 0, rochade: 0, gekippt: 0 };
  for (let g = 0; g < partien; g++) {
    let s = startStellung(naht);
    for (let ply = 0; ply < 160 && !ergebnis(s); ply++) {
      const regel = pruefe(s, zaehler, `(Partie ${g}, Halbzug ${ply})`);
      const schlaege = regel.filter(m => m.schlag != null);
      const wahl = schlaege.length && z() < 0.6 ? schlaege : regel;
      s = ziehe(s, wahl[Math.floor(z() * wahl.length)]);
    }
  }
  return zaehler;
}

test('Engine = Regeln auf dem Möbiusband (Züge, Schach, Stellung danach, Hash)', () => {
  const c = vergleiche(MOEBIUS, 12, 1);
  assert.ok(c.umwandlung > 0 && c.ep > 0 && c.gekippt > 0, JSON.stringify(c));
});

test('Engine = Regeln bei Rochaden (König und Türme unbewegt, ein paar Figuren dazu)', () => {
  const z = zufall(5);
  const zaehler = { stellungen: 0, umwandlung: 0, ep: 0, rochade: 0, gekippt: 0 };
  const andere = ['n', 'b', 'q', 'p'];
  for (const naht of [MOEBIUS, ZYLINDER, wuerfleNaht(z), wuerfleNaht(z)]) {
    for (let k = 0; k < 60; k++) {
      const s = startStellung(naht);
      s.brett = Array(64).fill(null);
      const setze = (i, t, c, bewegt = true) => { s.brett[i] = { t, c, o: 1, bewegt }; };
      setze(4, 'k', 'w', false); setze(0, 'r', 'w', false); setze(7, 'r', 'w', false);
      setze(60, 'k', 'b', false); setze(56, 'r', 'b', false); setze(63, 'r', 'b', false);
      for (let j = 0; j < 4; j++) {
        const i = 8 + Math.floor(z() * 48);
        if (!s.brett[i]) setze(i, andere[Math.floor(z() * 4)], z() < 0.5 ? 'w' : 'b');
      }
      s.amZug = z() < 0.5 ? 'w' : 'b';
      if (imSchach({ ...s, amZug: s.amZug === 'w' ? 'b' : 'w' })) continue;   // wer nicht dran ist, darf nicht im Schach stehen
      pruefe(s, zaehler, `(Rochade-Stellung ${k})`);
    }
  }
  assert.ok(zaehler.rochade > 20, JSON.stringify(zaehler));
});

test('Engine = Regeln bei Chess960-Rochaden (zufällige Grundreihen, ausgedünnt)', () => {
  const z = zufall(9);
  const zaehler = { stellungen: 0, umwandlung: 0, ep: 0, rochade: 0, gekippt: 0 };
  for (const naht of [MOEBIUS, ZYLINDER, wuerfleNaht(z)]) {
    for (let k = 0; k < 80; k++) {
      const s = startStellung(naht, Math.floor(z() * 960));
      // Läufer, Springer, Dame und einige Bauern weg, damit Rochaden möglich werden
      s.brett = s.brett.map(f => (f && 'nbq'.includes(f.t) && z() < 0.8) || (f?.t === 'p' && z() < 0.5) ? null : f);
      s.amZug = z() < 0.5 ? 'w' : 'b';
      if (imSchach({ ...s, amZug: s.amZug === 'w' ? 'b' : 'w' })) continue;
      pruefe(s, zaehler, `(960-Stellung ${k}, Nr. ${s.start})`);
    }
  }
  assert.ok(zaehler.rochade > 30, JSON.stringify(zaehler));
});

test('Engine = Regeln auf Zylinder und gewürfelten Nähten', () => {
  vergleiche(ZYLINDER, 4, 2);
  const z = zufall(7);
  for (let k = 0; k < 4; k++) vergleiche(wuerfleNaht(z), 4, 10 + k);
});

test('Perft 3 aus der Grundstellung: 15 782 wie regeln.js', () => {
  // zwei Halbzüge über regeln.js, den dritten zählt die Engine
  let n = 0;
  for (const a of legaleZuege(startStellung())) {
    const s1 = ziehe(startStellung(), a);
    for (const b of legaleZuege(s1)) { E.laden(ziehe(s1, b)); n += E.legale().length; }
  }
  assert.equal(n, 15782);
});

test('findet ein Matt in 1, wo es eins gibt', () => {
  const z = zufall(3);
  let gefunden = 0;
  for (let g = 0; g < 40 && gefunden < 8; g++) {
    let s = startStellung();
    for (let ply = 0; ply < 160 && !ergebnis(s); ply++) {
      const regel = legaleZuege(s);
      if (regel.some(m => ergebnis(ziehe(s, m)) === 'matt')) {
        const r = besterZug(s, [], { tiefe: 3, zeit: 2000 });
        const m = regel.find(x => x.von === r.von && x.nach === r.nach);
        assert.equal(ergebnis(ziehe(s, m)), 'matt', 'Engine übersieht Matt in 1');
        assert.ok(r.matt !== 0, 'meldet das Matt');
        gefunden++;
        break;
      }
      const schlaege = regel.filter(m => m.schlag != null);
      const wahl = schlaege.length && z() < 0.6 ? schlaege : regel;
      s = ziehe(s, wahl[Math.floor(z() * wahl.length)]);
    }
  }
  assert.ok(gefunden >= 3, `nur ${gefunden} Matt-Stellungen getestet`);
});

test('nimmt eine hängende Dame', () => {
  // 1. e4 d5 2. Dh5 Dd6 3. Df5?? — der Läufer c8 schlägt die Dame
  let s = startStellung();
  const zug = (v, n) => { s = ziehe(s, legaleZuege(s).find(m => m.von === v && m.nach === n)); };
  zug(12, 28);   // e2-e4
  zug(51, 35);   // d7-d5
  zug(3, 39);    // Dd1-h5
  zug(59, 43);   // Dd8-d6
  zug(39, 37);   // Dh5-f5 — Läufer c8 schlägt die Dame
  const r = besterZug(s, [], { tiefe: 4, zeit: 3000 });
  const m = legaleZuege(s).find(x => x.von === r.von && x.nach === r.nach);
  assert.equal(s.brett[m.nach]?.t, 'q', `Engine zieht ${r.von}→${r.nach} statt die Dame zu nehmen`);
});

test('spielt eine ganze Partie gegen sich selbst nur legale Züge', () => {
  let s = startStellung();
  const vorher = [];
  for (let ply = 0; ply < 60 && !ergebnis(s); ply++) {
    const r = besterZug(s, vorher, { zeit: 30, tiefe: 3 });
    const m = legaleZuege(s).find(x => x.von === r.von && x.nach === r.nach);
    assert.ok(m, 'illegaler Zug');
    vorher.push(s);
    s = ziehe(s, m);
  }
});
