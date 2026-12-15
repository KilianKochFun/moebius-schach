// Oberfläche: Brett mit Geisterspalten, Züge per Klick oder Ziehen, Partie,
// Umwandlung, Ton, Online-Partien. Die Regeln stehen in regeln.js, das 3D-Band
// in band3d.js, die Verbindung zu Supabase in online.js.

import { startStellung, grundreihe, NORMAL, legaleZuege, ziehe, reduziere, xy, feldName, LINIEN, imSchach, koenig, ergebnis, notation, MOEBIUS, ZYLINDER, wuerfleNaht, istPermutation, gegner } from './regeln.js';
import { ARTEN, klassifiziere, chanceWeiss, endBewertung } from './bewertung.js';
import { START960 } from './start960.js';

const $ = s => document.querySelector(s);
const brettEl = $('#brett');
const bild = f => `figuren/cburnett/${f.c}${f.t.toUpperCase()}.svg`;

let naht = [...MOEBIUS];       // σ für lokale Partien (online: aus der Partie)
// Chess960-Startstellung für neue Partien (518 = normales Schach)
let startNr = Number(localStorage.getItem('moebius-schach:start') ?? NORMAL);
if (!(startNr >= 0 && startNr <= 959)) startNr = NORMAL;
let stellung = startStellung(naht, startNr);
let verlauf = [];             // [{ vorher, zug, text }]
let auswahl = null;           // gewähltes Feld (0…63)
let gedreht = false;
let geister = 2;              // Geisterspalten je Seite
let tonAn = true;
let band = null;              // 3D-Ansicht (falls three.js lädt)
let partie = null;            // online: { id, token, farbe, gegnerDa, zeile, fehler, laedt, abmelden }
let online = null;            // Modul online.js, erst geladen, wenn gebraucht
const ladeOnline = async () => (online ||= await import('./online.js'));
const esc = t => String(t).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const FARBE = { w: 'Weiß', b: 'Schwarz' };
let ki = null;                // Computerpartie: { farbe: Farbe des Computers oder 'beide' (Bot gegen Bot), pause }
let denkt = false;            // die Engine rechnet gerade einen Zug (Computer, Bot oder „Engine zieht“)
// Rückblick: Index der gezeigten Stellung in der Zugfolge (0 = Grundstellung) oder null = aktuelle Stellung.
// Die Stellung vor Halbzug k ist verlauf[k].vorher, die nach dem letzten ist stellung.
let ansicht = null;
// Analysebrett: freie Züge für beide Seiten, Engine an. Gemerkt wird die Partie
// { stellung, verlauf }; neu = Online-Stand, der währenddessen ankam.
let analysebrett = null;
let partieHinweis = '';
const angezeigt = () => (ansicht == null ? stellung : verlauf[ansicht].vorher);
const aktuellerIndex = () => ansicht ?? verlauf.length;
// Die eigentliche Partie (auch wenn gerade das Analysebrett offen ist)
const spielStellung = () => (analysebrett ? analysebrett.stellung : stellung);
const partieVorbei = () => !!partie?.zeile?.ergebnis || !!ergebnis(spielStellung());
// Analysebrett und Engine online erst nach dem Ende — sonst wäre es eine Einsage-Hilfe
const analyseErlaubt = () => !partie || partieVorbei();
// Ziehen darf man lokal immer, online nur mit den eigenen Figuren, wenn man dran ist,
// gegen den Computer nur, wenn er nicht dran ist.
const darfZiehen = () => !ergebnis(stellung) && !partie?.zeile?.ergebnis && !partie?.laedt && (!partie || partie.farbe === stellung.amZug)
  && !kiDran() && !denkt;
// Ist der Computer mit dem Zug dran (und nicht angehalten)?
const kiDran = () => !analysebrett && !!ki && !ki.pause && (ki.farbe === 'beide' || stellung.amZug === ki.farbe);
// Darf man auf dem gezeigten Brett ziehen? Im Rückblick immer (gleicher Zug = vorspulen,
// anderer Zug = Analysebrett), im Analysebrett beide Seiten.
const amBrettZiehen = () => {
  if (ergebnis(angezeigt()) || denkt) return false;
  if (analysebrett || ansicht != null) return true;
  return darfZiehen();
};

// ── Ton (im Browser erzeugt, keine Dateien) ──────────────────────────────────
let audio = null;
function ton(art) {
  if (!tonAn) return;
  try {
    audio ||= new AudioContext();
    const t = audio.currentTime, o = audio.createOscillator(), g = audio.createGain();
    const [f1, f2, dauer] = { zug: [520, 380, .07], schlag: [300, 160, .12], schach: [660, 880, .16], ende: [440, 220, .5] }[art];
    o.type = art === 'schlag' ? 'triangle' : 'sine';
    o.frequency.setValueAtTime(f1, t); o.frequency.exponentialRampToValueAtTime(f2, t + dauer);
    g.gain.setValueAtTime(.0001, t); g.gain.exponentialRampToValueAtTime(.18, t + .01); g.gain.exponentialRampToValueAtTime(.0001, t + dauer);
    o.connect(g).connect(audio.destination); o.start(t); o.stop(t + dauer + .02);
  } catch {}
}

// ── Zeichnen ─────────────────────────────────────────────────────────────────
// Anzeige-Spalte c (0 … 7+2G) → x in der Überlagerung; Anzeige-Zeile r (oben 0) → y.
const coverX = c => (gedreht ? 7 + geister - c : c - geister);
const coverY = r => (gedreht ? r : 7 - r);

function zeichne() {
  const spalten = 8 + 2 * geister;
  brettEl.style.setProperty('--spalten', spalten);
  const s = angezeigt();
  const letzter = verlauf[aktuellerIndex() - 1]?.zug;
  const ziele = auswahl != null ? legaleZuege(s, auswahl) : [];
  const ende = ergebnis(s);
  const schachK = imSchach(s) ? koenig(s, s.amZug) : -1;
  const teile = [];
  for (let r = 0; r < 8; r++) {
    const Y = coverY(r);
    teile.push(`<div class="beschriftung">${Y + 1}</div>`);
    for (let c = 0; c < spalten; c++) {
      const X = coverX(c);
      const { i, gespiegelt } = reduziere(X, Y, s.naht);
      const geist = X < 0 || X > 7;
      const [x, y] = xy(i);
      // Farbe des echten Feldes — über die Naht passt das Schachbrettmuster nicht:
      // zwei gleichfarbige Felder grenzen aneinander (Läufer wechseln die Farbe).
      const kl = ['feld', (x + y) % 2 ? 'hell' : 'dunkel'];
      if (geist) kl.push('geist');
      if (geister && X === 0) kl.push(gedreht ? 'naht-rechts' : 'naht-links');
      if (geister && X === 7) kl.push(gedreht ? 'naht-links' : 'naht-rechts');
      if (letzter && (i === letzter.von || i === letzter.nach)) kl.push('letzter');
      if (i === auswahl) kl.push('gewaehlt');
      const z = ziele.find(m => m.nach === i) || ziele.find(m => m.rochade && m.ziel === i);
      if (z) { kl.push('ziel'); if (z.schlag != null) kl.push('schlag'); if (z.ueberNaht) kl.push('naht-ziel'); }
      if (i === schachK) kl.push('schach-feld');
      const f = s.brett[i];
      // Orientierung: eigene der Figur, im Geisterbild zusätzlich gespiegelt
      const kopf = f && f.o * (gespiegelt ? -1 : 1) < 0;
      teile.push(`<div class="${kl.join(' ')}" data-i="${i}" title="${feldName(i)}${geist ? ' (hinter der Naht)' : ''}">
        ${geist ? `<span class="name">${feldName(i)}</span>` : ''}
        ${f ? `<img src="${bild(f)}" alt="" class="${kopf ? 'kopf-stehend' : ''}" draggable="false">` : ''}</div>`);
    }
  }
  teile.push('<div></div>');
  for (let c = 0; c < spalten; c++) {
    const X = coverX(c);
    const geist = X < 0 || X > 7;
    const linie = LINIEN[((X % 8) + 8) % 8];
    teile.push(`<div class="beschriftung${geist ? ' geist' : ''}">${geist ? linie + '̃' : linie}</div>`);
  }
  brettEl.innerHTML = teile.join('');
  $('.brett-rahmen').classList.toggle('rueckblick', ansicht != null);
  $('.brett-rahmen').classList.toggle('analyse', !!analysebrett);

  // Status
  const st = $('#status');
  const wer = s.amZug === 'w' ? 'Weiß' : 'Schwarz';
  st.className = 'status' + (ende ? ' ende' : schachK >= 0 ? ' schach' : '');
  const aufgabe = !analysebrett && ansicht == null && partie?.zeile?.grund === 'Aufgabe' ? partie.zeile.ergebnis : null;
  const amZug = analysebrett ? `Analysebrett · ${wer} am Zug`
    : ansicht != null ? `Rückblick ${ansicht}/${verlauf.length} · ${wer} am Zug`
    : partie?.farbe ? (stellung.amZug === partie.farbe ? `Du bist am Zug (${wer})` : `${wer} am Zug — dein Gegner`)
    : denkt ? `${wer} am Zug — ${ki ? 'Computer' : 'Engine'} denkt …`
    : ki?.farbe === 'beide' ? `${wer} am Zug${ki.pause ? ' — angehalten' : ''}`
    : ki ? `Du bist am Zug (${wer})`
    : `${wer} am Zug`;
  if (aufgabe) st.className = 'status ende';
  st.textContent = aufgabe ? `${aufgabe === '1-0' ? 'Schwarz' : 'Weiß'} hat aufgegeben — ${aufgabe === '1-0' ? 'Weiß' : 'Schwarz'} gewinnt`
    : ende === 'matt' ? `Schachmatt — ${s.amZug === 'w' ? 'Schwarz' : 'Weiß'} gewinnt`
    : ende === 'patt' ? 'Patt — remis'
    : ende === '50' ? 'Remis nach 50 Zügen'
    : ende === 'material' ? 'Remis — zu wenig Material'
    : `${amZug}${schachK >= 0 ? ' · Schach!' : ''}`;

  $('#zugzahl').textContent = verlauf.length ? `${verlauf.length} Halbzüge` : '';
  // online heißt „Zug zurück“: den Gegner um Erlaubnis bitten
  $('#zurueck').disabled = partie && !analysebrett ? !zurueckBittenMoeglich() : !verlauf.length;
  $('#zurueck').title = partie && !analysebrett ? 'Gegner fragen, ob du deinen letzten Zug zurücknehmen darfst' : 'Letzten Zug zurücknehmen';
  $('#neu').disabled = !!partie || !!analysebrett;
  $('#bewertung').disabled = !!partie && !analyseErlaubt();
  zeichnePartieKarte();
  zeichneStart();
  zeichneKI();
  zeichneOnline();
  zeichneNaht();
  analysiere();
  if (gleich(s.naht, MOEBIUS)) band?.zeige(s, letzter);
}

// ── Rückblick und Analysebrett ───────────────────────────────────────────────
function blaettern(ziel) {
  const n = verlauf.length, k = Math.max(0, Math.min(n, ziel));
  const vor = k === aktuellerIndex() + 1;
  ansicht = k === n ? null : k;
  auswahl = null; partieHinweis = '';
  if (vor) { const z = verlauf[k - 1].zug; ton(z.schlag != null ? 'schlag' : 'zug'); }
  zeichne();
}

function analyseOeffnen() {
  if (analysebrett || !analyseErlaubt()) return;
  kiStoppen();
  analysebrett = { stellung, verlauf, neu: null };
  verlauf = [...verlauf];                  // die Partie bleibt unangetastet
  auswahl = null; partieHinweis = '';
  if (!bewertungAn) { bewertungAn = true; $('#bewertung').setAttribute('aria-pressed', 'true'); }
  zeichne();
}

function analyseSchliessen() {
  if (!analysebrett) return;
  kiStoppen();
  ({ stellung, verlauf } = analysebrett);
  const neu = analysebrett.neu;
  analysebrett = null; ansicht = null; auswahl = null; partieHinweis = '';
  if (neu) uebernimm(neu); else zeichne();
  kiZiehen();
}

function zeichnePartieKarte() {
  const n = verlauf.length, k = aktuellerIndex();
  $('#partie-titel').textContent = analysebrett ? 'Analysebrett' : 'Partie';
  const navi = $('#partie-navi');
  navi.querySelector('[data-nav=anfang]').disabled = navi.querySelector('[data-nav=zurueck]').disabled = k === 0;
  navi.querySelector('[data-nav=vor]').disabled = navi.querySelector('[data-nav=ende]').disabled = k === n;
  const knopf = $('#analyse-knopf');
  knopf.textContent = analysebrett ? '← Zurück zur Partie' : 'Analysebrett';
  knopf.classList.toggle('haupt', !!analysebrett || partieVorbei());
  knopf.disabled = !analysebrett && !analyseErlaubt();
  knopf.title = knopf.disabled ? 'Online erst nach dem Ende der Partie' : '';
  const hinweis = partieHinweis
    || (analysebrett ? 'Freie Züge für beide Seiten. Ein anderer Zug in einer früheren Stellung ersetzt die Fortsetzung.'
      : ansicht != null ? (analyseErlaubt() ? 'Rückblick (← →). Ein anderer Zug hier öffnet das Analysebrett.' : 'Rückblick (← →). Die Partie läuft weiter.')
      : '');
  $('#partie-hinweis').textContent = hinweis;
  const fortschritt = auswertungStand();
  $('#auswertung').textContent = fortschritt;
}

$('#partie-navi').addEventListener('click', e => {
  const art = e.target.closest('[data-nav]')?.dataset.nav;
  if (art) blaettern({ anfang: 0, zurueck: aktuellerIndex() - 1, vor: aktuellerIndex() + 1, ende: verlauf.length }[art]);
});
$('#analyse-knopf').onclick = () => (analysebrett ? analyseSchliessen() : analyseOeffnen());
$('#zugliste').addEventListener('click', e => {
  const z = e.target.closest('[data-k]');
  if (z) blaettern(Number(z.dataset.k) + 1);
});

// ── Naht σ: Diagramm, Eingabe, Würfeln ───────────────────────────────────────
const gleich = (p, q) => p.every((v, k) => v === q[k]);
function zyklen(p) {
  const gesehen = new Set(), z = [];
  for (let k = 0; k < 8; k++) {
    if (gesehen.has(k)) continue;
    const c = []; let j = k;
    while (!gesehen.has(j)) { gesehen.add(j); c.push(j + 1); j = p[j]; }
    z.push('(' + c.join(' ') + ')');
  }
  return z.join('');
}
function zeichneNaht() {
  const p = stellung.naht;
  const name = gleich(p, MOEBIUS) ? 'Möbiusband' : gleich(p, ZYLINDER) ? 'Zylinder' : 'gewürfelt';
  $('#naht-name').textContent = `${name} · Zyklen ${zyklen(p)}`;
  $('#formel').textContent = `𝕄 = [0,8] × [0,8] ⁄ (8, y) ∼ (0, ${gleich(p, MOEBIUS) ? '9 − y' : gleich(p, ZYLINDER) ? 'y' : 'σ(y)'})`;
  // Diagramm: links die Reihen am rechten Rand (h), rechts die am linken Rand (a)
  const yPos = r => 18 + (7 - r) * 22, L = 70, R = 250;
  const farbe = r => `hsl(${r * 45}, 70%, 62%)`;
  const linien = p.map((q, r) => `<path d="M ${L} ${yPos(r)} C ${L + 70} ${yPos(r)}, ${R - 70} ${yPos(q)}, ${R} ${yPos(q)}" stroke="${farbe(r)}" stroke-width="2.2" fill="none" opacity=".9"/>`).join('');
  const punkte = [...Array(8).keys()].map(r => `
    <circle cx="${L}" cy="${yPos(r)}" r="4" fill="${farbe(r)}"/><text x="${L - 12}" y="${yPos(r) + 4}" text-anchor="end">h${r + 1}</text>
    <circle cx="${R}" cy="${yPos(r)}" r="4" fill="#ece8e1"/><text x="${R + 12}" y="${yPos(r) + 4}">a${r + 1}</text>`).join('');
  $('#naht-bild').innerHTML = `<svg viewBox="0 0 320 196" font-size="11" fill="#9a9aa3" font-family="Georgia, serif" role="img" aria-label="Naht-Abbildung">
    <text x="${L}" y="10" text-anchor="middle" fill="#e0b35a">rechter Rand</text><text x="${R}" y="10" text-anchor="middle" fill="#e0b35a">linker Rand</text>
    ${linien}${punkte}</svg>`;
  const feld = $('#naht-feld');
  if (document.activeElement !== feld) feld.value = p.map(v => v + 1).join(' ');
  const gesperrt = !!partie || !!analysebrett;
  feld.disabled = gesperrt;
  $('#naht-knoepfe').querySelectorAll('button').forEach(b => { b.disabled = gesperrt; });
  $('#naht-hinweis').textContent = analysebrett ? 'Im Analysebrett gilt die Naht der Partie.' : gesperrt ? 'Online gilt die Naht der Partie.' : verlauf.length ? 'Eine neue Naht startet eine neue Partie.' : '';
  $('#band-karte').hidden = !gleich(p, MOEBIUS);
}
function setzeNaht(neu) {
  if (partie || analysebrett || !istPermutation(neu)) return;
  if (verlauf.length && !confirm('Neue Naht — die laufende Partie wird neu gestartet. Weiter?')) { zeichne(); return; }
  naht = [...neu];
  $('#naht-feld').classList.remove('falsch');
  kiStoppen();
  stellung = startStellung(naht, startNr); verlauf = []; auswahl = null; ansicht = null;
  zeichne();
  kiZiehen();
}
$('#naht-knoepfe').addEventListener('click', e => {
  const art = e.target.closest('[data-naht]')?.dataset.naht;
  if (art) setzeNaht(art === 'moebius' ? MOEBIUS : art === 'zylinder' ? ZYLINDER : wuerfleNaht());
});
$('#naht-feld').addEventListener('change', e => {
  const werte = e.target.value.trim().split(/[\s,;]+/).map(Number).map(v => v - 1);
  if (istPermutation(werte)) { e.target.classList.remove('falsch'); setzeNaht(werte); }
  else { e.target.classList.add('falsch'); $('#naht-hinweis').textContent = 'Bitte jede Zahl 1–8 genau einmal, z. B. 8 7 6 5 4 3 2 1.'; }
});

// ── Startstellung (Chess960, bewertet fürs Möbiusband) ───────────────────────
const FIGURINE = { k: '♔', q: '♕', r: '♖', b: '♗', n: '♘' };
const pawns = w => `${w > 0 ? '+' : w < 0 ? '−' : '±'}${(Math.abs(w) / 100).toFixed(2).replace('.', ',')}`;
let startX = Number(localStorage.getItem('moebius-schach:start-x') ?? 0.3);
if (!(startX >= 0)) startX = 0.3;

function passendeStarts() {
  return Object.entries(START960).map(([nr, [wert, tiefe]]) => ({ nr: Number(nr), wert, tiefe }))
    .filter(e => Math.abs(e.wert) <= startX * 100 + 1e-9)
    .sort((a, b) => Math.abs(a.wert) - Math.abs(b.wert) || a.nr - b.nr);
}

function zeichneStart() {
  const sp = spielStellung(), nr = sp.start ?? NORMAL, gesperrt = !!partie || !!analysebrett;
  $('#start-nr').textContent = nr === NORMAL ? 'normal · Nr. 518' : `Chess960 · Nr. ${nr}`;
  $('#start-reihe').innerHTML = grundreihe(nr).map(t => `<img src="${bild({ c: 'w', t })}" alt="${t}">`).join('');
  const b = START960[nr];
  const moebius = gleich(sp.naht, MOEBIUS);
  $('#start-info').textContent = (b ? `Bewertung ${pawns(b[0])} (Tiefe ${b[1]}, Weiß am Zug)${moebius ? '' : ' — berechnet fürs Möbiusband'}`
    : nr === NORMAL ? 'Auf dem Möbiusband klar besser für Weiß: Ta1×h8 über die Naht.' : 'Für diese Stellung gibt es noch keine genaue Bewertung.')
    + (gesperrt ? (partie && !analysebrett ? ' Online gilt die Startstellung der Partie.' : '') : '');
  const liste = passendeStarts();
  $('#start-anzahl').textContent = `${liste.length} von ${Object.keys(START960).length} bewerteten`;
  $('#start-liste').innerHTML = liste.map(e => `<button data-nr="${e.nr}" aria-pressed="${e.nr === nr}" ${gesperrt ? 'disabled' : ''}>
      <span class="start-nummer">${e.nr}</span><span class="start-figuren">${grundreihe(e.nr).map(t => FIGURINE[t]).join('')}</span><span class="start-wert">${pawns(e.wert)}</span><span class="start-tiefe" title="Suchtiefe der Bewertung">T${e.tiefe}</span></button>`).join('')
    || '<p class="leise">Keine bewertete Stellung so nah an 0 — x größer wählen.</p>';
  $('#start-knoepfe').querySelectorAll('button').forEach(k => { k.disabled = gesperrt || (k.dataset.start === 'zufall' && !liste.length); });
  $('#start-x').disabled = false;
}

function setzeStart(nr) {
  if (partie || analysebrett) return;
  if (verlauf.length && !confirm('Neue Startstellung — die laufende Partie wird neu gestartet. Weiter?')) return;
  startNr = nr;
  localStorage.setItem('moebius-schach:start', nr);
  kiStoppen(); if (ki) ki.pause = false; kiInfo = '';
  stellung = startStellung(naht, startNr); verlauf = []; auswahl = null; ansicht = null;
  zeichne();
  kiZiehen();
}

$('#start-x').value = String(startX).replace('.', ',');
$('#start-x').addEventListener('input', e => {
  const x = Number(e.target.value.trim().replace(',', '.'));
  e.target.classList.toggle('falsch', !(x >= 0));
  if (x >= 0) { startX = x; localStorage.setItem('moebius-schach:start-x', x); zeichneStart(); }
});
$('#start-knoepfe').addEventListener('click', e => {
  const art = e.target.closest('[data-start]')?.dataset.start;
  if (art === 'normal') setzeStart(NORMAL);
  if (art === 'zufall') {
    const aktuell = spielStellung().start ?? NORMAL;
    const liste = passendeStarts().filter(x => x.nr !== aktuell);
    const wahl = liste.length ? liste : passendeStarts();
    if (wahl.length) setzeStart(wahl[Math.floor(Math.random() * wahl.length)].nr);
  }
});
$('#start-liste').addEventListener('click', e => {
  const k = e.target.closest('[data-nr]');
  if (k) setzeStart(Number(k.dataset.nr));
});

// ── Gegen den Computer (engine.js, im Hintergrund über engine-worker.js) ─────
// Stärke = Suchtiefe in Halbzügen (1–4 leicht, ab etwa 16 stark, ab 22 langsam).
const zahlAus = (k, def, lo, hi) => { const v = Number(localStorage.getItem(k)); return v >= lo && v <= hi ? v : def; };
let kiTiefe = zahlAus('moebius-schach:ki-tiefe', 12, 1, 30);
let rechner = null, kiNr = 0;

let kiInfo = '';               // Tiefe und Bewertung des letzten Engine-Zugs

function zeichneKI() {
  const inhalt = $('#ki-inhalt'), st = $('#ki-status');
  $('#ki-tiefe').disabled = !!partie && !analysebrett;
  if (partie && !analysebrett) { st.textContent = ''; inhalt.innerHTML = '<p class="leise">Während einer Online-Partie aus.</p>'; return; }
  st.textContent = denkt ? 'denkt …' : '';
  const info = kiInfo ? ` <span class="leise">${esc(kiInfo)}</span>` : '';
  const einZug = text => `<button data-a="ein-zug"${denkt || kiDran() || ergebnis(angezeigt()) ? ' disabled' : ''}>${text}</button>`;
  inhalt.innerHTML = analysebrett
    ? `<p class="leise">Analysebrett offen${ki ? ', die Partie gegen den Computer wartet' : ''}.</p><div class="knopfreihe">${einZug('▶ Engine zieht')}</div>${info ? `<p>${info}</p>` : ''}`
    : !ki
    ? `<div class="knopfreihe"><button class="haupt" data-ki="w">Ich spiele Weiß</button><button data-ki="b">Schwarz</button><button data-ki="beide">Bot gegen Bot</button></div>
       <div class="knopfreihe">${einZug('▶ Engine zieht')}</div>${info ? `<p>${info}</p>` : ''}`
    : ki.farbe === 'beide'
    ? `<p><b>Bot gegen Bot</b>${ki.pause ? ' — angehalten' : ''}.${info}</p>
       <div class="knopfreihe"><button class="haupt" data-a="pause">${ki.pause ? '▶ Weiter' : '⏸ Pause'}</button>${ki.pause ? einZug('Ein Zug') : ''}<button data-a="ki-ende">Beenden</button></div>`
    : `<p>Du spielst <b>${FARBE[gegner(ki.farbe)]}</b>.${info}</p>
       <div class="knopfreihe">${einZug('▶ Für mich ziehen')}<button data-a="ki-ende">Beenden</button></div>`;
  inhalt.querySelectorAll('[data-ki]').forEach(b => b.onclick = () => kiStarten(b.dataset.ki));
  inhalt.querySelector('[data-a=ein-zug]')?.addEventListener('click', () => engineZieht(true));
  inhalt.querySelector('[data-a=pause]')?.addEventListener('click', () => {
    ki.pause = !ki.pause;
    if (ki.pause) kiStoppen(); else kiInfo = '';
    zeichne(); kiZiehen();
  });
  inhalt.querySelector('[data-a=ki-ende]')?.addEventListener('click', () => { kiStoppen(); ki = null; kiInfo = ''; zeichne(); });
}

// Regler: Wert anzeigen, merken; gilt ab dem nächsten Computerzug
function regler(id, wert, setze) {
  const r = $('#' + id), aus = $('#' + id + '-wert');
  r.value = wert; aus.textContent = wert;
  r.addEventListener('input', () => { aus.textContent = r.value; });
  r.addEventListener('change', () => setze(Number(r.value)));
}
regler('ki-tiefe', kiTiefe, v => { kiTiefe = v; localStorage.setItem('moebius-schach:ki-tiefe', v); });

function kiStarten(wahl) {
  kiStoppen();
  analysebrett = null; ansicht = null;
  ki = { farbe: wahl === 'beide' ? 'beide' : gegner(wahl), pause: false };
  kiInfo = '';
  stellung = startStellung(naht, startNr); verlauf = []; auswahl = null; gedreht = wahl === 'b';
  zeichne();
  kiZiehen();
}

// laufende Rechnung abbrechen (der Thread wird beendet, sein Ergebnis verworfen)
function kiStoppen() {
  kiNr++;
  if (denkt) { rechner?.terminate(); rechner = null; denkt = false; }
}

function rechne(daten) {
  const direkt = () => import('./engine.js').then(m => m.besterZug(daten.stellung, daten.geschichte, daten.stufe));
  return new Promise((ok, fehler) => {
    try { rechner ||= new Worker(new URL('./engine-worker.js', import.meta.url), { type: 'module' }); }
    catch { return direkt().then(ok, fehler); }
    rechner.onmessage = e => (e.data.fehler ? fehler(new Error(e.data.fehler)) : ok(e.data.ergebnis));
    rechner.onerror = e => { e.preventDefault(); rechner = null; direkt().then(ok, fehler); };   // ohne Worker: im Vordergrund
    rechner.postMessage(daten);
  });
}

const bewertungText = r => r.matt
  ? `Matt in ${Math.abs(r.matt)} für ${r.matt > 0 ? 'Weiß' : 'Schwarz'}`
  : `Bewertung ${r.wert > 0 ? '+' : r.wert < 0 ? '−' : '±'}${(Math.abs(r.wert) / 100).toFixed(1).replace('.', ',')}`;

// Stellung ohne Zugzähler, um Wiederholungen zu erkennen
const schluessel = s => s.amZug + (s.ep?.feld ?? '') + s.brett.map(f => (f ? f.c + f.t + (f.o < 0 ? '-' : '') + (f.bewegt ? '' : '*') : '.')).join('');

// Computer zieht, wenn er dran ist (nach jedem Zug aufgerufen)
function kiZiehen() {
  if (!kiDran() || partie || denkt || ergebnis(stellung)) return;
  if (ki.farbe === 'beide') {
    // Bot gegen Bot: bei dreifacher Wiederholung anhalten, sonst drehen sie sich ewig
    const k = schluessel(stellung);
    if (verlauf.filter(v => schluessel(v.vorher) === k).length >= 2) {
      ki.pause = true; kiInfo = 'Stellung dreimal wiederholt — angehalten.'; zeichne(); return;
    }
  }
  engineZieht(false);
}

// Engine rechnet den besten Zug mit der eingestellten Tiefe und spielt ihn
async function engineZieht(einmal) {
  if ((partie && !analysebrett) || denkt) return;
  if (einmal && ansicht != null) {
    // im Analysebrett ab der gezeigten Stellung weiter, in der Partie zur aktuellen
    if (analysebrett) { stellung = verlauf[ansicht].vorher; verlauf = verlauf.slice(0, ansicht); }
    ansicht = null;
  }
  if (ergebnis(stellung)) { zeichne(); return; }
  const nr = ++kiNr, start = performance.now(), vorher = stellung;
  denkt = true;
  zeichne();
  try {
    const r = await rechne({ stellung, geschichte: verlauf.map(v => v.vorher), stufe: { tiefe: kiTiefe, zeit: 120000 } });
    // nicht schneller als ein Blinzeln; Bot gegen Bot etwas langsamer, damit man zusehen kann
    const mindest = ki?.farbe === 'beide' && !einmal ? 800 : 350;
    await new Promise(ok => setTimeout(ok, Math.max(0, mindest - (performance.now() - start))));
    if (nr !== kiNr || stellung !== vorher) return;
    denkt = false;
    const zug = r && legaleZuege(stellung).find(m => m.von === r.von && m.nach === r.nach);
    if (!zug) { kiInfo = 'Kein Zug gefunden.'; zeichne(); return; }
    kiInfo = `Tiefe ${r.tiefe} · ${bewertungText(r)}`;
    fuehreAus(zug, 'q');
  } catch (err) {
    if (nr !== kiNr) return;
    denkt = false; kiInfo = `Fehler: ${err.message}`; zeichne();
  }
}

// ── Bewertungsbalken (eigener Thread, rechnet nach jedem Zug bis zur Balken-Tiefe)
// Online aus, sonst wäre es eine Einsage-Hilfe.
let bewertungAn = localStorage.getItem('moebius-schach:bewertung') !== 'aus';
let balkenTiefe = zahlAus('moebius-schach:balken-tiefe', 20, 8, 30);
regler('balken-tiefe', balkenTiefe, v => {
  balkenTiefe = v; localStorage.setItem('moebius-schach:balken-tiefe', v);
  analyseFuer = null; analysiere();                       // mit der neuen Tiefe neu rechnen
});
let analyst = null, analyseNr = 0, analyseFuer = null, analyseLaeuft = false;
let besterAn = localStorage.getItem('moebius-schach:bester') !== 'aus';
const analysen = new WeakMap();      // Stellung → Engine-Bewertung { wert, matt, tiefe, von, nach, zweit?, fertig? }
const einordnungen = new WeakMap();  // Eintrag im Verlauf → zwischengespeicherte Einordnung
const MIN_TIEFE = 10;                // flachere Bewertungen springen noch zu sehr
const bewertungVon = s => endBewertung(s) || analysen.get(s) || null;

function zeigeBalken(b) {
  const balken = $('#balken');
  balken.classList.toggle('gedreht', gedreht);
  if (!b) { $('#balken-stand').textContent = '…'; return; }
  let anteil, text;
  if (b.ende) { anteil = b.ende === '1-0' ? 100 : b.ende === '0-1' ? 0 : 50; text = b.ende === '½-½' ? '½' : b.ende; }
  else if (b.matt) { anteil = b.matt > 0 ? 100 : 0; text = `M${Math.abs(b.matt)}`; }
  else {
    // Gewinnchance wie bei lichess, damit ±1 deutlich und ±10 nicht ganz voll ist
    anteil = Math.min(96, Math.max(4, 100 * chanceWeiss(b)));
    text = (Math.abs(b.wert) / 100).toFixed(1).replace('.', ',');
  }
  $('#balken-weiss').style.height = anteil + '%';
  const weissVorn = b.ende ? b.ende !== '0-1' : b.matt ? b.matt > 0 : b.wert >= 0;
  const zahl = $('#balken-zahl');
  zahl.textContent = text;
  zahl.className = `balken-zahl ${weissVorn !== gedreht ? 'unten' : 'oben'} ${weissVorn ? 'auf-weiss' : 'auf-schwarz'}`;
  balken.title = b.ende ? 'Partie vorbei' : `Tiefe ${b.tiefe} · ${bewertungText(b)}`;
  $('#balken-stand').textContent = b.ende ? '' : b.tiefe < balkenTiefe && analyseLaeuft ? `${b.tiefe}/${balkenTiefe}` : `${b.tiefe}`;
}

function analyseStoppen() {
  analyseNr++;
  if (analyseLaeuft) { analyst?.terminate(); analyst = null; analyseLaeuft = false; }
}

const engineSichtbar = () => bewertungAn && analyseErlaubt();

function analysiere() {
  const aus = !engineSichtbar();
  $('#balken-spalte').hidden = aus;
  $('#balken-tiefe').disabled = aus;
  $('#bester').disabled = aus;
  const s = angezeigt();
  if (aus) { analyseStoppen(); analyseFuer = null; }
  else if (analyseFuer !== s) {
    analyseFuer = s; analyseStoppen();
    if (!starteAnalyse(s, balkenTiefe, verlauf.slice(0, aktuellerIndex()).map(v => v.vorher))) auswerten();
  }
  zeichneAnalyse();
}

// Auswertung der ganzen Partie (Marken an jedem Zug): im Analysebrett und nach dem
// Ende rechnet der Worker, wenn er sonst nichts zu tun hat, jede noch fehlende
// Stellung bis Tiefe 14.
const AUSWERT_TIEFE = () => Math.min(14, balkenTiefe);
const auswerten = () => {
  if (!engineSichtbar() || analyseLaeuft || !(analysebrett || partieVorbei())) return;
  const folge = [...verlauf.map(v => v.vorher), stellung];
  const k = folge.findIndex(p => !endBewertung(p) && !(analysen.get(p)?.tiefe >= AUSWERT_TIEFE()));
  if (k >= 0) starteAnalyse(folge[k], AUSWERT_TIEFE(), folge.slice(0, k));
  zeichnePartieKarte();
};
function auswertungStand() {
  if (!engineSichtbar() || !(analysebrett || partieVorbei()) || !verlauf.length) return '';
  const folge = [...verlauf.map(v => v.vorher), stellung];
  const fertig = folge.filter(p => endBewertung(p) || analysen.get(p)?.tiefe >= AUSWERT_TIEFE()).length;
  return fertig < folge.length ? `Auswertung der Partie: ${fertig}/${folge.length} Stellungen …` : '';
}

// Rechnet die Stellung bis zur Balken-Tiefe; jede fertige Tiefe landet in analysen.
// Was schon tiefer bekannt ist (z. B. nach „Zug zurück“), wird nicht überschrieben.
function starteAnalyse(ziel, tiefe, geschichte) {
  if (endBewertung(ziel)) return false;
  const da = analysen.get(ziel);
  if (da?.fertig && (da.tiefe >= tiefe || da.matt)) return false;
  const nr = analyseNr;
  try { analyst ||= new Worker(new URL('./engine-worker.js', import.meta.url), { type: 'module' }); }
  catch { return false; }
  analyseLaeuft = true;
  analyst.onmessage = ({ data }) => {
    if (nr !== analyseNr) return;
    const alt = analysen.get(ziel);
    if (data.zwischen && (!alt || data.zwischen.tiefe >= alt.tiefe)) analysen.set(ziel, data.zwischen);
    if ('ergebnis' in data || data.fehler) {
      analyseLaeuft = false;
      const e = data.ergebnis, jetzt = analysen.get(ziel);
      if (e && (!jetzt || e.tiefe >= jetzt.tiefe)) analysen.set(ziel, { ...e, fertig: true });
      else if (jetzt) analysen.set(ziel, { ...jetzt, fertig: true });
    }
    zeichneAnalyse();
    if (!analyseLaeuft) auswerten();
  };
  analyst.onerror = ev => { ev.preventDefault(); analyst = null; analyseLaeuft = false; };
  analyst.postMessage({ stellung: ziel, geschichte, stufe: { tiefe, zeit: 600000, analyse: true }, fortschritt: true });
  return true;
}

// Einordnung des k-ten Halbzugs (★, 👍, ?! …), sobald beide Stellungen tief genug bewertet sind
function einordnung(k) {
  const v = verlauf[k];
  const nachher = verlauf[k + 1]?.vorher ?? stellung;
  const iv = analysen.get(v.vorher), ina = analysen.get(nachher);
  const tief = b => b && (b.tiefe >= Math.min(MIN_TIEFE, balkenTiefe) || b.fertig);
  if (!tief(iv) || (!endBewertung(nachher) && !tief(ina))) return null;
  const schl = [iv.tiefe, iv.wert, iv.matt, iv.zweit, iv.von, iv.nach, ina?.tiefe, ina?.wert, ina?.matt].join('|');
  const c = einordnungen.get(v);
  if (c && c.schl === schl && c.nachher === nachher) return c.erg;
  const erg = klassifiziere(v.vorher, v.zug, nachher, iv, ina);
  if (erg?.besser) {
    const m = legaleZuege(v.vorher).find(x => x.von === erg.besser.von && x.nach === erg.besser.nach);
    erg.besserText = m ? notation(v.vorher, m) : '';
  }
  einordnungen.set(v, { schl, nachher, erg });
  return erg;
}

const marke = e => `<span class="marke-klein m-${e.art}" title="${ARTEN[e.art].name}${e.besserText ? ' · besser: ' + e.besserText : ''}">${ARTEN[e.art].zeichen}</span>`;

function zeichneAnalyse() {
  const an = engineSichtbar();
  const b = an ? bewertungVon(angezeigt()) : null;
  if (an) zeigeBalken(b);
  zeichneZugliste(an);
  zeichneUeberlagerung(an, b);
  zeichneZugInfo(an, b);
}

let listeAlt = '';
function zeichneZugliste(an) {
  const liste = $('#zugliste');
  let html;
  if (!verlauf.length) html = '<li class="leer-hinweis">Noch kein Zug. Tipp: Ta1 sieht über die Naht h8.</li>';
  else {
    const aktiv = aktuellerIndex() - 1;
    const zug = k => {
      const v = verlauf[k], e = an ? einordnung(k) : null;
      return `<span class="zug${v.zug.ueberNaht ? ' naht' : ''}${k === aktiv ? ' aktiv' : ''}" data-k="${k}">${v.text}${e ? marke(e) : ''}</span>`;
    };
    const z = [];
    for (let k = 0; k < verlauf.length; k += 2) z.push(`<li>${zug(k)}${verlauf[k + 1] ? zug(k + 1) : ''}</li>`);
    html = z.join('');
  }
  if (html === listeAlt) return;
  const unten = liste.scrollTop + liste.clientHeight >= liste.scrollHeight - 30;
  liste.innerHTML = listeAlt = html;
  const a = ansicht != null && liste.querySelector('.aktiv');
  if (a) {
    // gezeigten Zug sichtbar halten
    if (a.offsetTop < liste.scrollTop || a.offsetTop > liste.scrollTop + liste.clientHeight - 30) liste.scrollTop = a.offsetTop - liste.clientHeight / 2;
  } else if (unten) liste.scrollTop = liste.scrollHeight;
}

// Pfeil für den besten Zug, Marke am letzten Zug, Krone für den Sieger — als SVG über dem Brett.
function zeichneUeberlagerung(an, b) {
  brettEl.querySelector('.ueberlagerung')?.remove();
  const z0 = brettEl.children[1]?.getBoundingClientRect();
  if (!z0?.width) return;
  const basis = brettEl.getBoundingClientRect(), spalten = 8 + 2 * geister;
  const w = z0.width, h = z0.height, x0 = z0.left - basis.left, y0 = z0.top - basis.top;
  // Punkt (X, Y) der Überlagerung → Anzeige-Spalte und Mittelpunkt
  const ort = (X, Y) => { const c = gedreht ? 7 + geister - X : X + geister, r = gedreht ? Y : 7 - Y; return { c, x: x0 + (c + .5) * w, y: y0 + (r + .5) * h }; };
  const feldOrt = i => { const [x, y] = xy(i); return ort(x, y); };
  const teile = [];
  const plakette = (p, art, zeichen, titel) => teile.push(`<g class="marke m-${art}" transform="translate(${p.x + .36 * w} ${p.y - .36 * h})"><title>${esc(titel)}</title><circle r="${.2 * w}"/><text dy=".36em" font-size="${(zeichen.length > 1 && !/\p{Extended_Pictographic}/u.test(zeichen) ? .2 : .24) * w}">${zeichen}</text></g>`);

  const s = angezeigt(), k = aktuellerIndex() - 1;
  if (an && besterAn && b && !b.ende && b.von != null) {
    const m = legaleZuege(s).find(z => z.von === b.von && z.nach === b.nach);
    if (m) {
      const [x, y] = xy(m.von);
      const a = ort(x, y), e = ort(x + m.dx, y + m.dy);
      let ex = e.x, ey = e.y;
      const draussen = e.c < 0 || e.c >= spalten;     // Ziel liegt hinter den sichtbaren Geisterspalten
      if (draussen) {
        const rand = e.c < 0 ? x0 : x0 + spalten * w;
        const s = (rand - a.x) / (e.x - a.x);
        ex = rand; ey = a.y + s * (e.y - a.y);
        const n = feldOrt(m.nach);
        teile.push(`<circle class="pfeil-ziel" cx="${n.x}" cy="${n.y}" r="${.42 * w}" stroke-width="${.08 * w}"/>`);
      }
      const L = Math.hypot(ex - a.x, ey - a.y), dicke = .17 * w, kopf = 2.6 * dicke;
      const k = Math.max(0, (L - (draussen ? 0 : .12 * w) - kopf) / L);
      teile.push(`<line class="pfeil" x1="${a.x}" y1="${a.y}" x2="${a.x + k * (ex - a.x)}" y2="${a.y + k * (ey - a.y)}" stroke-width="${dicke}" marker-end="url(#pfeilspitze)"/>`);
    }
  }
  if (an && k >= 0) {
    const e = einordnung(k);
    if (e) plakette(feldOrt(verlauf[k].zug.nach), e.art, ARTEN[e.art].zeichen, ARTEN[e.art].name + (e.besserText ? ' · besser: ' + e.besserText : ''));
  }
  const ende = ergebnis(s);
  if (ende === 'matt') plakette(feldOrt(koenig(s, gegner(s.amZug))), 'krone', '👑', 'Gewonnen');
  else if (ende) for (const c of ['w', 'b']) plakette(feldOrt(koenig(s, c)), 'remis', '½', 'Remis');
  if (!teile.length) return;
  const W = brettEl.scrollWidth, H = brettEl.scrollHeight;
  brettEl.insertAdjacentHTML('beforeend', `<svg class="ueberlagerung" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" aria-hidden="true">
    <defs><marker id="pfeilspitze" viewBox="0 0 10 10" refX="0" refY="5" markerWidth="2.6" markerHeight="2.6" orient="auto"><path d="M0,0 L10,5 L0,10 z" class="pfeil-kopf"/></marker></defs>
    ${teile.join('')}</svg>`);
}

let infoAlt = { schl: '', text: '' };
function zeichneZugInfo(an, b) {
  const el = $('#zug-info');
  if (!an) { el.innerHTML = ''; return; }
  const teile = [];
  const s = angezeigt(), k = aktuellerIndex() - 1;
  const v = verlauf[k], e = v && einordnung(k);
  if (e) teile.push(`${marke(e)} <b>${v.text}</b> ${ARTEN[e.art].name}${e.besserText ? ` · besser war <b>${e.besserText}</b>` : ''}`);
  if (besterAn && b && !b.ende && b.von != null) {
    const schl = `${b.von}-${b.nach}`;
    if (infoAlt.stellung !== s || infoAlt.schl !== schl) {
      const m = legaleZuege(s).find(z => z.von === b.von && z.nach === b.nach);
      infoAlt = { stellung: s, schl, text: m ? notation(s, m) : '' };
    }
    if (infoAlt.text) teile.push(`Am besten jetzt: <b class="bester-text">${infoAlt.text}</b>`);
  }
  el.innerHTML = teile.join('<span class="trenner">·</span>');
}
addEventListener('resize', () => zeichneAnalyse());

// ── Online-Karte ─────────────────────────────────────────────────────────────
function zeichneOnline() {
  const inhalt = $('#online-inhalt'), st = $('#online-status');
  if (!partie) {
    st.textContent = '';
    inhalt.innerHTML = `<p>Partie anlegen und den Link schicken — wer ihn öffnet, spielt gegen dich, live oder über Tage.</p>
      <div class="knopfreihe"><button class="haupt" data-farbe="w">Ich spiele Weiß</button><button data-farbe="b">Schwarz</button><button data-farbe="zufall">Zufällig</button></div>`;
    inhalt.querySelectorAll('[data-farbe]').forEach(b => b.onclick = () => onlineErstellen(b.dataset.farbe));
    return;
  }
  const z = partie.zeile;
  const link = `${location.origin}${location.pathname}?p=${partie.id}`;
  const wartet = z && !(z.weiss_da && z.schwarz_da);
  const vorbei = partieVorbei();
  // Zurücknahme: offene Anfrage des Gegners, eigene Anfrage, abgelehnt
  const zr = !vorbei && partie.farbe ? z?.zuruecknahme : null;
  const anfrage = !zr ? ''
    : !zr.abgelehnt && zr.von !== partie.farbe ? `<div class="anfrage"><p><b>Dein Gegner möchte einen Zug zurücknehmen.</b></p>
        <div class="knopfreihe"><button class="haupt" data-a="zr-ja">Erlauben</button><button data-a="zr-nein">Ablehnen</button></div></div>`
    : !zr.abgelehnt ? '<p class="leise">Zurücknahme angefragt, warte auf deinen Gegner …</p>'
    : zr.von === partie.farbe ? '<p class="leise">Dein Gegner hat die Zurücknahme abgelehnt.</p>' : '';
  st.innerHTML = partie.laedt ? 'verbinde …'
    : partie.farbe ? `<span class="punkt${partie.gegnerDa ? ' an' : ''}"></span>Gegner ${partie.gegnerDa ? 'online' : wartet ? 'noch nicht da' : 'gerade nicht da'}`
    : `Zuschauer`;
  inhalt.innerHTML = `
    ${partie.fehler ? `<p class="fehler">⚠ ${esc(partie.fehler)}</p>` : ''}
    ${partie.laedt ? '<p>Verbinde mit der Partie …</p>' : `
    <p>${partie.farbe ? `Du spielst <b>${FARBE[partie.farbe]}</b>.${wartet ? ' Schick deinem Gegner diesen Link:' : ''}` : 'Beide Plätze sind besetzt — du schaust zu.'}</p>
    ${wartet && partie.farbe ? `<div class="link-zeile"><input readonly value="${esc(link)}" aria-label="Link zur Partie"><button class="haupt" data-a="kopieren">Kopieren</button></div>` : ''}`}
    ${anfrage}
    <div class="knopfreihe">
      ${vorbei && z && !analysebrett ? '<button class="haupt" data-a="analyse">Partie analysieren</button>' : ''}
      ${zurueckBittenMoeglich() ? '<button data-a="zr-bitten">Zug zurücknehmen</button>' : ''}
      ${partie.farbe && z && !vorbei ? '<button data-a="aufgeben">Aufgeben</button>' : ''}
      ${!wartet && z ? '<button data-a="kopieren">Link kopieren</button>' : ''}
      <button data-a="lokal">Lokal spielen</button>
    </div>`;
  inhalt.querySelectorAll('[data-a=kopieren]').forEach(b => b.onclick = async () => {
    try { await navigator.clipboard.writeText(link); b.textContent = 'Kopiert ✓'; }
    catch { inhalt.querySelector('input')?.select(); }
  });
  inhalt.querySelector('[data-a=aufgeben]')?.addEventListener('click', async () => {
    if (!confirm('Wirklich aufgeben?')) return;
    try { await online.aufgeben(partie); await neuLaden(); } catch (err) { partie.fehler = err.message; zeichne(); }
  });
  inhalt.querySelector('[data-a=lokal]').onclick = lokalSpielen;
  inhalt.querySelector('[data-a=analyse]')?.addEventListener('click', analyseOeffnen);
  inhalt.querySelector('[data-a=zr-bitten]')?.addEventListener('click', zurueckBitten);
  inhalt.querySelectorAll('[data-a=zr-ja], [data-a=zr-nein]').forEach(b => b.onclick = async () => {
    try { await online.zurueckAntworten(partie, b.dataset.a === 'zr-ja'); partie.fehler = null; await neuLaden(); }
    catch (err) { partie.fehler = err.message; zeichne(); }
  });
}

// Online darf man bitten, wenn man schon gezogen hat und keine Anfrage offen ist
function zurueckBittenMoeglich() {
  const z = partie?.zeile;
  if (!z || !partie.farbe || analysebrett || partieVorbei()) return false;
  if (z.zuruecknahme && !z.zuruecknahme.abgelehnt) return false;
  return z.zuege.length >= (partie.farbe === 'w' ? 1 : 2);
}
async function zurueckBitten() {
  try { await online.zurueckBitten(partie); partie.fehler = null; await neuLaden(); }
  catch (err) { partie.fehler = err.message; zeichne(); }
}

// ── Online: Partie anlegen, beitreten, Züge übernehmen ───────────────────────
// Stellung aus der Zugliste neu aufbauen (Züge als { v, n, u? }).
function spieleNach(zuege, n = MOEBIUS, start = NORMAL) {
  let s = startStellung(n, start);
  const v = [];
  for (const z of zuege) {
    // Rochade steht als „König auf Turmfeld“; alte Partien haben noch das Königsziel (g/c)
    const l = legaleZuege(s);
    const m = l.find(x => x.von === z.v && x.nach === z.n) || l.find(x => x.von === z.v && x.ziel === z.n);
    if (!m) break;
    const um = z.u || 'q';
    v.push({ vorher: s, zug: m, text: notation(s, m, um) });
    s = ziehe(s, m, um);
  }
  stellung = s; verlauf = v; auswahl = null;
}

function uebernimm(zeile) {
  if (!partie) return;
  const alt = partie.zeile;
  partie.zeile = zeile;
  // Anfrage des Gegners zur Zurücknahme: kurz klingeln
  const zr = zeile.zuruecknahme;
  if (zr && !zr.abgelehnt && zr.von !== partie.farbe && partie.farbe && JSON.stringify(zr) !== JSON.stringify(alt?.zuruecknahme)) ton('schach');
  if (analysebrett) { analysebrett.neu = zeile; zeichneOnline(); return; }
  const vorher = verlauf.length;
  if (zeile.zuege.length !== vorher || !gleich(stellung.naht, zeile.naht || MOEBIUS) || stellung.start !== (zeile.start ?? NORMAL)) {
    spieleNach(zeile.zuege, zeile.naht || MOEBIUS, zeile.start ?? NORMAL);
    const l = verlauf.at(-1)?.zug;
    if (verlauf.length > vorher && l) ton(ergebnis(stellung) ? 'ende' : imSchach(stellung) ? 'schach' : l.schlag != null ? 'schlag' : 'zug');
    if (ansicht != null && ansicht >= verlauf.length) ansicht = null;   // nach einer Zurücknahme
  }
  zeichne();
}

async function neuLaden() {
  if (!partie) return;
  try { uebernimm(await online.lade(partie.id)); partie.fehler = null; }
  catch (err) { partie.fehler = err.message; }
  zeichne();
}

async function onlineStarten(id) {
  kiStoppen(); ki = null; kiInfo = ''; analysebrett = null; ansicht = null;
  partie?.abmelden?.();
  partie = { id, farbe: null, gegnerDa: false, laedt: true };
  zeichne();
  try {
    await ladeOnline();
    Object.assign(partie, await online.beitrete(id));
    gedreht = partie.farbe === 'b';
    const zeile = await online.lade(id);
    partie.laedt = false;
    verlauf = []; stellung = startStellung(zeile.naht || MOEBIUS, zeile.start ?? NORMAL);
    uebernimm(zeile);
    partie.abmelden = await online.beobachte(partie, uebernimm, da => { if (partie) { partie.gegnerDa = da; zeichneOnline(); } });
  } catch (err) {
    partie.laedt = false;
    partie.fehler = err.message;
  }
  zeichne();
}

async function onlineErstellen(wahl) {
  const farbe = wahl === 'zufall' ? (Math.random() < 0.5 ? 'w' : 'b') : wahl;
  try {
    await ladeOnline();
    const p = await online.erstelle(farbe, naht, startNr);
    history.replaceState(null, '', `?p=${p.id}`);
    await onlineStarten(p.id);
  } catch (err) {
    $('#online-inhalt').insertAdjacentHTML('afterbegin', `<p class="fehler">⚠ ${esc(err.message)}</p>`);
  }
}

function lokalSpielen() {
  partie?.abmelden?.();
  partie = null; analysebrett = null; ansicht = null;
  history.replaceState(null, '', location.pathname);
  stellung = startStellung(naht, startNr); verlauf = []; auswahl = null; gedreht = false;
  zeichne();
}

// ── Züge ─────────────────────────────────────────────────────────────────────
function umwandlungWaehlen(farbe) {
  const d = $('#umwandlung');
  const wahl = $('#umwandlung-wahl');
  wahl.innerHTML = ['q', 'r', 'b', 'n'].map(t => `<button data-t="${t}"><img src="${bild({ c: farbe, t })}" alt="${t}"></button>`).join('');
  return new Promise(ok => {
    wahl.querySelectorAll('button').forEach(b => b.onclick = () => { d.close(); ok(b.dataset.t); });
    d.oncancel = e => { e.preventDefault(); };
    d.showModal();
  });
}

// Zug auf dem gezeigten Brett. Im Rückblick: derselbe Zug wie in der Partie spult
// vor, ein anderer öffnet das Analysebrett und spielt ihn dort ab dieser Stellung.
async function zugAmBrett(zug) {
  const s = angezeigt();
  const um = zug.umwandlung ? await umwandlungWaehlen(s.brett[zug.von].c) : 'q';
  if (ansicht != null) {
    const danach = verlauf[ansicht + 1]?.vorher ?? stellung;
    if (schluessel(ziehe(s, zug, um)) === schluessel(danach)) { blaettern(ansicht + 1); return; }
    if (!analysebrett) {
      if (!analyseErlaubt()) { partieHinweis = 'Das Analysebrett gibt es online erst nach dem Ende der Partie.'; auswahl = null; zeichne(); return; }
      analyseOeffnen();
    }
    stellung = verlauf[ansicht].vorher;     // ab hier neue Fortsetzung im Analysebrett
    verlauf = verlauf.slice(0, ansicht);
    ansicht = null;
  }
  await fuehreAus(zug, um);
}

async function fuehreAus(zug, um) {
  const text = notation(stellung, zug, um);
  const nr = verlauf.length;
  verlauf.push({ vorher: stellung, zug, text });
  stellung = ziehe(stellung, zug, um);
  auswahl = null;
  const e = ergebnis(stellung);
  ton(e ? 'ende' : imSchach(stellung) ? 'schach' : zug.schlag != null ? 'schlag' : 'zug');
  zeichne();
  kiZiehen();
  if (partie && !analysebrett) {
    // Ende gleich mitschicken: Matt gewinnt, wer gezogen hat
    const erg = e === 'matt' ? (stellung.amZug === 'w' ? '0-1' : '1-0') : e ? '½-½' : null;
    const grund = { matt: 'Matt', patt: 'Patt', 50: '50 Züge', material: 'zu wenig Material' }[e] || null;
    try { await online.sende(partie, nr, { v: zug.von, n: zug.nach, ...(zug.umwandlung ? { u: um } : {}) }, erg, grund); partie.fehler = null; }
    catch (err) { partie.fehler = `Zug nicht gespeichert: ${err.message}`; await neuLaden(); }
  }
}

function waehle(i) {
  if (!amBrettZiehen()) return;
  const s = angezeigt();
  if (auswahl != null) {
    const l = legaleZuege(s, auswahl);
    const zug = l.find(m => m.nach === i) || l.find(m => m.rochade && m.ziel === i);
    if (zug) return zugAmBrett(zug);
  }
  const f = s.brett[i];
  auswahl = f && f.c === s.amZug && i !== auswahl ? i : null;
  zeichne();
}

// Klicken oder Ziehen (Pointer Events: Maus und Finger)
let zieht = null;   // { i, x, y, bild, bewegt }
brettEl.addEventListener('pointerdown', e => {
  const feld = e.target.closest('.feld');
  if (!feld) return;
  const i = Number(feld.dataset.i);
  const s = angezeigt();
  const f = s.brett[i];
  if (f && f.c === s.amZug && amBrettZiehen()) {
    auswahl = i; zeichne();
    const img = document.createElement('img');
    img.src = bild(f);
    Object.assign(img.style, { position: 'fixed', pointerEvents: 'none', width: 'var(--feld)', height: 'var(--feld)', zIndex: 10, display: 'none', transform: 'translate(-50%, -50%)' });
    document.body.append(img);
    zieht = { i, x: e.clientX, y: e.clientY, bild: img, bewegt: false };
  } else waehle(i);
});
addEventListener('pointermove', e => {
  if (!zieht) return;
  if (!zieht.bewegt && Math.hypot(e.clientX - zieht.x, e.clientY - zieht.y) > 6) { zieht.bewegt = true; zieht.bild.style.display = 'block'; }
  if (zieht.bewegt) { zieht.bild.style.left = e.clientX + 'px'; zieht.bild.style.top = e.clientY + 'px'; }
});
addEventListener('pointerup', e => {
  if (!zieht) return;
  const { bewegt, bild: img } = zieht;
  img.remove(); zieht = null;
  if (!bewegt) return;
  const feld = document.elementFromPoint(e.clientX, e.clientY)?.closest('.feld');
  if (feld) waehle(Number(feld.dataset.i));
});

// ── Knöpfe ───────────────────────────────────────────────────────────────────
$('#neu').onclick = () => { kiStoppen(); if (ki) ki.pause = false; kiInfo = ''; stellung = startStellung(naht, startNr); verlauf = []; auswahl = null; ansicht = null; zeichne(); kiZiehen(); };
$('#zurueck').onclick = () => {
  if (partie && !analysebrett) { if (zurueckBittenMoeglich()) zurueckBitten(); return; }   // online: Gegner fragen
  kiStoppen();
  ansicht = null; partieHinweis = '';
  let v = verlauf.pop();
  if (!v) return;
  stellung = v.vorher;
  // gegen den Computer bis zum eigenen Zug zurück (seine Antwort und den eigenen Zug);
  // Bot gegen Bot hält an, damit man sich die Stellung ansehen kann
  if (!analysebrett && ki?.farbe === 'beide') ki.pause = true;
  else if (!analysebrett && ki && stellung.amZug === ki.farbe && verlauf.length) { v = verlauf.pop(); stellung = v.vorher; }
  auswahl = null; zeichne();
  kiZiehen();
};
$('#drehen').onclick = () => { gedreht = !gedreht; zeichne(); };
$('#geister').onclick = e => { geister = geister ? 0 : 2; e.currentTarget.setAttribute('aria-pressed', String(!!geister)); zeichne(); };
$('#bester').setAttribute('aria-pressed', String(besterAn));
$('#bester').onclick = e => {
  besterAn = !besterAn;
  localStorage.setItem('moebius-schach:bester', besterAn ? 'an' : 'aus');
  e.currentTarget.setAttribute('aria-pressed', String(besterAn));
  zeichneAnalyse();
};
$('#bewertung').setAttribute('aria-pressed', String(bewertungAn));
$('#bewertung').onclick = e => {
  bewertungAn = !bewertungAn;
  localStorage.setItem('moebius-schach:bewertung', bewertungAn ? 'an' : 'aus');
  e.currentTarget.setAttribute('aria-pressed', String(bewertungAn));
  zeichne();
};
$('#ton').onclick = e => { tonAn = !tonAn; e.currentTarget.setAttribute('aria-pressed', String(tonAn)); };
addEventListener('keydown', e => {
  if (e.target.closest?.('input, textarea, select') || e.altKey || document.querySelector('dialog[open]')) return;   // Eingaben und Regler behalten ihre Tasten
  const k = aktuellerIndex();
  const nav = { ArrowLeft: k - 1, ArrowRight: k + 1, ArrowUp: 0, Home: 0, ArrowDown: verlauf.length, End: verlauf.length }[e.key];
  if (nav != null && !e.ctrlKey && !e.metaKey) { e.preventDefault(); blaettern(nav); return; }
  if (e.key === 'Backspace' || (e.key === 'z' && (e.ctrlKey || e.metaKey))) { e.preventDefault(); $('#zurueck').click(); }
  if (e.key === 'Escape') { auswahl = null; zeichne(); }
});

// Link mit ?p=… öffnet die Online-Partie; beim Zurückkommen in den Tab nachladen.
const code = new URLSearchParams(location.search).get('p');
if (code) onlineStarten(code.toLowerCase()); else zeichne();
document.addEventListener('visibilitychange', () => { if (!document.hidden && partie && !partie.laedt) neuLaden(); });

// 3D-Band nachladen — die Seite läuft auch ohne.
import('./band3d.js')
  .then(m => { band = m.erzeugeBand($('#band'), bild); band.zeige(stellung, verlauf.at(-1)?.zug); })
  .catch(err => { $('#band').innerHTML = `<p class="leise" style="padding:16px">3D-Ansicht nicht verfügbar (${err.message}).</p>`; });
