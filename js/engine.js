// Computergegner für das Möbius-Schach.
//
// Stockfish selbst passt nicht: Es hat das ebene 8×8-Brett in seinen
// Angriffstabellen fest eingebaut, und seine Bewertung ist ein neuronales Netz,
// das auf normalem Schach trainiert ist. Hier steckt dieselbe Suchtechnik drin
// (iterative Vertiefung, Alpha-Beta mit Nullfenster-Suche, Transpositions-
// tabelle, Ruhesuche, Nullzug, späte Zugreduktion, Killer- und History-
// Heuristik), aber auf der Geometrie des Bandes: Strahlen, Sprünge und
// Bauernschläge werden einmal pro Naht σ mit reduziere() aus regeln.js
// vorberechnet. Die Züge sind dieselben wie in regeln.js; test/engine.test.mjs
// vergleicht beide auf Zufallspartien mit Möbius, Zylinder und gewürfelter Naht.
//
// Eine Abbildung zwischen zwei Feldern muss hier nicht symmetrisch sein (bei
// gewürfeltem σ sieht ein Springer auf A vielleicht B, aber nicht umgekehrt).
// Deshalb gibt es für Angriffe eigene Rückwärtstabellen „von wo aus“.

import { reduziere } from './regeln.js';

const P = 1, N = 2, B = 3, R = 4, Q = 5, K = 6, SW = 8;   // Figurcode = Typ | Farbe (Weiß 0, Schwarz 8)
const TYP = { p: P, n: N, b: B, r: R, q: Q, k: K };
// Zug als Zahl: von | nach << 6 | Merkmale << 12
const KIPPT = 1, UMW = 2, EP = 4, DOPPEL = 8, RO_K = 16, RO_D = 32;

const MAXPLY = 96, PRO_PLY = 512;
const INF = 32000, MATT = 30000, MATT_GRENZE = MATT - 1000;
const WERT = [0, 100, 310, 325, 500, 950, 0];
const BAUER_VOR = [0, 90, 50, 25, 12, 5, 0, 0];          // nach Abstand zur Umwandlungsreihe

// ── Stellung je Halbzug-Tiefe (copy-make: jede Tiefe hat eigene Felder) ─────
const BRETT = [], ORI = [], BEW = [];
for (let p = 0; p <= MAXPLY; p++) { BRETT.push(new Int8Array(64)); ORI.push(new Int8Array(64).fill(1)); BEW.push(new Uint8Array(64)); }
const SEITE = new Uint8Array(MAXPLY + 1), EPF = new Int8Array(MAXPLY + 1), EPO = new Int8Array(MAXPLY + 1);
const HZ = new Int32Array(MAXPLY + 1), KP = new Int8Array((MAXPLY + 1) * 2);
const H1 = new Int32Array(MAXPLY + 1), H2 = new Int32Array(MAXPLY + 1);
const ZUEGE = new Int32Array(MAXPLY * PRO_PLY), PUNKTE = new Int32Array(MAXPLY * PRO_PLY);

// ── Zobrist-Schlüssel (64 Bit als zwei Int32) ────────────────────────────────
let saat = 0x2545f491;
const zz = () => { saat ^= saat << 13; saat ^= saat >>> 17; saat ^= saat << 5; return saat | 0; };
const Z1 = new Int32Array(64 * 64), Z2 = new Int32Array(64 * 64);
for (let k = 0; k < Z1.length; k++) { Z1[k] = zz(); Z2[k] = zz(); }
const ZEP1 = new Int32Array(64), ZEP2 = new Int32Array(64);
for (let k = 0; k < 64; k++) { ZEP1[k] = zz(); ZEP2[k] = zz(); }
const ZS1 = zz(), ZS2 = zz();
// Was für die Zukunft zählt: Orientierung nur beim Bauern, „bewegt“ bei Bauer, Turm, König.
const zi = (c, o, mv) => {
  const t = c & 7;
  return (c * 4 + (t === P || t === R || t === K ? mv * 2 : 0) + (t === P && o < 0 ? 1 : 0)) * 64;
};

// ── Geometrie des Bandes, einmal pro Naht ────────────────────────────────────
let G = null, gSchluessel = '';
const RICHT = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];
const SPRUNG = [[1, 2], [2, 1], [2, -1], [1, -2], [-1, -2], [-2, -1], [-2, 1], [-1, 2]];

function geometrie(naht) {
  const schluessel = naht.join(',');
  if (schluessel === gSchluessel) return;
  gSchluessel = schluessel;
  ttLeeren();
  const red = (X, Y) => reduziere(X, Y, naht);
  const strahl = [], springer = [], koenig = [];
  const bauerVor = [new Int8Array(64).fill(-1), new Int8Array(64).fill(-1)];
  const bauerVorUmw = [new Uint8Array(64), new Uint8Array(64)];
  const bauerDoppel = [new Int8Array(64).fill(-1), new Int8Array(64).fill(-1)];
  const bauerSchlag = [[], []];
  for (let sq = 0; sq < 64; sq++) {
    const x = sq & 7, y = sq >> 3;
    // Strahlen geradeaus in der Überlagerung, bis Rand oder zurück am Start
    for (const [dx, dy] of RICHT) {
      const a = [];
      for (let k = 1; k <= 64; k++) { const r = red(x + dx * k, y + dy * k); if (!r || r.i === sq) break; a.push(r.i); }
      strahl.push(Int8Array.from(a));
    }
    const spr = liste => {
      const a = [];
      for (const [dx, dy] of liste) { const r = red(x + dx, y + dy); if (r && r.i !== sq && !a.includes(r.i)) a.push(r.i); }
      return Int8Array.from(a);
    };
    springer.push(spr(SPRUNG));
    koenig.push(spr(RICHT));
    // Bauern: vi = 0 zieht nach oben (+1), vi = 1 nach unten (−1)
    for (let vi = 0; vi < 2; vi++) {
      const vor = vi ? -1 : 1, rand = vor > 0 ? 7 : 0;
      const r1 = red(x, y + vor), r2 = red(x, y + 2 * vor);
      if (r1) { bauerVor[vi][sq] = r1.i; bauerVorUmw[vi][sq] = y + vor === rand ? 1 : 0; }
      if (r1 && r2) bauerDoppel[vi][sq] = r2.i;
      const s = [];
      for (const dx of [-1, 1]) {
        const r = red(x + dx, y + vor);
        if (r) s.push(r.i | (r.gespiegelt ? 64 : 0) | (y + vor === rand ? 128 : 0));
      }
      bauerSchlag[vi].push(Int16Array.from(s));
    }
  }
  // Rückwärts: von welchen Feldern aus wird ein Feld angegriffen?
  const leer = () => Array.from({ length: 64 }, () => []);
  const springerVon = leer(), koenigVon = leer(), bauerVon = [leer(), leer()], lang = leer();
  for (let a = 0; a < 64; a++) {
    for (const t of springer[a]) springerVon[t].push(a);
    for (const t of koenig[a]) koenigVon[t].push(a);
    for (let vi = 0; vi < 2; vi++) for (const e of bauerSchlag[vi][a]) bauerVon[vi][e & 63].push(a);
    // Langschrittler: [Startfeld, Art (R gerade / B schräg), Anzahl, Felder dazwischen …]
    for (let d = 0; d < 8; d++) {
      const s = strahl[a * 8 + d];
      for (let k = 0; k < s.length; k++) lang[s[k]].push(a, d < 4 ? R : B, k, ...s.subarray(0, k));
    }
  }
  const i8 = l => l.map(a => Int8Array.from(a));
  G = {
    strahl, springer, koenig, bauerVor, bauerVorUmw, bauerDoppel, bauerSchlag,
    springerVon: i8(springerVon), koenigVon: i8(koenigVon), bauerVon: bauerVon.map(i8), lang: i8(lang),
    springerWert: Int16Array.from(springer, l => (l.length - 6) * 6),
  };
}

// ── Angriffe, Züge, Ziehen ───────────────────────────────────────────────────
// Wird Feld sq von Farbe f (0 Weiß | 8 Schwarz) angegriffen?
function angegriffen(Bd, O, sq, f) {
  const g = G;
  let l = g.springerVon[sq];
  for (let j = 0; j < l.length; j++) if (Bd[l[j]] === (N | f)) return true;
  l = g.koenigVon[sq];
  for (let j = 0; j < l.length; j++) if (Bd[l[j]] === (K | f)) return true;
  const bauer = P | f, dir = f ? -1 : 1;
  l = g.bauerVon[0][sq];
  for (let j = 0; j < l.length; j++) { const a = l[j]; if (Bd[a] === bauer && dir * O[a] > 0) return true; }
  l = g.bauerVon[1][sq];
  for (let j = 0; j < l.length; j++) { const a = l[j]; if (Bd[a] === bauer && dir * O[a] < 0) return true; }
  l = g.lang[sq];
  for (let j = 0; j < l.length;) {
    const a = l[j], n = l[j + 2], c = Bd[a];
    if (c && (c & SW) === f && ((c & 7) === Q || (c & 7) === l[j + 1])) {
      let frei = true;
      for (let k = 0; k < n; k++) if (Bd[l[j + 3 + k]]) { frei = false; break; }
      if (frei) return true;
    }
    j += 3 + n;
  }
  return false;
}

const marke = new Int32Array(64);
let markeNr = 0;

// Pseudolegale Züge der Seite am Zug nach ZUEGE[p·PRO_PLY …]; Anzahl zurück.
function erzeuge(p, nurSchlag) {
  const Bd = BRETT[p], O = ORI[p], M = BEW[p], s = SEITE[p], f = s ^ SW, g = G;
  const start = p * PRO_PLY;
  let n = start;
  for (let sq = 0; sq < 64; sq++) {
    const c = Bd[sq];
    if (!c || (c & SW) !== s) continue;
    const t = c & 7;
    if (t === P) {
      const vi = (s ? -O[sq] : O[sq]) > 0 ? 0 : 1;
      const sl = g.bauerSchlag[vi][sq];
      for (let j = 0; j < sl.length; j++) {
        const e = sl[j], z = e & 63, zc = Bd[z], ki = e & 64 ? KIPPT : 0;
        if (zc) { if ((zc & SW) === f) ZUEGE[n++] = sq | z << 6 | (ki | (e & 128 ? UMW : 0)) << 12; }
        else if (z === EPF[p]) { const oc = Bd[EPO[p]]; if (!oc || (oc & SW) !== s) ZUEGE[n++] = sq | z << 6 | (ki | EP) << 12; }
      }
      const t1 = g.bauerVor[vi][sq];
      if (t1 >= 0 && !Bd[t1]) {
        const um = g.bauerVorUmw[vi][sq];
        if (um || !nurSchlag) ZUEGE[n++] = sq | t1 << 6 | (um ? UMW : 0) << 12;
        if (!nurSchlag && !M[sq]) { const t2 = g.bauerDoppel[vi][sq]; if (t2 >= 0 && !Bd[t2]) ZUEGE[n++] = sq | t2 << 6 | DOPPEL << 12; }
      }
    } else if (t === N || t === K) {
      const l = t === N ? g.springer[sq] : g.koenig[sq];
      for (let j = 0; j < l.length; j++) {
        const z = l[j], zc = Bd[z];
        if (!zc) { if (!nurSchlag) ZUEGE[n++] = sq | z << 6; }
        else if ((zc & SW) === f) ZUEGE[n++] = sq | z << 6;
      }
      if (t === K && !nurSchlag && !M[sq]) n = rochaden(p, sq, n);
    } else {
      // Langschrittler; dasselbe Feld über zwei Wege (ums Band) nur einmal
      const m = ++markeNr, d0 = t === B ? 4 : 0, d1 = t === R ? 4 : 8;
      for (let d = d0; d < d1; d++) {
        const st = g.strahl[sq * 8 + d];
        for (let k = 0; k < st.length; k++) {
          const z = st[k], zc = Bd[z];
          if (!zc) { if (marke[z] !== m) { marke[z] = m; if (!nurSchlag) ZUEGE[n++] = sq | z << 6; } }
          else { if ((zc & SW) === f && marke[z] !== m) { marke[z] = m; ZUEGE[n++] = sq | z << 6; } break; }
        }
      }
    }
  }
  return n - start;
}

// Rochade wie in regeln.js: König und Turm unbewegt, Felder frei, nicht durch Schach.
// Chess960-Rochade wie in regeln.js; als Zug „König auf das Feld des eigenen Turms“.
function rochaden(p, sq, n) {
  const Bd = BRETT[p], O = ORI[p], M = BEW[p], s = SEITE[p], f = s ^ SW, b = s ? 56 : 0, kx = sq - b;
  if (kx < 0 || kx > 7 || angegriffen(Bd, O, sq, f)) return n;
  for (let lang = 0; lang < 2; lang++) {
    const schritt = lang ? -1 : 1, kz = lang ? 2 : 6, tz = lang ? 3 : 5;
    let rx = kx + schritt;
    while (rx >= 0 && rx <= 7 && !Bd[b + rx]) rx += schritt;
    if (rx < 0 || rx > 7 || Bd[b + rx] !== (R | s) || M[b + rx]) continue;
    let ok = true;
    for (let x = Math.min(kx, kz, rx, tz), hi = Math.max(kx, kz, rx, tz); x <= hi && ok; x++) if (x !== kx && x !== rx && Bd[b + x]) ok = false;
    for (let x = Math.min(kx, kz), hi = Math.max(kx, kz); x <= hi && ok; x++) if (angegriffen(Bd, O, b + x, f)) ok = false;
    if (ok) ZUEGE[n++] = sq | (b + rx) << 6 | (lang ? RO_D : RO_K) << 12;
  }
  return n;
}

// Zug m in Tiefe p ausführen → Stellung in Tiefe p + 1. Umwandlung immer zur Dame.
function mache(p, m) {
  const q = p + 1, Bd = BRETT[q], O = ORI[q], M = BEW[q];
  Bd.set(BRETT[p]); O.set(ORI[p]); M.set(BEW[p]);
  const von = m & 63, nach = (m >> 6) & 63, fl = m >> 12, s = SEITE[p];
  let h1 = H1[p] ^ ZS1, h2 = H2[p] ^ ZS2, k;
  if (EPF[p] >= 0) { h1 ^= ZEP1[EPF[p]]; h2 ^= ZEP2[EPF[p]]; }
  if (fl & (RO_K | RO_D)) {
    // Rochade: erst König und Turm wegnehmen, dann auf g/f bzw. c/d stellen
    const b = von & 56, kz = b + (fl & RO_K ? 6 : 2), tz = b + (fl & RO_K ? 5 : 3), kc = Bd[von], rc = Bd[nach];
    k = zi(kc, 1, M[von]) + von; h1 ^= Z1[k]; h2 ^= Z2[k];
    k = zi(rc, 1, M[nach]) + nach; h1 ^= Z1[k]; h2 ^= Z2[k];
    Bd[von] = 0; M[von] = 0; Bd[nach] = 0; M[nach] = 0;
    Bd[kz] = kc; M[kz] = 1; O[kz] = 1; Bd[tz] = rc; M[tz] = 1; O[tz] = 1;
    k = zi(kc, 1, 1) + kz; h1 ^= Z1[k]; h2 ^= Z2[k];
    k = zi(rc, 1, 1) + tz; h1 ^= Z1[k]; h2 ^= Z2[k];
    EPF[q] = -1; EPO[q] = -1; SEITE[q] = s ^ SW; HZ[q] = HZ[p] + 1;
    KP[q * 2] = KP[p * 2]; KP[q * 2 + 1] = KP[p * 2 + 1]; KP[q * 2 + (s >> 3)] = kz;
    H1[q] = h1; H2[q] = h2;
    return;
  }
  const c = Bd[von], t = c & 7, oAlt = O[von];
  k = zi(c, oAlt, M[von]) + von; h1 ^= Z1[k]; h2 ^= Z2[k];
  const schlag = fl & EP ? EPO[p] : Bd[nach] ? nach : -1;
  if (schlag >= 0 && Bd[schlag]) {
    k = zi(Bd[schlag], O[schlag], M[schlag]) + schlag; h1 ^= Z1[k]; h2 ^= Z2[k];
    Bd[schlag] = 0; O[schlag] = 1; M[schlag] = 0;
  }
  Bd[von] = 0; O[von] = 1; M[von] = 0;
  let nc = c, no = 1;
  if (t === P) { no = fl & KIPPT ? -oAlt : oAlt; if (fl & UMW) { nc = (c & SW) | Q; no = 1; } }
  Bd[nach] = nc; O[nach] = no; M[nach] = 1;
  k = zi(nc, no, 1) + nach; h1 ^= Z1[k]; h2 ^= Z2[k];
  if (fl & DOPPEL) {
    const e = G.bauerVor[(s ? -oAlt : oAlt) > 0 ? 0 : 1][von];
    EPF[q] = e; EPO[q] = nach; h1 ^= ZEP1[e]; h2 ^= ZEP2[e];
  } else { EPF[q] = -1; EPO[q] = -1; }
  SEITE[q] = s ^ SW;
  HZ[q] = t === P || schlag >= 0 ? 0 : HZ[p] + 1;
  KP[q * 2] = KP[p * 2]; KP[q * 2 + 1] = KP[p * 2 + 1];
  if (t === K) KP[q * 2 + (s >> 3)] = nach;
  H1[q] = h1; H2[q] = h2;
}

function macheNull(p) {
  const q = p + 1;
  BRETT[q].set(BRETT[p]); ORI[q].set(ORI[p]); BEW[q].set(BEW[p]);
  let h1 = H1[p] ^ ZS1, h2 = H2[p] ^ ZS2;
  if (EPF[p] >= 0) { h1 ^= ZEP1[EPF[p]]; h2 ^= ZEP2[EPF[p]]; }
  EPF[q] = -1; EPO[q] = -1; SEITE[q] = SEITE[p] ^ SW; HZ[q] = 0;
  KP[q * 2] = KP[p * 2]; KP[q * 2 + 1] = KP[p * 2 + 1];
  H1[q] = h1; H2[q] = h2;
}

const imSchach = p => angegriffen(BRETT[p], ORI[p], KP[p * 2 + (SEITE[p] >> 3)], SEITE[p] ^ SW);
// nach mache(p, m): hat der Ziehende seinen König im Schach gelassen?
const illegal = q => angegriffen(BRETT[q], ORI[q], KP[q * 2 + 1 - (SEITE[q] >> 3)], SEITE[q]);

function hashe(p) {
  const Bd = BRETT[p], O = ORI[p], M = BEW[p];
  let h1 = 0, h2 = 0;
  for (let sq = 0; sq < 64; sq++) if (Bd[sq]) { const k = zi(Bd[sq], O[sq], M[sq]) + sq; h1 ^= Z1[k]; h2 ^= Z2[k]; }
  if (SEITE[p]) { h1 ^= ZS1; h2 ^= ZS2; }
  if (EPF[p] >= 0) { h1 ^= ZEP1[EPF[p]]; h2 ^= ZEP2[EPF[p]]; }
  H1[p] = h1; H2[p] = h2;
}

// Stellung aus regeln.js (Objekte) in Tiefe p laden.
function lade(s, p) {
  const Bd = BRETT[p], O = ORI[p], M = BEW[p];
  Bd.fill(0); O.fill(1); M.fill(0);
  KP[p * 2] = KP[p * 2 + 1] = -1;
  s.brett.forEach((f, i) => {
    if (!f) return;
    Bd[i] = TYP[f.t] | (f.c === 'b' ? SW : 0);
    O[i] = f.t === 'p' && f.o < 0 ? -1 : 1;
    M[i] = f.bewegt ? 1 : 0;
    if (f.t === 'k') KP[p * 2 + (f.c === 'b' ? 1 : 0)] = i;
  });
  SEITE[p] = s.amZug === 'b' ? SW : 0;
  EPF[p] = s.ep ? s.ep.feld : -1;
  EPO[p] = s.ep ? s.ep.opfer : -1;
  HZ[p] = s.halbzuege || 0;
  hashe(p);
}

// ── Bewertung (aus Sicht der Seite am Zug) ───────────────────────────────────
// Das Band ist waagerecht überall gleich (keine Linie ist „Mitte“); senkrecht
// zählt der Abstand zum Rand. Material, Springer weg vom Rand, Beweglichkeit
// der Langschrittler, Bauern nach Nähe zur Umwandlung, König: im Mittelspiel
// am Rand, im Endspiel in der Mitte.
let rauschen = 0, rSaat = 0;

function beweglich(Bd, sq, d0, d1) {
  let n = 0;
  for (let d = d0; d < d1; d++) {
    const st = G.strahl[sq * 8 + d];
    for (let k = 0; k < st.length; k++) { n++; if (Bd[st[k]]) break; }
  }
  return n;
}

function bewerte(p) {
  const Bd = BRETT[p], O = ORI[p];
  let mat = 0, pos = 0, bauernPos = 0, phase = 0, leichte = 0, schwere = 0, bauern = 0, wk = -1, bk = -1;
  for (let sq = 0; sq < 64; sq++) {
    const c = Bd[sq];
    if (!c) continue;
    const t = c & 7, w = c & SW ? -1 : 1;
    mat += w * WERT[t];
    switch (t) {
      case P: { const y = sq >> 3; bauernPos += w * BAUER_VOR[w * O[sq] > 0 ? 7 - y : y]; bauern++; break; }
      case N: pos += w * G.springerWert[sq]; phase += 1; leichte++; break;
      case B: pos += w * 4 * (beweglich(Bd, sq, 4, 8) - 7); phase += 1; leichte++; break;
      case R: pos += w * 2 * (beweglich(Bd, sq, 0, 4) - 10); phase += 2; schwere++; break;
      case Q: pos += w * (beweglich(Bd, sq, 0, 8) - 20); phase += 4; schwere++; break;
      case K: if (w > 0) wk = sq; else bk = sq; break;
    }
  }
  if (!bauern && !schwere && leichte <= 1) return 0;          // zu wenig Material
  if (phase > 24) phase = 24;
  const mitte = sq => { const y = sq >> 3; return y < 4 ? y : 7 - y; };   // 0 am Rand … 3 in der Mitte
  const koenig = (mitte(wk) - mitte(bk));
  pos += (koenig * (-15 * phase + 12 * (24 - phase))) / 24 | 0;
  pos += (bauernPos * (48 - phase)) / 24 | 0;               // Bauern zählen im Endspiel doppelt
  let s = mat + pos;
  if (rauschen) s += ((Math.imul(H1[p] ^ rSaat, 0x9e3779b1) >>> 24) - 128) * rauschen / 128 | 0;
  return (SEITE[p] ? -s : s) + 10;
}

// ── Transpositionstabelle ────────────────────────────────────────────────────
const TT_BITS = 20, TT_MASKE = (1 << TT_BITS) - 1;
const ttSchl = new Int32Array(1 << TT_BITS), ttZug = new Int32Array(1 << TT_BITS);
const ttWert = new Int16Array(1 << TT_BITS), ttTiefe = new Int8Array(1 << TT_BITS), ttArt = new Uint8Array(1 << TT_BITS);
const EXAKT = 1, UNTEN = 2, OBEN = 3;
function ttLeeren() { ttArt.fill(0); }
function ttSpeichern(p, tiefe, wert, art, zug) {
  const i = H1[p] & TT_MASKE;
  if (ttArt[i] && ttSchl[i] === H2[p] && ttTiefe[i] > tiefe && art !== EXAKT) return;
  ttSchl[i] = H2[p]; ttZug[i] = zug; ttTiefe[i] = tiefe; ttArt[i] = art;
  ttWert[i] = wert > MATT_GRENZE ? wert + p : wert < -MATT_GRENZE ? wert - p : wert;
}

// ── Suche ────────────────────────────────────────────────────────────────────
const KILLER = new Int32Array(MAXPLY * 2), HIST = new Int32Array(2 * 4096);
let knoten = 0, frist = 0, abbruch = false, iteration = 0, wurzelZug = 0, ausschluss = 0;   // ausschluss: Wurzelzug, der nicht zählt (Zweitbester)
let spielH1 = [], spielH2 = [];   // Stellungen der Partie vor der Wurzel (Wiederholung)
const jetzt = () => performance.now();

function zeit() {
  if ((++knoten & 1023) === 0 && iteration > 1 && jetzt() > frist) abbruch = true;
}

function wiederholt(p) {
  const h1 = H1[p], h2 = H2[p];
  for (let k = 2; k <= HZ[p]; k += 2) {
    const j = p - k;
    if (j >= 0) { if (H1[j] === h1 && H2[j] === h2) return true; }
    else {
      const i = spielH1.length + j;
      if (i < 0) break;
      if (spielH1[i] === h1 && spielH2[i] === h2) return true;
    }
  }
  return false;
}

// Züge in Tiefe p ordnen: TT-Zug, Schläge (wertvollstes Opfer, billigster Täter),
// Umwandlungen, Killer, History.
function ordne(p, n, ttM) {
  const a = p * PRO_PLY, Bd = BRETT[p], hs = (SEITE[p] >> 3) * 4096;
  for (let j = a; j < a + n; j++) {
    const m = ZUEGE[j], von = m & 63, nach = (m >> 6) & 63, fl = m >> 12;
    let w;
    if (m === ttM) w = 1 << 30;
    else if ((Bd[nach] && !(fl & (RO_K | RO_D))) || fl & EP) w = 100000000 + (fl & EP ? 100 : WERT[Bd[nach] & 7]) * 16 - (Bd[von] & 7);
    else if (fl & UMW) w = 90000000;
    else if (m === KILLER[p * 2]) w = 80000000;
    else if (m === KILLER[p * 2 + 1]) w = 70000000;
    else w = HIST[hs + (m & 4095)];
    PUNKTE[j] = w;
  }
}
// den besten noch nicht gespielten Zug an Stelle j holen
function naechster(a, j, ende) {
  let b = j;
  for (let i = j + 1; i < ende; i++) if (PUNKTE[i] > PUNKTE[b]) b = i;
  if (b !== j) {
    const m = ZUEGE[j], w = PUNKTE[j];
    ZUEGE[j] = ZUEGE[b]; PUNKTE[j] = PUNKTE[b]; ZUEGE[b] = m; PUNKTE[b] = w;
  }
  return ZUEGE[j];
}

function ruhe(p, alpha, beta) {
  zeit();
  if (abbruch) return 0;
  const stat = bewerte(p);
  if (p >= MAXPLY - 1 || stat >= beta) return stat;
  if (stat > alpha) alpha = stat;
  const n = erzeuge(p, true), a = p * PRO_PLY;
  ordne(p, n, 0);
  const Bd = BRETT[p];
  for (let j = a; j < a + n; j++) {
    const m = naechster(a, j, a + n), nach = (m >> 6) & 63, fl = m >> 12;
    // hoffnungslose Schläge auslassen (Delta-Pruning)
    if (!(fl & UMW) && stat + (fl & EP ? 100 : WERT[Bd[nach] & 7]) + 200 < alpha) continue;
    mache(p, m);
    if (illegal(p + 1)) continue;
    const w = -ruhe(p + 1, -beta, -alpha);
    if (abbruch) return 0;
    if (w > alpha) { alpha = w; if (w >= beta) return w; }
  }
  return alpha;
}

// Reduktion später ruhiger Züge, wie bei Stockfish logarithmisch in Tiefe und Zugnummer
const LMR = Array.from({ length: 64 }, (_, d) => Int8Array.from({ length: 64 }, (_, m) => (d && m ? Math.floor(0.8 + Math.log(d) * Math.log(m) / 2.4) : 0)));
const RUHIGE = new Int32Array(MAXPLY * 64);   // schon gesuchte ruhige Züge je Tiefe (History-Malus)

function suche(p, tiefe, alpha, beta, nullOk) {
  if (tiefe <= 0) return ruhe(p, alpha, beta);
  zeit();
  if (abbruch) return 0;
  const pv = beta - alpha > 1;
  if (p > 0) {
    if (HZ[p] >= 100 || wiederholt(p)) return 0;
    if (p >= MAXPLY - 2) return bewerte(p);
    // Matt-Abstand: kürzeres Matt als schon gefunden ist nicht zu holen
    if (alpha < -MATT + p) alpha = -MATT + p;
    if (beta > MATT - p - 1) beta = MATT - p - 1;
    if (alpha >= beta) return alpha;
  }
  const ti = H1[p] & TT_MASKE;
  let ttM = 0;
  if (ttArt[ti] && ttSchl[ti] === H2[p]) {
    ttM = ttZug[ti];
    if (!pv && p > 0 && ttTiefe[ti] >= tiefe) {
      let w = ttWert[ti];
      if (w > MATT_GRENZE) w -= p; else if (w < -MATT_GRENZE) w += p;
      const art = ttArt[ti];
      if (art === EXAKT || (art === UNTEN && w >= beta) || (art === OBEN && w <= alpha)) return w;
    }
  }
  const schach = imSchach(p);
  if (schach) tiefe++;
  const s = SEITE[p];
  const stumpf = !pv && !schach && p > 0;      // hier darf beschnitten werden
  const stat = stumpf ? bewerte(p) : 0;
  if (stumpf) {
    // umgekehrte Futility: steht weit über β, auch wenn der Gegner noch etwas holt
    if (tiefe <= 6 && stat - 90 * tiefe >= beta && beta > -MATT_GRENZE && beta < MATT_GRENZE) return stat;
    // Nullzug: Selbst wenn ich aussetze, steht es noch ≥ β? Dann ist der Knoten gut genug.
    if (nullOk && tiefe >= 3 && stat >= beta && hatFiguren(p, s)) {
      const R = 3 + (tiefe >> 2) + Math.min(3, ((stat - beta) / 200) | 0);
      macheNull(p);
      const w = -suche(p + 1, tiefe - 1 - R, -beta, -beta + 1, false);
      if (abbruch) return 0;
      if (w >= beta) return w > MATT_GRENZE ? beta : w;
    }
  }
  // ohne Zug aus der Tabelle ist die Ordnung schlecht: eine Tiefe weniger
  if (!ttM && tiefe >= 4) tiefe--;
  const n = erzeuge(p, false), a = p * PRO_PLY;
  ordne(p, n, ttM);
  const alphaAlt = alpha, Bd = BRETT[p], hs = (s >> 3) * 4096, lmp = 3 + tiefe * tiefe, rb = p * 64;
  let best = -INF, bestM = 0, legal = 0, ruhige = 0, gesucht = 0;
  for (let j = a; j < a + n; j++) {
    const m = naechster(a, j, a + n), nach = (m >> 6) & 63, fl = m >> 12;
    if (p === 0 && m === ausschluss) continue;
    const ruhig = (!Bd[nach] || fl & (RO_K | RO_D)) && !(fl & (EP | UMW));   // Rochade „schlägt“ den eigenen Turm nur zum Schein
    mache(p, m);
    if (illegal(p + 1)) continue;
    legal++;
    const gibtSchach = ruhig && imSchach(p + 1);
    if (ruhig) ruhige++;
    if (stumpf && ruhig && legal > 1 && !gibtSchach && best > -MATT_GRENZE) {
      if (tiefe <= 6 && ruhige > lmp) continue;                       // späte ruhige Züge weglassen
      if (tiefe <= 3 && stat + 100 + 120 * tiefe <= alpha) continue;  // bringt α sowieso nicht
    }
    if (ruhig && gesucht < 64) RUHIGE[rb + gesucht++] = m;
    let w;
    if (legal === 1) w = -suche(p + 1, tiefe - 1, -beta, -alpha, true);
    else {
      // späte ruhige Züge erst flacher und mit Nullfenster prüfen
      let red = 0;
      if (tiefe >= 3 && ruhig && !gibtSchach) {
        red = LMR[Math.min(tiefe, 63)][Math.min(legal, 63)] + (pv ? 0 : 1) - (schach ? 1 : 0)
          - (m === KILLER[p * 2] || m === KILLER[p * 2 + 1] ? 1 : 0);
        red = Math.max(0, Math.min(red, tiefe - 2));
      }
      w = -suche(p + 1, tiefe - 1 - red, -alpha - 1, -alpha, true);
      if (!abbruch && w > alpha && red) w = -suche(p + 1, tiefe - 1, -alpha - 1, -alpha, true);
      if (!abbruch && w > alpha && w < beta) w = -suche(p + 1, tiefe - 1, -beta, -alpha, true);
    }
    if (abbruch) return 0;
    if (w > best) {
      best = w; bestM = m;
      if (w > alpha) {
        alpha = w;
        if (p === 0) wurzelZug = m;
        if (w >= beta) {
          if (ruhig) {
            if (KILLER[p * 2] !== m) { KILLER[p * 2 + 1] = KILLER[p * 2]; KILLER[p * 2] = m; }
            const bonus = tiefe * tiefe;
            HIST[hs + (m & 4095)] += bonus;
            // die ruhigen Züge davor waren schlechter: Malus
            for (let k = 0; k < gesucht - 1; k++) HIST[hs + (RUHIGE[rb + k] & 4095)] -= bonus;
            if (HIST[hs + (m & 4095)] > 1000000) for (let i = 0; i < HIST.length; i++) HIST[i] >>= 1;
          }
          break;
        }
      }
    }
  }
  if (!legal) return schach ? -MATT + p : 0;
  ttSpeichern(p, tiefe, best, best >= beta ? UNTEN : best > alphaAlt ? EXAKT : OBEN, bestM);
  return best;
}

function hatFiguren(p, s) {
  const Bd = BRETT[p];
  for (let sq = 0; sq < 64; sq++) { const c = Bd[sq]; if (c && (c & SW) === s && (c & 7) !== P && (c & 7) !== K) return true; }
  return false;
}

function legaleWurzel() {
  const n = erzeuge(0, false), a = 0, z = [];
  for (let j = a; j < a + n; j++) { mache(0, ZUEGE[j]); if (!illegal(1)) z.push(ZUEGE[j]); }
  return z;
}

const alsObjekt = m => ({ von: m & 63, nach: (m >> 6) & 63, umwandlung: !!((m >> 12) & UMW) });

// ── Schnittstelle ────────────────────────────────────────────────────────────
// stellung: wie in regeln.js; geschichte: frühere Stellungen der Partie (für
// Wiederholungen); zeit in ms, tiefe = größte Suchtiefe, rauschen in Centibauern
// (macht schwächere Stufen menschlicher), beiTiefe(info) wird nach jeder fertigen
// Tiefe aufgerufen (Bewertungsbalken), analyse: auch bei nur einem legalen Zug
// weiterrechnen. Liefert { von, nach, umwandlung, wert (Centibauern aus Sicht
// von Weiß), matt (Züge bis Matt, + gut für Weiß), tiefe, knoten, ms } oder
// null, wenn es keinen legalen Zug gibt.
export function besterZug(stellung, geschichte = [], { zeit: ms = 1000, tiefe: maxTiefe = 64, rauschen: r = 0, beiTiefe = null, analyse = false } = {}) {
  geometrie(stellung.naht);
  spielH1 = []; spielH2 = [];
  for (const g of geschichte) { lade(g, 0); spielH1.push(H1[0]); spielH2.push(H2[0]); }
  lade(stellung, 0);
  const legal = legaleWurzel();
  if (!legal.length) return null;
  rauschen = r; rSaat = (Math.random() * 2 ** 31) | 0;
  if (r) ttLeeren();                       // Rauschen ändert die Werte, alte Einträge passen nicht
  const start = jetzt();
  frist = start + ms; abbruch = false; knoten = 0;
  KILLER.fill(0);
  for (let i = 0; i < HIST.length; i++) HIST[i] >>= 3;
  const weiss = SEITE[0] ? -1 : 1;
  const info = (zug, wert, tiefe) => ({
    ...alsObjekt(zug), wert: weiss * wert, tiefe, knoten, ms: Math.round(jetzt() - start),
    matt: Math.abs(wert) > MATT_GRENZE ? weiss * Math.sign(wert) * Math.ceil((MATT - Math.abs(wert)) / 2) : 0,
  });
  let best = legal[0], wert = 0, erreicht = 0;
  for (iteration = 1; iteration <= Math.min(maxTiefe, MAXPLY - 10); iteration++) {
    // Aspirationsfenster: erst eng um den letzten Wert suchen, bei Bedarf weiten
    let lo = -INF, hi = INF, delta = 30, w;
    if (iteration >= 5 && Math.abs(wert) < MATT_GRENZE) { lo = wert - delta; hi = wert + delta; }
    for (;;) {
      wurzelZug = 0;
      w = suche(0, iteration, lo, hi, false);
      if (wurzelZug) best = wurzelZug;
      if (abbruch) break;
      if (w <= lo) { lo = Math.max(-INF, w - delta); delta *= 2; }
      else if (w >= hi) { hi = Math.min(INF, w + delta); delta *= 2; }
      else break;
    }
    if (abbruch) break;
    wert = w; erreicht = iteration;
    beiTiefe?.(info(best, wert, erreicht));
    if (legal.length === 1 && !analyse) break;
    if (Math.abs(w) > MATT_GRENZE && MATT - Math.abs(w) < iteration) break;   // Matt sicher gefunden
    if (jetzt() - start > ms * 0.5) break;      // die nächste Tiefe würde nicht mehr fertig
  }
  const ergebnis = info(best, wert, erreicht);
  // Analyse: wie gut wäre der zweitbeste Zug? (für „!“ = einziger guter Zug)
  if (analyse && !abbruch && legal.length > 1 && erreicht > 1 && Math.abs(wert) < MATT_GRENZE) {
    ausschluss = best;
    const w = suche(0, Math.max(1, erreicht - 2), -INF, INF, false);
    ausschluss = 0;
    if (!abbruch) ergebnis.zweit = weiss * w;
  }
  return ergebnis;
}

// Nur für die Tests: Zuggenerator und Ziehen direkt prüfen.
export const _test = {
  laden(s, p = 0) { geometrie(s.naht); lade(s, p); },
  legale: () => legaleWurzel().map(m => ({ ...alsObjekt(m), m })),
  mache,
  imSchach: p => imSchach(p),
  zustand: p => ({
    brett: [...BRETT[p]], ori: [...ORI[p]], bew: [...BEW[p]], seite: SEITE[p], epf: EPF[p], epo: EPO[p],
    hz: HZ[p], kp: [KP[p * 2], KP[p * 2 + 1]], h1: H1[p], h2: H2[p],
  }),
  bewerte: p => bewerte(p),
};
