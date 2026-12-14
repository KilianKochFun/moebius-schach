// Das Brett als echtes Möbiusband in 3D (three.js).
//
// Parametrisierung: u ∈ [0, 2π] läuft einmal ums Band (Linien a…h),
// v ∈ [−w, w] quer dazu (Reihen 1…8):
//     P(u, v) = ((R + v cos(u/2)) cos u, (R + v cos(u/2)) sin u, v sin(u/2)).
// Wegen P(2π, v) = P(0, −v) ist das genau die Verklebung (8, y) ∼ (0, 8 − y).
// Die Textur ist das Brett mit den Figuren, wie es gerade steht.

import * as THREE from 'three';
import { OrbitControls } from '../vendor/three/OrbitControls.js';
import { xy } from './regeln.js';

const R = 2.0, W = 1.5;                 // Radius der Mittellinie, halbe Breite (W < R: keine Selbstdurchdringung)
const PX_LAENGS = 512;                   // Pixel je Feld entlang des Bandes
const PX_QUER = Math.round(PX_LAENGS * (2 * W / 8) / (2 * Math.PI * R / 8));   // gleiches Seitenverhältnis wie auf dem Band

export function erzeugeBand(ziel, bildPfad) {
  const breite = () => ziel.clientWidth || 400, hoehe = () => ziel.clientHeight || 260;
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.setSize(breite(), hoehe());
  ziel.append(renderer.domElement);

  const szene = new THREE.Scene();
  const kamera = new THREE.PerspectiveCamera(38, breite() / hoehe(), 0.1, 100);
  kamera.up.set(0, 0, 1);              // Bandachse = z: Drehen um die Achse des Bandes
  kamera.position.set(0, -8.6, 5.9);
  const steuer = new OrbitControls(kamera, renderer.domElement);
  steuer.enableDamping = true;
  steuer.autoRotate = true;
  steuer.autoRotateSpeed = 1.1;
  steuer.enablePan = false;
  steuer.minDistance = 4; steuer.maxDistance = 14;

  szene.add(new THREE.AmbientLight(0xffffff, 1.1));
  const licht = new THREE.DirectionalLight(0xffffff, 1.6); licht.position.set(3, -4, 6); szene.add(licht);
  const licht2 = new THREE.DirectionalLight(0xffe6c0, .7); licht2.position.set(-4, 3, -3); szene.add(licht2);

  // Textur: 8 × 8 Felder, Reihe 8 oben
  const leinwand = document.createElement('canvas');
  leinwand.width = 8 * PX_LAENGS; leinwand.height = 8 * PX_QUER;
  const ctx = leinwand.getContext('2d');
  const textur = new THREE.CanvasTexture(leinwand);
  textur.colorSpace = THREE.SRGBColorSpace;
  textur.anisotropy = renderer.capabilities.getMaxAnisotropy();

  // Geometrie des Bandes
  const NU = 160, NV = 16;
  const pos = [], uv = [], index = [];
  for (let i = 0; i <= NU; i++) {
    const u = (2 * Math.PI * i) / NU;
    for (let j = 0; j <= NV; j++) {
      const v = -W + (2 * W * j) / NV;
      const r = R + v * Math.cos(u / 2);
      pos.push(r * Math.cos(u), r * Math.sin(u), v * Math.sin(u / 2));
      uv.push(i / NU, j / NV);
    }
  }
  for (let i = 0; i < NU; i++) for (let j = 0; j < NV; j++) {
    const a = i * (NV + 1) + j, b = a + NV + 1;
    index.push(a, b, a + 1, b, b + 1, a + 1);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(index);
  geo.computeVertexNormals();
  const band = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ map: textur, side: THREE.DoubleSide, roughness: .65, metalness: .05 }));
  band.rotation.x = 0;
  szene.add(band);

  // Rand (die offenen Kanten oben/unten) als dünne Linie, damit man sieht: nur EIN Rand
  const randPunkte = [];
  for (let i = 0; i <= 2 * NU; i++) {
    const u = (2 * Math.PI * i) / NU;           // zweimal herum: der Rand des Möbiusbandes ist ein einziger Kreis
    const r = R + W * Math.cos(u / 2);
    randPunkte.push(new THREE.Vector3(r * Math.cos(u), r * Math.sin(u), W * Math.sin(u / 2)));
  }
  const rand = new THREE.Line(new THREE.BufferGeometry().setFromPoints(randPunkte), new THREE.LineBasicMaterial({ color: 0xe0b35a }));
  band.add(rand);

  // Figurenbilder: SVG mit fester Größe laden (Firefox zeichnet SVG ohne width/height nicht auf Canvas)
  const bilder = new Map();
  const ladeBild = pfad => {
    if (bilder.has(pfad)) return bilder.get(pfad);
    const p = fetch(pfad).then(r => r.text()).then(svg => new Promise(ok => {
      // vorhandene width/height im <svg>-Tag ersetzen (doppelte Attribute machen das SVG ungültig)
      const mit = svg.replace(/<svg\b[^>]*>/, tag => tag.replace(/\s(width|height)="[^"]*"/g, '').replace('<svg', '<svg width="256" height="256"'));
      const img = new Image();
      img.onload = () => ok(img);
      img.onerror = () => ok(null);
      img.src = URL.createObjectURL(new Blob([mit], { type: 'image/svg+xml' }));
    })).catch(() => null);
    bilder.set(pfad, p);
    return p;
  };

  let auftrag = 0;
  async function zeige(stellung, letzter) {
    const meiner = ++auftrag;
    const figuren = await Promise.all(stellung.brett.map(f => (f ? ladeBild(bildPfad(f)) : null)));
    if (meiner !== auftrag) return;
    ctx.clearRect(0, 0, leinwand.width, leinwand.height);
    for (let i = 0; i < 64; i++) {
      const [x, y] = xy(i);
      const px = x * PX_LAENGS, py = (7 - y) * PX_QUER;
      ctx.fillStyle = (x + y) % 2 ? '#eed9b6' : '#b07d54';
      ctx.fillRect(px, py, PX_LAENGS, PX_QUER);
      if (letzter && (i === letzter.von || i === letzter.nach)) { ctx.fillStyle = 'rgba(224,179,90,.55)'; ctx.fillRect(px, py, PX_LAENGS, PX_QUER); }
      const f = stellung.brett[i];
      if (!f || !figuren[i]) continue;
      const s = PX_QUER * 0.92;
      ctx.save();
      ctx.translate(px + PX_LAENGS / 2, py + PX_QUER / 2);
      if (f.o < 0) ctx.scale(1, -1);             // über die Naht gezogen: steht auf dem Kopf
      ctx.drawImage(figuren[i], -s / 2, -s / 2, s, s);
      ctx.restore();
    }
    textur.needsUpdate = true;
    ziel.dataset.gezeichnet = String(Number(ziel.dataset.gezeichnet || 0) + 1);   // für Tests
  }

  const groesse = () => { renderer.setSize(breite(), hoehe()); kamera.aspect = breite() / hoehe(); kamera.updateProjectionMatrix(); };
  new ResizeObserver(groesse).observe(ziel);
  renderer.domElement.addEventListener('pointerdown', () => { steuer.autoRotate = false; });
  renderer.setAnimationLoop(() => { steuer.update(); renderer.render(szene, kamera); });
  globalThis.__moebiusBand = { leinwand, renderer };   // zum Nachsehen in der Konsole
  return { zeige };
}
