// Sons synthétisés (Web Audio) : aucun fichier à charger.
import { etat } from "./store.js";

let ctx = null;

function contexte() {
  if (!ctx) {
    const C = window.AudioContext || window.webkitAudioContext;
    if (!C) return null;
    ctx = new C();
  }
  if (ctx.state === "suspended") ctx.resume();
  return ctx;
}

function note(freq, debut, duree, type = "sine", volume = 0.18) {
  const c = contexte();
  if (!c) return;
  const o = c.createOscillator();
  const g = c.createGain();
  o.type = type;
  o.frequency.value = freq;
  const t = c.currentTime + debut;
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(volume, t + 0.01);
  g.gain.exponentialRampToValueAtTime(0.001, t + duree);
  o.connect(g).connect(c.destination);
  o.start(t);
  o.stop(t + duree + 0.02);
}

export function son(nom) {
  if (!etat.reglages.sons) return;
  try {
    if (nom === "juste") { note(660, 0, 0.12); note(880, 0.09, 0.18); }
    else if (nom === "faux") { note(220, 0, 0.22, "triangle", 0.16); }
    else if (nom === "fin") { [523, 659, 784, 1047].forEach((f, i) => note(f, i * 0.1, 0.25)); }
  } catch (e) { /* le son n'est pas indispensable */ }
}

/** iOS n'autorise le son qu'après un premier toucher : on prépare le contexte à ce moment-là. */
export function debloquerSon() {
  contexte();
}
