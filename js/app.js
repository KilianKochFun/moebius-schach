// Oberfläche: Brett mit Geisterspalten, Züge per Klick oder Ziehen, Partie,
// Umwandlung, Ton, Online-Partien. Die Regeln stehen in regeln.js, das 3D-Band
// in band3d.js, die Verbindung zu Supabase in online.js.

import { startStellung, legaleZuege, ziehe, reduziere, xy, feldName, LINIEN, imSchach, koenig, ergebnis, notation } from './regeln.js';

const $ = s => document.querySelector(s);
const brettEl = $('#brett');
const bild = f => `figuren/cburnett/${f.c}${f.t.toUpperCase()}.svg`;

let stellung = startStellung();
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
// Ziehen darf man lokal immer, online nur mit den eigenen Figuren, wenn man dran ist.
const darfZiehen = () => !ergebnis(stellung) && !partie?.zeile?.ergebnis && !partie?.laedt && (!partie || partie.farbe === stellung.amZug);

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
      const { i, gespiegelt } = reduziere(X, Y);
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
      if (z) { kl.push('ziel'); if (z.schlag != null) kl.push('schlag'); if (z.gespiegelt) kl.push('naht-ziel'); }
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
  const amZug = partie?.farbe ? (stellung.amZug === partie.farbe ? `Du bist am Zug (${wer})` : `${wer} am Zug — dein Gegner`) : `${wer} am Zug`;
  if (aufgabe) st.className = 'status ende';
  st.textContent = aufgabe ? `${aufgabe === '1-0' ? 'Schwarz' : 'Weiß'} hat aufgegeben — ${aufgabe === '1-0' ? 'Weiß' : 'Schwarz'} gewinnt`
    : ende === 'matt' ? `Schachmatt — ${stellung.amZug === 'w' ? 'Schwarz' : 'Weiß'} gewinnt`
    : ende === 'patt' ? 'Patt — remis'
    : ende === '50' ? 'Remis nach 50 Zügen'
    : ende === 'material' ? 'Remis — zu wenig Material'
    : `${amZug}${schachK >= 0 ? ' · Schach!' : ''}`;

  // Partie
  const liste = $('#zugliste');
  if (!verlauf.length) liste.innerHTML = '<li class="leer-hinweis">Noch kein Zug. Tipp: Ta1 sieht über die Naht h8.</li>';
  else {
    const z = [];
    for (let k = 0; k < verlauf.length; k += 2) {
      const a = verlauf[k], b = verlauf[k + 1];
      const zug = v => `<span class="zug${v.zug.gespiegelt ? ' naht' : ''}">${v.text}</span>`;
      z.push(`<li>${zug(a)}${b ? zug(b) : ''}</li>`);
    }
    liste.innerHTML = z.join('');
    liste.scrollTop = liste.scrollHeight;
  }
  $('#zugzahl').textContent = verlauf.length ? `${verlauf.length} Halbzüge` : '';
  $('#zurueck').disabled = !verlauf.length || !!partie;
  $('#neu').disabled = !!partie;
  zeichneOnline();
  band?.zeige(stellung, letzter);
}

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
function spieleNach(zuege) {
  let s = startStellung();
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
  if (zeile.zuege.length !== vorher) {
    spieleNach(zeile.zuege);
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
  partie?.abmelden?.();
  partie = { id, farbe: null, gegnerDa: false, laedt: true };
  zeichne();
  try {
    await ladeOnline();
    Object.assign(partie, await online.beitrete(id));
    gedreht = partie.farbe === 'b';
    const zeile = await online.lade(id);
    partie.laedt = false;
    verlauf = []; stellung = startStellung();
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
    const p = await online.erstelle(farbe);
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
  stellung = startStellung(); verlauf = []; auswahl = null; gedreht = false;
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
  const text = notation(stellung, zug, um);
  const nr = verlauf.length;
  verlauf.push({ vorher: stellung, zug, text });
  stellung = ziehe(stellung, zug, um);
  auswahl = null;
  const e = ergebnis(stellung);
  ton(e ? 'ende' : imSchach(stellung) ? 'schach' : zug.schlag != null ? 'schlag' : 'zug');
  zeichne();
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
$('#neu').onclick = () => { stellung = startStellung(); verlauf = []; auswahl = null; zeichne(); };
$('#zurueck').onclick = () => { const v = verlauf.pop(); if (v) { stellung = v.vorher; auswahl = null; zeichne(); } };
$('#drehen').onclick = () => { gedreht = !gedreht; zeichne(); };
$('#geister').onclick = e => { geister = geister ? 0 : 2; e.currentTarget.setAttribute('aria-pressed', String(!!geister)); zeichne(); };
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
