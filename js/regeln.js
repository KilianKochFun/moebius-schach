// Schachregeln auf dem Möbiusband — reine Logik, ohne Browser (test/regeln.test.mjs).
//
// Das Brett ist der Quotientenraum
//     M = [0,8] × [0,8] / (0,y) ∼ (8, 8−y),
// links und rechts also mit einer Spiegelung verklebt, oben und unten offen
// (Rand). Gerechnet wird in der universellen Überlagerung, dem unendlichen
// Streifen ℤ × {0,…,7} mit der Decktransformation
//     T(x, y) = (x + 8, 7 − y).
// Eine Gerade in der Überlagerung ist eine Linie auf dem Band: Läufer, Turm
// und Dame ziehen geradeaus im Streifen, der Punkt wird danach auf das
// Grundfeld 0 ≤ x ≤ 7 zurückgeholt. Jede Naht-Überquerung spiegelt y.
//
// Weil das Band nicht orientierbar ist, trägt jede Figur eine Orientierung
// o ∈ {+1, −1}; sie kippt bei jeder Naht-Überquerung. Für den Zug zählt sie
// nur beim Bauern: Sein „vorwärts“ ist o · (Weiß +1, Schwarz −1). Ein Bauer,
// der schräg über die Naht schlägt, läuft danach in die andere Richtung und
// wird am anderen Rand umgewandelt — genau dort, wo er im Streifen den Rand
// erreicht.
//
// Felder: Index 0…63, x = Linie a…h (0…7), y = Reihe 1…8 (0…7).

export const LINIEN = 'abcdefgh';
export const idx = (x, y) => y * 8 + x;
export const xy = i => [i % 8, Math.floor(i / 8)];
export const feldName = i => LINIEN[i % 8] + (Math.floor(i / 8) + 1);

// Punkt (X, Y) der Überlagerung → Feld des Bandes und Anzahl der Spiegelungen
// (gerade/ungerade). Außerhalb der Reihen 0…7: Rand, kein Feld.
export function reduziere(X, Y) {
  if (Y < 0 || Y > 7) return null;
  let k = 0;
  while (X < 0) { X += 8; Y = 7 - Y; k++; }
  while (X > 7) { X -= 8; Y = 7 - Y; k++; }
  return { i: idx(X, Y), gespiegelt: k % 2 === 1 };
}

const fig = (t, c) => ({ t, c, o: 1, bewegt: false });

export function startStellung() {
  const brett = Array(64).fill(null);
  const reihe = ['r', 'n', 'b', 'q', 'k', 'b', 'n', 'r'];
  for (let x = 0; x < 8; x++) {
    brett[idx(x, 0)] = fig(reihe[x], 'w');
    brett[idx(x, 1)] = fig('p', 'w');
    brett[idx(x, 6)] = fig('p', 'b');
    brett[idx(x, 7)] = fig(reihe[x], 'b');
  }
  return { brett, amZug: 'w', ep: null, halbzuege: 0, zugNr: 1 };
}

export const kopie = s => ({ ...s, brett: s.brett.map(f => (f ? { ...f } : null)), ep: s.ep ? { ...s.ep } : null });

const GERADE = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const SCHRAEG = [[1, 1], [1, -1], [-1, 1], [-1, -1]];
const SPRINGER = [[1, 2], [2, 1], [2, -1], [1, -2], [-1, -2], [-2, -1], [-2, 1], [-1, 2]];
const RICHTUNGEN = { b: SCHRAEG, r: GERADE, q: [...GERADE, ...SCHRAEG] };

// Ein Zug: { von, nach, gespiegelt, schlag (Feld der geschlagenen Figur),
//            umwandlung, rochade: 'k'|'q', doppel, ep }
function pseudoZuege(s, von, nurAngriffe = false) {
  const f = s.brett[von];
  if (!f) return [];
  const [x, y] = xy(von);
  const z = [];
  const ziel = (r, extra = {}) => z.push({ von, nach: r.i, gespiegelt: r.gespiegelt, ...extra });
  const feind = i => s.brett[i] && s.brett[i].c !== f.c;

  if (f.t === 'p') {
    const vor = (f.c === 'w' ? 1 : -1) * f.o;
    const randY = vor > 0 ? 7 : 0;                         // hier wird umgewandelt (im Streifen)
    // Schlagen schräg vorwärts — auch über die Naht
    for (const dx of [-1, 1]) {
      const r = reduziere(x + dx, y + vor);
      if (!r) continue;
      const um = y + vor === randY;
      if (nurAngriffe) { ziel(r); continue; }
      if (feind(r.i)) ziel(r, { schlag: r.i, umwandlung: um });
      else if (s.ep && s.ep.feld === r.i && s.brett[s.ep.opfer]?.c !== f.c) ziel(r, { schlag: s.ep.opfer, ep: true });
    }
    if (nurAngriffe) return z;
    // Geradeaus (senkrecht, nie über die Naht)
    const r1 = reduziere(x, y + vor);
    if (r1 && !s.brett[r1.i]) {
      ziel(r1, { umwandlung: y + vor === randY });
      const r2 = reduziere(x, y + 2 * vor);
      if (!f.bewegt && r2 && !s.brett[r2.i]) ziel(r2, { doppel: r1.i });
    }
    return z;
  }

  if (f.t === 'n' || f.t === 'k') {
    const sprung = f.t === 'n' ? SPRINGER : [...GERADE, ...SCHRAEG];
    const gesehen = new Set();
    for (const [dx, dy] of sprung) {
      const r = reduziere(x + dx, y + dy);
      if (!r || r.i === von || gesehen.has(r.i)) continue;
      gesehen.add(r.i);
      if (!s.brett[r.i] || feind(r.i)) ziel(r, s.brett[r.i] ? { schlag: r.i } : {});
    }
    if (f.t === 'k' && !nurAngriffe) z.push(...rochaden(s, von));
    return z;
  }

  // Läufer, Turm, Dame: geradeaus im Streifen. Waagerecht geht es einmal um
  // das ganze Band (nach 8 Feldern auf der gespiegelten Reihe, nach 16 zurück).
  // Dasselbe Feld kann von links und von rechts erreicht werden (ums Band
  // herum) — nur einmal zählen; die Spiegelungs-Parität ist dabei dieselbe,
  // denn sie hängt nur davon ab, ob die Reihe y oder 7−y ist.
  const gesehen = new Set();
  for (const [dx, dy] of RICHTUNGEN[f.t]) {
    for (let k = 1; k < 16; k++) {
      const r = reduziere(x + dx * k, y + dy * k);
      if (!r || r.i === von) break;
      const besetzt = s.brett[r.i];
      if (!gesehen.has(r.i) && (!besetzt || feind(r.i))) { gesehen.add(r.i); ziel(r, besetzt ? { schlag: r.i } : {}); }
      if (besetzt) break;
    }
  }
  return z;
}

// Rochade wie gewohnt (König und Turm unbewegt, Felder frei, nicht durch Schach).
function rochaden(s, von) {
  const k = s.brett[von];
  if (k.bewegt || k.o !== 1) return [];
  const y = k.c === 'w' ? 0 : 7;
  if (von !== idx(4, y) || angegriffen(s, von, gegner(k.c))) return [];
  const z = [];
  const turm = x => { const t = s.brett[idx(x, y)]; return t && t.t === 'r' && t.c === k.c && !t.bewegt; };
  const frei = xs => xs.every(x => !s.brett[idx(x, y)]);
  const sicher = xs => xs.every(x => !angegriffen(s, idx(x, y), gegner(k.c)));
  if (turm(7) && frei([5, 6]) && sicher([5, 6])) z.push({ von, nach: idx(6, y), gespiegelt: false, rochade: 'k' });
  if (turm(0) && frei([1, 2, 3]) && sicher([2, 3])) z.push({ von, nach: idx(2, y), gespiegelt: false, rochade: 'q' });
  return z;
}

export const gegner = c => (c === 'w' ? 'b' : 'w');

export function angegriffen(s, feld, von) {
  for (let i = 0; i < 64; i++) {
    const f = s.brett[i];
    if (!f || f.c !== von) continue;
    if (pseudoZuege(s, i, true).some(z => z.nach === feld)) return true;
  }
  return false;
}

export const koenig = (s, c) => s.brett.findIndex(f => f && f.t === 'k' && f.c === c);
export const imSchach = (s, c = s.amZug) => angegriffen(s, koenig(s, c), gegner(c));

// Zug ausführen → neue Stellung (die alte bleibt unverändert).
export function ziehe(s0, zug, umwandlungIn = 'q') {
  const s = kopie(s0);
  const f = s.brett[zug.von];
  const schlug = zug.schlag != null ? s.brett[zug.schlag] : null;
  if (zug.schlag != null) s.brett[zug.schlag] = null;
  s.brett[zug.von] = null;
  f.bewegt = true;
  if (zug.gespiegelt) f.o = -f.o;
  if (zug.umwandlung) f.t = umwandlungIn;
  s.brett[zug.nach] = f;
  if (zug.rochade) {
    const y = xy(zug.von)[1];
    const [vx, nx] = zug.rochade === 'k' ? [7, 5] : [0, 3];
    const t = s.brett[idx(vx, y)];
    s.brett[idx(vx, y)] = null; t.bewegt = true; s.brett[idx(nx, y)] = t;
  }
  s.ep = zug.doppel != null ? { feld: zug.doppel, opfer: zug.nach } : null;
  s.halbzuege = f.t === 'p' || schlug ? 0 : s.halbzuege + 1;
  if (s.amZug === 'b') s.zugNr++;
  s.amZug = gegner(s.amZug);
  return s;
}

export function legaleZuege(s, von = null) {
  const felder = von == null ? [...Array(64).keys()] : [von];
  const z = [];
  for (const i of felder) {
    const f = s.brett[i];
    if (!f || f.c !== s.amZug) continue;
    for (const m of pseudoZuege(s, i)) {
      if (!imSchach(ziehe(s, m), s.amZug)) z.push(m);
    }
  }
  return z;
}

// 'matt' | 'patt' | '50' | 'material' | null
export function ergebnis(s) {
  if (!legaleZuege(s).length) return imSchach(s) ? 'matt' : 'patt';
  if (s.halbzuege >= 100) return '50';
  const rest = s.brett.filter(f => f && f.t !== 'k');
  if (!rest.length || (rest.length === 1 && 'nb'.includes(rest[0].t))) return 'material';
  return null;
}

// Notation: Figurine + Zielfeld, „⤨“ für einen Zug über die Naht.
const FIGURINE = { w: { k: '♔', q: '♕', r: '♖', b: '♗', n: '♘', p: '' }, b: { k: '♚', q: '♛', r: '♜', b: '♝', n: '♞', p: '' } };
export function notation(s, zug, umwandlungIn = 'q') {
  const f = s.brett[zug.von];
  if (zug.rochade) return zug.rochade === 'k' ? 'O-O' : 'O-O-O';
  let t = FIGURINE[f.c][f.t];
  if (f.t === 'p' && zug.schlag != null) t += LINIEN[zug.von % 8];
  else if (f.t !== 'p') {
    // mehrdeutig? dann die Ausgangslinie/-reihe dazu
    const andere = legaleZuege(s).filter(m => m.nach === zug.nach && m.von !== zug.von && s.brett[m.von].t === f.t);
    if (andere.length) t += andere.some(m => m.von % 8 === zug.von % 8) ? feldName(zug.von) : LINIEN[zug.von % 8];
  }
  if (zug.schlag != null) t += '×';
  t += feldName(zug.nach);
  if (zug.umwandlung) t += '=' + FIGURINE[f.c][umwandlungIn];
  if (zug.gespiegelt) t += '⤨';
  const nachher = ziehe(s, zug, umwandlungIn);
  const e = ergebnis(nachher);
  if (e === 'matt') t += '#'; else if (imSchach(nachher)) t += '+';
  return t;
}
