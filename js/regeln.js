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
// Verallgemeinert (Kilian, 14.12.2026): Die Naht ist eine beliebige Permutation
// σ der Reihen, rechts raus aus h auf Reihe y heißt links rein in a auf Reihe
// σ(y) — also T(x, y) = (x + 8, σ(y)), diskret Reihe für Reihe verklebt.
// Möbius ist σ(y) = 7 − y, der Zylinder σ = id, sonst gewürfelt. Gerechnet
// wird genauso: geradeaus in der Überlagerung (die Geisterspalten zeigen sie),
// beim Zurückholen wird für jede Überquerung σ bzw. σ⁻¹ angewandt. Ob die
// Orientierung kippt, sagt die lokale Monotonie der angewandten Abbildung an
// der Landereihe (fällt sie, steht die Figur danach auf dem Kopf).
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

export const MOEBIUS = [7, 6, 5, 4, 3, 2, 1, 0];
export const ZYLINDER = [0, 1, 2, 3, 4, 5, 6, 7];
export const istPermutation = p => Array.isArray(p) && p.length === 8 && [...p].sort((a, b) => a - b).every((v, k) => v === k);
export const invers = p => { const q = Array(8); p.forEach((v, k) => { q[v] = k; }); return q; };
export function wuerfleNaht(zufall = Math.random) {
  const p = [...ZYLINDER];
  for (let k = 7; k > 0; k--) { const j = Math.floor(zufall() * (k + 1)); [p[k], p[j]] = [p[j], p[k]]; }
  return p;
}

// Punkt (X, Y) der Überlagerung → Feld des Bandes. naht: σ (Standard Möbius).
// gespiegelt: Orientierung kippt; ueberNaht: mindestens eine Überquerung.
// Außerhalb der Reihen 0…7: Rand, kein Feld.
export function reduziere(X, Y, naht = MOEBIUS) {
  if (Y < 0 || Y > 7) return null;
  const inv = invers(naht);
  const schritte = [];                                   // angewandte Abbildungen, in Reihenfolge
  while (X > 7) { X -= 8; schritte.push(naht); }
  while (X < 0) { X += 8; schritte.push(inv); }
  const g = t => schritte.reduce((y, f) => f[y], t);
  // lokale Monotonie von g an Y (am Rand mit dem Nachbarn darunter)
  const steigt = Y < 7 ? g(Y + 1) > g(Y) : g(Y) > g(Y - 1);
  return { i: idx(X, g(Y)), gespiegelt: schritte.length > 0 && !steigt, ueberNaht: schritte.length > 0 };
}

const fig = (t, c) => ({ t, c, o: 1, bewegt: false });

// Chess960: Grundreihe Nr. 0 … 959 nach Scharnagl (518 = normales Schach
// RNBQKBNR). Läufer auf verschiedenfarbigen Feldern, König zwischen den Türmen.
export const NORMAL = 518;
const SPRINGER_LAGE = ['11000', '10100', '10010', '10001', '01100', '01010', '01001', '00110', '00101', '00011'];
export function grundreihe(nr = NORMAL) {
  const r = Array(8).fill(null);
  let n = nr;
  r[2 * (n % 4) + 1] = 'b'; n = Math.floor(n / 4);     // Läufer auf b, d, f oder h
  r[2 * (n % 4)] = 'b'; n = Math.floor(n / 4);         // Läufer auf a, c, e oder g
  const frei = () => r.map((f, i) => (f ? -1 : i)).filter(i => i >= 0);
  r[frei()[n % 6]] = 'q'; n = Math.floor(n / 6);
  const f5 = frei();
  [...SPRINGER_LAGE[n]].forEach((c, i) => { if (c === '1') r[f5[i]] = 'n'; });
  const [a, b, c] = frei();
  r[a] = 'r'; r[b] = 'k'; r[c] = 'r';
  return r;
}

export function startStellung(naht = MOEBIUS, nr = NORMAL) {
  const brett = Array(64).fill(null);
  const reihe = grundreihe(nr);
  for (let x = 0; x < 8; x++) {
    brett[idx(x, 0)] = fig(reihe[x], 'w');
    brett[idx(x, 1)] = fig('p', 'w');
    brett[idx(x, 6)] = fig('p', 'b');
    brett[idx(x, 7)] = fig(reihe[x], 'b');
  }
  return { brett, amZug: 'w', ep: null, halbzuege: 0, zugNr: 1, naht: [...naht], start: nr };
}

export const kopie = s => ({ ...s, naht: [...s.naht], brett: s.brett.map(f => (f ? { ...f } : null)), ep: s.ep ? { ...s.ep } : null });

const GERADE = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const SCHRAEG = [[1, 1], [1, -1], [-1, 1], [-1, -1]];
const SPRINGER = [[1, 2], [2, 1], [2, -1], [1, -2], [-1, -2], [-2, -1], [-2, 1], [-1, 2]];
const RICHTUNGEN = { b: SCHRAEG, r: GERADE, q: [...GERADE, ...SCHRAEG] };

// Ein Zug: { von, nach, gespiegelt, ueberNaht, dx, dy (Verschiebung in der
//            Überlagerung, für Pfeile), schlag (Feld der geschlagenen Figur),
//            umwandlung, rochade: 'k'|'q', doppel, ep }
// Rochade: nach = Feld des Turms („König schlägt eigenen Turm“, eindeutig auch
// in Chess960), ziel = Zielfeld des Königs (g bzw. c).
function pseudoZuege(s, von, nurAngriffe = false) {
  const f = s.brett[von];
  if (!f) return [];
  const [x, y] = xy(von);
  const z = [];
  const ziel = (r, extra = {}) => z.push({ von, nach: r.i, gespiegelt: r.gespiegelt, ueberNaht: r.ueberNaht, dx: r.X - x, dy: r.Y - y, ...extra });
  const red = (X, Y) => { const r = reduziere(X, Y, s.naht); if (r) { r.X = X; r.Y = Y; } return r; };
  const feind = i => s.brett[i] && s.brett[i].c !== f.c;

  if (f.t === 'p') {
    const vor = (f.c === 'w' ? 1 : -1) * f.o;
    const randY = vor > 0 ? 7 : 0;                         // hier wird umgewandelt (im Streifen)
    // Schlagen schräg vorwärts — auch über die Naht
    for (const dx of [-1, 1]) {
      const r = red(x + dx, y + vor);
      if (!r) continue;
      const um = y + vor === randY;
      if (nurAngriffe) { ziel(r); continue; }
      if (feind(r.i)) ziel(r, { schlag: r.i, umwandlung: um });
      else if (s.ep && s.ep.feld === r.i && s.brett[s.ep.opfer]?.c !== f.c) ziel(r, { schlag: s.ep.opfer, ep: true });
    }
    if (nurAngriffe) return z;
    // Geradeaus (senkrecht, nie über die Naht)
    const r1 = red(x, y + vor);
    if (r1 && !s.brett[r1.i]) {
      ziel(r1, { umwandlung: y + vor === randY });
      const r2 = red(x, y + 2 * vor);
      if (!f.bewegt && r2 && !s.brett[r2.i]) ziel(r2, { doppel: r1.i });
    }
    return z;
  }

  if (f.t === 'n' || f.t === 'k') {
    const sprung = f.t === 'n' ? SPRINGER : [...GERADE, ...SCHRAEG];
    const gesehen = new Set();
    for (const [dx, dy] of sprung) {
      const r = red(x + dx, y + dy);
      if (!r || r.i === von || gesehen.has(r.i)) continue;
      gesehen.add(r.i);
      if (!s.brett[r.i] || feind(r.i)) ziel(r, s.brett[r.i] ? { schlag: r.i } : {});
    }
    if (f.t === 'k' && !nurAngriffe) z.push(...rochaden(s, von));
    return z;
  }

  // Läufer, Turm, Dame: geradeaus im Streifen. Waagerecht geht es ums Band,
  // bis der Strahl wieder am Ausgangsfeld ankommt (Möbius: nach 16 Feldern;
  // allgemein nach 8 × Zykluslänge der Reihe unter σ, höchstens 64).
  // Dasselbe Feld kann von links und von rechts erreicht werden (ums Band
  // herum) — nur einmal zählen (der zuerst gefundene Weg gilt).
  const gesehen = new Set();
  for (const [dx, dy] of RICHTUNGEN[f.t]) {
    for (let k = 1; k <= 64; k++) {
      const r = red(x + dx * k, y + dy * k);
      if (!r || r.i === von) break;
      const besetzt = s.brett[r.i];
      if (!gesehen.has(r.i) && (!besetzt || feind(r.i))) { gesehen.add(r.i); ziel(r, besetzt ? { schlag: r.i } : {}); }
      if (besetzt) break;
    }
  }
  return z;
}

// Rochade nach Chess960-Regeln (im normalen Schach dieselbe wie immer): König und
// Turm unbewegt auf der Grundreihe; kurz: König nach g, Turm nach f; lang: König
// nach c, Turm nach d. Alle Felder zwischen Start und Ziel von König und Turm
// sind frei (bis auf die beiden selbst), der König steht nicht im Schach und
// zieht über kein angegriffenes Feld.
function rochaden(s, von) {
  const k = s.brett[von];
  if (k.bewegt || k.o !== 1) return [];
  const y = k.c === 'w' ? 0 : 7, [kx, ky] = xy(von);
  if (ky !== y || angegriffen(s, von, gegner(k.c))) return [];
  const z = [];
  for (const [art, schritt, kz, tz] of [['k', 1, 6, 5], ['q', -1, 2, 3]]) {
    // der erste Stein in dieser Richtung muss der eigene, unbewegte Turm sein
    let rx = kx + schritt;
    while (rx >= 0 && rx <= 7 && !s.brett[idx(rx, y)]) rx += schritt;
    const t = rx >= 0 && rx <= 7 ? s.brett[idx(rx, y)] : null;
    if (!t || t.t !== 'r' || t.c !== k.c || t.bewegt) continue;
    const lo = Math.min(kx, kz, rx, tz), hi = Math.max(kx, kz, rx, tz);
    let frei = true;
    for (let x = lo; x <= hi; x++) if (x !== kx && x !== rx && s.brett[idx(x, y)]) frei = false;
    if (!frei) continue;
    let sicher = true;
    for (let x = Math.min(kx, kz); x <= Math.max(kx, kz); x++) if (angegriffen(s, idx(x, y), gegner(k.c))) sicher = false;
    if (sicher) z.push({ von, nach: idx(rx, y), ziel: idx(kz, y), turm: idx(rx, y), gespiegelt: false, dx: rx - kx, dy: 0, rochade: art });
  }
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
  if (zug.rochade) {
    // erst beide wegnehmen (in Chess960 können sich Start- und Zielfelder überschneiden)
    const y = xy(zug.von)[1], t = s.brett[zug.turm];
    s.brett[zug.von] = null; s.brett[zug.turm] = null;
    s.brett[zug.ziel] = f; s.brett[idx(zug.rochade === 'k' ? 5 : 3, y)] = t;
    f.bewegt = true; t.bewegt = true;
    s.ep = null;
    s.halbzuege++;
    if (s.amZug === 'b') s.zugNr++;
    s.amZug = gegner(s.amZug);
    return s;
  }
  const bauer = f.t === 'p';                             // vor der Umwandlung merken (50-Züge-Regel)
  const schlug = zug.schlag != null ? s.brett[zug.schlag] : null;
  if (zug.schlag != null) s.brett[zug.schlag] = null;
  s.brett[zug.von] = null;
  f.bewegt = true;
  if (zug.gespiegelt) f.o = -f.o;
  if (zug.umwandlung) f.t = umwandlungIn;
  s.brett[zug.nach] = f;
  s.ep = zug.doppel != null ? { feld: zug.doppel, opfer: zug.nach } : null;
  s.halbzuege = bauer || schlug ? 0 : s.halbzuege + 1;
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
  if (zug.ueberNaht) t += '⤨';
  const nachher = ziehe(s, zug, umwandlungIn);
  const e = ergebnis(nachher);
  if (e === 'matt') t += '#'; else if (imSchach(nachher)) t += '+';
  return t;
}
