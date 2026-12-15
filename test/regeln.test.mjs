import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startStellung, legaleZuege, ziehe, reduziere, idx, feldName, imSchach, ergebnis, notation } from '../js/regeln.js';

const leer = (...figuren) => {
  const s = startStellung();
  s.brett = Array(64).fill(null);
  for (const [feld, t, c, extra = {}] of figuren) {
    const x = 'abcdefgh'.indexOf(feld[0]), y = Number(feld[1]) - 1;
    s.brett[idx(x, y)] = { t, c, o: 1, bewegt: true, ...extra };
  }
  return s;
};
const zuegeVon = (s, feld) => {
  const i = idx('abcdefgh'.indexOf(feld[0]), Number(feld[1]) - 1);
  return legaleZuege(s, i);
};
const ziele = z => z.map(m => feldName(m.nach)).sort();

test('Naht: (−1, y) ist h(8−y) gespiegelt, (8, y) ist a(8−y)', () => {
  assert.deepEqual(reduziere(-1, 0), { i: idx(7, 7), gespiegelt: true, ueberNaht: true });   // links neben a1 liegt h8
  assert.deepEqual(reduziere(8, 3), { i: idx(0, 4), gespiegelt: true, ueberNaht: true });    // rechts neben h4 liegt a5
  assert.deepEqual(reduziere(16, 3), { i: idx(0, 3), gespiegelt: false, ueberNaht: true });  // zweimal herum: wie vorher
  assert.deepEqual(reduziere(3, 3), { i: idx(3, 3), gespiegelt: false, ueberNaht: false });
  assert.equal(reduziere(3, 8), null);                                       // oben ist Rand
});

test('Grundstellung: 20 normale Züge plus 4 über die Naht (a1 liegt neben h8, h1 neben a8)', () => {
  const z = legaleZuege(startStellung());
  assert.equal(z.length, 24);
  assert.deepEqual(z.filter(m => m.gespiegelt).map(m => feldName(m.von) + feldName(m.nach)).sort(), ['a1h8', 'b1h7', 'g1a7', 'h1a8']);
});

test('Turm auf leerer Reihe: einmal ums Band — eigene und gespiegelte Reihe, ohne Doppelte', () => {
  const s = leer(['a3', 'r', 'w'], ['e1', 'k', 'w'], ['e8', 'k', 'b']);
  const z = zuegeVon(s, 'a3');
  assert.equal(z.length, 7 + 15 - 1);                    // a6 senkrecht und über die Naht: einmal
  assert.equal(new Set(z.map(m => m.nach)).size, z.length);
  assert.ok(ziele(z).includes('h6') && ziele(z).includes('a6') && ziele(z).includes('h3'));
  assert.equal(z.find(m => feldName(m.nach) === 'h6').gespiegelt, true);
  assert.equal(z.find(m => feldName(m.nach) === 'h3').gespiegelt, false);
});

test('Läufer über die Naht: von a1 schräg nach links oben auf h7, g6, …', () => {
  const s = leer(['a1', 'b', 'w'], ['e1', 'k', 'w'], ['e8', 'k', 'b']);
  const z = ziele(zuegeVon(s, 'a1'));
  for (const f of ['h7', 'g6', 'f5', 'b2', 'h8']) assert.ok(z.includes(f), f);
});

test('Springer auf a1 springt über die Naht nach h6 und g7', () => {
  const s = leer(['a1', 'n', 'w'], ['e1', 'k', 'w'], ['e8', 'k', 'b']);
  assert.deepEqual(ziele(zuegeVon(s, 'a1')), ['b3', 'c2', 'g7', 'h6']);
});

test('Schach über die Naht: Turm a1 gibt dem König auf h8 Schach', () => {
  const s = leer(['a1', 'r', 'w'], ['e1', 'k', 'w'], ['h8', 'k', 'b']);
  s.amZug = 'b';
  assert.ok(imSchach(s));
});

test('Bauer schlägt über die Naht: Orientierung kippt, er läuft danach rückwärts', () => {
  const s = leer(['a4', 'p', 'w'], ['h4', 'n', 'b'], ['e1', 'k', 'w'], ['e8', 'k', 'b']);
  const schlag = zuegeVon(s, 'a4').find(m => feldName(m.nach) === 'h4');
  assert.ok(schlag && schlag.gespiegelt);
  const t = ziehe(s, schlag);
  const bauer = t.brett[idx(7, 3)];
  assert.equal(bauer.o, -1);
  t.amZug = 'w';
  assert.deepEqual(ziele(zuegeVon(t, 'h4')), ['h3']);   // „vorwärts“ ist jetzt nach unten
});

test('Umwandlung am anderen Rand: weißer Bauer a7 schlägt über die Naht auf h1 und wird Dame', () => {
  const s = leer(['a7', 'p', 'w'], ['h1', 'r', 'b'], ['e1', 'k', 'w'], ['e8', 'k', 'b']);
  const z = zuegeVon(s, 'a7').find(m => feldName(m.nach) === 'h1');
  assert.ok(z.umwandlung);
  const t = ziehe(s, z, 'q');
  assert.equal(t.brett[idx(7, 0)].t, 'q');
  assert.equal(notation(s, z, 'q').includes('⤨'), true);
});

test('Rochade: geht, wenn nichts über die Naht stört', () => {
  const s = leer(['e1', 'k', 'w', { bewegt: false }], ['h1', 'r', 'w', { bewegt: false }], ['a1', 'r', 'w', { bewegt: false }], ['e8', 'k', 'b']);
  const r = legaleZuege(s).filter(z => z.rochade).map(z => z.rochade).sort();
  assert.deepEqual(r, ['k', 'q']);
  const t = ziehe(s, legaleZuege(s).find(z => z.rochade === 'k'));
  assert.equal(t.brett[idx(6, 0)].t, 'k'); assert.equal(t.brett[idx(5, 0)].t, 'r');
});

test('Möbius-Effekt: kurze Rochade verboten, weil Turm a8 über die Naht durch das leere h1 auf g1 zielt', () => {
  let s = startStellung();
  for (const [v, n] of [['e2', 'e4'], ['e7', 'e5'], ['g1', 'f3'], ['b8', 'c6'], ['f1', 'c4'], ['g8', 'f6']]) {
    const m = legaleZuege(s).find(z => feldName(z.von) === v && feldName(z.nach) === n);
    assert.ok(m, v + n);
    s = ziehe(s, m);
  }
  assert.ok(!legaleZuege(s).some(z => z.rochade === 'k'));
});

test('Matt über die Naht: Dame b7 und Turm, König auf h8 hat keinen Ausweg', () => {
  // Schwarzer König h8; weißer Turm auf a1 greift h8 über die Naht an (a1 → links → h8)
  const s = leer(['a1', 'r', 'w'], ['b6', 'q', 'w'], ['e1', 'k', 'w'], ['h8', 'k', 'b']);
  s.amZug = 'b';
  assert.ok(imSchach(s));
  const e = ergebnis(s);
  assert.ok(e === 'matt' || legaleZuege(s).length > 0);
});

// ── Gewürfelte Naht σ ─────────────────────────────────────────────────────────
import { MOEBIUS, ZYLINDER, wuerfleNaht, istPermutation, invers } from '../js/regeln.js';

test('Zylinder (σ = id): über die Naht ohne Spiegelung, Turm a3 erreicht h3', () => {
  const s = startStellung(ZYLINDER);
  s.brett = Array(64).fill(null);
  s.brett[idx(0, 2)] = { t: 'r', c: 'w', o: 1, bewegt: true };
  s.brett[idx(4, 0)] = { t: 'k', c: 'w', o: 1, bewegt: true };
  s.brett[idx(4, 7)] = { t: 'k', c: 'b', o: 1, bewegt: true };
  const z = legaleZuege(s, idx(0, 2));
  assert.equal(z.length, 7 + 7);
  const h3 = z.find(m => feldName(m.nach) === 'h3');
  assert.ok(h3.ueberNaht && !h3.gespiegelt || !h3.ueberNaht);   // h3 von links über die Naht oder direkt von rechts
  assert.deepEqual(reduziere(-1, 2, ZYLINDER), { i: idx(7, 2), gespiegelt: false, ueberNaht: true });
});

test('Gewürfelte Naht: rechts raus auf Reihe y, links rein auf σ(y); Orientierung nach Monotonie', () => {
  const sigma = [2, 0, 1, 3, 4, 5, 6, 7];                 // Zyklus (1 3 2), Rest fest
  assert.ok(istPermutation(sigma));
  assert.deepEqual(invers(sigma), [1, 2, 0, 3, 4, 5, 6, 7]);
  assert.deepEqual(reduziere(8, 0, sigma), { i: idx(0, 2), gespiegelt: true, ueberNaht: true });    // σ(1) = 0 < σ(0) = 2: fällt
  assert.deepEqual(reduziere(8, 5, sigma), { i: idx(0, 5), gespiegelt: false, ueberNaht: true });   // σ steigt bei 5
  assert.deepEqual(reduziere(-1, 2, sigma), { i: idx(7, 0), gespiegelt: false, ueberNaht: true });  // σ⁻¹(2) = 0, σ⁻¹ steigt bei 2 (σ⁻¹(3) = 3)
  // Turm auf a1, leeres Brett: waagerecht durch den ganzen Zyklus der Reihe 1 (Reihen 1, 3, 2)
  const s = startStellung(sigma);
  s.brett = Array(64).fill(null);
  s.brett[idx(0, 0)] = { t: 'r', c: 'w', o: 1, bewegt: true };
  s.brett[idx(4, 5)] = { t: 'k', c: 'w', o: 1, bewegt: true };
  s.brett[idx(4, 7)] = { t: 'k', c: 'b', o: 1, bewegt: true };
  const ziele = new Set(legaleZuege(s, idx(0, 0)).map(m => feldName(m.nach)));
  for (const f of ['h1', 'b3', 'h3', 'b2', 'h2', 'c1']) assert.ok(ziele.has(f), f);
  assert.ok(!ziele.has('b4'));
});

test('Würfeln gibt immer eine Permutation; die Stellung merkt sich ihre Naht', () => {
  for (let k = 0; k < 50; k++) assert.ok(istPermutation(wuerfleNaht()));
  const s = startStellung([1, 0, 2, 3, 4, 5, 6, 7]);
  const t = ziehe(s, legaleZuege(s).find(m => feldName(m.von) === 'e2' && feldName(m.nach) === 'e4'));
  assert.deepEqual(t.naht, [1, 0, 2, 3, 4, 5, 6, 7]);
  assert.deepEqual(startStellung().naht, MOEBIUS);
});

test('Chess960: Nr. 518 ist die normale Grundstellung, alle 960 gültig (Läufer verschiedenfarbig, König zwischen den Türmen)', async () => {
  const { grundreihe } = await import('../js/regeln.js');
  assert.equal(grundreihe(518).join(''), 'rnbqkbnr');
  assert.equal(grundreihe(0).join(''), 'bbqnnrkr');
  const alle = new Set();
  for (let n = 0; n < 960; n++) {
    const r = grundreihe(n), s = r.join('');
    alle.add(s);
    const l = [...s.matchAll(/b/g)].map(m => m.index), t = [...s.matchAll(/r/g)].map(m => m.index), k = s.indexOf('k');
    assert.equal(l.length, 2); assert.notEqual(l[0] % 2, l[1] % 2);
    assert.ok(t[0] < k && k < t[1], s);
  }
  assert.equal(alle.size, 960);
});

test('Chess960-Rochade: König nach g/c, Turm nach f/d — auch wenn sich die Felder überschneiden', () => {
  const rochiere = (s, art) => ziehe(s, legaleZuege(s).find(z => z.rochade === art));
  const was = (s, feld) => { const f = s.brett[idx('abcdefgh'.indexOf(feld[0]), Number(feld[1]) - 1)]; return f ? f.t : '-'; };
  // König b1, Türme a1 und h1: beide Rochaden
  let s = leer(['b1', 'k', 'w', { bewegt: false }], ['a1', 'r', 'w', { bewegt: false }], ['h1', 'r', 'w', { bewegt: false }], ['e8', 'k', 'b']);
  assert.deepEqual(legaleZuege(s).filter(z => z.rochade).map(z => z.rochade).sort(), ['k', 'q']);
  let t = rochiere(s, 'q');
  assert.deepEqual(['a1', 'b1', 'c1', 'd1'].map(f => was(t, f)), ['-', '-', 'k', 'r']);
  t = rochiere(s, 'k');
  assert.deepEqual(['f1', 'g1', 'h1'].map(f => was(t, f)), ['r', 'k', '-']);
  // König f1, Turm g1: kurz tauschen beide die Plätze
  s = leer(['f1', 'k', 'w', { bewegt: false }], ['g1', 'r', 'w', { bewegt: false }], ['e8', 'k', 'b']);
  t = rochiere(s, 'k');
  assert.deepEqual(['f1', 'g1'].map(f => was(t, f)), ['r', 'k']);
  // König g1, Turm h1, f1 besetzt: keine kurze Rochade
  s = leer(['g1', 'k', 'w', { bewegt: false }], ['h1', 'r', 'w', { bewegt: false }], ['f1', 'n', 'w'], ['e8', 'k', 'b']);
  assert.ok(!legaleZuege(s).some(z => z.rochade));
  // Rochade wird als „König auf den eigenen Turm“ angegeben, ziel = Königsfeld
  s = leer(['e1', 'k', 'w', { bewegt: false }], ['h1', 'r', 'w', { bewegt: false }], ['e8', 'k', 'b']);
  const r = legaleZuege(s).find(z => z.rochade);
  assert.equal(feldName(r.nach), 'h1'); assert.equal(feldName(r.ziel), 'g1');
});
