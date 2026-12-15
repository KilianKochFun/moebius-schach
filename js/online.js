// Online-Partien über Supabase (Projekt der Lernseite), ohne Login.
//
// Eine Partie ist eine Zeile in schach_partien (Züge als JSON-Liste). Jeder
// Spieler hat einen geheimen Schlüssel im localStorage; geschrieben wird nur
// über die Funktionen schach_neu / schach_beitreten / schach_ziehen /
// schach_aufgeben (supabase/migrations). Live-Updates per Realtime
// (Postgres-Änderungen) und Anwesenheit (Presence) auf einem Kanal je Partie.

let clientPromise = null;
function client() {
  clientPromise ||= Promise.all([import('https://esm.sh/@supabase/supabase-js@2'), import('./config.js')])
    .then(([m, c]) => m.createClient(c.SUPABASE_URL, c.SUPABASE_ANON_KEY, { auth: { persistSession: false, autoRefreshToken: false } }));
  return clientPromise;
}

const ZEICHEN = 'abcdefghjkmnpqrstuvwxyz23456789';
const zufall = n => [...crypto.getRandomValues(new Uint8Array(n))];
export const neuerCode = () => zufall(8).map(b => ZEICHEN[b % ZEICHEN.length]).join('');
const neuerSchluessel = () => zufall(24).map(b => b.toString(16).padStart(2, '0')).join('');
const SPEICHER = id => `moebius-schach:${id}`;

const pruefe = ({ data, error }) => { if (error) throw new Error(error.message); return data; };

export async function erstelle(farbe, naht, start = 518) {
  const sb = await client();
  const id = neuerCode(), token = neuerSchluessel();
  pruefe(await sb.rpc('schach_neu', { p_id: id, p_token: token, p_farbe: farbe, p_naht: naht, p_start: start }));
  localStorage.setItem(SPEICHER(id), token);
  return { id, token, farbe };
}

// Beitreten (oder wieder einsteigen): Farbe 'w' / 'b', oder null = zuschauen.
export async function beitrete(id) {
  const sb = await client();
  let token = localStorage.getItem(SPEICHER(id));
  if (!token) { token = neuerSchluessel(); }
  const farbe = pruefe(await sb.rpc('schach_beitreten', { p_id: id, p_token: token }));
  if (farbe) localStorage.setItem(SPEICHER(id), token);
  return { id, token: farbe ? token : null, farbe };
}

export async function lade(id) {
  const sb = await client();
  const zeile = pruefe(await sb.from('schach_partien').select('*').eq('id', id).maybeSingle());
  if (!zeile) throw new Error('Diese Partie gibt es nicht');
  return zeile;
}

export async function sende(p, nr, zug, ergebnis = null, grund = null) {
  const sb = await client();
  pruefe(await sb.rpc('schach_ziehen', { p_id: p.id, p_token: p.token, p_nr: nr, p_zug: zug, p_ergebnis: ergebnis, p_grund: grund }));
}

export async function aufgeben(p) {
  const sb = await client();
  pruefe(await sb.rpc('schach_aufgeben', { p_id: p.id, p_token: p.token }));
}

// Zug zurücknehmen: bitten (der Gegner sieht die Anfrage live) und antworten.
export async function zurueckBitten(p) {
  const sb = await client();
  pruefe(await sb.rpc('schach_zurueck_bitten', { p_id: p.id, p_token: p.token }));
}

export async function zurueckAntworten(p, ja) {
  const sb = await client();
  pruefe(await sb.rpc('schach_zurueck_antworten', { p_id: p.id, p_token: p.token, p_ja: ja }));
}

// Live: beiAenderung(zeile) bei jedem Zug, beiAnwesenheit(gegnerDa) wenn der
// Gegner kommt oder geht. Gibt eine Funktion zum Abmelden zurück.
export async function beobachte(p, beiAenderung, beiAnwesenheit) {
  const sb = await client();
  const ich = p.farbe || 'zuschauer-' + neuerCode();
  const gegner = p.farbe === 'w' ? 'b' : p.farbe === 'b' ? 'w' : null;
  const kanal = sb.channel(`moebius-${p.id}`, { config: { presence: { key: ich } } });
  kanal.on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'schach_partien', filter: `id=eq.${p.id}` },
    nachricht => beiAenderung(nachricht.new));
  kanal.on('presence', { event: 'sync' }, () => {
    const da = Object.keys(kanal.presenceState());
    beiAnwesenheit(gegner ? da.includes(gegner) : da.filter(k => k === 'w' || k === 'b').length);
  });
  kanal.subscribe(status => { if (status === 'SUBSCRIBED') kanal.track({ farbe: p.farbe, seit: Date.now() }); });
  return () => sb.removeChannel(kanal);
}
