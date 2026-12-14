// Die Engine rechnet in einem eigenen Thread, damit die Seite nicht hängt.
// Mit fortschritt: true kommt nach jeder fertigen Tiefe eine Zwischenmeldung
// (für den Bewertungsbalken).
import { besterZug } from './engine.js';

onmessage = ({ data }) => {
  try {
    const beiTiefe = data.fortschritt ? info => postMessage({ zwischen: info }) : null;
    postMessage({ ergebnis: besterZug(data.stellung, data.geschichte, { ...data.stufe, beiTiefe }) });
  } catch (err) { postMessage({ fehler: err.message }); }
};
