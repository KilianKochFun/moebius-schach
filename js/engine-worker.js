// Die Engine rechnet in einem eigenen Thread, damit die Seite nicht hängt.
import { besterZug } from './engine.js';

onmessage = ({ data }) => {
  try { postMessage({ ergebnis: besterZug(data.stellung, data.geschichte, data.stufe) }); }
  catch (err) { postMessage({ fehler: err.message }); }
};
