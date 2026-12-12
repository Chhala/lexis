// Moteur d'apprentissage (sans affichage) : calendrier, composition des lots,
// choix des exercices, vérification des réponses, série de jours.
// Les règles sont décrites dans conception/modes.md.

import { MOTS } from "./mots.js";
import { etat, prog, progOuNouvelle, enregistrer } from "./store.js";
import { aujourdhui, jourSemaine, dateLisible } from "./jour.js";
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
  if (p.consec >= 2) { p.dif = true; p.etaitDif = true; }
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

const cacheFamille = new Map();
/**
 * La définition contient un mot de la même famille (« Du musée » pour muséal, « Terme d'une corrélation »
 * pour corrélat). Une fois masqué, il ne reste presque plus d'indice : on ne pose donc jamais cette
 * définition en question, on montre le mot et on demande la définition.
 */
export function definitionDeFamille(mot) {
  if (cacheFamille.has(mot.id)) return cacheFamille.get(mot.id);
  const formes = [mot.m, ...(mot.v || [])].map((f) => normaliser(f).replace(/-$/, ""));
  const r = decouperSansMot(mot.d, mot).some((p) => p.cache && !formes.includes(normaliser(p.t).replace(/-$/, "")));
  cacheFamille.set(mot.id, r);
  return r;
}

/** Exercice d'un mot à revoir, selon son niveau (entrelacement des formes). */
export function choisirExercice(mot) {
  if (definitionDeFamille(mot)) return "definition";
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
export function verifier(reponse, mot, autres = []) {
  const brut = (reponse || "").trim().replace(/[’`]/g, "'").replace(/\s+/g, " ");
  if (!brut) return "faux";
  const candidats = [mot.m, ...(mot.v || []), ...autres];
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

/* ─── Série de jours ─── (règles : conception/recompenses.md) */

export const JOKERS_MAX = 3;
export const JOURS_PAR_JOKER = 5; // un joker par semaine complète de série

function estCompte(j) {
  return etat.reglages.jours.includes(jourSemaine(j));
}

const semaineDe = (j) => Math.floor((j + 3) / 7); // semaines du lundi au dimanche

function joursLot() {
  return new Set(etat.journal.filter((e) => e.type === "lot").map((e) => e.j));
}

export function jourDepuisISO(iso) {
  const [a, m, d] = String(iso || "").slice(0, 10).split("-").map(Number);
  if (!a || !m || !d) return null;
  return Math.round(Date.UTC(a, m - 1, d) / 864e5);
}

/** Le joker offert au départ (une seule fois). */
export function offrirJokerDeDepart() {
  const s = etat.serie;
  if (s.offert) return;
  s.offert = true;
  s.jokers = Math.min(JOKERS_MAX, (s.jokers || 0) + 1);
  enregistrer();
}

const nomJour = (j) => dateLisible(j, { weekday: "long", day: "numeric", month: "long" });

/**
 * Jours comptés manqués depuis le dernier lot (aujourd'hui exclu : il est encore temps).
 * Chacun consomme un joker ; sans assez de jokers, la série repart de zéro.
 * Le message est gardé pour l'accueil.
 */
export function reconcilierSerie(j = aujourdhui()) {
  const s = etat.serie;
  if (s.dernierJour == null) return;
  const depuis = Math.max(s.dernierJour, s.couvert ?? -Infinity);
  const manques = [];
  for (let d = depuis + 1; d < j; d++) if (estCompte(d)) manques.push(d);
  if (!manques.length) return;
  s.jokersUtilises ||= [];
  s.manques ||= [];
  if (s.n > 0 && s.jokers >= manques.length) {
    s.jokers -= manques.length;
    s.jokersUtilises.push(...manques);
    s.message = manques.length === 1
      ? `🛡 Un joker a protégé ta série : ${nomJour(manques[0])} manqué.`
      : `🛡 ${manques.length} jokers ont protégé ta série (${manques.map((d) => nomJour(d)).join(", ")}).`;
  } else {
    s.manques.push(...manques);
    if (s.n > 0) s.message = `Ta série de ${s.n} jour${s.n > 1 ? "s" : ""} s'est arrêtée (${manques.length} jour${manques.length > 1 ? "s" : ""} manqué${manques.length > 1 ? "s" : ""}). Elle repart au prochain lot.`;
    s.n = 0;
  }
  s.couvert = j - 1;
  enregistrer();
}

/** À la fin d'un lot. Renvoie les messages à afficher (joker gagné…). */
export function validerJourSerie(j = aujourdhui(), { encore = false } = {}) {
  const s = etat.serie;
  const messages = [];
  reconcilierSerie(j);
  if (s.dernierJour !== j) {
    s.n = (s.n || 0) + 1;
    s.dernierJour = j;
    s.max = Math.max(s.max || 0, s.n);
    if (s.n % JOURS_PAR_JOKER === 0 && s.jokers < JOKERS_MAX) {
      s.jokers++;
      messages.push(`🛡 +1 joker : ${s.n} jours de série.`);
    }
  }
  if (encore && s.bonusSemaine !== semaineDe(j) && s.jokers < JOKERS_MAX) {
    s.jokers++;
    s.bonusSemaine = semaineDe(j);
    messages.push("🛡 +1 joker pour ce lot en plus (un par semaine).");
  }
  enregistrer();
  return messages;
}

export function serieAffichee() {
  return etat.serie.n || 0;
}

export function prochainJoker() {
  const s = etat.serie;
  if (s.jokers >= JOKERS_MAX) return null;
  return JOURS_PAR_JOKER - ((s.n || 0) % JOURS_PAR_JOKER);
}

/** Les 4 dernières semaines (du lundi), pour le panneau de la flamme. */
export function calendrierSerie(j = aujourdhui(), semaines = 4) {
  const s = etat.serie;
  const lundi = j - ((jourSemaine(j) + 6) % 7) - 7 * (semaines - 1);
  const lots = joursLot();
  const jokers = new Set(s.jokersUtilises || []);
  const manques = new Set(s.manques || []);
  const jours = [];
  for (let d = lundi; d < lundi + 7 * semaines; d++) {
    let etatJour = "";
    if (d > j) etatJour = "futur";
    else if (lots.has(d)) etatJour = "fait";
    else if (s.v1Jusqu != null && d <= s.v1Jusqu && estCompte(d)) etatJour = "v1";
    else if (jokers.has(d)) etatJour = "joker";
    else if (manques.has(d)) etatJour = "manque";
    jours.push({ d, etat: etatJour, compte: estCompte(d), aujourdhui: d === j });
  }
  return jours;
}

/**
 * Reprend la série de la v1 (fichier « Exporter ma progression ») :
 * série et meilleure série de la v1, puis les lots faits depuis en v2 la prolongent.
 */
export function importerSerieV1(donnees, j = aujourdhui()) {
  const r = donnees?.settings;
  if (!r || r.currentStreak == null) throw new Error("Ce n'est pas l'export « Exporter ma progression » de la v1.");
  const fin = jourDepuisISO(r.lastLearningDate);
  if (fin == null) throw new Error("Date du dernier apprentissage introuvable dans le fichier.");
  const s = etat.serie;
  const jokersV2 = s.jokers || 0;
  Object.assign(s, {
    n: r.currentStreak || 0,
    max: Math.max(r.longestStreak || 0, r.currentStreak || 0, s.max || 0),
    dernierJour: fin, couvert: fin, v1Jusqu: fin,
    jokers: Math.min(JOKERS_MAX, Math.max(jokersV2, r.jokers || 0)),
    jokersUtilises: [], manques: [],
  });
  // les lots faits en v2 après le dernier jour de la v1 prolongent la série
  for (const d of [...joursLot()].filter((d) => d > fin).sort((a, b) => a - b)) validerJourSerie(d);
  s.message = null;
  reconcilierSerie(j);
  s.max = Math.max(s.max, s.n);
  enregistrer();
  return { serieV1: r.currentStreak || 0, meilleureV1: r.longestStreak || 0, serie: s.n, jokers: s.jokers };
}

/* ─── Badges ─── */

const nbAncres = () => Object.values(etat.mots).filter((p) => p.vu != null && (p.acq || p.lv >= 4)).length;
const nbAcquis = () => Object.values(etat.mots).filter((p) => p.acq).length;
const FAM_ANCRES = "Mots ancrés (retrouvés après un mois)";
const FAM_ACQUIS = "Mots acquis (retrouvés après 3 mois)";
const serieMax = () => etat.serie.max || 0;

export const BADGES = [
  { id: "serie7", fam: "Régularité", ic: "🌱", nom: "Motivé", desc: "7 jours de série", but: 7, val: serieMax },
  { id: "serie30", fam: "Régularité", ic: "🔥", nom: "Persévérant", desc: "30 jours de série", but: 30, val: serieMax },
  { id: "serie100", fam: "Régularité", ic: "⚡", nom: "Acharné", desc: "100 jours de série", but: 100, val: serieMax },
  { id: "serie365", fam: "Régularité", ic: "🏆", nom: "Résolu", desc: "365 jours de série", but: 365, val: serieMax },
  { id: "ancre25", fam: FAM_ANCRES, ic: "⚓", nom: "Premiers ancrages", desc: "25 mots ancrés", but: 25, val: nbAncres },
  { id: "ancre100", fam: FAM_ANCRES, ic: "📖", nom: "Lettré", desc: "100 mots ancrés", but: 100, val: nbAncres },
  { id: "ancre250", fam: FAM_ANCRES, ic: "🔬", nom: "Savant", desc: "250 mots ancrés", but: 250, val: nbAncres },
  { id: "ancre500", fam: FAM_ANCRES, ic: "💎", nom: "Érudit", desc: "500 mots ancrés", but: 500, val: nbAncres },
  { id: "ancre1000", fam: FAM_ANCRES, ic: "🏛", nom: "Docte", desc: "1 000 mots ancrés", but: 1000, val: nbAncres },
  { id: "acquis50", fam: FAM_ACQUIS, ic: "🌿", nom: "Racines", desc: "50 mots acquis", but: 50, val: nbAcquis },
  { id: "acquis250", fam: FAM_ACQUIS, ic: "🌳", nom: "Tronc", desc: "250 mots acquis", but: 250, val: nbAcquis },
  { id: "acquis1000", fam: FAM_ACQUIS, ic: "🍂", nom: "Ramure", desc: "1 000 mots acquis", but: 1000, val: nbAcquis },
  { id: "lexicologue", fam: FAM_ACQUIS, ic: "👑", nom: "Lexicologue", desc: "tous les mots acquis", but: MOTS.length, val: nbAcquis },
  { id: "redemption", fam: "Ténacité", ic: "⚔️", nom: "Rédemption", desc: "un mot difficile finit par être acquis", but: 1,
    val: () => Object.values(etat.mots).filter((p) => p.acq && p.etaitDif).length },
  { id: "relache10", fam: "Ténacité", ic: "🎯", nom: "Sans relâche", desc: "10 lots de découverte", but: 10,
    val: () => etat.journal.filter((e) => e.type === "lot" && (e.nouveaux || e.connus)).length },
];

/** Accorde les badges atteints ; renvoie ceux qui viennent d'être gagnés. */
export function verifierBadges(j = aujourdhui()) {
  etat.badges ||= {};
  const nouveaux = [];
  for (const b of BADGES) {
    if (etat.badges[b.id] == null && b.val() >= b.but) {
      etat.badges[b.id] = j;
      nouveaux.push(b);
    }
  }
  if (nouveaux.length) enregistrer();
  return nouveaux;
}
