// Oberfläche: Brett mit Geisterspalten, Züge per Klick oder Ziehen, Partie,
// Umwandlung, Ton, Online-Partien. Die Regeln stehen in regeln.js, das 3D-Band
// in band3d.js, die Verbindung zu Supabase in online.js.

import { startStellung, legaleZuege, ziehe, reduziere, xy, feldName, LINIEN, imSchach, koenig, ergebnis, notation, MOEBIUS, ZYLINDER, wuerfleNaht, istPermutation, gegner } from './regeln.js';
import { ARTEN, klassifiziere, chanceWeiss, endBewertung } from './bewertung.js';

const $ = s => document.querySelector(s);
const brettEl = $('#brett');
const bild = f => `figuren/cburnett/${f.c}${f.t.toUpperCase()}.svg`;

let naht = [...MOEBIUS];       // σ für lokale Partien (online: aus der Partie)
let stellung = startStellung(naht);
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
// Ziehen darf man lokal immer, online nur mit den eigenen Figuren, wenn man dran ist,
// gegen den Computer nur, wenn er nicht dran ist.
const darfZiehen = () => !ergebnis(stellung) && !partie?.zeile?.ergebnis && !partie?.laedt && (!partie || partie.farbe === stellung.amZug)
  && !kiDran() && !denkt;
// Ist der Computer mit dem Zug dran (und nicht angehalten)?
const kiDran = () => !!ki && !ki.pause && (ki.farbe === 'beide' || stellung.amZug === ki.farbe);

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
  const letzter = verlauf.at(-1)?.zug;
  const ziele = auswahl != null ? legaleZuege(stellung, auswahl) : [];
  const ende = ergebnis(stellung);
  const schachK = imSchach(stellung) ? koenig(stellung, stellung.amZug) : -1;
  const teile = [];
  for (let r = 0; r < 8; r++) {
    const Y = coverY(r);
    teile.push(`<div class="beschriftung">${Y + 1}</div>`);
    for (let c = 0; c < spalten; c++) {
      const X = coverX(c);
      const { i, gespiegelt } = reduziere(X, Y, stellung.naht);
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
      const z = ziele.find(m => m.nach === i);
      if (z) { kl.push('ziel'); if (z.schlag != null) kl.push('schlag'); if (z.ueberNaht) kl.push('naht-ziel'); }
      if (i === schachK) kl.push('schach-feld');
      const f = stellung.brett[i];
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

  // Status
  const st = $('#status');
  const wer = stellung.amZug === 'w' ? 'Weiß' : 'Schwarz';
  st.className = 'status' + (ende ? ' ende' : schachK >= 0 ? ' schach' : '');
  const aufgabe = partie?.zeile?.grund === 'Aufgabe' ? partie.zeile.ergebnis : null;
  const amZug = partie?.farbe ? (stellung.amZug === partie.farbe ? `Du bist am Zug (${wer})` : `${wer} am Zug — dein Gegner`)
    : denkt ? `${wer} am Zug — ${ki ? 'Computer' : 'Engine'} denkt …`
    : ki?.farbe === 'beide' ? `${wer} am Zug${ki.pause ? ' — angehalten' : ''}`
    : ki ? `Du bist am Zug (${wer})`
    : `${wer} am Zug`;
  if (aufgabe) st.className = 'status ende';
  st.textContent = aufgabe ? `${aufgabe === '1-0' ? 'Schwarz' : 'Weiß'} hat aufgegeben — ${aufgabe === '1-0' ? 'Weiß' : 'Schwarz'} gewinnt`
    : ende === 'matt' ? `Schachmatt — ${stellung.amZug === 'w' ? 'Schwarz' : 'Weiß'} gewinnt`
    : ende === 'patt' ? 'Patt — remis'
    : ende === '50' ? 'Remis nach 50 Zügen'
    : ende === 'material' ? 'Remis — zu wenig Material'
    : `${amZug}${schachK >= 0 ? ' · Schach!' : ''}`;

  $('#zugzahl').textContent = verlauf.length ? `${verlauf.length} Halbzüge` : '';
  $('#zurueck').disabled = !verlauf.length || !!partie;
  $('#neu').disabled = !!partie;
  $('#bewertung').disabled = !!partie;
  zeichneKI();
  zeichneOnline();
  zeichneNaht();
  analysiere();
  if (gleich(stellung.naht, MOEBIUS)) band?.zeige(stellung, letzter);
}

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
  const gesperrt = !!partie;
  feld.disabled = gesperrt;
  $('#naht-knoepfe').querySelectorAll('button').forEach(b => { b.disabled = gesperrt; });
  $('#naht-hinweis').textContent = gesperrt ? 'Online gilt die Naht der Partie.' : verlauf.length ? 'Eine neue Naht startet eine neue Partie.' : '';
  $('#band-karte').hidden = !gleich(p, MOEBIUS);
}
function setzeNaht(neu) {
  if (partie || !istPermutation(neu)) return;
  if (verlauf.length && !confirm('Neue Naht — die laufende Partie wird neu gestartet. Weiter?')) { zeichne(); return; }
  naht = [...neu];
  $('#naht-feld').classList.remove('falsch');
  kiStoppen();
  stellung = startStellung(naht); verlauf = []; auswahl = null;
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

// ── Gegen den Computer (engine.js, im Hintergrund über engine-worker.js) ─────
// Stärke = Suchtiefe in Halbzügen (1–4 leicht, ab etwa 16 stark, ab 22 langsam).
const zahlAus = (k, def, lo, hi) => { const v = Number(localStorage.getItem(k)); return v >= lo && v <= hi ? v : def; };
let kiTiefe = zahlAus('moebius-schach:ki-tiefe', 12, 1, 30);
let rechner = null, kiNr = 0;

let kiInfo = '';               // Tiefe und Bewertung des letzten Engine-Zugs

function zeichneKI() {
  const inhalt = $('#ki-inhalt'), st = $('#ki-status');
  $('#ki-tiefe').disabled = !!partie;
  if (partie) { st.textContent = ''; inhalt.innerHTML = '<p class="leise">Während einer Online-Partie aus.</p>'; return; }
  st.textContent = denkt ? 'denkt …' : '';
  const info = kiInfo ? ` <span class="leise">${esc(kiInfo)}</span>` : '';
  const einZug = text => `<button data-a="ein-zug"${denkt || kiDran() || ergebnis(stellung) ? ' disabled' : ''}>${text}</button>`;
  inhalt.innerHTML = !ki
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
  ki = { farbe: wahl === 'beide' ? 'beide' : gegner(wahl), pause: false };
  kiInfo = '';
  stellung = startStellung(naht); verlauf = []; auswahl = null; gedreht = wahl === 'b';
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
  if (partie || denkt || ergebnis(stellung)) return;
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

function analysiere() {
  const aus = !bewertungAn || !!partie;
  $('#balken-spalte').hidden = aus;
  $('#balken-tiefe').disabled = aus;
  $('#bester').disabled = aus;
  if (aus) { analyseStoppen(); analyseFuer = null; }
  else if (analyseFuer !== stellung) { analyseFuer = stellung; analyseStoppen(); starteAnalyse(stellung); }
  zeichneAnalyse();
}

// Rechnet die Stellung bis zur Balken-Tiefe; jede fertige Tiefe landet in analysen.
// Was schon tiefer bekannt ist (z. B. nach „Zug zurück“), wird nicht überschrieben.
function starteAnalyse(ziel) {
  if (endBewertung(ziel)) return;
  const da = analysen.get(ziel);
  if (da?.fertig && (da.tiefe >= balkenTiefe || da.matt)) return;
  const nr = analyseNr;
  try { analyst ||= new Worker(new URL('./engine-worker.js', import.meta.url), { type: 'module' }); }
  catch { return; }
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
  };
  analyst.onerror = ev => { ev.preventDefault(); analyst = null; analyseLaeuft = false; };
  analyst.postMessage({ stellung: ziel, geschichte: verlauf.map(v => v.vorher), stufe: { tiefe: balkenTiefe, zeit: 600000, analyse: true }, fortschritt: true });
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
  const an = bewertungAn && !partie;
  const b = an ? bewertungVon(stellung) : null;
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
    const zug = k => {
      const v = verlauf[k], e = an ? einordnung(k) : null;
      return `<span class="zug${v.zug.ueberNaht ? ' naht' : ''}">${v.text}${e ? marke(e) : ''}</span>`;
    };
    const z = [];
    for (let k = 0; k < verlauf.length; k += 2) z.push(`<li>${zug(k)}${verlauf[k + 1] ? zug(k + 1) : ''}</li>`);
    html = z.join('');
  }
  if (html === listeAlt) return;
  const unten = liste.scrollTop + liste.clientHeight >= liste.scrollHeight - 30;
  liste.innerHTML = listeAlt = html;
  if (unten) liste.scrollTop = liste.scrollHeight;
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

  if (an && besterAn && b && !b.ende && b.von != null) {
    const m = legaleZuege(stellung).find(z => z.von === b.von && z.nach === b.nach);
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
  if (an && verlauf.length) {
    const e = einordnung(verlauf.length - 1);
    if (e) plakette(feldOrt(verlauf.at(-1).zug.nach), e.art, ARTEN[e.art].zeichen, ARTEN[e.art].name + (e.besserText ? ' · besser: ' + e.besserText : ''));
  }
  const ende = ergebnis(stellung);
  if (ende === 'matt') plakette(feldOrt(koenig(stellung, gegner(stellung.amZug))), 'krone', '👑', 'Gewonnen');
  else if (ende) for (const c of ['w', 'b']) plakette(feldOrt(koenig(stellung, c)), 'remis', '½', 'Remis');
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
  const v = verlauf.at(-1), e = v && einordnung(verlauf.length - 1);
  if (e) teile.push(`${marke(e)} <b>${v.text}</b> ${ARTEN[e.art].name}${e.besserText ? ` · besser war <b>${e.besserText}</b>` : ''}`);
  if (besterAn && b && !b.ende && b.von != null) {
    const schl = `${b.von}-${b.nach}`;
    if (infoAlt.stellung !== stellung || infoAlt.schl !== schl) {
      const m = legaleZuege(stellung).find(z => z.von === b.von && z.nach === b.nach);
      infoAlt = { stellung, schl, text: m ? notation(stellung, m) : '' };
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
  const vorbei = z?.ergebnis || ergebnis(stellung);
  st.innerHTML = partie.laedt ? 'verbinde …'
    : partie.farbe ? `<span class="punkt${partie.gegnerDa ? ' an' : ''}"></span>Gegner ${partie.gegnerDa ? 'online' : wartet ? 'noch nicht da' : 'gerade nicht da'}`
    : `Zuschauer`;
  inhalt.innerHTML = `
    ${partie.fehler ? `<p class="fehler">⚠ ${esc(partie.fehler)}</p>` : ''}
    ${partie.laedt ? '<p>Verbinde mit der Partie …</p>' : `
    <p>${partie.farbe ? `Du spielst <b>${FARBE[partie.farbe]}</b>.${wartet ? ' Schick deinem Gegner diesen Link:' : ''}` : 'Beide Plätze sind besetzt — du schaust zu.'}</p>
    ${wartet && partie.farbe ? `<div class="link-zeile"><input readonly value="${esc(link)}" aria-label="Link zur Partie"><button class="haupt" data-a="kopieren">Kopieren</button></div>` : ''}`}
    <div class="knopfreihe">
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
}

// ── Online: Partie anlegen, beitreten, Züge übernehmen ───────────────────────
// Stellung aus der Zugliste neu aufbauen (Züge als { v, n, u? }).
function spieleNach(zuege, n = MOEBIUS) {
  let s = startStellung(n);
  const v = [];
  for (const z of zuege) {
    const m = legaleZuege(s).find(x => x.von === z.v && x.nach === z.n);
    if (!m) break;
    const um = z.u || 'q';
    v.push({ vorher: s, zug: m, text: notation(s, m, um) });
    s = ziehe(s, m, um);
  }
  stellung = s; verlauf = v; auswahl = null;
}

function uebernimm(zeile) {
  if (!partie) return;
  const vorher = verlauf.length;
  partie.zeile = zeile;
  if (zeile.zuege.length !== vorher || !gleich(stellung.naht, zeile.naht || MOEBIUS)) {
    spieleNach(zeile.zuege, zeile.naht || MOEBIUS);
    const l = verlauf.at(-1)?.zug;
    if (verlauf.length > vorher && l) ton(ergebnis(stellung) ? 'ende' : imSchach(stellung) ? 'schach' : l.schlag != null ? 'schlag' : 'zug');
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
  kiStoppen(); ki = null; kiInfo = '';
  partie?.abmelden?.();
  partie = { id, farbe: null, gegnerDa: false, laedt: true };
  zeichne();
  try {
    await ladeOnline();
    Object.assign(partie, await online.beitrete(id));
    gedreht = partie.farbe === 'b';
    const zeile = await online.lade(id);
    partie.laedt = false;
    verlauf = []; stellung = startStellung(zeile.naht || MOEBIUS);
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
    const p = await online.erstelle(farbe, naht);
    history.replaceState(null, '', `?p=${p.id}`);
    await onlineStarten(p.id);
  } catch (err) {
    $('#online-inhalt').insertAdjacentHTML('afterbegin', `<p class="fehler">⚠ ${esc(err.message)}</p>`);
  }
}

function lokalSpielen() {
  partie?.abmelden?.();
  partie = null;
  history.replaceState(null, '', location.pathname);
  stellung = startStellung(naht); verlauf = []; auswahl = null; gedreht = false;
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

async function ziehen(zug) {
  const um = zug.umwandlung ? await umwandlungWaehlen(stellung.brett[zug.von].c) : 'q';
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
  if (partie) {
    // Ende gleich mitschicken: Matt gewinnt, wer gezogen hat
    const erg = e === 'matt' ? (stellung.amZug === 'w' ? '0-1' : '1-0') : e ? '½-½' : null;
    const grund = { matt: 'Matt', patt: 'Patt', 50: '50 Züge', material: 'zu wenig Material' }[e] || null;
    try { await online.sende(partie, nr, { v: zug.von, n: zug.nach, ...(zug.umwandlung ? { u: um } : {}) }, erg, grund); partie.fehler = null; }
    catch (err) { partie.fehler = `Zug nicht gespeichert: ${err.message}`; await neuLaden(); }
  }
}

function waehle(i) {
  if (!darfZiehen()) return;
  if (auswahl != null) {
    const zug = legaleZuege(stellung, auswahl).find(m => m.nach === i);
    if (zug) return ziehen(zug);
  }
  const f = stellung.brett[i];
  auswahl = f && f.c === stellung.amZug && i !== auswahl ? i : null;
  zeichne();
}

// Klicken oder Ziehen (Pointer Events: Maus und Finger)
let zieht = null;   // { i, x, y, bild, bewegt }
brettEl.addEventListener('pointerdown', e => {
  const feld = e.target.closest('.feld');
  if (!feld) return;
  const i = Number(feld.dataset.i);
  const f = stellung.brett[i];
  if (f && f.c === stellung.amZug && darfZiehen()) {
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
$('#neu').onclick = () => { kiStoppen(); if (ki) ki.pause = false; kiInfo = ''; stellung = startStellung(naht); verlauf = []; auswahl = null; zeichne(); kiZiehen(); };
$('#zurueck').onclick = () => {
  kiStoppen();
  let v = verlauf.pop();
  if (!v) return;
  stellung = v.vorher;
  // gegen den Computer bis zum eigenen Zug zurück (seine Antwort und den eigenen Zug);
  // Bot gegen Bot hält an, damit man sich die Stellung ansehen kann
  if (ki?.farbe === 'beide') ki.pause = true;
  else if (ki && stellung.amZug === ki.farbe && verlauf.length) { v = verlauf.pop(); stellung = v.vorher; }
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
