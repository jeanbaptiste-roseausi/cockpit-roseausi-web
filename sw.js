// Service worker du cockpit installable (28/11/2026). Volontairement prudent :
//   - il ne touche qu'aux fichiers statiques de la page, sur le même site (HTML, JS, CSS, icônes, manifeste) ;
//   - il ne voit jamais passer les appels aux fonctions Supabase, à l'authentification, à Google, au CDN ni aux
//     polices : ces requêtes partent d'un autre site, il les laisse au navigateur sans y répondre ni les garder ;
//   - la page (navigation) part toujours au réseau d'abord ; sans réseau, l'écran « Hors connexion » s'affiche ;
//   - les autres fichiers sont servis depuis le cache de la version, rempli à l'installation et au fil des
//     lectures, et jeté quand une nouvelle version prend la main.
// Sa version est celle de version.txt (commit publié), passée dans l'adresse : sw.js?v=<version>. Une nouvelle
// version installe un nouveau cache ; elle attend que Jean-Baptiste touche « Nouvelle version, recharger » (ou
// que toutes les fenêtres du cockpit soient fermées) pour prendre la main.
const VERSION = new URL(self.location.href).searchParams.get("v") || "dev";
const CACHE = `cockpit-${VERSION}`;
const BASE = new URL("./", self.location.href);
const HORS_CONNEXION = new URL("hors-connexion.html", BASE).href;

// Socle mis en cache dès l'installation : de quoi afficher l'écran « Hors connexion » et démarrer la page.
const SOCLE = [
  "hors-connexion.html", "styles.css", "config.js", "manifest.webmanifest",
  "favicon.ico", "favicon-32.png", "favicon-128.png", "apple-touch-icon.png",
  "icons/icon-192.png", "icons/icon-512.png", "icons/maskable-192.png", "icons/maskable-512.png",
  "js/app.js",
].map((p) => new URL(p, BASE).href);

// Jamais en cache, même sur le site : le numéro de version et le service worker lui-même.
const JAMAIS = new Set(["version.txt", "sw.js"].map((p) => new URL(p, BASE).pathname));
const STATIQUE = /\.(?:html|js|mjs|css|png|ico|svg|webmanifest|woff2?)$/i;

/** Fichier statique du cockpit, sur le même site, sous la portée, sans paramètre d'adresse. */
function estStatique(url) {
  return url.origin === BASE.origin && url.pathname.startsWith(BASE.pathname) && !url.search
    && !JAMAIS.has(url.pathname) && STATIQUE.test(url.pathname);
}

self.addEventListener("install", (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    // cache: "reload" : on contourne le cache HTTP du navigateur, pour ne pas ranger un fichier d'avant la publication.
    await cache.addAll(SOCLE.map((u) => new Request(u, { cache: "reload" })));
    // Toute première installation : rien à remplacer, il prend la main tout de suite. Sinon il attend.
    if (!self.registration.active) await self.skipWaiting();
  })());
});

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    for (const k of await caches.keys()) if (k.startsWith("cockpit-") && k !== CACHE) await caches.delete(k);
    await self.clients.claim();
  })());
});

self.addEventListener("message", (event) => {
  const m = event.data || {};
  if (m.type === "prendre-la-main") self.skipWaiting();
  // La page envoie la liste des fichiers qu'elle a chargés avant que le service worker ne la contrôle
  // (première visite) : ils sont rangés dans le cache de la version pour l'ouverture suivante.
  if (m.type === "ranger" && Array.isArray(m.urls)) {
    event.waitUntil((async () => {
      const cache = await caches.open(CACHE);
      for (const u of m.urls.slice(0, 200)) {
        let url; try { url = new URL(u); } catch { continue; }
        if (!estStatique(url) || await cache.match(url.href)) continue;
        try {
          const r = await fetch(url.href, { cache: "no-cache" });
          if (r.ok && r.type === "basic") await cache.put(url.href, r);
        } catch { /* hors réseau : il sera rangé plus tard */ }
      }
    })());
  }
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  // Autre site (fonctions Supabase, authentification, Google, CDN, polices) : le service worker ne répond pas.
  if (url.origin !== BASE.origin || !url.pathname.startsWith(BASE.pathname)) return;

  // Page : réseau d'abord, jamais rangée ; sans réseau, écran « Hors connexion ».
  if (req.mode === "navigate") {
    event.respondWith(fetch(req).catch(async () => (await caches.match(HORS_CONNEXION, { cacheName: CACHE }))
      || new Response("<!doctype html><meta charset=utf-8><title>Hors connexion</title><p style=\"font:16px Arial;padding:24px\">Hors connexion, le cockpit revient dès que le réseau est là.</p>",
        { status: 503, headers: { "Content-Type": "text/html; charset=utf-8" } })));
    return;
  }

  if (!estStatique(url)) return;
  // Fichiers versionnés : cache de la version d'abord, sinon réseau (revalidé), rangé pour la suite.
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const hit = await cache.match(url.href);
    if (hit) return hit;
    const r = await fetch(new Request(req, { cache: "no-cache" }));
    if (r.ok && r.type === "basic") cache.put(url.href, r.clone()).catch(() => {});
    return r;
  })());
});

// ---------------- Notifications des activités du jour (09/12/2026) ----------------
// La fonction notifications envoie, du lundi au vendredi à 7h30, une notification par activité du jour :
// { title, body, tag (id de l'activité), url ("./#/activites/<id>"), icon, badge }. Rien n'est mis en cache ici.

const ICONE = new URL("icons/icon-192.png", BASE).href;
const BADGE = new URL("icons/badge-96.png", BASE).href;

/** Adresse à ouvrir, toujours dans la portée du cockpit (sinon l'accueil). */
function adresseNotification(url) {
  let u;
  try { u = new URL(url || "./", BASE); } catch { u = new URL("./", BASE); }
  return u.origin === BASE.origin && u.pathname.startsWith(BASE.pathname) ? u.href : BASE.href;
}

// ---------------- Notification quand l'agent a fini (09/12/2026) ----------------
// La fonction agent envoie, à la fin de chaque échange, { title, body, tag ("agent:<type>:<id>"), url (fiche ou écran),
// fil (clé du fil côté page), agent: true }. Si une fenêtre visible du cockpit affiche déjà ce fil, pas de
// notification : la page est prévenue (« agent-fini ») et relit le fil. Sinon la notification s'affiche. Chaque
// fenêtre du cockpit reçoit « agent-fini » dans tous les cas, pour relire ce fil si elle l'a déjà chargé.

const UUID = /^[0-9a-f]{8}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{12}$/i;
const FIL_GMAIL = /^[A-Za-z0-9_-]{6,64}$/;
const FICHES = { contacts: 1, todo: 1, projets: 1, pistes: 1, journal: 1 };
const ECRANS_FIL = ["journee", "ensemble", "pistes", "contacts", "journal", "projets", "todo"];
const FIL_DE = { reseau: "contacts" };

/**
 * Fil affiché par une adresse du cockpit, comme cible() dans web/js/agent.js : fiche (#/todo/<id>…), fiche mail
 * (#/a-traiter/<fil Gmail>), sinon le fil de l'écran (#/<vue>, Mises en lien dans celui de Contacts). null pour une
 * vue sans fil d'écran à elle (Réglages, Activités, À traiter…) : la notification s'affiche.
 */
function filDeAdresse(url) {
  let u;
  try { u = new URL(url); } catch { return null; }
  if (u.origin !== BASE.origin || !u.pathname.startsWith(BASE.pathname)) return null;
  const [, v = "journee", id] = (u.hash || "#/journee").split("/");
  const vue = v || "journee";
  if ((vue === "a-traiter" || vue === "journee") && id && FIL_GMAIL.test(id) && !UUID.test(id)) return `mail:${id}`;
  if (id && id !== "new" && UUID.test(id) && FICHES[vue]) return id.replace(/-/g, "").toLowerCase();
  const w = FIL_DE[vue] || vue;
  return ECRANS_FIL.includes(w) ? `ecran:${w}` : null;
}

async function fenetresCockpit() {
  const l = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
  return l.filter((c) => c.url && c.url.startsWith(BASE.href));
}

/** Fin d'un échange de l'agent : pas de notification si le fil est déjà à l'écran. */
async function finAgent(d, montrer) {
  const fil = String(d.fil);
  let fenetres = [];
  try { fenetres = await fenetresCockpit(); } catch { /* liste indisponible : on notifie */ }
  for (const f of fenetres) { try { f.postMessage({ type: "agent-fini", fil }); } catch { /* fenêtre partie */ } }
  const aLEcran = fenetres.some((f) => f.visibilityState === "visible" && filDeAdresse(f.url) === fil);
  if (aLEcran) return null;
  return montrer();
}

self.addEventListener("push", (event) => {
  let d = {};
  try { d = event.data ? event.data.json() : {}; } catch { d = { body: event.data ? event.data.text() : "" }; }
  const options = {
    body: String(d.body || ""),
    icon: d.icon ? adresseNotification(d.icon) : ICONE,
    badge: d.badge ? adresseNotification(d.badge) : BADGE,
    lang: "fr",
    data: { url: adresseNotification(d.url), ...(d.fil ? { fil: String(d.fil), agent: true } : {}) },
  };
  if (d.tag) options.tag = String(d.tag);
  // Nouvelle fin sur le même fil : la notification précédente est remplacée et le téléphone sonne à nouveau.
  if (d.fil) options.renotify = !!d.tag;
  const montrer = () => self.registration.showNotification(String(d.title || "Cockpit"), options);
  event.waitUntil(d.fil ? finAgent(d, montrer) : montrer());
});

/**
 * Toucher sur une notification : la fenêtre du cockpit déjà ouverte passe au premier plan et va sur l'activité, la
 * fiche ou l'écran ; sinon une fenêtre s'ouvre à cette adresse. Si navigate() est refusé (page pas encore contrôlée),
 * la page reçoit le message « aller » et change d'adresse elle-même. Fin d'un échange de l'agent (fil) : la page
 * reçoit aussi « ouvrir-agent » pour ouvrir l'onglet Agent sur la réponse (nouvelle fenêtre : ?agent=1 dans l'adresse).
 */
async function ouvrirDepuisNotification(url, fil) {
  const fenetres = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
  const w = fenetres.find((c) => c.url && c.url.startsWith(BASE.href)) || null;
  if (!w) {
    if (!self.clients.openWindow) return null;
    if (!fil) return self.clients.openWindow(url);
    const u = new URL(url); u.searchParams.set("agent", "1");
    return self.clients.openWindow(u.href);
  }
  let f = w;
  try { f = (await w.focus()) || w; } catch { /* déjà au premier plan */ }
  const agent = (x) => { if (fil) { try { x.postMessage({ type: "ouvrir-agent", fil }); } catch { /* fenêtre partie */ } } return x; };
  if (f.url === url) return agent(f);
  try { return agent((await f.navigate(url)) || f); }
  catch { f.postMessage({ type: "aller", url }); return agent(f); }
}

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const data = event.notification.data || {};
  const url = adresseNotification(data.url);
  event.waitUntil(ouvrirDepuisNotification(url, data.fil ? String(data.fil) : null));
});
