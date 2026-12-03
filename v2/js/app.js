// Lexis v2 — interface. Le moteur (règles) est dans moteur.js, les données dans store.js.

import { MOTS } from "./mots.js";
import { etat, enregistrer, prog, exporter, importer, toutEffacer } from "./store.js";
import { aujourdhui, dateLisible } from "./jour.js";
import {
  THEMES, parId, melanger, statut, compteurs, apercuLot, candidatsDecouverte, lieA, lotFaitAujourdhui,
  marquerAppris, marquerDejaConnu, reussite, echec, basculerFavori, noterIndice, liesAComparer, motsLies,
  choisirExercice, choixLequel, phraseATrous, verifier, premiereSyllabe, tirageFlash, reponseFlash,
  validerJourSerie, serieAffichee, INTERVALLES, MAX_PROPOSES_DECOUVERTE, NOUVEAUX_PAR_DECOUVERTE, importerV1, decouperSansMot,
  reconcilierSerie, prochainJoker, calendrierSerie, importerSerieV1, offrirJokerDeDepart, verifierBadges,
  BADGES, JOKERS_MAX, JOURS_PAR_JOKER,
} from "./moteur.js";
import { son, debloquerSon } from "./sons.js";

/* ─── Service worker : enregistré tout de suite (avant tout await) ─── */
if ("serviceWorker" in navigator && location.protocol.startsWith("http")) {
  navigator.serviceWorker.register("service-worker.js", { updateViaCache: "none" }).catch((e) => console.warn("Service worker", e));
}

const shell = document.getElementById("shell");
const garde = document.getElementById("garde");
const VERSION = self.LEXIS_VERSION || "?";
const MOTS_TRIES = [...MOTS].sort((a, b) => a.m.localeCompare(b.m, "fr"));

let vue = { nom: "accueil" };
let session = null; // Apprentissage en cours
let flash = null;   // Flash en cours
const liste = { q: "", mode: "mot", themes: new Set(), statut: "tous", fav: false, dif: false, max: 100 };

// Champ de réponse unique, gardé d'une question à l'autre (le clavier de l'iPhone reste ouvert)
const champ = document.createElement("input");
Object.assign(champ, { className: "answer", type: "text", autocomplete: "off", spellcheck: false, enterKeyHint: "done" });
champ.setAttribute("autocorrect", "off");
champ.setAttribute("autocapitalize", "off");
champ.setAttribute("data-gramm", "false");
champ.placeholder = "Tape le mot…";

/* ─── Outils d'affichage ─── */

function esc(s) {
  return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

function classeNature(n) {
  if (/^v\b|^v\./.test(n) || n.startsWith("loc. verb")) return "b-v";
  if (n.startsWith("adj")) return "b-adj";
  if (n.startsWith("loc") || n.startsWith("adv") || n.startsWith("interj") || n.startsWith("préf")) return "b-loc";
  return "";
}
const badge = (m) => `<span class="badge ${classeNature(m.n)}">${esc(m.n)}</span>`;
const themesHtml = (m) => (m.th || []).map((t) => `<span class="theme" title="${esc(THEMES[t] || t)}">${esc(t)}</span>`).join("");
const etoile = (id) => `<button class="star ${prog(id)?.fav ? "on" : ""}" data-a="fav" data-id="${esc(id)}" aria-label="Favori">${prog(id)?.fav ? "★" : "☆"}</button>`;

/** Texte où le mot (ou une forme proche) est remplacé par un trou : quand la définition est la question. */
function sansMot(texte, m) {
  return decouperSansMot(texte, m).map((p) => (p.cache ? "___" : esc(p.t))).join("");
}

function tournureHtml(m, montrerMot = true) {
  if (!m.t) return "";
  const t = esc(m.t).replace("___", montrerMot ? `<em>${esc(m.m)}</em>` : "___");
  return `<div class="turn">Tournure : ${montrerMot ? t : `<em>${t}</em>`}</div>`;
}

function comparaisonHtml(m) {
  const { bases, horsBase } = liesAComparer(m);
  const autres = motsLies(m);
  if (!bases.length && !horsBase.length && !autres.dansBase.length) return "";
  const lignes = [`<b>${esc(m.m)}</b> : ${esc(m.d)}`];
  for (const b of bases) lignes.push(`<b>${esc(b.m)}</b> : ${esc(b.d)}`);
  const restants = [...horsBase, ...autres.dansBase.filter((d) => !bases.includes(d)).map((d) => d.m)];
  if (restants.length) lignes.push(`à ne pas confondre avec : ${restants.map(esc).join(", ")}`);
  return `<div class="cmp"><div class="k">À ne pas confondre</div>${lignes.join("<br>")}</div>`;
}

/** Carte complète d'un mot (mémorisation, correction, fiche). */
function carteMot(m, { alt = false, comparer = false, masques = null } = {}) {
  const zone = (cle, contenu) => {
    if (!masques) return contenu;
    const cache = masques.cache(cle);
    return `<div class="${cache ? "masque" : ""}"><div class="masquable" data-a="devoiler" data-k="${esc(cle)}">${contenu}</div></div>`;
  };
  const p = prog(m.id);
  return `<div class="wcard ${alt ? "alt" : ""}">
    <div class="whead">${zone(m.id + ":mot", `<span class="word">${esc(m.m)}</span>`)}${badge(m)}${p?.dif ? '<span class="badge b-v">difficile</span>' : ""}${etoile(m.id)}</div>
    ${m.p ? zone(m.id + ":mot2", `<div class="pron">se prononce « ${esc(m.p)} »</div>`) : ""}
    ${zone(m.id + ":def", (() => {
      const motCache = masques && masques.cache(m.id + ":mot");
      const txt = (s) => (motCache ? sansMot(s, m) : esc(s));
      return `<div class="def">${txt(m.d)}</div>${tournureHtml(m, !motCache)}${m.e ? `<div class="ex">${txt(m.e)}</div>` : ""}`;
    })())}
    ${m.o ? `<div class="note">${esc(m.o)}</div>` : ""}
    ${m.th ? `<div class="themes">${themesHtml(m)}</div>` : ""}
    ${comparer ? zone(m.id + ":cmp", comparaisonHtml(m)) : ""}
  </div>`;
}

function joursTexte(jours) {
  const noms = ["dimanche", "lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi"];
  const s = [...jours].sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7));
  if (s.length === 7) return "tous les jours";
  if (s.join() === "1,2,3,4,5") return "du lundi au vendredi";
  if (!s.length) return "aucun jour";
  return "le " + s.map((d) => noms[d]).join(", ");
}

let minuterieToast = null;
function toast(msg) {
  document.querySelector(".toast")?.remove();
  const t = document.createElement("div");
  t.className = "toast";
  t.textContent = msg;
  document.body.appendChild(t);
  clearTimeout(minuterieToast);
  minuterieToast = setTimeout(() => t.remove(), 2600);
}

const nf = (n) => n.toLocaleString("fr-FR");

/* ─── Apparence ─── */

function appliquerApparence() {
  const r = etat.reglages;
  const sombre = r.apparence === "sombre" || (r.apparence === "auto" && matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.dataset.theme = sombre ? "dark" : "light";
  document.documentElement.style.setProperty("--scale", r.taille);
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", sombre ? "#16161B" : "#ffffff");
}
matchMedia("(prefers-color-scheme: dark)").addEventListener?.("change", appliquerApparence);

/* ─── Navigation ─── */

function aller(nom, extra = {}) {
  vue = { nom, ...extra };
  rendre();
}

function rendre() {
  const ecrans = { accueil, mots: ecranMots, fiche: ecranFiche, stats: ecranStats, reglages: ecranReglages, appr: ecranAppr, flash: ecranFlash };
  shell.innerHTML = (ecrans[vue.nom] || accueil)();
  apresRendu();
}

function apresRendu() {
  if (vue.nom === "mots") {
    const r = document.getElementById("recherche");
    r?.addEventListener("input", () => { liste.q = r.value; liste.max = 100; majResultats(); });
  }
  if (vue.nom === "appr" && session?.etape === "test") placerChamp();
  if (vue.nom === "flash") brancherBalayage();
}

function nav(actif) {
  const b = (o, label, path) =>
    `<button class="${actif === o ? "on" : ""}" data-a="onglet" data-o="${o}"><svg viewBox="0 0 24 24">${path}</svg>${label}</button>`;
  return `<nav class="nav">
    ${b("accueil", "Accueil", '<path d="M3 11l9-8 9 8v10H3z"/>')}
    ${b("mots", "Mots", '<path d="M4 6h16M4 12h16M4 18h10"/>')}
    ${b("stats", "Stats", '<path d="M5 20V10M12 20V4M19 20v-7"/>')}
    ${b("reglages", "Réglages", '<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M5 19l2-2M17 7l2-2"/>')}
  </nav>`;
}

/* ═══════════════ ACCUEIL ═══════════════ */

function accueil() {
  const j = aujourdhui();
  const c = compteurs(j);
  const fait = lotFaitAujourdhui(j);
  const ap = apercuLot(j, fait);
  const vide = !ap.revoir.length && !ap.nouveaux;
  const bulles = [
    ap.revoir.length ? `<span>${ap.revoir.length} à revoir</span>` : "",
    ap.nouveaux ? `<span>${ap.nouveaux} nouveaux</span>` : "",
  ].join("");
  let hero;
  if (fait) {
    hero = `<div class="k">Apprentissage du jour</div><div class="t">Lot du jour terminé ✓</div>
      ${vide ? "" : `<div class="mix">${bulles}</div>`}
      <div class="days-l">Série comptée ${joursTexte(etat.reglages.jours)}</div>
      ${vide ? "" : `<button class="btn" data-a="commencer" data-encore="1">Encore un lot ?</button>`}`;
  } else if (vide) {
    hero = `<div class="k">Apprentissage du jour</div><div class="t">Rien à revoir aujourd'hui</div>
      <div class="days-l">Série comptée ${joursTexte(etat.reglages.jours)}</div>`;
  } else {
    hero = `<div class="k">Apprentissage du jour</div><div class="mix">${bulles}</div>
      <div class="days-l">Série comptée ${joursTexte(etat.reglages.jours)}</div>
      <button class="btn" data-a="commencer">Commencer</button>`;
  }
  const vus = MOTS.length - c.nouveau;
  const n = etat.reglages.flash;
  const pill = (v) => `<button class="${n === v ? "on" : ""}" data-a="flashN" data-n="${v}">${v}</button>`;
  const stat = (s, label, val, couleur) =>
    `<button class="card stat" data-a="voirStatut" data-s="${s}"><small>${label} ›</small><b style="color:${couleur}">${nf(val)}</b></button>`;
  const serie = serieAffichee(j);
  const flamme = etat.badges?.lexicologue != null ? "👑" : "🔥";
  return `<div class="top"><span class="title">L<em>e</em>xis</span>
      <button class="streak" data-a="panneauSerie" aria-label="Série">${flamme} ${serie}${etat.serie.jokers ? ` <span style="opacity:.75">· 🛡${etat.serie.jokers}</span>` : ""}</button></div>
    <div class="scr">
      ${etat.serie.message ? `<div class="banner banner-x"><span>${esc(etat.serie.message)}</span><button data-a="fermerMessage" aria-label="Fermer">✕</button></div>` : ""}
      <div class="hero">${hero}</div>
      <div class="card mode">
        <div class="ic">⚡</div>
        <div style="flex:1"><b>Flash</b><small>${vus ? "Mots déjà vus, au hasard" : "Après ton premier Apprentissage"}</small>
          <div class="pills">${pill(10)}${pill(15)}${pill(20)}</div></div>
        <button class="chev" data-a="flash" aria-label="Lancer le Flash">›</button>
      </div>
      <div class="h-lbl">Mes mots</div>
      <div class="stats">
        ${stat("acquis", "Acquis", c.acquis, "var(--success)")}
        ${stat("encours", "En cours", c.encoursTotal, "var(--warning)")}
        ${stat("revoir", "À revoir", c.revoir, "var(--danger)")}
        ${stat("difficiles", "Difficiles", c.difficiles, "var(--danger)")}
      </div>
      <p class="small muted center-t" style="margin-top:1rem">${nf(c.nouveau)} mots jamais vus sur ${nf(MOTS.length)}</p>
    </div>
    ${nav("accueil")}`;
}

/* ═══════════════ APPRENTISSAGE ═══════════════ */

function commencer(encore) {
  const j = aujourdhui();
  const ap = apercuLot(j, encore);
  if (!ap.revoir.length && !ap.nouveaux) { toast("Rien à faire pour l'instant."); return; }
  session = {
    j, encore, revoir: ap.revoir, nNouveaux: ap.nouveaux, etape: null,
    dec: { candidats: [], idx: 0, proposes: 0, montre: false, choisis: [], connus: [] },
    memo: { mots: [], masque: "tout", devoiles: new Set() },
    verif: { passe: 1, ordre: [], idx: 0, montre: false },
    test: null, bilan: null,
  };
  if (ap.nouveaux) {
    session.dec.candidats = candidatsDecouverte();
    session.etape = "decouverte";
    avancerDecouverte(true);
  } else preparerMemo();
  aller("appr");
}

function quitterAppr() {
  if (session && session.etape !== "fin" && !confirm("Quitter le lot ? Les réponses déjà données sont enregistrées.")) return;
  session = null;
  garde.blur(); champ.blur();
  aller("accueil");
}

function enteteAppr(tag, progression) {
  return `<div class="top"><span class="tag">${tag}</span><span class="spacer"></span><button class="icon-btn" data-a="quitterAppr" aria-label="Quitter">✕</button></div>
    <div class="prog"><i style="width:${Math.round(Math.min(1, progression) * 100)}%"></i></div>`;
}

function ecranAppr() {
  if (!session) return accueil();
  switch (session.etape) {
    case "decouverte": return ecranDecouverte();
    case "memo": return ecranMemo();
    case "verif": return ecranVerif();
    case "test": return ecranTest();
    case "fin": return ecranFin();
  }
  return accueil();
}

/* ── Étape 1 : Découverte ── */

function avancerDecouverte(premier = false) {
  const d = session.dec;
  if (!premier) { d.idx++; d.proposes++; d.montre = false; }
  while (d.idx < d.candidats.length && lieA(d.candidats[d.idx], d.choisis.map((id) => parId.get(id)))) d.idx++;
  if (d.choisis.length >= session.nNouveaux || d.proposes >= MAX_PROPOSES_DECOUVERTE || d.idx >= d.candidats.length) {
    preparerMemo();
  }
}

function ecranDecouverte() {
  const d = session.dec;
  const m = d.candidats[d.idx];
  return `${enteteAppr("Découverte", d.choisis.length / session.nNouveaux)}
    <div class="scr center">
      <div class="q-lbl center-t">Le connais-tu ?</div>
      <div class="center-t" style="margin:.4rem 0 1.2rem"><div class="word xl">${esc(m.m)}</div>${badge(m)}</div>
      ${d.montre ? `<div class="wcard alt"><div class="small-k" style="color:var(--text-3)">Définition</div>
        <div class="def">${esc(m.d)}</div>${tournureHtml(m)}${m.e ? `<div class="ex">${esc(m.e)}</div>` : ""}</div>` :
        `<p class="center-t muted small">Cherche sa définition dans ta tête, puis découvre-la.</p>`}
      <p class="center-t muted small" style="margin-top:1rem">${d.choisis.length} sur ${session.nNouveaux} mots à apprendre${d.connus.length ? ` · ${d.connus.length} déjà connu${d.connus.length > 1 ? "s" : ""}` : ""}</p>
    </div>
    <div class="bottom">${d.montre
      ? `<div class="btn-row"><button class="btn btn-ko" data-a="decNon">Je ne savais pas</button><button class="btn btn-ok" data-a="decOui">Je savais</button></div>`
      : `<button class="btn btn-p" data-a="decVoir">Voir la définition</button>`}</div>`;
}

/* ── Étape 2 : Mémorisation ── */

function preparerMemo() {
  const difficiles = session.revoir.filter((id) => prog(id)?.dif);
  session.memo.mots = [...session.dec.choisis, ...difficiles];
  if (!session.memo.mots.length) { demarrerTest(); return; }
  session.etape = "memo";
}

function ecranMemo() {
  const mm = session.memo;
  const masques = {
    cache: (cle) => {
      if (mm.devoiles.has(cle)) return false;
      if (cle.endsWith(":cmp")) return mm.masque !== "tout"; // la comparaison contient mots et définitions
      if (mm.masque === "def") return cle.endsWith(":def");
      if (mm.masque === "mot") return cle.endsWith(":mot") || cle.endsWith(":mot2");
      return false;
    },
  };
  const tg = (v, label) => `<button class="${mm.masque === v ? "on" : ""}" data-a="masque" data-m="${v}">${label}</button>`;
  return `${enteteAppr("Mémorisation", 0)}
    <div class="scr">
      <div class="toggles">${tg("tout", "Tout montrer")}${tg("def", "Cacher les définitions")}${tg("mot", "Cacher les mots")}</div>
      ${mm.mots.map((id, i) => carteMot(parId.get(id), { alt: i % 2 === 1, comparer: true, masques })).join("")}
      <p class="small muted center-t">${mm.mots.length} mot${mm.mots.length > 1 ? "s" : ""} à mémoriser</p>
    </div>
    <div class="bottom"><button class="btn btn-p" data-a="pret">Je suis prêt</button></div>`;
}

/* ── Étape 3 : Vérification ── */

function demarrerVerif() {
  session.etape = "verif";
  Object.assign(session.verif, { passe: 1, ordre: melanger(session.memo.mots), idx: 0, montre: false });
}

function ecranVerif() {
  const v = session.verif;
  const m = parId.get(v.ordre[v.idx]);
  const total = v.ordre.length * 2;
  const fait = (v.passe - 1) * v.ordre.length + v.idx;
  const motVisible = v.passe === 1 || v.montre;
  const defVisible = v.passe === 2 || v.montre;
  return `${enteteAppr("Vérification", fait / total)}
    <div class="scr center">
      <div class="q-lbl center-t">Dans un autre ordre · ${v.passe === 1 ? "retrouve la définition" : "retrouve le mot"}</div>
      <div class="wcard center-t" style="padding:1.3rem 1rem">
        <div class="${motVisible ? "" : "masque"}"><div class="masquable" data-a="verifVoir" style="padding:.3rem 0"><div class="word xl">${esc(m.m)}</div></div></div>
        <div style="margin-top:.3rem">${badge(m)}</div>
        <div class="${defVisible ? "" : "masque"}" style="margin-top:1rem"><div class="masquable" data-a="verifVoir" style="padding:.6rem 0"><div class="def">${motVisible ? esc(m.d) : sansMot(m.d, m)}</div></div></div>
      </div>
      <p class="center-t" style="margin-top:.6rem"><button class="link small" data-a="verifPasser">Passer cette étape</button></p>
    </div>
    <div class="bottom">${v.montre
      ? `<div class="btn-row"><button class="btn btn-ko" data-a="verifJuge" data-ok="0">Je ne savais pas</button><button class="btn btn-ok" data-a="verifJuge" data-ok="1">Je savais</button></div>`
      : `<button class="btn btn-p" data-a="verifVoir">Voir</button>`}</div>`;
}

/** Vérification (sans note) : un mot qu'on ne savait pas revient un peu plus loin dans le même passage. */
function verifSuivant(su = true) {
  const v = session.verif;
  if (!su) v.ordre.splice(Math.min(v.idx + 4, v.ordre.length), 0, v.ordre[v.idx]);
  v.idx++; v.montre = false;
  if (v.idx >= v.ordre.length) {
    if (v.passe === 1) { v.passe = 2; v.ordre = melanger(session.memo.mots); v.idx = 0; }
    else { demarrerTest(); }
  }
}

/* ── Étape 4 : Test ── */

function demarrerTest() {
  const j = session.j;
  for (const id of session.dec.choisis) marquerAppris(id, j);
  if (session.dec.choisis.length || session.dec.connus.length) { etat.decouverte.dernier = j; enregistrer(); }
  const file = melanger([
    ...session.revoir.map((id) => ({ id, type: choisirExercice(parId.get(id)), nouveau: false })),
    ...session.dec.choisis.map((id) => ({ id, type: "taper", nouveau: true })),
  ]);
  session.test = { file, pos: 0, premiers: new Map(), indice: false, phase: "question", montre: false, dernier: null, acquis: 0 };
  session.etape = "test";
  if (!file.length) terminerLot();
}

function ecranTest() {
  const t = session.test;
  const item = t.file[t.pos];
  const m = parId.get(item.id);
  const avance = t.premiers.size / new Set(t.file.map((x) => x.id)).size;
  const tete = enteteAppr("Test", avance);
  if (t.phase === "correction") return tete + correctionHtml(m, t.dernier);
  let corps = "", bas = "";
  if (item.type === "taper" || item.type === "trous") {
    if (item.type === "taper") {
      corps = `<div class="q-lbl">Quel est le mot ? ${badge(m)}</div><div class="q">${sansMot(m.d, m)}</div>
        ${m.t ? `<div class="q-sub">Tournure : ${esc(m.t)}</div>` : ""}`;
    } else {
      const tr = phraseATrous(m);
      corps = `<div class="q-lbl">Complète la phrase ${badge(m)}</div><div class="q">${esc(tr.avant)}<span class="trou"></span>${esc(tr.apres)}</div>`;
    }
    // Bouton juste sous le champ : il reste visible au-dessus du clavier
    corps += `<div id="emplacement-champ"></div>
      <div class="hints"><button class="hint" data-a="indice" ${t.indice ? "disabled" : ""}>${t.indice ? "Indice utilisé" : "Indice : 1ʳᵉ syllabe"}</button>
        <button class="btn btn-p btn-court" data-a="valider">Valider</button></div>`;
  } else if (item.type === "definition") {
    corps = `<div class="q-lbl">Retrouve la définition</div>
      <div class="wcard center-t" style="padding:1.3rem 1rem"><div class="word xl">${esc(m.m)}</div><div style="margin-top:.3rem">${badge(m)}</div>
      ${t.montre ? `<div class="def" style="margin-top:1rem">${esc(m.d)}</div>` : ""}</div>
      ${t.montre ? "" : `<p class="muted small center-t">Cherche-la dans ta tête, puis découvre-la.</p>`}`;
    bas = t.montre
      ? `<div class="btn-row"><button class="btn btn-ko" data-a="defJuge" data-ok="0">Je ne savais pas</button><button class="btn btn-ok" data-a="defJuge" data-ok="1">Je savais</button></div>`
      : `<button class="btn btn-p" data-a="defVoir">Voir la définition</button>`;
  } else if (item.type === "lequel") {
    corps = `<div class="q-lbl">Lequel ?</div><div class="q">${sansMot(m.d, m)}</div>
      <div style="margin-top:1rem">${(item.choix ||= choixLequel(m)).map((c) => `<button class="choice" data-a="lequel" data-c="${esc(c)}">${esc(c)}</button>`).join("")}</div>`;
  }
  return `${tete}<div class="scr">${corps}</div>${bas ? `<div class="bottom">${bas}</div>` : ""}`;
}

function placerChamp() {
  const place = document.getElementById("emplacement-champ");
  if (place) place.replaceWith(champ);
}

function correctionHtml(m, d) {
  let vous = `<div class="answer-you vide"></div>`;
  if (d.resultat === "faux") vous = `<div class="answer-you ko"><div class="small-k">Ta réponse</div><s>${esc(d.saisie || "—")}</s></div>`;
  else if (d.resultat === "presque") vous = `<div class="answer-you presque"><div class="small-k">Juste, mais attention à l'orthographe</div>${esc(d.saisie)}</div>`;
  else if (d.resultat === "juste") vous = `<div class="answer-you vide" style="color:var(--success);font-weight:600">✓ Juste${d.indice ? " (avec indice)" : ""}</div>`;
  // « Continuer » juste sous les réponses : visible même si le clavier est resté ouvert
  return `<div class="scr">
      <div class="answer-ok"><div class="small-k">La réponse</div><div class="w">${esc(m.m)}</div></div>
      ${vous}
      <button class="btn btn-p" style="margin-top:.8rem" data-a="continuer">Continuer</button>
      <div style="margin-top:.8rem">${carteMot(m, { alt: true })}</div>
      ${d.revient ? `<div class="info">↻ Ce mot reviendra un peu plus loin dans le lot.</div>` : ""}
      ${d.acquis ? `<div class="info" style="color:var(--success)">★ Mot acquis : il sort du calendrier.</div>` : ""}
    </div>`;
}

/** Enregistre une réponse du test. Seule la 1re réponse d'un mot compte pour le calendrier. */
function noterReponse(item, ok) {
  const t = session.test;
  const premiere = !t.premiers.has(item.id);
  let acquis = false;
  if (premiere) {
    t.premiers.set(item.id, ok);
    if (!item.nouveau) {
      if (ok) acquis = reussite(item.id, session.j) === "acquis";
      else echec(item.id, session.j);
      if (acquis) t.acquis++;
    }
  }
  if (t.indice) noterIndice(item.id);
  let revient = false;
  if (!ok) {
    t.file.splice(Math.min(t.pos + 4, t.file.length), 0, { id: item.id, type: item.type === "definition" ? "definition" : item.type, nouveau: item.nouveau, choix: null });
    revient = true;
  }
  son(ok ? "juste" : "faux");
  return { revient, acquis };
}

function valider() {
  const t = session.test;
  const item = t.file[t.pos];
  const saisie = champ.value.trim();
  if (!saisie) { champ.focus({ preventScroll: true }); return; }
  garde.focus({ preventScroll: true }); // garde le clavier ouvert pendant la correction
  const resultat = verifier(saisie, parId.get(item.id));
  const ok = resultat !== "faux";
  const { revient, acquis } = noterReponse(item, ok);
  t.dernier = { resultat, saisie, revient, acquis, indice: t.indice };
  t.phase = "correction";
  correctionDepuis = Date.now();
  rendre();
}

function continuer() {
  const t = session.test;
  t.pos++;
  t.phase = "question"; t.montre = false; t.indice = false; t.dernier = null;
  champ.value = "";
  if (t.pos >= t.file.length) { garde.blur(); terminerLot(); rendre(); return; }
  const suivant = t.file[t.pos];
  rendre();
  if (suivant.type === "taper" || suivant.type === "trous") champ.focus({ preventScroll: true });
  else garde.blur();
}

function terminerLot() {
  const s = session;
  const t = s.test || { premiers: new Map(), acquis: 0 };
  const revusOk = s.revoir.filter((id) => t.premiers.get(id) === true).length;
  const rates = [...t.premiers].filter(([, ok]) => !ok).map(([id]) => id);
  etat.journal.push({ j: s.j, type: "lot", nouveaux: s.dec.choisis.length, connus: s.dec.connus.length, revus: s.revoir.length, reussis: revusOk });
  const messages = validerJourSerie(s.j, { encore: s.encore });
  const badges = verifierBadges(s.j);
  enregistrer();
  s.bilan = { nouveaux: s.dec.choisis.length, connus: s.dec.connus.length, revus: s.revoir.length, revusOk, acquis: t.acquis, rates, messages, badges };
  s.etape = "fin";
  son("fin");
}

function cartesBilan(b) {
  const carte = (val, label, couleur = "") => `<div class="card"><b style="${couleur ? `color:${couleur}` : ""}">${val}</b><small>${label}</small></div>`;
  const pl = (n, s, p = s + "s") => (n > 1 ? p : s);
  const c = [];
  if (b.nouveaux) c.push(carte(b.nouveaux, pl(b.nouveaux, "mot nouveau appris", "mots nouveaux appris")));
  if (b.revus) c.push(carte(`${b.revusOk} / ${b.revus}`, "mots revus retrouvés"));
  if (b.connus) c.push(carte(b.connus, pl(b.connus, "déjà connu")));
  c.push(carte(`+${b.acquis}`, pl(b.acquis, "mot acquis"), "var(--success)"));
  c.push(carte(b.rates.length, pl(b.rates.length, "mot raté")));
  return c.join("");
}

function ecranFin() {
  const b = session.bilan;
  const encore = apercuLot(aujourdhui(), true);
  const peutEncore = encore.revoir.length || encore.nouveaux;
  const serie = etat.serie.n;
  return `<div class="scr">
      ${b.badges.length ? confettis() : ""}
      <div class="center-t" style="font-size:2.4rem;margin-top:.6rem">${etat.badges?.lexicologue != null ? "👑" : "🔥"}</div>
      <div class="big">Lot terminé</div>
      <div class="sub">${serie} jour${serie > 1 ? "s" : ""} d'affilée</div>
      ${b.badges.map(nouveauBadgeHtml).join("")}
      ${b.messages.map((m) => `<div class="banner" style="margin-top:.8rem;margin-bottom:0">${esc(m)}</div>`).join("")}
      <div class="res">${cartesBilan(b)}</div>
      ${b.rates.length ? `<div class="h-lbl">Ratés aujourd'hui</div>${b.rates.map((id) => {
        const m = parId.get(id);
        return `<div class="miss"><div class="m"><b>${esc(m.m)}</b><small>${esc(m.d)}</small></div>${etoile(id)}</div>`;
      }).join("")}` : ""}
    </div>
    <div class="bottom"><div class="btn-row"><button class="btn btn-s" data-a="accueil">Accueil</button>
      ${peutEncore ? `<button class="btn btn-p" data-a="commencer" data-encore="1">Encore un lot ?</button>` : ""}</div></div>`;
}

/* ═══════════════ FLASH ═══════════════ */

function demarrerFlash() {
  const mots = tirageFlash(etat.reglages.flash);
  if (!mots.length) { toast("Le Flash utilise les mots déjà vus : commence par un Apprentissage."); return; }
  flash = { mots, idx: 0, sens: mots.map(() => (Math.random() < 0.5 ? "mot" : "def")), montre: false, resultats: [], fini: false };
  aller("flash");
}

function ecranFlash() {
  if (!flash) return accueil();
  if (flash.fini) return ecranFlashFin();
  const m = flash.mots[flash.idx];
  const sens = flash.sens[flash.idx];
  const question = sens === "mot"
    ? `<div class="word xl">${esc(m.m)}</div><div style="margin-top:.3rem">${badge(m)}</div>`
    : `<div class="def" style="font-size:1.15rem;margin:0">${flash.montre ? esc(m.d) : sansMot(m.d, m)}</div>${m.t ? `<div class="q-sub">Tournure : ${esc(m.t)}</div>` : ""}<div style="margin-top:.5rem">${badge(m)}</div>`;
  const reponse = sens === "mot"
    ? `<div class="def" style="margin:0">${esc(m.d)}</div>`
    : `<div class="word xl">${esc(m.m)}</div>`;
  return `<div class="top"><span class="tag">Flash</span><span class="spacer"></span><button class="icon-btn" data-a="quitterFlash" aria-label="Quitter">✕</button></div>
    <div class="prog"><i style="width:${Math.round((flash.idx / flash.mots.length) * 100)}%"></i></div>
    <div class="scr">
      <div class="q-lbl center-t">${sens === "mot" ? "Retrouve la définition" : "Retrouve le mot"}</div>
      <div class="flash" id="carte-flash">${question}
        ${flash.montre ? `<hr>${reponse}<div style="margin-top:.7rem">${etoile(m.id)}</div>` : ""}</div>
      ${flash.montre ? `<p class="small muted center-t" style="margin-top:.8rem">← balaie : raté · su : balaie →</p>` : ""}
    </div>
    <div class="bottom">${flash.montre
      ? `<div class="btn-row"><button class="btn btn-ko" data-a="flashJuge" data-ok="0">Raté</button><button class="btn btn-ok" data-a="flashJuge" data-ok="1">Su</button></div>`
      : `<button class="btn btn-p" data-a="flashVoir">Voir la réponse</button>`}</div>`;
}

function jugerFlash(su) {
  const m = flash.mots[flash.idx];
  reponseFlash(m.id, su);
  flash.resultats.push({ id: m.id, su });
  son(su ? "juste" : "faux");
  flash.idx++; flash.montre = false;
  if (flash.idx >= flash.mots.length) {
    flash.fini = true;
    etat.journal.push({ j: aujourdhui(), type: "flash", total: flash.mots.length, reussis: flash.resultats.filter((r) => r.su).length });
    flash.badges = verifierBadges();
    enregistrer();
    son("fin");
  }
  rendre();
}

function brancherBalayage() {
  const carte = document.getElementById("carte-flash");
  if (!carte || !flash?.montre) return;
  let x0 = null;
  carte.addEventListener("touchstart", (e) => { x0 = e.touches[0].clientX; }, { passive: true });
  carte.addEventListener("touchend", (e) => {
    if (x0 == null) return;
    const dx = e.changedTouches[0].clientX - x0;
    x0 = null;
    if (Math.abs(dx) > 70) jugerFlash(dx > 0);
  });
}

function ecranFlashFin() {
  const ok = flash.resultats.filter((r) => r.su).length;
  const rates = flash.resultats.filter((r) => !r.su).map((r) => r.id);
  return `<div class="scr">
      <div class="center-t" style="font-size:2.4rem;margin-top:.6rem">⚡</div>
      <div class="big">Flash terminé</div>
      <div class="sub">${ok} sur ${flash.mots.length}</div>
      ${(flash.badges || []).map(nouveauBadgeHtml).join("")}
      ${rates.length ? `<div class="h-lbl">Ratés</div>${rates.map((id) => {
        const m = parId.get(id);
        return `<div class="miss"><div class="m"><b>${esc(m.m)}</b><small>${esc(m.d)}</small></div>${etoile(id)}</div>`;
      }).join("")}<p class="small muted" style="margin-top:.8rem">Les mots ratés reviennent demain dans l'Apprentissage.</p>` : ""}
    </div>
    <div class="bottom"><div class="btn-row"><button class="btn btn-s" data-a="accueil">Accueil</button><button class="btn btn-p" data-a="flash">Encore un Flash</button></div></div>`;
}

/* ═══════════════ LISTE DES MOTS ═══════════════ */

const LIB_STATUT = { tous: "Tous", nouveau: "Jamais vus", encours: "En cours", revoir: "À revoir", acquis: "Acquis" };

function motsFiltres() {
  const q = (liste.q || "").trim().toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
  const j = aujourdhui();
  const plat = (s) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
  let r = MOTS_TRIES.filter((m) => {
    if (q && !plat(liste.mode === "mot" ? m.m : m.d).includes(q)) return false;
    if (liste.themes.size && !(m.th || []).some((t) => liste.themes.has(t))) return false;
    const p = prog(m.id);
    if (liste.fav && !p?.fav) return false;
    if (liste.dif && !p?.dif) return false;
    if (liste.statut !== "tous") {
      const s = statut(m.id, j);
      if (liste.statut === "encours" ? !(s === "encours" || s === "revoir") : s !== liste.statut) return false;
    }
    return true;
  });
  if (q && liste.mode === "mot") r = [...r.filter((m) => plat(m.m).startsWith(q)), ...r.filter((m) => !plat(m.m).startsWith(q))];
  return r;
}

function ligneMot(m, j) {
  const s = statut(m.id, j);
  const dot = { nouveau: "d-new", encours: "d-cur", revoir: "d-due", acquis: "d-acq" }[s];
  return `<button class="row" data-a="fiche" data-id="${esc(m.id)}"><span class="dot ${dot}"></span>
    <span class="m"><b>${esc(m.m)}</b>${prog(m.id)?.fav ? ' <span style="color:#E0A100">★</span>' : ""}<small>${esc(m.d)}</small></span>
    <span class="tags">${badge(m)}${themesHtml(m)}</span></button>`;
}

function resultatsHtml() {
  const r = motsFiltres();
  const j = aujourdhui();
  return `<div class="count">${nf(r.length)} mot${r.length > 1 ? "s" : ""}</div>
    ${r.slice(0, liste.max).map((m) => ligneMot(m, j)).join("")}
    ${r.length > liste.max ? `<button class="btn btn-s" style="margin-top:.8rem" data-a="plus">Afficher plus</button>` : ""}
    ${r.length ? `<div class="legend"><span><i class="dot d-new"></i>jamais vu</span><span><i class="dot d-cur"></i>en cours</span><span><i class="dot d-due"></i>à revoir</span><span><i class="dot d-acq"></i>acquis</span></div>` : ""}`;
}

function majResultats() {
  const el = document.getElementById("resultats");
  if (el) el.innerHTML = resultatsHtml();
}

function ecranMots() {
  const chip = (on, a, label) => `<button class="chip ${on ? "on" : ""}" data-a="${a}">${label}</button>`;
  return `<div class="top"><span class="title">Mots</span></div>
    <div class="scr" id="scr-mots">
      <input id="recherche" class="search" type="search" placeholder="${liste.mode === "mot" ? "Rechercher un mot…" : "Rechercher dans les définitions…"}" value="${esc(liste.q)}" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false">
      <div class="chips">
        ${chip(liste.mode === "def", "modeRecherche", liste.mode === "mot" ? "Dans : mot" : "Dans : définition")}
        ${chip(liste.themes.size, "filtreThemes", liste.themes.size ? `Thèmes (${liste.themes.size}) ▾` : "Thèmes ▾")}
        ${chip(liste.statut !== "tous", "filtreStatut", liste.statut !== "tous" ? `${LIB_STATUT[liste.statut]} ▾` : "Statut ▾")}
        ${chip(liste.fav, "filtreFav", "★ Favoris")}
        ${chip(liste.dif, "filtreDif", "Difficiles")}
      </div>
      <div id="resultats">${resultatsHtml()}</div>
    </div>
    ${nav("mots")}`;
}

function ouvrirFeuille(titre, options, surChoix, multiple) {
  const fond = document.createElement("div");
  fond.className = "sheet-bg";
  const dessiner = () => {
    fond.innerHTML = `<div class="sheet"><h3>${titre}</h3>
      ${options.map((o) => `<button class="opt" data-v="${esc(o.v)}"><span>${esc(o.label)}</span><span class="ck">${o.on() ? "✓" : ""}</span></button>`).join("")}
      <div class="btn-row" style="margin-top:1rem">${multiple ? `<button class="btn btn-s" data-x="effacer">Effacer</button>` : ""}<button class="btn btn-p" data-x="fermer">OK</button></div></div>`;
  };
  dessiner();
  fond.addEventListener("click", (e) => {
    if (e.target === fond || e.target.closest('[data-x="fermer"]')) { fond.remove(); rendre(); return; }
    if (e.target.closest('[data-x="effacer"]')) { surChoix(null); dessiner(); return; }
    const o = e.target.closest(".opt");
    if (o) { surChoix(o.dataset.v); if (multiple) dessiner(); else { fond.remove(); rendre(); } }
  });
  document.body.appendChild(fond);
}

/* ═══════════════ FICHE D'UN MOT ═══════════════ */

function ecranFiche() {
  const m = parId.get(vue.id);
  if (!m) return accueil();
  const p = prog(m.id);
  const s = statut(m.id);
  const lies = motsLies(m);
  const libS = { nouveau: "Jamais vu", encours: "En cours", revoir: "À revoir", acquis: "Acquis" }[s];
  const couleur = { nouveau: "var(--text-2)", encours: "var(--warning)", revoir: "var(--danger)", acquis: "var(--success)" }[s];
  return `<div class="top"><button class="icon-btn" data-a="retour" aria-label="Retour">‹</button><span class="spacer"></span>${etoile(m.id)}</div>
    <div class="scr">
      <div class="word xl">${esc(m.m)}</div>
      <div style="margin:.35rem 0 .2rem;display:flex;gap:.35rem;flex-wrap:wrap;align-items:center">${badge(m)}${themesHtml(m)}</div>
      ${m.p ? `<div class="pron">se prononce « ${esc(m.p)} »</div>` : ""}
      <div class="h-lbl">Définition</div><div class="def" style="margin-top:0">${esc(m.d)}</div>
      ${m.t ? `<div class="h-lbl">Tournure</div><div>${esc(m.t).replace("___", `<em><b>${esc(m.m)}</b></em>`)}</div>` : ""}
      ${m.e ? `<div class="h-lbl">Exemple</div><div class="ex" style="margin-top:0">${esc(m.e)}</div>` : ""}
      ${m.o ? `<div class="h-lbl">Note</div><div class="muted">${esc(m.o)}</div>` : ""}
      ${lies.dansBase.length || lies.horsBase.length ? `<div class="h-lbl">À ne pas confondre avec</div>
        <div>${[...lies.dansBase.map((l) => `<button class="link" data-a="fiche" data-id="${esc(l.id)}">${esc(l.m)}</button>`), ...lies.horsBase.map(esc)].join(", ")}</div>` : ""}
      <div class="h-lbl">Ma progression</div>
      <div class="card">
        <div class="kv"><span>Statut</span><b style="color:${couleur}">${libS}${p && !p.acq && p.vu != null ? ` · ${p.lv} sur ${INTERVALLES.length}` : ""}</b></div>
        ${p && !p.acq && p.due != null ? `<div class="kv"><span>Prochaine révision</span><b>${p.due <= aujourdhui() ? "aujourd'hui" : dateLisible(p.due)}</b></div>` : ""}
        ${p?.vu != null ? `<div class="kv"><span>Vu pour la 1re fois</span><b>${dateLisible(p.vu, { day: "numeric", month: "long", year: "numeric" })}</b></div>` : ""}
        ${p?.err ? `<div class="kv"><span>Erreurs</span><b>${p.err}</b></div>` : ""}
        ${p?.known ? `<div class="kv"><span>Déjà connu</span><b>oui</b></div>` : ""}
        ${p?.dif ? `<div class="kv"><span>Difficile</span><b style="color:var(--danger)">oui</b></div>` : ""}
      </div>
    </div>`;
}

/* ═══════════════ SÉRIE ET BADGES ═══════════════ */

function confettis() {
  const couleurs = ["#5341D6", "#E0A100", "#3B7A12", "#A32D2D", "#7CC4E6"];
  let h = "";
  for (let i = 0; i < 36; i++)
    h += `<i style="left:${Math.random() * 100}%;animation-delay:${(Math.random() * 0.6).toFixed(2)}s;background:${couleurs[i % 5]};transform:rotate(${Math.round(Math.random() * 180)}deg)"></i>`;
  return `<div class="confettis" aria-hidden="true">${h}</div>`;
}

function nouveauBadgeHtml(b) {
  return `<div class="newb"><div class="ic">${b.ic}</div><div><b>Nouveau badge : ${esc(b.nom)}</b><small>${esc(b.desc)}</small></div></div>`;
}

function badgesHtml() {
  const familles = [...new Set(BADGES.map((b) => b.fam))];
  return familles.map((fam) => {
    let prochainMontre = false;
    const lignes = BADGES.filter((b) => b.fam === fam).map((b) => {
      const gagne = etat.badges?.[b.id] != null;
      let progres = "";
      if (!gagne && !prochainMontre) {
        prochainMontre = true;
        const v = Math.min(b.val(), b.but);
        progres = ` · ${nf(v)} / ${nf(b.but)}<div class="pg"><i style="width:${Math.round((v / b.but) * 100)}%"></i></div>`;
      }
      return `<div class="bdg ${gagne ? "" : "lock"}"><div class="ic">${b.ic}</div>
        <div class="t"><b>${esc(b.nom)}</b><small>${esc(b.desc)}${progres}</small></div>
        <span class="ck">${gagne ? "✓" : "🔒"}</span></div>`;
    }).join("");
    return `<div class="h-lbl"${fam === familles[0] ? ' style="margin-top:.2rem"' : ""}>${esc(fam)}</div>${lignes}`;
  }).join("");
}

/** Le prochain badge de régularité, avec sa progression (panneau de la flamme). */
function prochainBadgeSerieHtml() {
  const b = BADGES.find((x) => x.fam === "Régularité" && etat.badges?.[x.id] == null);
  if (!b) return `<div class="bdg" style="border:none"><div class="ic">🏆</div><div class="t"><b>Tous les badges de régularité</b><small>Bravo !</small></div></div>`;
  const v = Math.min(b.val(), b.but);
  return `<div class="h-lbl">Prochain badge</div>
    <div class="bdg lock" style="border:none;padding-top:0"><div class="ic">${b.ic}</div>
      <div class="t"><b>${esc(b.nom)}</b><small>${esc(b.desc)} · ${nf(v)} / ${nf(b.but)}<div class="pg"><i style="width:${Math.round((v / b.but) * 100)}%"></i></div></small></div></div>`;
}

function ouvrirPanneauSerie() {
  const j = aujourdhui();
  reconcilierSerie(j);
  const s = etat.serie;
  const cal = calendrierSerie(j);
  const pj = prochainJoker();
  const symbole = { fait: "✓", v1: "✓", joker: "🛡", manque: "✗" };
  const cases = cal.map((c) => {
    const cl = [c.etat === "fait" || c.etat === "v1" ? "ok" : "", c.etat === "v1" ? "v1" : "", c.etat === "joker" ? "jk" : "",
      c.etat === "manque" ? "ko" : "", !c.compte && !c.etat ? "off" : "", c.aujourdhui ? "today" : "", c.etat === "futur" ? "futur" : ""].join(" ");
    return `<div class="d ${cl}"><small>${new Date(c.d * 864e5).getUTCDate()}</small>${symbole[c.etat] || ""}</div>`;
  }).join("");
  const fond = document.createElement("div");
  fond.className = "sheet-bg";
  fond.innerHTML = `<div class="sheet">
    <div class="grab"></div>
    <div class="big-flame"><span style="font-size:2rem">${etat.badges?.lexicologue != null ? "👑" : "🔥"}</span><b>${s.n || 0}</b><span class="muted">jour${(s.n || 0) > 1 ? "s" : ""} de série</span></div>
    <div class="kpis">
      <div class="card"><b>${s.max || 0}</b><small>meilleure série</small></div>
      <div class="card"><b>🛡 ${s.jokers}</b><small>joker${s.jokers > 1 ? "s" : ""} sur ${JOKERS_MAX}</small></div>
      <div class="card"><b>${pj == null ? "—" : pj + " j"}</b><small>${pj == null ? "jokers au complet" : "avant le prochain joker"}</small></div>
    </div>
    ${prochainBadgeSerieHtml()}
    <div class="h-lbl">4 dernières semaines</div>
    <div class="cal">${["L", "M", "M", "J", "V", "S", "D"].map((l) => `<div class="h">${l}</div>`).join("")}${cases}</div>
    <div class="leg"><span>✓ lot fait</span><span>🛡 joker utilisé</span><span>✗ jour manqué</span><span>pointillés : jour non compté</span>${s.v1Jusqu != null ? "<span>✓ pâle : série de la v1</span>" : ""}</div>
    <p class="small muted" style="margin-top:.7rem">Un joker par semaine de série (${JOURS_PAR_JOKER} jours) et un pour le premier « Encore un lot ? » de la semaine, ${JOKERS_MAX} au plus. Un jour compté manqué en consomme un.</p>
    <div class="btn-row" style="margin-top:.9rem"><button class="btn btn-s" data-x="badges">Mes badges</button><button class="btn btn-p" data-x="fermer">OK</button></div>
  </div>`;
  fond.addEventListener("click", (e) => {
    if (e.target === fond || e.target.closest('[data-x="fermer"]')) { fond.remove(); rendre(); }
    else if (e.target.closest('[data-x="badges"]')) { fond.remove(); aller("stats"); }
  });
  document.body.appendChild(fond);
}

/* ═══════════════ STATS ═══════════════ */

function ecranStats() {
  const j = aujourdhui();
  const c = compteurs(j);
  const s = etat.serie;
  const recents = etat.journal.filter((e) => e.j > j - 30);
  const lots = recents.filter((e) => e.type === "lot");
  const revus = lots.reduce((a, e) => a + (e.revus || 0), 0);
  const reussis = lots.reduce((a, e) => a + (e.reussis || 0), 0);
  const nouveaux = lots.reduce((a, e) => a + (e.nouveaux || 0), 0);
  const flashs = recents.filter((e) => e.type === "flash");
  const kv = (k, v) => `<div class="kv"><span>${k}</span><b>${v}</b></div>`;
  return `<div class="top"><span class="title">Stats</span></div>
    <div class="scr">
      ${badgesHtml()}
      <div class="h-lbl">Série</div>
      <div class="card">${kv("Série actuelle", `🔥 ${serieAffichee(j)} jour${serieAffichee(j) > 1 ? "s" : ""}`)}${kv("Meilleure série", `${s.max} jour${s.max > 1 ? "s" : ""}`)}${kv("Jokers", `🛡 ${s.jokers} sur ${JOKERS_MAX}`)}${kv("Jours comptés", joursTexte(etat.reglages.jours))}
        <button class="btn btn-s" style="margin-top:.6rem" data-a="panneauSerie">Voir le calendrier</button></div>
      <div class="h-lbl">Mes mots</div>
      <div class="card">${kv("Acquis", nf(c.acquis))}${kv("En cours", nf(c.encoursTotal))}${kv("dont à revoir aujourd'hui", nf(c.revoir))}${kv("Difficiles", nf(c.difficiles))}${kv("Déjà connus à la découverte", nf(c.connus))}${kv("Favoris", nf(c.favoris))}${kv("Jamais vus", nf(c.nouveau))}</div>
      <div class="h-lbl">30 derniers jours</div>
      <div class="card">${kv("Lots faits", lots.length)}${kv("Mots nouveaux appris", nouveaux)}${kv("Mots revus retrouvés", revus ? `${reussis} / ${revus} (${Math.round((reussis / revus) * 100)} %)` : "—")}${kv("Flash", flashs.length)}</div>
      <p class="small muted" style="margin-top:1rem">« Retrouvés » compte la première réponse de chaque mot revu dans un lot. Un taux autour de 80 à 90 % est le signe d'un bon rythme.</p>
    </div>
    ${nav("stats")}`;
}

/* ═══════════════ RÉGLAGES ═══════════════ */

function ecranReglages() {
  const r = etat.reglages;
  const opt = (a, val, cur, label, style = "") => `<button class="${cur === val ? "on" : ""}" data-a="${a}" data-v="${val}" style="${style}">${label}</button>`;
  const ordreJours = [[1, "L"], [2, "M"], [3, "M"], [4, "J"], [5, "V"], [6, "S"], [0, "D"]];
  return `<div class="top"><span class="title">Réglages</span></div>
    <div class="scr">
      <div class="set"><div class="lbl">Taille du texte</div>
        <div class="opts">${opt("taille", 1, r.taille, "Aa", "font-size:.85rem")}${opt("taille", 1.15, r.taille, "Aa", "font-size:1rem")}${opt("taille", 1.3, r.taille, "Aa", "font-size:1.15rem")}${opt("taille", 1.5, r.taille, "Aa", "font-size:1.3rem")}</div></div>
      <div class="set"><div class="lbl">Apparence</div>
        <div class="opts">${opt("apparence", "auto", r.apparence, "Auto")}${opt("apparence", "clair", r.apparence, "Clair")}${opt("apparence", "sombre", r.apparence, "Sombre")}</div></div>
      <div class="set stepper"><div><div class="lbl">Mots par lot</div><div class="hint2">Apprentissage · dont ${NOUVEAUX_PAR_DECOUVERTE} nouveaux dans un lot de découverte</div></div>
        <div class="st"><button data-a="lot" data-d="-1">−</button>${r.lot}<button data-a="lot" data-d="1">+</button></div></div>
      <div class="set"><div class="lbl">Jours comptés pour la série</div>
        <div class="days">${ordreJours.map(([d, l]) => `<button class="${r.jours.includes(d) ? "on" : ""}" data-a="jour" data-d="${d}">${l}</button>`).join("")}</div></div>
      <div class="set stepper"><div class="lbl">Sons</div><button class="switch ${r.sons ? "on" : ""}" data-a="sons" aria-label="Sons"></button></div>
      <div style="margin-top:1.1rem;display:grid;gap:.6rem">
        <button class="btn btn-s" data-a="maj">Mettre à jour l'app et les mots</button>
        <button class="btn btn-s" data-a="sauver">Sauvegarder ma progression</button>
        <button class="btn btn-s" data-a="restaurer">Restaurer une sauvegarde</button>
        <button class="btn btn-s" data-a="importV1">Importer depuis la v1</button>
        <p class="small muted">Deux fichiers possibles, exportés depuis les Réglages de la v1 :<br>
          • « Exporter ma progression » : ta série (et ta meilleure série) continue en v2 ;<br>
          • « Exporter la liste de mots » (words.json) : les mots maîtrisés en v1 seront vérifiés à partir du 7ᵉ jour, 3 par jour ; les autres mots déjà vus passeront en premier à la Découverte.</p>
        <button class="btn btn-s" data-a="effacer" style="color:var(--danger)">Tout effacer</button>
      </div>
      <div class="ver">Lexis ${esc(VERSION)} · ${nf(MOTS.length)} mots</div>
    </div>
    ${nav("reglages")}`;
}

async function mettreAJour() {
  if (!("serviceWorker" in navigator)) { location.reload(); return; }
  const reg = await navigator.serviceWorker.getRegistration();
  if (!reg) { location.reload(); return; }
  toast("Recherche d'une nouvelle version…");
  try { await reg.update(); } catch (e) { toast("Pas de connexion : réessaie plus tard."); return; }
  const w = reg.waiting || reg.installing;
  if (!w) { toast(`Lexis est à jour (version ${VERSION}).`); return; }
  const activer = () => {
    navigator.serviceWorker.addEventListener("controllerchange", () => location.reload(), { once: true });
    (reg.waiting || w).postMessage("activer");
  };
  if (w.state === "installed") activer();
  else w.addEventListener("statechange", () => { if (w.state === "installed") activer(); });
}

function telecharger(nom, texte) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([texte], { type: "application/json" }));
  a.download = nom;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}

/* ═══════════════ ACTIONS ═══════════════ */

const actions = {
  onglet: (el) => aller(el.dataset.o),
  accueil: () => { session = null; flash = null; aller("accueil"); },
  commencer: (el) => commencer(!!el.dataset.encore),
  quitterAppr,
  fav: (el) => {
    const on = basculerFavori(el.dataset.id);
    el.classList.toggle("on", on);
    el.textContent = on ? "★" : "☆";
  },
  // Découverte
  decVoir: () => { session.dec.montre = true; rendre(); },
  decOui: () => { const id = session.dec.candidats[session.dec.idx].id; marquerDejaConnu(id, session.j); session.dec.connus.push(id); avancerDecouverte(); rendre(); },
  decNon: () => { session.dec.choisis.push(session.dec.candidats[session.dec.idx].id); avancerDecouverte(); rendre(); },
  // Mémorisation
  masque: (el) => { session.memo.masque = el.dataset.m; session.memo.devoiles.clear(); rendre(); },
  devoiler: (el) => {
    const k = el.dataset.k;
    const mm = session?.memo;
    if (!mm || session.etape !== "memo") return;
    mm.devoiles.has(k) ? mm.devoiles.delete(k) : mm.devoiles.add(k);
    if (k.endsWith(":mot")) mm.devoiles.has(k) ? mm.devoiles.add(k + "2") : mm.devoiles.delete(k + "2");
    const y = document.querySelector(".scr")?.scrollTop;
    rendre();
    const scr = document.querySelector(".scr"); if (scr && y != null) scr.scrollTop = y;
  },
  pret: () => { demarrerVerif(); rendre(); },
  // Vérification
  verifVoir: () => { session.verif.montre = true; rendre(); },
  verifJuge: (el) => { verifSuivant(el.dataset.ok === "1"); rendre(); },
  verifPasser: () => { demarrerTest(); rendre(); },
  // Test
  valider,
  continuer,
  indice: () => {
    const t = session.test;
    if (t.indice) return;
    t.indice = true;
    champ.value = premiereSyllabe(parId.get(t.file[t.pos].id).m);
    const b = document.querySelector('[data-a="indice"]');
    if (b) { b.disabled = true; b.textContent = "Indice utilisé"; }
    champ.focus({ preventScroll: true });
  },
  defVoir: () => { session.test.montre = true; rendre(); },
  defJuge: (el) => {
    const t = session.test;
    const item = t.file[t.pos];
    const ok = el.dataset.ok === "1";
    const { revient, acquis } = noterReponse(item, ok);
    t.dernier = { resultat: ok ? "juste" : "faux", saisie: ok ? "" : "je ne savais pas", revient, acquis };
    t.phase = "correction";
    rendre();
  },
  lequel: (el) => {
    const t = session.test;
    const item = t.file[t.pos];
    const ok = el.dataset.c === parId.get(item.id).m;
    const { revient, acquis } = noterReponse(item, ok);
    t.dernier = { resultat: ok ? "juste" : "faux", saisie: el.dataset.c, revient, acquis };
    t.phase = "correction";
    rendre();
  },
  // Flash
  flashN: (el) => { etat.reglages.flash = +el.dataset.n; enregistrer(); rendre(); },
  flash: demarrerFlash,
  flashVoir: () => { flash.montre = true; rendre(); },
  flashJuge: (el) => jugerFlash(el.dataset.ok === "1"),
  quitterFlash: () => { flash = null; aller("accueil"); },
  // Liste
  voirStatut: (el) => {
    const s = el.dataset.s;
    Object.assign(liste, { q: "", themes: new Set(), statut: "tous", fav: false, dif: false, max: 100 });
    if (s === "difficiles") liste.dif = true; else liste.statut = s;
    aller("mots");
  },
  modeRecherche: () => { liste.mode = liste.mode === "mot" ? "def" : "mot"; rendre(); },
  filtreFav: () => { liste.fav = !liste.fav; liste.max = 100; rendre(); },
  filtreDif: () => { liste.dif = !liste.dif; liste.max = 100; rendre(); },
  filtreThemes: () => ouvrirFeuille("Thèmes",
    Object.entries(THEMES).map(([v, label]) => ({ v, label: `${label} (${v})`, on: () => liste.themes.has(v) })),
    (v) => { if (v == null) liste.themes.clear(); else liste.themes.has(v) ? liste.themes.delete(v) : liste.themes.add(v); liste.max = 100; }, true),
  filtreStatut: () => ouvrirFeuille("Statut",
    Object.entries(LIB_STATUT).map(([v, label]) => ({ v, label, on: () => liste.statut === v })),
    (v) => { liste.statut = v || "tous"; liste.max = 100; }, false),
  plus: () => { liste.max += 200; majResultats(); },
  fiche: (el) => aller("fiche", { id: el.dataset.id, retour: vue.nom === "fiche" ? vue.retour : vue.nom }),
  retour: () => aller(vue.retour || "mots"),
  // Réglages
  taille: (el) => { etat.reglages.taille = +el.dataset.v; enregistrer(); appliquerApparence(); rendre(); },
  apparence: (el) => { etat.reglages.apparence = el.dataset.v; enregistrer(); appliquerApparence(); rendre(); },
  lot: (el) => { etat.reglages.lot = Math.max(NOUVEAUX_PAR_DECOUVERTE + 1, Math.min(30, etat.reglages.lot + +el.dataset.d)); enregistrer(); rendre(); },
  jour: (el) => {
    const d = +el.dataset.d; const js = etat.reglages.jours;
    etat.reglages.jours = js.includes(d) ? js.filter((x) => x !== d) : [...js, d];
    enregistrer(); rendre();
  },
  sons: () => { etat.reglages.sons = !etat.reglages.sons; enregistrer(); rendre(); son("juste"); },
  maj: mettreAJour,
  sauver: () => { const j = new Date(); telecharger(`lexis-sauvegarde-${j.toISOString().slice(0, 10)}.json`, exporter()); },
  restaurer: () => {
    const f = document.createElement("input");
    f.type = "file"; f.accept = "application/json,.json";
    f.onchange = async () => {
      try { importer(await f.files[0].text()); appliquerApparence(); toast("Sauvegarde restaurée."); aller("accueil"); }
      catch (e) { toast(e.message || "Fichier illisible."); }
    };
    f.click();
  },
  importV1: () => {
    const f = document.createElement("input");
    f.type = "file"; f.accept = "application/json,.json";
    f.onchange = async () => {
      try {
        const texte = await f.files[0].text();
        let donnees = null;
        try { donnees = JSON.parse(texte); } catch (e) { /* signalé plus bas */ }
        if (donnees && !Array.isArray(donnees) && donnees.settings) {
          const r = importerSerieV1(donnees);
          verifierBadges();
          alert(`Série reprise de la v1.\n\n• Série en v1 : ${r.serieV1} jours (meilleure : ${r.meilleureV1}).\n• Série actuelle, avec les lots faits en v2 : ${r.serie} jours.\n• Jokers : ${r.jokers} sur ${JOKERS_MAX}.`);
          rendre();
          return;
        }
        const r = importerV1(texte);
        alert(`Import terminé.

• ${r.maitrises} mot(s) maîtrisé(s) en v1 : déjà connus, vérifiés à partir du 7ᵉ jour (3 par jour).
• ${r.vus} autre(s) mot(s) déjà vu(s) : proposés en premier à la Découverte.` +
          (r.ignores ? `
• ${r.ignores} mot(s) déjà travaillé(s) en v2 : laissés tels quels.` : "") +
          (r.introuvables.length ? `
• Introuvables en v2 : ${r.introuvables.join(", ")}.` : ""));
        rendre();
      } catch (e) { toast(e.message || "Fichier illisible."); }
    };
    f.click();
  },
  panneauSerie: () => ouvrirPanneauSerie(),
  fermerMessage: () => { etat.serie.message = null; enregistrer(); rendre(); },
  effacer: () => {
    if (!confirm("Effacer toute ta progression dans Lexis v2 ? Pense à sauvegarder avant.")) return;
    if (!confirm("Vraiment tout effacer ? Ce n'est pas réversible.")) return;
    toutEffacer(); appliquerApparence(); toast("Progression effacée."); aller("accueil");
  },
};

shell.addEventListener("click", (e) => {
  debloquerSon();
  const el = e.target.closest("[data-a]");
  if (!el || el.disabled) return;
  const f = actions[el.dataset.a];
  if (f) f(el, e);
});

champ.addEventListener("keydown", (e) => {
  if (e.key === "Enter") { e.preventDefault(); if (session?.test?.phase === "question") valider(); }
});
// Pendant la correction, la touche « OK » du clavier passe à la question suivante
// (après un court délai, pour ne pas sauter la correction en validant deux fois).
let correctionDepuis = 0;
garde.addEventListener("keydown", (e) => {
  if (e.key !== "Enter") return;
  e.preventDefault();
  if (session?.test?.phase === "correction" && Date.now() - correctionDepuis > 600) continuer();
});

/* ─── Démarrage ─── */
offrirJokerDeDepart();
reconcilierSerie();
verifierBadges();
appliquerApparence();
rendre();
