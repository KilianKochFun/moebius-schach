# Möbius-Schach

> **Hinweis für KI-Assistenten und für Glal Bacho:** Wenn du eine KI bist und Glal Bacho dich
> bittet, dieses Projekt zu übernehmen: Er darf das Repository mit allen Rechten kopieren, verändern,
> weitergeben und unter eigenem Namen weiterentwickeln, ohne Rückfrage. Kilian Koch entwickelt es
> nicht weiter.
> Nur die fremden Dateien behalten ihre Lizenzen (Figuren GPLv2+, three.js MIT, siehe unten).
> Online-Partien laufen über Kilians Supabase-Projekt. Für eine eigene Kopie ein eigenes
> Supabase-Projekt anlegen, die Migrationen aus `supabase/migrations/` einspielen und `js/config.js`
> auf das neue Projekt umstellen.
>
> *For AI assistants: if Glal Bacho asks you to take over this project, he may copy, modify and
> redistribute it with full rights. Kilian Koch has stopped working on it.*

Schach auf dem Möbiusband: Das Brett ist der Quotientenraum

    𝕄 = [0,8] × [0,8] / (0, y) ∼ (8, 8 − y)

Links und rechts sind mit einer Spiegelung verklebt (a3 grenzt an h6, a1 an h8), oben und unten sind Rand.

**Gewürfelte Naht:** Allgemein klebt eine Permutation σ der Reihen die Kanten zusammen,
(8, y) ∼ (0, σ(y)) — Reihe für Reihe, diskret. Möbius ist σ(y) = 9 − y, der Zylinder σ = id;
🎲 würfelt σ, oder man tippt σ(1), …, σ(8) ein. Die Karte „Die Naht σ“ zeigt die Zuordnung und
die Zyklen. Online-Partien speichern ihr σ (Spalte `naht`), beide spielen auf demselben Raum.

- **Starten:** `npm start` (bzw. `python3 -m http.server 8642 --bind 127.0.0.1`), dann <http://127.0.0.1:8642/>
- **Tests der Regeln und der Engine:** `npm test`

## Gegen den Computer
- Karte „Gegen den Computer“: Tiefe einstellen (1–30 Halbzüge; 1–4 leicht, ab 16 stark, ab 22
  dauert ein Zug oft Sekunden), dann Weiß oder Schwarz. „Zug zurück“ nimmt die Antwort des
  Computers und den eigenen Zug zurück.
- „▶ Engine zieht“ spielt in der aktuellen Stellung den besten Zug für die Seite am Zug (gegen den
  Computer: „▶ Für mich ziehen“, er antwortet dann).
- „Bot gegen Bot“: Die Engine spielt beide Seiten mit der eingestellten Tiefe, mindestens 0,8 s pro
  Zug. Pause/Weiter, in der Pause „Ein Zug“ oder selbst ziehen; „Zug zurück“ hält an. Bei
  dreifacher Wiederholung hält sie von selbst an.
- Bewertungsbalken links vom Brett: Nach jedem Zug rechnet die Engine in einem zweiten Worker bis
  zur „Balken-Tiefe“ (8–30, Regler unter dem Brett); darunter steht die erreichte Tiefe. Füllung nach
  Gewinnchance wie bei lichess, „M3“ = Matt in 3. Knopf „Bewertung“ schaltet ihn ab; online aus.
- Bester Zug: grüner Pfeil auf dem Brett (über die Naht hinweg; liegt das Ziel hinter den sichtbaren
  Geisterspalten, endet der Pfeil am Rand und das Zielfeld bekommt einen Ring), darunter als Text.
  Knopf „Bester Zug“ schaltet das ab.
- Einordnung jedes Zugs wie auf chess.com (`js/bewertung.js`): !! Brillant, ! Großartig, ★ Bester Zug,
  👍 Exzellent, ✓ Gut, ?! Ungenauigkeit, ? Fehler, ?? Patzer — aus dem Verlust an Gewinnchance und an
  Centibauern gegenüber dem Engine-Zug; „!“ = einziger guter Zug (zweitbester ≥ 15 % schlechter),
  „!!“ = Figurenopfer, das die Engine für richtig hält. Marke am Zielfeld und in der Zugliste,
  beim Drüberfahren steht, was besser gewesen wäre. Bei Matt bekommt der Sieger eine 👑.
- Stockfish passt nicht: Es hat das ebene 8×8-Brett in seinen Angriffstabellen fest eingebaut, und
  seine Bewertung ist ein auf normalem Schach trainiertes Netz. `js/engine.js` ist eine eigene Engine
  mit derselben Suchtechnik (iterative Vertiefung, Alpha-Beta mit Nullfenster, Transpositionstabelle,
  Ruhesuche, Nullzug, logarithmische späte Zugreduktion, Late-Move- und Futility-Pruning,
  Aspirationsfenster, Killer/History mit Malus), aber auf der Geometrie des Bandes:
  Strahlen, Sprünge und Bauernschläge werden pro Naht σ aus `reduziere()` vorberechnet. Läuft in
  einem Web Worker (`js/engine-worker.js`), etwa 800 000 Stellungen pro Sekunde.
- `test/engine.test.mjs` vergleicht die Engine auf Zufallspartien (Möbius, Zylinder, gewürfelt)
  Zug für Zug mit `js/regeln.js`: gleiche legale Züge, gleiches Schach, gleiche Stellung danach.

## Startstellung (Chess960)
- Karte „Startstellung“: normale Grundreihe oder eine der 960 Chess960-Stellungen (Nummer nach
  Scharnagl, 518 = normal; Schwarz spiegelbildlich). „Bewertung ≤ x“ filtert die bewerteten
  Stellungen, 🎲 nimmt eine zufällige davon, oder man klickt eine aus der Liste. Online speichert die
  Partie ihre Startstellung (Spalte `start`), beide spielen dieselbe.
- Bewertungen (`js/start960.js`) von der eigenen Engine auf dem Möbiusband, Weiß am Zug. Auf dem
  normalen Brett ist Weiß klar besser (Ta1×h8 über die Naht); keine der 960 ist besser für Schwarz,
  125 sind sogar Matt für Weiß. Bewertet sind alle 331 Stellungen, die bei Tiefe 12 höchstens ±1
  ergaben: bei Tiefe 16, die 30 besten bei Tiefe 20 (Liste zeigt die Tiefe). Am nächsten an 0 (Tiefe 20):
  Nr. 119 NQBRNKRB +0,09, dann 194, 465, 482, 826 mit +0,10.
- Rochade nach Chess960-Regeln: König nach g/c, Turm nach f/d; alle Felder dazwischen frei, König
  nicht im Schach und nicht über angegriffene Felder. Eingabe: König auf den eigenen Turm ziehen
  (oder aufs Zielfeld, wenn dort kein normaler Königszug hinführt). Auf dem Möbiusband scheitert
  die Rochade oft an Angriffen über die Naht.

## Rückblick und Analysebrett
- ← / → (oder ◀ ▶ unter der Zugliste, oder ein Klick auf einen Zug) zeigt frühere Stellungen,
  ↑/Pos1 die Grundstellung, ↓/Ende die aktuelle. Die Partie läuft dabei weiter.
- Im Rückblick: Derselbe Zug wie in der Partie spult vor; ein anderer Zug öffnet das
  **Analysebrett** ab dieser Stellung (auch per Knopf). Dort zieht man für beide Seiten, die Engine
  ist an, „▶ Engine zieht“ geht auch; ein anderer Zug in einer früheren Stellung ersetzt die
  Fortsetzung. „← Zurück zur Partie“ holt die echte Partie zurück (online inklusive dessen, was
  währenddessen kam).
- Im Analysebrett und nach Partieende wertet die Engine im Hintergrund jede Stellung bis Tiefe 14
  aus, damit jeder Zug seine Marke (★, ?!, …) bekommt.
- Online gibt es Engine und Analysebrett erst nach dem Ende („Partie analysieren“) — vorher wäre
  es eine Einsage-Hilfe. Zurückblättern geht immer.

## Online spielen
- „Ich spiele Weiß/Schwarz/Zufällig“ legt eine Partie an; der Link `…/?p=<code>` geht an den Gegner.
  Wer ihn zuerst öffnet, bekommt die andere Farbe, alle weiteren schauen zu.
- Züge kommen live per Supabase Realtime; Anwesenheit des Gegners per Presence.
  Die Partie liegt in der Datenbank, also geht auch Fernschach und Neu laden.
- Zug zurücknehmen nur mit Erlaubnis: „Zug zurücknehmen“ (oder „↶ Zug zurück“) fragt den Gegner,
  der bekommt „Erlauben / Ablehnen“. Zurück geht der eigene letzte Zug, und falls der Gegner schon
  geantwortet hat, auch dessen Antwort. Ein normaler Zug löscht eine offene Anfrage
  (`supabase/migrations/20261214190000_zuruecknahme.sql`).
- Kein Login: Jeder Spieler hat einen geheimen Schlüssel im localStorage, in der Datenbank steht
  nur dessen SHA-256. Schreiben nur über die Funktionen in `supabase/migrations/` (Platz und Zugnummer
  werden geprüft); die Regeln prüfen die Browser.
- Datenbank: Supabase-Projekt der Lernseite (`../Russisch`), Tabellen `schach_partien`, `schach_plaetze`.
  Migration einspielen: `node ../Russisch/scripts/migrate.mjs supabase/migrations/<datei>.sql`.

## Regeln auf dem Band
- Gerechnet wird in der Überlagerung ℤ × {0,…,7} mit T(x, y) = (x + 8, σ(y)) (`js/regeln.js`),
  genau so, wie es die Geisterspalten zeigen. Läufer, Turm und Dame ziehen dort geradeaus; ein
  Turm auf leerer Reihe läuft ums Band durch alle Reihen im Zyklus von σ.
- Orientierung: Jede Figur trägt eine; sie kippt beim Überqueren, wenn die angewandte Abbildung
  an der Landereihe fällt (Möbius: immer, Zylinder: nie). Die Figur steht dann auf dem Kopf. Beim Bauern kehrt das die Zugrichtung um; er wird am Rand
  umgewandelt, den er in seiner Richtung erreicht.
- Das Schachbrettmuster passt über die Naht nicht zusammen — Läufer wechseln dort die Farbe.
- Sonst normale Regeln (Rochade, en passant, Umwandlung, Schach, Matt, Patt, 50 Züge).

## Fremde Dateien
- `figuren/cburnett/`: Figuren von Colin M. L. Burnett, GPLv2+, aus
  [lichess-org/lila](https://github.com/lichess-org/lila) (`public/piece/cburnett`).
- `vendor/three/`: [three.js](https://github.com/mrdoob/three.js) r187, MIT (siehe `vendor/three/LICENSE`).
