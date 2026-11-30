// Moteur d'apprentissage (sans affichage) : calendrier, composition des lots,
// choix des exercices, vérification des réponses, série de jours.
// Les règles sont décrites dans conception/modes.md.

import { MOTS } from "./mots.js";
import { etat, prog, progOuNouvelle, enregistrer } from "./store.js";
import { aujourdhui, jourSemaine } from "./jour.js";
import { TABLE_V1 } from "./table-v1.js";

export const INTERVALLES = [1, 7, 30, 90]; // jours, après une réussite au niveau 1, 2, 3, 4
export const NOUVEAUX_PAR_DECOUVERTE = 9;
export const ECART_DECOUVERTE = 3;        // jours minimum entre deux lots de découverte
export const MAX_PROPOSES_DECOUVERTE = 30; // mots proposés au plus à l'étape Découverte

export const THEMES = {
  REL: "Religion", HIS: "Histoire", MYT: "Mythologie & Antiquité", ART: "Arts & architecture",
  MUS: "Musique & spectacle", LIT: "Littérature & langue", PHI: "Philosophie & idées",
  POL: "Politique & droit", SCI: "Sciences & techniques", NAT: "Terre & ciel",
  MED: "Médecine & corps", BOT: "Plantes", ZOO: "Animaux", MAR: "Mer & marine",
  AGR: "Campagne & agriculture", CUI: "Cuisine & table", CAR: "Caractère & comportement",
};

export const parId = new Map(MOTS.map((m) => [m.id, m]));
const parMot = new Map(MOTS.map((m) => [m.m, m]));

/* ─── Outils ─── */

export function melanger(t) {
  const a = [...t];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export function normaliser(s) {
  return (s || "")
    .toLowerCase()
    .normalize("NFD").replace(/[̀-ͯ]/g, "")
    .replace(/[’`]/g, "'")
    .replace(/œ/g, "oe").replace(/æ/g, "ae")
    .replace(/[.!?;:,«»"]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function levenshtein(a, b) {
  const m = a.length, n = b.length;
  if (Math.abs(m - n) > 1) return 2;
  const d = Array.from({ length: m + 1 }, (_, i) => [i]);
  for (let j = 1; j <= n; j++) d[0][j] = j;
  for (let i = 1; i <= m; i++)
    for (let j = 1; j <= n; j++)
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[m][n];
}

/** Indice : la première syllabe (même règle qu'en v1). */
export function premiereSyllabe(mot) {
  const w = mot.toLowerCase();
  const V = "aeéèêëiîïoôuùûüyœ";
  let i = 0;
  while (i < w.length && !V.includes(w[i])) i++;
  while (i < w.length && V.includes(w[i])) i++;
  if (i <= 1) return mot.slice(0, Math.min(2, mot.length));
  return mot.slice(0, i);
}

/* ─── Statut d'un mot ─── */

export function statut(id, j = aujourdhui()) {
  const p = prog(id);
  if (!p || p.vu == null) return "nouveau";
  if (p.acq) return "acquis";
  if (p.due != null && p.due <= j) return "revoir";
  return "encours";
}

export function compteurs(j = aujourdhui()) {
  const c = { nouveau: 0, encours: 0, revoir: 0, acquis: 0, difficiles: 0, favoris: 0, connus: 0 };
  for (const m of MOTS) {
    c[statut(m.id, j)]++;
    const p = prog(m.id);
    if (p?.dif) c.difficiles++;
    if (p?.fav) c.favoris++;
    if (p?.known) c.connus++;
  }
  c.encoursTotal = c.encours + c.revoir;
  return c;
}

/* ─── Calendrier ─── */

function decaler(n) {
  if (n <= 1) return n;
  return Math.max(1, Math.round(n * (0.9 + Math.random() * 0.2)));
}

/** Une réussite. Ne compte qu'une fois par jour et par mot. Renvoie "acquis" si le mot vient d'être acquis. */
export function reussite(id, j = aujourdhui()) {
  const p = progOuNouvelle(id);
  if (p.last === j) return null;
  p.last = j;
  p.consec = 0;
  p.dif = false;
  if (p.lv >= INTERVALLES.length) {
    p.acq = true;
    p.due = null;
    enregistrer();
    return "acquis";
  }
  p.lv = Math.min(INTERVALLES.length, Math.max(1, p.lv) + 1);
  p.due = j + decaler(INTERVALLES[p.lv - 1]);
  enregistrer();
  return "monte";
}

/** Une erreur. Ne compte qu'une fois par jour et par mot (sauf pour un mot acquis raté en Flash). */
export function echec(id, j = aujourdhui()) {
  const p = progOuNouvelle(id);
  if (p.last === j && !p.acq) return null;
  p.last = j;
  p.err = (p.err || 0) + 1;
  p.consec = (p.consec || 0) + 1;
  if (p.consec >= 2) p.dif = true;
  if (p.acq) {
    p.acq = false;
    p.lv = 1;
  } else {
    p.lv = Math.max(1, (p.lv || 1) - 2);
  }
  p.due = j + 1;
  enregistrer();
  return "descend";
}

/** Un mot nouveau mémorisé aujourd'hui : niveau 1, revient demain. */
export function marquerAppris(id, j = aujourdhui()) {
  const p = progOuNouvelle(id);
  if (p.vu != null) return;
  p.vu = j;
  p.lv = 1;
  p.due = j + 1;
  p.last = j;
  enregistrer();
}

/** Un mot reconnu dès la découverte : niveau 2, revient dans 7 jours pour vérifier. */
export function marquerDejaConnu(id, j = aujourdhui()) {
  const p = progOuNouvelle(id);
  p.vu = j;
  p.known = true;
  p.lv = 2;
  p.due = j + 7;
  p.last = j;
  enregistrer();
}

export function basculerFavori(id) {
  const p = progOuNouvelle(id);
  p.fav = !p.fav;
  enregistrer();
  return p.fav;
}

export function noterIndice(id) {
  const p = progOuNouvelle(id);
  p.ind = (p.ind || 0) + 1;
  enregistrer();
}

/* ─── Mots liés ─── */

/** Mots liés d'un mot : ceux de la base (fiches) et ceux qui n'y sont pas (simples noms). */
export function motsLies(mot) {
  const noms = new Set(mot.l || []);
  for (const autre of MOTS) if (autre.l && autre.l.includes(mot.m)) noms.add(autre.m);
  noms.delete(mot.m);
  const dansBase = [], horsBase = [];
  for (const n of noms) (parMot.has(n) ? dansBase.push(parMot.get(n)) : horsBase.push(n));
  return { dansBase, horsBase };
}

/** Un mot lié peut être découvert si aucun de ses mots liés n'est en tout début d'apprentissage. */
function peutDecouvrir(mot) {
  for (const lie of motsLies(mot).dansBase) {
    const p = prog(lie.id);
    if (p && p.vu != null && !p.acq && p.lv < 2) return false;
  }
  return true;
}

/** Mots liés déjà bien ancrés (niveau 2 ou plus, ou acquis) : on les compare dans la carte de mémorisation. */
export function liesAComparer(mot) {
  const { dansBase, horsBase } = motsLies(mot);
  const bases = dansBase.filter((l) => {
    const p = prog(l.id);
    return p && p.vu != null && (p.acq || p.lv >= 2);
  });
  return { bases, horsBase };
}

/* ─── Composition des lots ─── */

function motsARevoir(j) {
  return MOTS.filter((m) => {
    const p = prog(m.id);
    return p && p.vu != null && !p.acq && p.due != null && p.due <= j;
  }).sort((a, b) => prog(a.id).due - prog(b.id).due);
}

function restantsJamaisVus() {
  return MOTS.filter((m) => statut(m.id) === "nouveau").length;
}

/**
 * Lot du jour (sans rien modifier).
 * - D'abord les mots à revoir.
 * - Lot de découverte (9 mots nouveaux + 7 à revoir au plus) quand le précédent date d'au moins
 *   3 jours et qu'il reste la place, ou quand il n'y a rien à revoir.
 * - « Encore un lot » : les mots à revoir restants, sinon un lot de découverte.
 */
export function apercuLot(j = aujourdhui(), encore = false) {
  const taille = etat.reglages.lot;
  const aRevoir = motsARevoir(j);
  const dernier = etat.decouverte.dernier;
  const placeDecouverte = taille - NOUVEAUX_PAR_DECOUVERTE;
  const peutNouveaux = restantsJamaisVus() > 0;
  let decouverte;
  if (encore) decouverte = aRevoir.length === 0 && peutNouveaux;
  else
    decouverte =
      peutNouveaux &&
      aRevoir.length <= placeDecouverte &&
      (dernier == null || j - dernier >= ECART_DECOUVERTE || aRevoir.length === 0);
  const revoir = aRevoir.slice(0, decouverte ? placeDecouverte : taille);
  const nouveaux = decouverte ? Math.min(NOUVEAUX_PAR_DECOUVERTE, restantsJamaisVus()) : 0;
  return { revoir: revoir.map((m) => m.id), nouveaux, decouverte };
}

/**
 * Candidats pour la Découverte : jamais vus, au hasard, sans deux mots liés dans le même lot.
 * Les mots déjà rencontrés en v1 passent en premier (ceux « à revoir » en tête).
 */
export function candidatsDecouverte() {
  const jamaisVus = melanger(MOTS.filter((m) => statut(m.id) === "nouveau" && peutDecouvrir(m)));
  const rang = (m) => ({ revoir: 0, vu: 1 }[prog(m.id)?.v1] ?? 2);
  return jamaisVus.sort((a, b) => rang(a) - rang(b)).slice(0, 400);
}

/* ─── Import de la progression v1 ─── */

/**
 * Lit l'export « Exporter la liste de mots » de la v1 (words.json) et complète la progression v2,
 * sans jamais toucher un mot déjà travaillé en v2 :
 * - mot « maîtrisé » en v1 : déjà connu, à vérifier (niveau 2), étalé à 3 vérifications par jour à partir de J+7 ;
 * - autre mot déjà vu en v1 (réussi une ou deux fois, ou « à revoir ») : proposé en premier à la Découverte.
 */
export function importerV1(texte, j = aujourdhui()) {
  let donnees;
  try { donnees = JSON.parse(texte); } catch (e) { throw new Error("Fichier illisible."); }
  if (!Array.isArray(donnees) || !donnees.some((x) => x && x.mot && "status" in x))
    throw new Error("Ce n'est pas l'export « liste de mots » de la v1.");
  const r = { maitrises: 0, vus: 0, ignores: 0, introuvables: [] };
  let rangVerif = 0;
  for (const w of donnees) {
    if (!w || !w.mot || w.isArchived) continue;
    const vu = w.status !== "nouveau" || w.lastSeenDate;
    if (!vu) continue;
    const nom = parMot.has(w.mot) ? w.mot : TABLE_V1[w.mot];
    if (!nom || !parMot.has(nom)) { r.introuvables.push(w.mot); continue; }
    const id = parMot.get(nom).id;
    const p = prog(id);
    if (p && p.vu != null) { r.ignores++; continue; }
    if (w.status === "maîtrisé") {
      const q = progOuNouvelle(id);
      Object.assign(q, { vu: j, known: true, lv: 2, due: j + 7 + Math.floor(rangVerif / 3), last: j, v1: "maitrise" });
      rangVerif++;
      r.maitrises++;
    } else {
      progOuNouvelle(id).v1 = w.status === "à_revoir" ? "revoir" : "vu";
      r.vus++;
    }
  }
  enregistrer();
  return r;
}

export function lieA(mot, autres) {
  const noms = new Set([...(mot.l || [])]);
  return autres.some((a) => noms.has(a.m) || (a.l || []).includes(mot.m));
}

export function lotFaitAujourdhui(j = aujourdhui()) {
  return etat.journal.some((e) => e.type === "lot" && e.j === j);
}

/* ─── Exercices ─── */

/** Phrase à trous : l'exemple, avec le mot (ou sa forme fléchie) remplacé par un trou. */
export function phraseATrous(mot) {
  if (!mot.e) return null;
  const cible = normaliser(mot.m).replace(/-$/, "");
  if (!cible || cible.length < 3) return null;
  const prefixe = cible.includes(" ") ? cible : cible.slice(0, Math.max(4, cible.length - 3));
  const mots = mot.e.split(/(\s+|[.,;:!?«»()])/);
  if (cible.includes(" ")) {
    const idx = normaliser(mot.e).indexOf(cible);
    return idx >= 0 ? { brut: mot.e, plusieurs: true } : null;
  }
  for (let i = 0; i < mots.length; i++) {
    const tok = mots[i];
    const n = normaliser(tok.replace(/^[a-zàâäéèêëïîôöùûüç]+'/i, ""));
    if (n && n.startsWith(prefixe)) {
      const apostrophe = tok.match(/^[a-zàâäéèêëïîôöùûüç]+'/i);
      return {
        avant: mots.slice(0, i).join("") + (apostrophe ? apostrophe[0] : ""),
        apres: mots.slice(i + 1).join(""),
        cache: apostrophe ? tok.slice(apostrophe[0].length) : tok,
      };
    }
  }
  return null;
}

/**
 * Découpe un texte (définition, exemple) en morceaux, en repérant le mot lui-même ou une forme proche
 * (« Surseoir à : … », « … comme le madère » pour madérisé, « l'alise » pour alisier).
 * Sert à cacher le mot quand la définition est la question. Renvoie [{ t, cache }].
 */
export function decouperSansMot(texte, mot) {
  const cible = normaliser(mot.m).replace(/-$/, "");
  const morceaux = (texte || "").split(/([\s.,;:!?«»()\/"=]+)/);
  if (!cible) return [{ t: texte, cache: false }];
  const motsCible = cible.split(" ");
  const elision = /^(?:[ldjmnst]|qu|jusqu|lorsqu|puisqu)'/i;
  const forme = (tok) => normaliser(tok.replace(/[’]/g, "'").replace(elision, ""));
  const correspond = (tok, attendu, dernier) => {
    const f = forme(tok);
    if (!f) return false;
    if (!dernier || attendu.length < 3) return f === attendu;
    const prefixe = attendu.length <= 4 ? attendu : attendu.slice(0, Math.max(4, attendu.length - 3));
    // forme proche (madère pour madérisé) ou mot qui le contient (proclamer pour clamer)
    return f.startsWith(prefixe) || (attendu.length >= 4 && f.includes(attendu));
  };
  const cache = new Array(morceaux.length).fill(false);
  for (let i = 0; i < morceaux.length; i += 2) {
    let k = i, ok = true;
    const indices = [];
    for (let w = 0; w < motsCible.length; w++) {
      if (k >= morceaux.length || !correspond(morceaux[k], motsCible[w], w === motsCible.length - 1)) { ok = false; break; }
      indices.push(k);
      k += 2;
    }
    if (ok) for (let x = indices[0]; x <= indices[indices.length - 1]; x++) cache[x] = true;
  }
  const sortie = [];
  morceaux.forEach((t, i) => {
    if (!t) return;
    if (cache[i] && i % 2 === 0) {
      const el = t.replace(/[’]/g, "'").match(elision);
      if (el) sortie.push({ t: t.slice(0, el[0].length), cache: false });
      sortie.push({ t: el ? t.slice(el[0].length) : t, cache: true });
    } else if (cache[i]) {
      // séparateur à l'intérieur d'une expression cachée : fondu dans le trou
    } else sortie.push({ t, cache: false });
  });
  // regrouper les trous successifs
  return sortie.reduce((acc, m) => {
    if (m.cache && acc.length && acc[acc.length - 1].cache) return acc;
    acc.push(m);
    return acc;
  }, []);
}

/** Exercice d'un mot à revoir, selon son niveau (entrelacement des formes). */
export function choisirExercice(mot) {
  const p = prog(mot.id);
  const lv = p?.lv || 1;
  const choix = ["taper"];
  if (p?.dif || lv <= 1) return "taper";
  const trous = phraseATrous(mot);
  if (trous && !trous.plusieurs) choix.push("trous");
  if (lv >= 3) choix.push("definition");
  const lies = motsLies(mot).dansBase.filter((l) => prog(l.id)?.vu != null);
  if (lies.length) choix.push("lequel", "lequel");
  return choix[Math.floor(Math.random() * choix.length)];
}

/** Choix de l'exercice « Lequel ? » : le mot et ses mots liés de la base. */
export function choixLequel(mot) {
  return melanger([mot, ...motsLies(mot).dansBase]).map((m) => m.m);
}

/**
 * Vérifie une réponse tapée.
 * Renvoie "juste" (exact), "presque" (accent oublié ou une lettre de travers : compte comme juste)
 * ou "faux".
 */
export function verifier(reponse, mot) {
  const brut = (reponse || "").trim().replace(/[’`]/g, "'").replace(/\s+/g, " ");
  if (!brut) return "faux";
  const candidats = [mot.m, ...(mot.v || [])];
  if (mot.t) {
    const pleine = mot.t.replace("___", mot.m).replace(/\bqqn\b|\bqqch\.?|…|\.\.\./g, " ");
    candidats.push(pleine);
  }
  const exacts = candidats.map((c) => c.trim().toLowerCase().replace(/\s+/g, " ").replace(/-$/, ""));
  const b = brut.toLowerCase().replace(/-$/, "");
  if (exacts.includes(b)) return "juste";
  const nb = normaliser(b).replace(/-$/, "");
  for (const c of candidats) {
    const nc = normaliser(c).replace(/-$/, "");
    if (nb === nc) return "presque";
    if (nc.length >= 5 && levenshtein(nb, nc) <= 1) return "presque";
  }
  return "faux";
}

/* ─── Flash ─── */

/** Tirage pondéré parmi les mots déjà vus : ratés ou à revoir ×3, en cours ×2, acquis ×1. */
export function tirageFlash(n, j = aujourdhui()) {
  const vus = MOTS.filter((m) => prog(m.id)?.vu != null);
  const pool = vus.map((m) => {
    const p = prog(m.id);
    let poids = 2;
    if (p.acq) poids = 1;
    if (p.dif || (p.due != null && p.due <= j) || (p.err && p.consec)) poids = 3;
    return { m, cle: Math.pow(Math.random(), 1 / poids) };
  });
  pool.sort((a, b) => b.cle - a.cle);
  return pool.slice(0, n).map((x) => x.m);
}

/** Réponse en Flash : une erreur compte toujours ; une réussite seulement si le mot était à revoir. */
export function reponseFlash(id, su, j = aujourdhui()) {
  const p = prog(id);
  if (!p) return null;
  if (!su) return echec(id, j);
  if (!p.acq && p.due != null && p.due <= j) return reussite(id, j);
  return null;
}

/* ─── Série de jours ─── */

function joursComptesManques(de, a) {
  let n = 0;
  for (let j = de + 1; j < a; j++) if (etat.reglages.jours.includes(jourSemaine(j))) n++;
  return n;
}

/** À la fin d'un lot. Renvoie un message à afficher (joker utilisé, série repartie) ou null. */
export function validerJourSerie(j = aujourdhui()) {
  const s = etat.serie;
  let message = null;
  if (s.dernierJour === j) return null;
  if (s.dernierJour == null) {
    s.n = 1;
  } else {
    const manques = joursComptesManques(s.dernierJour, j);
    if (manques === 0) s.n++;
    else if (s.jokers >= manques) {
      s.jokers -= manques;
      s.n++;
      message = `${manques > 1 ? manques + " jokers utilisés" : "1 joker utilisé"} pour ${manques > 1 ? manques + " jours manqués" : "1 jour manqué"}.`;
    } else {
      message = `Série repartie à 1 (${manques} jour${manques > 1 ? "s" : ""} manqué${manques > 1 ? "s" : ""}).`;
      s.n = 1;
      s.jokers = 0;
    }
  }
  const avant = s.n - 1;
  if (Math.floor(s.n / 15) > Math.floor(avant / 15)) s.jokers = Math.min(5, s.jokers + 1);
  s.max = Math.max(s.max, s.n);
  s.dernierJour = j;
  enregistrer();
  return message;
}

/** Série affichée : 0 si des jours comptés ont été manqués sans assez de jokers. */
export function serieAffichee(j = aujourdhui()) {
  const s = etat.serie;
  if (s.dernierJour == null) return 0;
  const manques = joursComptesManques(s.dernierJour, j);
  return manques > s.jokers ? 0 : s.n;
}
