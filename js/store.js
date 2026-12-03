// Données de l'utilisateur, gardées sur l'appareil (localStorage).
// Clé distincte de la v1 (qui utilise IndexedDB « lexisDB ») : les deux versions cohabitent.

const CLE = "lexis2";

const DEFAUT = {
  format: 1,
  reglages: {
    taille: 1,            // 1 | 1.15 | 1.3 | 1.5
    apparence: "auto",    // auto | clair | sombre
    lot: 16,              // taille d'un lot d'Apprentissage
    flash: 10,            // 10 | 15 | 20
    jours: [1, 2, 3, 4, 5], // jours comptés pour la série (0 = dimanche)
    sons: true,
  },
  // Progression par mot (seulement les mots déjà vus) :
  // vu = jour de 1re rencontre, lv = niveau 1-4, due = prochain jour de révision,
  // last = dernier jour où une réponse a compté, err = erreurs, consec = erreurs d'affilée,
  // dif = difficile, acq = acquis (sorti du calendrier), known = déjà connu à la découverte,
  // fav = favori, ind = nombre d'indices utilisés
  mots: {},
  // Série : n jours, max = meilleure série, dernierJour = dernier lot, couvert = jours manqués déjà traités,
  // jokersUtilises / manques = jours (pour le calendrier), v1Jusqu = dernier jour de la série reprise de la v1,
  // offert = joker de départ donné, bonusSemaine = semaine du dernier joker « Encore un lot », message = pour l'accueil
  serie: { n: 0, max: 0, dernierJour: null, jokers: 0, couvert: null, jokersUtilises: [], manques: [], v1Jusqu: null, offert: false, bonusSemaine: null, message: null },
  badges: {}, // id -> jour où il a été gagné
  decouverte: { dernier: null },
  journal: [], // { j, type: "lot" | "flash", nouveaux, revus, reussis, total }
};

function copie(o) {
  return JSON.parse(JSON.stringify(o));
}

function fusion(base, ajout) {
  for (const k of Object.keys(ajout || {})) {
    if (ajout[k] && typeof ajout[k] === "object" && !Array.isArray(ajout[k]) && base[k] && typeof base[k] === "object" && !Array.isArray(base[k])) {
      fusion(base[k], ajout[k]);
    } else {
      base[k] = ajout[k];
    }
  }
  return base;
}

export const etat = charger();

function charger() {
  try {
    const brut = localStorage.getItem(CLE);
    if (brut) return fusion(copie(DEFAUT), JSON.parse(brut));
  } catch (e) {
    console.warn("Lecture des données impossible", e);
  }
  return copie(DEFAUT);
}

export function enregistrer() {
  try {
    localStorage.setItem(CLE, JSON.stringify(etat));
  } catch (e) {
    console.warn("Enregistrement impossible", e);
  }
}

export function prog(id) {
  return etat.mots[id] || null;
}

export function progOuNouvelle(id) {
  if (!etat.mots[id]) etat.mots[id] = { lv: 0, due: null, last: null, err: 0, consec: 0 };
  return etat.mots[id];
}

export function exporter() {
  return JSON.stringify({ app: "lexis", ...etat }, null, 1);
}

export function importer(texte) {
  const donnees = JSON.parse(texte);
  if (donnees.app !== "lexis" || !donnees.mots) throw new Error("Ce fichier n'est pas une sauvegarde de Lexis v2.");
  delete donnees.app;
  for (const k of Object.keys(etat)) delete etat[k];
  Object.assign(etat, fusion(copie(DEFAUT), donnees));
  enregistrer();
}

export function toutEffacer() {
  for (const k of Object.keys(etat)) delete etat[k];
  Object.assign(etat, copie(DEFAUT));
  enregistrer();
}
