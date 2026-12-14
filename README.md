# Möbius-Schach

Schach auf dem Möbiusband: Das Brett ist der Quotientenraum

    𝕄 = [0,8] × [0,8] / (0, y) ∼ (8, 8 − y)

Links und rechts sind mit einer Spiegelung verklebt (a3 grenzt an h6, a1 an h8), oben und unten sind Rand.

- **Starten:** `npm start` (bzw. `python3 -m http.server 8642 --bind 127.0.0.1`), dann <http://127.0.0.1:8642/>
- **Tests der Regeln:** `npm test`

## Online spielen
- „Ich spiele Weiß/Schwarz/Zufällig“ legt eine Partie an; der Link `…/?p=<code>` geht an den Gegner.
  Wer ihn zuerst öffnet, bekommt die andere Farbe, alle weiteren schauen zu.
- Züge kommen live per Supabase Realtime; Anwesenheit des Gegners per Presence.
  Die Partie liegt in der Datenbank, also geht auch Fernschach und Neu laden.
- Kein Login: Jeder Spieler hat einen geheimen Schlüssel im localStorage, in der Datenbank steht
  nur dessen SHA-256. Schreiben nur über die Funktionen in `supabase/migrations/` (Platz und Zugnummer
  werden geprüft); die Regeln prüfen die Browser.
- Datenbank: Supabase-Projekt der Lernseite (`../Russisch`), Tabellen `schach_partien`, `schach_plaetze`.
  Migration einspielen: `node ../Russisch/scripts/migrate.mjs supabase/migrations/<datei>.sql`.

## Regeln auf dem Band
- Gerechnet wird in der universellen Überlagerung ℤ × {0,…,7} mit T(x, y) = (x + 8, 7 − y)
  (`js/regeln.js`). Läufer, Turm und Dame ziehen dort geradeaus; ein Turm auf leerer Reihe
  läuft einmal ums Band (eigene und gespiegelte Reihe).
- Nicht orientierbar: Jede Figur trägt eine Orientierung, die beim Überqueren der Naht kippt
  (sie steht dann auf dem Kopf). Beim Bauern kehrt das die Zugrichtung um; er wird am Rand
  umgewandelt, den er in seiner Richtung erreicht.
- Das Schachbrettmuster passt über die Naht nicht zusammen — Läufer wechseln dort die Farbe.
- Sonst normale Regeln (Rochade, en passant, Umwandlung, Schach, Matt, Patt, 50 Züge).

## Fremde Dateien
- `figuren/cburnett/`: Figuren von Colin M. L. Burnett, GPLv2+, aus
  [lichess-org/lila](https://github.com/lichess-org/lila) (`public/piece/cburnett`).
- `vendor/three/`: [three.js](https://github.com/mrdoob/three.js) r187, MIT (siehe `vendor/three/LICENSE`).
