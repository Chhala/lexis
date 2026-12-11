/* Lexis v2 — service worker (script classique, pas un module : compatibilité Safari).
   Cache d'abord. Une nouvelle version s'installe en attente et ne s'active qu'avec le bouton « Mettre à jour ».
   La version est écrite ICI (et non importée) : Safari ne détecte une mise à jour que si ce fichier change.
   _outils/publier.py la recopie depuis js/version.js à chaque publication. */

const VERSION = "2.1.008";
const CACHE = "lexis2-" + VERSION;

const FICHIERS = [
  "./",
  "./index.html",
  "./manifest.json",
  "./css/style.css",
  "./js/version.js",
  "./js/app.js",
  "./js/jour.js",
  "./js/store.js",
  "./js/moteur.js",
  "./js/sons.js",
  "./js/mots.js",
  "./js/table-v1.js",
  "./icons/icon-192.png",
  "./icons/icon-512.png",
  "./icons/apple-touch-icon.png",
];

self.addEventListener("install", (e) => {
  e.waitUntil(
    caches.open(CACHE).then((c) =>
      // cache: "reload" contourne le cache HTTP de GitHub Pages (10 minutes)
      Promise.all(FICHIERS.map((f) => fetch(f, { cache: "reload" }).then((r) => c.put(f, r))))
    ).then(async () => {
      // Première installation, ou remplacement du service worker de la v1 (qui n'a pas de bouton
      // « Mettre à jour ») : on s'active tout de suite. Sinon, on attend le bouton.
      const clients = await self.clients.matchAll();
      const dejaV2 = (await caches.keys()).some((k) => k.startsWith("lexis2-") && k !== CACHE);
      if (!self.registration.active || clients.length === 0 || !dejaV2) self.skipWaiting();
    })
  );
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys()
      .then((cles) => Promise.all(cles.filter((k) => k.startsWith("lexis2-") && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("message", (e) => {
  if (e.data === "activer") self.skipWaiting();
});

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.searchParams.has("maj")) return; // vérification de version : toujours le réseau
  // On ne cherche que dans notre propre cache : la v1 (même site) a les siens.
  e.respondWith(
    caches.open(CACHE).then((c) => c.match(req, { ignoreSearch: url.origin === location.origin })).then((enCache) => {
      if (enCache) return enCache;
      return fetch(req).then((rep) => {
        // Polices Google : gardées pour le hors-ligne
        if (rep.ok && (url.host.includes("fonts.g") || url.origin === location.origin)) {
          const copie = rep.clone();
          caches.open(CACHE).then((c) => c.put(req, copie));
        }
        return rep;
      }).catch(() => (req.mode === "navigate" ? caches.open(CACHE).then((c) => c.match("./index.html")) : Response.error()));
    })
  );
});
