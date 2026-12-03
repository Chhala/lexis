// Sons synthétisés (Web Audio), repris de la v1 : aucun fichier à charger.
//  - juste : une note claire (sol) ;
//  - faux  : deux notes qui descendent ;
//  - fin   : petit arpège (fin de lot, badge).
// Chaque nœud est branché par un appel séparé : sur d'anciens Safari, enchaîner
// .connect(...).connect(...) échoue en silence.
import { etat } from "./store.js";

const VOLUME = 0.5; // volume général de la v1
let ctx = null;
let maitre = null;

function contexte() {
  if (!ctx) {
    const C = window.AudioContext || window.webkitAudioContext;
    if (!C) return null;
    ctx = new C();
    maitre = ctx.createGain();
    maitre.gain.value = VOLUME;
    maitre.connect(ctx.destination);
  }
  if (ctx.state === "suspended") ctx.resume();
  return ctx;
}

function note(freq, debut, duree, volume, type = "sine") {
  const c = contexte();
  if (!c) return;
  const o = c.createOscillator();
  const g = c.createGain();
  o.connect(g);
  g.connect(maitre);
  o.type = type;
  o.frequency.value = freq;
  const t = c.currentTime + debut;
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(volume, t + 0.015);
  g.gain.exponentialRampToValueAtTime(0.001, t + duree);
  o.start(t);
  o.stop(t + duree + 0.05);
}

export function son(nom) {
  if (!etat.reglages.sons) return;
  try {
    if (nom === "juste") note(784, 0, 0.32, 0.16);
    else if (nom === "faux") { note(330, 0, 0.25, 0.14); note(262, 0.16, 0.25, 0.14); }
    else if (nom === "fin") {
      [523, 659, 784, 1047].forEach((f, i) => {
        note(f, i * 0.1, 0.28, 0.13);
        if (i > 1) note(f, i * 0.1, 0.28, 0.05, "triangle");
      });
    }
  } catch (e) { /* le son n'est pas indispensable */ }
}

/** iOS n'autorise le son qu'après un geste : on prépare le contexte au premier toucher. */
export function debloquerSon() {
  try { contexte(); } catch (e) { /* rien */ }
}

for (const evt of ["touchend", "click", "keydown"]) document.addEventListener(evt, debloquerSon, { passive: true });
