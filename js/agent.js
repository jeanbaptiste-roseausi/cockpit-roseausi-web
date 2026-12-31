// Panneau Agent (lots 3 et 3 bis).
//
// Lot 3 : fil Agent des fiches Contact et Tâche, dans le panneau de droite de la fiche, sous Mes notes.
// Lot 3 bis : agent d'écran, disponible sur chaque écran (Ma journée, Vue d'ensemble, Pistes, Contacts, Réseau,
// Journal, Projets, Actions). La fiche projet a son agent de fiche (27/11/2026) : il lit les échanges du projet et
// sa page Contexte, et tient les champs Agent.
// Fils séparés (26/11/2026, soir) : chaque fiche (contact, tâche, projet, piste, échange du Journal) et chaque écran
// a son propre fil, comme dans l'artefact (une session par fiche et par page). Un message d'écran part avec la
// description de l'écran ouvert (ce qu'il affiche, filtres compris), que la fonction relit dans le miroir.
// Saisie directe (26/11/2026) : l'agent écrit directement, statuts et plusieurs fiches compris, avec une ligne et
// un Annuler par fiche et par champ. Gestes groupés seulement si Jean-Baptiste veut voir la liste avant.
//
// Mémoire dans la fiche (27/11/2026, artefact 8f56) : l'agent lit et écrit le corps de la fiche Notion (sections de sa
// mémoire, Journal de l'agent). Boutons du fil : Clore et Agent neuf sur une fiche, Nouveau fil sur un écran, quand le
// fil a des messages ; Arrêter pendant un échange (la boucle d'outils s'arrête au tour suivant, ce qui est écrit reste).
//
// Deux modes d'affichage, au choix et mémorisés (stockage du navigateur) : ancré à droite (comme au lot 3), ou
// fenêtre flottante déplaçable et redimensionnable. Sur téléphone, la fenêtre devient un panneau plein écran
// qu'on ferme en le tirant vers le bas. Le fil reste le même d'un mode à l'autre (état gardé ici, par fil).
// L'agent écrit par la fonction serveur « agent » ; la page ne voit jamais la clé de l'API.
//
// Livrables à la demande (27/11/2026) : un mail rédigé par l'agent s'affiche en carte (destinataires, objet, texte
// complet) avec Envoyer, Ouvrir dans Gmail et Modifier ; Copier pour la boîte Passerelles et Compétences. Envoyer
// laisse 10 secondes pour Annuler l'envoi, puis le serveur fait partir le mail lui-même (31/12/2026), page ouverte ou
// fermée : il relit le brouillon dans Gmail et l'envoie tel qu'il est. La page garde le décompte et relit l'état. Rien ne part sans ce clic, ou sans « envoie » écrit par Jean-Baptiste dans le fil.
import { agentApi } from "./api.js";
import { $, esc, ic, fd, toast, setAgentHook } from "./ui.js";
import { ouvrirLivrable, ouvrirMail } from "./editeur.js";
import { accepte, reduire, MAX_IMAGES } from "./images.js";
import { ajusterAuto, profil, mesures, hauteurVisible } from "./hauteur.js";

// Agent sans puces de mode (02/12/2026) : un seul champ, l'agent déduit du message s'il répond, agit ou rédige.
// Les anciens messages gardent l'étiquette de leur mode, pour rester lisibles.
const ANCIENS = { question: "Question", remarque: "Remarque", livrable: "Livrable" };
const PH = "Une question, une consigne ou une demande de mail. L'agent comprend seul ce qu'il doit faire.";
const PH_TEL = "Message à l'agent";
const SUGG = {
  tache: ["Où en est cette tâche ?", "Replanifie-la à vendredi", "Qu'est-ce qui bloque et que faut-il faire ensuite ?"],
  contact: ["Résume notre relation et ce qui est en cours", "Quelles sont mes prochaines actions avec ce contact ?", "Note une mise en lien"],
  projet: ["Où en est ce projet ?", "Quels engagements des tiers sont en retard ?", "Quelles sont mes prochaines actions sur ce projet ?"],
  piste: ["Où en est cette piste ?", "Quelle est la prochaine action à faire ?", "Qui sont les bons interlocuteurs ?"],
  echange: ["Résume cet échange en cinq lignes", "Quelles actions en découlent pour moi ?", "Qu'est-ce qui a été décidé ?"],
  mail: ["Prépare la réponse", "Résume ce fil en trois lignes", "Qu'attend-on de moi dans ce mail ?"],
  journee: ["Qu'est-ce qui est le plus urgent aujourd'hui ?", "Décale à lundi mes tâches de vendredi"],
  ensemble: ["Résume la semaine en trois points", "Quels projets demandent mon attention ?"],
  pistes: ["Quelles pistes actives n'ont aucune action ?", "Qui dois-je relancer dans le parcours réseau ?"],
  contacts: ["Qui dois-je recontacter ce mois-ci ?", "Quels contacts n'ont pas de prochaine action ?"],
  journal: ["Quels échanges n'ont pas encore de suites ?", "Résume les échanges de la semaine"],
  projets: ["Quels projets sont en difficulté et pourquoi ?", "Quels jalons arrivent dans les quinze jours ?"],
  todo: ["Qu'est-ce qui est en retard ?", "Décale à lundi mes tâches de vendredi"],
  autre: ["Résume ce que montre cet écran", "Qu'est-ce qui demande mon attention ici ?"],
};
const BASE = { todo: "todo", contacts: "contacts", pistes: "pistes", projets: "projets", journal: "journal" };
const ID = /^[0-9a-f]{8}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{12}$/i;
const PAQUET = 10;

// ---------------------------------------------------------------------------------------------
// Préférences mémorisées : mode (ancre | flottant), panneau ouvert, géométrie de la fenêtre flottante.
const PREF_CLE = "cockpit.agent";
// masque (27/11/2026) : agent de la fiche masqué sur ordinateur, la fiche prend toute la largeur.
const PREF = { mode: "ancre", ouvert: false, fen: null, masque: false };
try { Object.assign(PREF, JSON.parse(localStorage.getItem(PREF_CLE) || "{}")); } catch { /* stockage indisponible */ }
if (!["ancre", "flottant"].includes(PREF.mode)) PREF.mode = "ancre";
const garder = () => { try { localStorage.setItem(PREF_CLE, JSON.stringify(PREF)); } catch { /* */ } };
const tel = () => window.matchMedia("(max-width: 900px)").matches;
// Fiche étroite sur téléphone : la bascule Fiche / Agent de l'en-tête est affichée (panneau sous la fiche).
const etroite = () => { const sg = document.querySelector("#dr-seg"); return tel() && !!sg && getComputedStyle(sg).display !== "none"; };
// Sur téléphone le panneau plein écran ne se rouvre jamais tout seul : son ouverture n'est pas mémorisée.
let ouvertTel = false;
const ouvert = () => (tel() ? ouvertTel : !!PREF.ouvert);

// ---------------------------------------------------------------------------------------------
// État par fil : clé = identifiant de la fiche, ou « ecran:<vue> » pour le fil d'un écran.
const F = new Map();
// Saisie pendant la réflexion (07/12/2026) : imgs = images du brouillon (réduites, prêtes à partir) ; file = message
// mis en attente pendant un échange ({ c, texte, images, ecran }), un seul par fil, qui part tout seul à la réponse.
const st = (k) => F.get(k) ?? F.set(k, { fil: null, info: null, busy: false, err: "", draft: "", imgs: [], file: null, prog: "", attente: "", arret: false, enCours: null, etapes: [], ...reprendre(k) }).get(k);

// Brouillons de saisie gardés (suivi des agents, lot 3, 31/12/2026) : le texte commencé dans une conversation survit à un
// rechargement, une mise à jour ou une session perdue. Une entrée par fil dans ce navigateur, texte seulement (les images
// sont trop lourdes), 30 jours. Rien ne repart tout seul : un message en attente, ou parti juste avant le rechargement
// et jamais arrivé au serveur, revient dans la saisie.
const BR = "cockpit.brouillon.", BR_JOURS = 30;
const joindre = (...l) => l.filter((x) => x && x.trim()).join("\n");
function garderBrouillon(k, s) {
  const e = s.busy && s.enCours ? { t: s.enCours.texte, le: s.enCours.cree_le } : s.aVerifier ?? null;
  const o = { t: s.draft, f: s.file?.texte || "", e: e?.t ? e : null, im: s.imgs.length + (s.file?.images.length || 0) + (s.perdues || 0) };
  const v = joindre(o.t, o.f) || o.e ? JSON.stringify(o) : "";
  if (v === (s.garde ?? "")) return;
  s.garde = v;
  try { if (v) localStorage.setItem(BR + k, JSON.stringify({ ...o, le: Date.now() })); else localStorage.removeItem(BR + k); } catch { /* stockage indisponible */ }
}
function lireBrouillon(cle) {
  try { const o = JSON.parse(localStorage.getItem(cle)); return o && Date.now() - o.le < BR_JOURS * 86_400_000 ? o : null; } catch { return null; }
}
function reprendre(k) {
  const o = lireBrouillon(BR + k);
  // garde : ce qui est écrit diffère de l'état repris, la première sauvegarde le remet à plat.
  return o ? { draft: joindre(o.f, o.t), aVerifier: o.e?.t ? o.e : null, perdues: Number(o.im) || 0, garde: "?" } : {};
}
/** Message parti juste avant un rechargement : s'il n'est pas dans le fil du serveur, il revient dans la saisie. */
function verifierEnvoi(s) {
  const e = s.aVerifier;
  if (!e || s.busy || !Array.isArray(s.fil)) return;
  s.aVerifier = null;
  const t0 = Date.parse(e.le) - 120_000; // horloges du serveur et du poste
  if (!s.fil.some((m) => m.auteur === "jb" && String(m.texte || "").trim() === e.t.trim() && Date.parse(m.cree_le) >= t0)) s.draft = joindre(e.t, s.draft);
  else if (!s.draft.trim()) s.perdues = 0;
}
try { for (const k of Object.keys(localStorage)) if (k.startsWith(BR) && !lireBrouillon(k)) localStorage.removeItem(k); } catch { /* stockage indisponible */ }
// Étapes en direct (27/11/2026) : gardées par réponse de l'agent, repliées sous « N étapes » (le temps de la session).
const ETAPES = new Map();
const DECOCHE = new Map(); // geste groupé → lignes décochées

const drawerOuvert = () => document.body.classList.contains("dr-open") && $("#drawer")?.classList.contains("on");

const TYPE_FICHE = { contacts: "contact", todo: "tache", projets: "projet", pistes: "piste", journal: "echange" };
const ECRANS = ["journee", "ensemble", "pistes", "contacts", "journal", "projets", "todo"];
// Refonte Pistes, lot 4 (04/12/2026) : l'écran Réseau n'a plus de fil. Ses Mises en lien (#/reseau/carte) parlent dans
// le fil de l'écran Contacts ; ses anciens messages ont rejoint le fil de l'écran Pistes (migration 20261204120000).
const FIL_DE = { reseau: "contacts" };

/** Fil à afficher : celui de la fiche ouverte (contact, tâche, projet, piste, échange), sinon celui de l'écran. */
// Fiche mail (07/12/2026) : #/a-traiter/<fil Gmail> ; le fil Agent est celui du fil Gmail (clé « mail:<fil> »).
const FIL_GMAIL = /^[A-Za-z0-9_-]{6,64}$/;
function cible() {
  const [, v = "journee", id] = (location.hash || "").split("/");
  if ((v === "a-traiter" || v === "journee") && drawerOuvert() && id && FIL_GMAIL.test(id) && !ID.test(id)) return { type: "mail", id, key: `mail:${id}`, fiche: null, mail: true };
  const fiche = drawerOuvert() && id && id !== "new" && ID.test(id) && BASE[v] ? { base: BASE[v], id } : null;
  if (fiche && TYPE_FICHE[v]) return { type: TYPE_FICHE[v], id, key: id.replace(/-/g, "").toLowerCase(), fiche };
  const w = FIL_DE[v] ?? v;
  const view = ECRANS.includes(w) ? w : "journee";
  return { type: "ecran", key: `ecran:${view}`, view, route: v, fiche: null };
}

/** Fiche ouverte sur ordinateur, avec son agent : le bouton Agent de la fiche le masque ou l'affiche. */
const ficheBureau = () => drawerOuvert() && !!sideHost() && !tel();

/**
 * Suivi des agents, lot 2 (31/12/2026) : conversation ouverte dans le panneau Agents, à côté de celle de l'écran ou de
 * la fiche. Chaque geste vise le fil du cadre où il est fait : cible() pour l'écran et la fiche, PIN pour le panneau.
 * L'état (messages, brouillon, images, message en attente) est celui du fil : le même des deux côtés.
 */
let PIN = null;
const hotePin = () => $("#agts-c");
const pinVisible = () => !!PIN && !$("#agts").hidden;

/** Où va le fil : dans le panneau de la fiche (ancré, fiche ouverte), dans le panneau #agp, ou nulle part. */
function placement(c) {
  const side = sideHost();
  // Ordinateur, fiche ouverte (27/11/2026) : masqué, ancré dans la colonne de la fiche, ou en fenêtre flottante
  // au-dessus de la fiche (la colonne disparaît alors, la fiche prend toute la largeur).
  if (ficheBureau()) return PREF.masque ? null : PREF.mode === "ancre" ? "side" : "agp";
  if (drawerOuvert() && side && PREF.mode === "ancre") return "side";
  return ouvert() ? "agp" : null;
}
const sideHost = () => { const el = document.querySelector("#dr-side [data-agent-host]"); return el?.isConnected ? el : null; };

// ---------------------------------------------------------------------------------------------
// Description de l'écran ouvert, envoyée avec chaque message du fil de l'écran. Le serveur relit les fiches dans
// le miroir : la page ne donne que des identifiants, les filtres affichés et le titre.
function ecranCourant(c) {
  const titre = ($(".top h1")?.textContent || c.view || "").trim();
  const root = c.fiche ? $("#dr-body") : $("#view");
  const elements = [], vus = new Set();
  const add = (base, id) => {
    if (!id || !ID.test(id)) return;
    const k = id.replace(/-/g, "").toLowerCase();
    if (vus.has(k)) return;
    vus.add(k); elements.push({ base, id });
  };
  if (c.fiche) add(c.fiche.base, c.fiche.id);
  // Écran Pistes en Lignes (lot 4) : personnes du parcours réseau (data-rzrow) et pistes (data-plpiste), prises en
  // alternance dans l'ordre affiché, pour que les deux sortes arrivent à l'agent même quand la liste est longue.
  if (root && !c.fiche && c.view === "pistes") {
    const vis = (sel, d) => [...root.querySelectorAll(sel)].filter((el) => el.getClientRects().length).map((el) => el.dataset[d]);
    const pers = vis("[data-rzrow]", "rzrow"), pis = vis("[data-plpiste]", "plpiste");
    for (let i = 0; i < Math.max(pers.length, pis.length) && elements.length < 80; i++) {
      add("contacts", pers[i]);
      if (elements.length < 80) add("pistes", pis[i]);
    }
  }
  if (root) {
    for (const el of root.querySelectorAll('a[href^="#/"], [data-jck], [data-jech], [data-drag], [data-pidrag], [data-contact], [data-rzrow], [data-id]')) {
      if (elements.length >= 80) break;
      if (!el.getClientRects().length) continue;
      const m = (el.getAttribute("href") || "").match(/^#\/(todo|contacts|pistes|projets|journal)\/([0-9a-f-]{32,36})$/i);
      if (m) add(BASE[m[1]], m[2]);
      else if (el.dataset.jck || el.dataset.jech || el.dataset.drag) add("todo", el.dataset.jck || el.dataset.jech || el.dataset.drag);
      else if (el.dataset.pidrag) add("pistes", el.dataset.pidrag);
      else if (el.dataset.contact || el.dataset.rzrow) add("contacts", el.dataset.contact || el.dataset.rzrow);
      else if (el.dataset.id && c.route === "reseau") add("contacts", el.dataset.id);
    }
  }
  const filtres = [], fv = new Set();
  const f = (t) => { t = String(t || "").replace(/\s+/g, " ").trim().slice(0, 120); if (t && !fv.has(t) && filtres.length < 20) { fv.add(t); filtres.push(t); } };
  if (c.fiche) f(`Fiche ouverte : ${($("#dr-kind")?.textContent || "").trim()} « ${($("#dr-body h1, #dr-body h2")?.textContent || "").trim().slice(0, 80)} »`);
  else if (root) {
    for (const el of root.querySelectorAll('button.on, button[aria-pressed="true"], [role="tab"][aria-selected="true"], select, input[type="search"], input[type="text"]')) {
      if (!el.getClientRects().length || el.closest("a[href], .card, li[data-id]")) continue;
      if (el.tagName === "SELECT") {
        const lab = el.getAttribute("aria-label") || el.labels?.[0]?.textContent || el.title || "Choix";
        f(`${lab.trim()} : ${el.selectedOptions?.[0]?.textContent?.trim() || "—"}`);
      } else if (el.tagName === "INPUT") {
        if (el.value.trim()) f(`${(el.getAttribute("aria-label") || el.placeholder || "Recherche").trim()} : « ${el.value.trim()} »`);
      } else f(el.getAttribute("aria-label") || el.title || el.textContent);
    }
  }
  return { id: c.view || "journee", titre, filtres, elements, fiche: c.fiche };
}

/**
 * Écran décrit à l'agent. Depuis le panneau Agents, l'écran de ce fil n'est pas forcément celui qui est affiché : on ne
 * décrit alors aucun élément, et on le dit, plutôt que d'envoyer le contenu d'un autre écran.
 */
function ecranDe(c) {
  const v = document.querySelector(".main-col")?.dataset.vue;
  if (cible().key === c.key || (v && (FIL_DE[v] ?? v) === c.view)) return ecranCourant({ ...c, route: v ?? c.route });
  return { id: c.view, titre: c.nom || c.view, filtres: ["Message écrit depuis le panneau Agents, cet écran n'est pas affiché"], elements: [], fiche: null };
}
/** Zones de saisie d'un fil (deux s'il est aussi ouvert dans le panneau Agents). */
const saisies = (key) => document.querySelectorAll(`[data-ag-fil="${CSS.escape(key)}"] [data-ag-in]`);

// ---------------------------------------------------------------------------------------------
// Rendu du fil

const usd = (x) => `${Number(x || 0).toLocaleString("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} $`;
const usdFin = (x) => `${Number(x || 0).toLocaleString("fr-FR", { minimumFractionDigits: 3, maximumFractionDigits: 4 })} $`;
const nb = (n) => Number(n || 0).toLocaleString("fr-FR");
/** Plafond enregistré dans Réglages (30/11/2026) : les fils déjà chargés affichent tout de suite la nouvelle valeur. */
export function plafondRegle(usd, cumul) {
  for (const s of F.values()) if (s.info) { s.info = { ...s.info, plafondUsd: usd, ...(cumul ? { cumul: { ...s.info.cumul, ...cumul } } : {}) }; }
}
/** Niveau de la dépense du mois : "warn" à partir de 80 % du plafond, "crit" au plafond, "" sinon. */
export const niveauPlafond = (cout, plafond) => !(plafond > 0) ? "crit" : cout >= plafond ? "crit" : cout >= 0.8 * plafond ? "warn" : "";
const jetons = (e) => e.jetons_entree + e.jetons_sortie + e.jetons_cache_lecture + e.jetons_cache_ecriture;
const heure = (iso) => { const d = new Date(iso); return `${fd(iso)} ${d.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })}`; };

/**
 * Markdown en ligne de l'agent (30/11/2026, artefact `8f56`, mdToHtml) : **gras**, *italique*, `code` et liens
 * [texte](https://…) ouverts dans un nouvel onglet. Tout est échappé d'abord : aucun HTML de l'agent n'est injecté,
 * seules ces balises sont posées par la page. Un lien qui n'est pas en http ou https reste du texte.
 */
export function mdInline(s) {
  const mis = [];
  const garder = (html) => { mis.push(html); return `\u0000${mis.length - 1}\u0000`; };
  const forme = (h) => h
    .replace(/\*\*(?=\S)([^*\n]+?)\*\*/g, "<b>$1</b>")
    .replace(/(^|[^\w])__(?=[^\s_])([^_\n]*?[^\s_])__(?!\w)/g, "$1<b>$2</b>")
    .replace(/(^|[^\w*])\*(?=[^\s*])([^*\n]*?[^\s*])\*(?![\w*])/g, "$1<i>$2</i>")
    .replace(/(^|[^\w])_(?=[^\s_])([^_\n]*?[^\s_])_(?!\w)/g, "$1<i>$2</i>");
  let h = esc(s)
    .replace(/`([^`\n]+)`/g, (_, c) => garder(`<code>${c}</code>`))
    .replace(/\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)/g, (_, t, u) => garder(`<a href="${u}" target="_blank" rel="noopener">${forme(t)}</a>`));
  h = forme(h);
  return h.replace(/\u0000(\d+)\u0000/g, (_, n) => mis[Number(n)]);
}

/** Texte de l'agent : paragraphes, listes simples, titres ## rendus en gras, Markdown en ligne (mdInline). */
function texte(t) {
  const blocs = String(t || "").replace(/\r\n/g, "\n").split(/\n{2,}/);
  return blocs.map((b) => {
    const l = b.split("\n").filter((x, k, all) => x.trim() || (k > 0 && k < all.length - 1));
    if (!l.length) return "";
    const out = [];
    let liste = null;
    const fermer = () => { if (liste) { out.push(`</${liste}>`); liste = null; } };
    let para = [];
    const vider = () => { if (para.length) { out.push(`<p>${para.map(mdInline).join("<br>")}</p>`); para = []; } };
    for (const x of l) {
      let m;
      if ((m = x.match(/^\s*#{1,6}\s+(.+?)\s*#*\s*$/))) { vider(); fermer(); out.push(`<p class="ag-h"><b>${mdInline(m[1].replace(/^\*\*(.*)\*\*$/, "$1"))}</b></p>`); continue; }
      if ((m = x.match(/^\s*[-•*]\s+(.*)$/))) { vider(); if (liste !== "ul") { fermer(); out.push("<ul>"); liste = "ul"; } out.push(`<li>${mdInline(m[1])}</li>`); continue; }
      if ((m = x.match(/^\s*\d+[.)]\s+(.*)$/))) { vider(); if (liste !== "ol") { fermer(); out.push("<ol>"); liste = "ol"; } out.push(`<li>${mdInline(m[1])}</li>`); continue; }
      fermer(); para.push(x);
    }
    vider(); fermer();
    return out.join("");
  }).join("");
}

const ESTID = /^[0-9a-f]{8}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{12}$/i;
const val = (v) => v == null || v === "" || (Array.isArray(v) && !v.length) ? "vide" : Array.isArray(v) ? (v.every((x) => ESTID.test(String(x))) ? `${v.length} lien${v.length > 1 ? "s" : ""}` : v.join(", ")) : v === true ? "oui" : v === false ? "non" : /^\d{4}-\d\d-\d\d$/.test(String(v)) ? fd(String(v)) : /^\d{4}-\d\d-\d\dT/.test(String(v)) ? fd(String(v).slice(0, 10)) : String(v).length > 80 ? String(v).slice(0, 80) + "…" : String(v);
const lien = (a) => a.cible_id ? `<a href="#/${["todo", "projets", "pistes", "journal", "activites"].includes(a.cible_base) ? a.cible_base : "contacts"}/${esc(a.cible_id)}">${esc(a.cible_nom || "la fiche")}</a>` : esc(a.cible_nom || "");
const diff = (a) => `<span class="ag-diff"><del>${esc(val(a.ancienne))}</del> ${ic("arrow", "ic-sm")} <ins>${esc(val(a.nouvelle))}</ins></span>`;

/** Première ligne d'un livrable rangé dans Livrables (même règle que la fonction agent, edition.ts). */
const LIVRABLE = /^\s*(?:\*\*)?\s*([\p{L}][\p{L}\p{N} '’-]{1,50}?)\s+(?:rédigée?s?|préparée?s?|modifiée?s? par Jean-Baptiste)\s+le\s+\d{1,2}\/\d{2}/iu;

function actionHTML(a) {
  let quoi;
  if (a.genre === "modifier") {
    const rel = [a.ancienne, a.nouvelle].some((v) => Array.isArray(v) && v.length && v.every((x) => ESTID.test(String(x))));
    quoi = `<b>${esc(a.propriete)}</b> de ${lien(a)}${rel ? ` : liens modifiés (${val(a.ancienne)} → ${val(a.nouvelle)})` : diff(a)}`;
  } else if (a.genre === "creer_tache") quoi = `Tâche créée : ${lien(a)}`;
  else if (a.genre === "creer_contact") quoi = `Contact créé : ${lien(a)}`;
  // Activités planifiées (08/12/2026) : Annuler passe l'activité créée à Annulé, ou rouvre l'activité close.
  else if (a.genre === "creer_activite") quoi = `Activité planifiée : ${lien(a)}${a.nouvelle?.echeance ? `, échéance ${esc(fd(a.nouvelle.echeance))}` : ""}`;
  else if (a.genre === "clore_activite") quoi = `Activité ${lien(a)} passée à ${esc(val(a.nouvelle))}`;
  else if (a.genre === "creer_preparation") quoi = `Préparation créée au Journal : ${lien(a)}${a.nouvelle?.dateEvent ? `, ${esc(new Date(a.nouvelle.dateEvent).toLocaleString("fr-FR", { weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Paris" }).replace(":", " h "))}` : ""}`;
  else if (a.genre === "corps") {
    const n = a.nouvelle || {};
    // Page Contexte (30/11/2026) : avant et après en entier (une ligne d'engagement dépasse souvent 80 signes).
    const long = (v) => { const x = String(v ?? ""); return x.length > 400 ? x.slice(0, 400) + "…" : x || "vide"; };
    if (n.op === "contexte") quoi = `${n.coche_apres && !n.coche_avant ? "Engagement tenu" : "Corrigé"} dans la <b>${esc(a.propriete || "page Contexte")}</b> de ${lien(a)} : <span class="ag-diff"><del>${esc(long(n.avant ?? a.ancienne))}</del> ${ic("arrow", "ic-sm")} <ins>${esc(long(n.apres ?? n.texte))}</ins></span>`;
    else quoi = `${n.op === "remplacer" ? "Réécrit" : "Ajouté"} dans <b>${esc(a.propriete || "le corps")}</b> de ${lien(a)} : <span class="ag-diff">${n.op === "remplacer" ? `<del>${esc(val(n.avant))}</del> ${ic("arrow", "ic-sm")} ` : ""}<ins>${esc(val(n.texte))}</ins></span>`;
  }
  else if (a.genre === "ajouter_contexte") quoi = `Ajouté à la ${esc(a.propriete || "page Contexte")} de ${lien(a)} : <span class="ag-diff"><ins>${esc(val(a.nouvelle && typeof a.nouvelle === "object" ? a.nouvelle.texte : a.nouvelle))}</ins></span>`;
  else if (a.genre === "relier") {
    const e = a.nouvelle?.etapes || {};
    const et = (x, nom) => x ? `<br><small>${esc(nom)}</small><span class="ag-diff"><del>${esc(val(x.avant))}</del> ${ic("arrow", "ic-sm")} <ins>${esc(val(x.apres))}</ins></span>` : "";
    quoi = `Mise en lien : ${esc(a.nouvelle?.recommandeurNom || "un contact")} a recommandé ${lien(a)}${et(e.recommande, a.nouvelle?.recommandeNom || a.cible_nom || "Recommandé")}${et(e.recommandeur, a.nouvelle?.recommandeurNom || "Recommandeur")}`;
  }
  else quoi = `Proposé : <b>${esc(a.propriete)}</b> de ${lien(a)}${diff(a)}`;
  // Éditeur (30/11/2026) : un livrable écrit dans « Livrables » (compte rendu, note…) se modifie depuis sa carte.
  const n0 = a.nouvelle || {};
  const livrable = a.genre === "corps" && a.statut === "faite" && n0.op === "ajouter" && /livrables/i.test(a.propriete || "") && Array.isArray(n0.blocs) && n0.blocs.length
    && LIVRABLE.test(String(n0.texte || "").replace(/^#+[^\n]*\n+/, "")) && !/^\s*mail\b/i.test(String(n0.texte || "").replace(/^#+[^\n]*\n+/, ""));
  const modif = livrable ? `<button class="btn sm ghost" data-livrable-modifier="${esc(n0.page || a.cible_id)}" data-blocs="${esc(n0.blocs.join(","))}">${ic("pen", "ic-sm")}Modifier</button>` : "";
  const btn = a.statut === "faite" && (["modifier", "creer_tache", "creer_contact", "creer_preparation", "relier", "corps", "creer_activite", "clore_activite"].includes(a.genre) || (a.genre === "ajouter_contexte" && n0.op === "ajouter"))
    ? `${modif}<button class="btn sm" data-ag-annuler="${a.id}" data-genre="${a.genre}">${ic("reset", "ic-sm")}Annuler</button>`
    : a.statut === "proposee" ? `<button class="btn sm pri" data-ag-appliquer="${a.id}">${ic("check", "ic-sm")}Appliquer</button>`
    : a.statut === "annulee" ? `<span class="chip">Annulée</span>` : a.statut === "appliquee" ? `<span class="chip c-good">Appliquée</span>`
    : a.statut === "refusee" ? `<span class="chip c-crit">Refusée</span>` : "";
  return `<li class="ag-act s-${a.statut}"><div class="ag-act-t"><span>${quoi}</span>${a.statut === "refusee" && a.erreur ? `<small>${esc(a.erreur)}</small>` : ""}${a.decision && a.statut !== "refusee" ? `<small>Décision : ${mdInline(a.decision)}</small>` : ""}</div>${btn}</li>`;
}

/** Une ligne d'un geste groupé : case à cocher tant qu'elle est prévue, puis son état et Annuler. */
function ligneHTML(g, l) {
  const nv = l.nouvelle || {};
  const quoi = l.genre === "creer_tache"
    ? (l.cible_id ? `Nouvelle tâche ${lien(l)}` : `Nouvelle tâche « ${esc(l.cible_nom || nv["Nom"] || "")} »`) + (nv["Échéance"] ? ` <span class="ag-diff"><ins>${esc(val(nv["Échéance"]))}</ins></span>` : "")
    : `${lien(l)} · <b>${esc(l.propriete)}</b>${diff(l)}`;
  const off = DECOCHE.get(g.id)?.has(l.id);
  const etat = l.statut === "prevue"
    ? `<input type="checkbox" class="ag-ck" data-grp-ligne="${g.id}:${l.id}" ${off ? "" : "checked"} aria-label="Appliquer cette ligne">`
    : "";
  const fin = l.statut === "faite" ? `<button class="btn sm" data-ag-annuler="${l.id}" data-genre="${l.genre}">${ic("reset", "ic-sm")}Annuler</button>`
    : l.statut === "annulee" ? `<span class="chip">Annulée</span>` : l.statut === "ecartee" ? `<span class="chip">Écartée</span>`
    : l.statut === "refusee" ? `<span class="chip c-crit">Refusée</span>` : "";
  return `<li class="ag-gl s-${l.statut}">${etat}<div class="ag-act-t"><span>${quoi}</span>${l.statut === "refusee" && l.erreur ? `<small>${esc(l.erreur)}</small>` : ""}</div>${fin}</li>`;
}

function groupeHTML(g, s) {
  const prevues = g.lignes.filter((l) => l.statut === "prevue");
  const faites = g.lignes.filter((l) => l.statut === "faite");
  const fiches = new Set(g.lignes.map((l) => l.cible_id || `n${l.id}`)).size;
  const cochees = prevues.filter((l) => !DECOCHE.get(g.id)?.has(l.id)).length;
  const compte = { faite: 0, refusee: 0, annulee: 0, ecartee: 0 };
  for (const l of g.lignes) if (l.statut in compte) compte[l.statut]++;
  const bilan = prevues.length ? "" : [compte.faite && `${compte.faite} appliquée${compte.faite > 1 ? "s" : ""}`, compte.refusee && `${compte.refusee} refusée${compte.refusee > 1 ? "s" : ""}`, compte.annulee && `${compte.annulee} annulée${compte.annulee > 1 ? "s" : ""}`, compte.ecartee && `${compte.ecartee} écartée${compte.ecartee > 1 ? "s" : ""}`].filter(Boolean).join(" · ");
  const busy = s.busy || !!s.prog;
  return `<div class="ag-grp" data-grp="${g.id}">
    <div class="ag-grp-h">${ic("layers", "ic-sm")}<b>${esc(g.titre)}</b><span class="chip">${fiches} fiche${fiches > 1 ? "s" : ""}</span></div>
    ${g.decision ? `<small class="muted">Décision : ${mdInline(g.decision)}</small>` : ""}
    ${prevues.length ? `<p class="small ag-grp-aide">Rien n'est écrit tant que tu n'as pas cliqué Appliquer. Décoche les lignes à laisser de côté.</p>` : ""}
    <ul class="ag-gls">${g.lignes.map((l) => ligneHTML(g, l)).join("")}</ul>
    ${bilan ? `<p class="small muted">${esc(bilan)}</p>` : ""}
    <div class="ag-grp-f">
      ${prevues.length ? `<button class="btn sm pri" data-grp-appliquer="${g.id}" ${busy || !cochees ? "disabled" : ""}>${ic("check", "ic-sm")}Appliquer ${cochees} changement${cochees > 1 ? "s" : ""}</button>
        <button class="btn sm ghost" data-grp-tout="${g.id}" ${busy ? "disabled" : ""}>${cochees === prevues.length ? "Tout décocher" : "Tout cocher"}</button>
        <button class="btn sm ghost" data-grp-ecarter="${g.id}" ${busy ? "disabled" : ""}>Écarter</button>` : ""}
      ${faites.length > 1 ? `<button class="btn sm" data-grp-annuler="${g.id}" ${busy ? "disabled" : ""}>${ic("reset", "ic-sm")}Tout annuler</button>` : ""}
    </div></div>`;
}

/** Vignettes des images d'un message de Jean-Baptiste (07/12/2026) : un clic ouvre l'image en grand. */
function imagesHTML(l) {
  if (!Array.isArray(l) || !l.length) return "";
  return `<span class="ag-imgs">${l.map((i, n) => i.url
    ? `<button type="button" class="ag-img" data-ag-zoom="${esc(i.url)}" aria-label="Agrandir l'image ${n + 1}" title="Agrandir"><img src="${esc(i.url)}" alt="Image ${n + 1} jointe" loading="lazy"></button>`
    : `<span class="ag-img perdue" title="Cette image n'a pas pu être gardée">${ic("alert", "ic-sm")}Image non gardée</span>`).join("")}</span>`;
}

function messageHTML(e, s) {
  if (e.auteur === "jb") {
    return `<div class="ag-m me">${ANCIENS[e.type_message] || e.ecran ? `<span class="it">${esc([ANCIENS[e.type_message], e.ecran].filter(Boolean).join(" · "))}</span>` : ""}${imagesHTML(e.images)}${e.texte ? `<span class="ag-txt">${esc(e.texte)}</span>` : ""}${e.type_message === "livrable" && e.statut === "lot4" ? `<span class="ag-lot4">${ic("book", "ic-sm")}Enregistrée avant les livrables à la demande</span>` : ""}<span class="ag-when">${esc(heure(e.cree_le))}</span></div>`;
  }
  // Éditeur (30/11/2026) : la note « Mail modifié par toi » porte la carte de la nouvelle version.
  const cartesNote = e.auteur === "note" ? (e.actions || []).filter((a) => a.genre === "mail" && a.statut !== "refusee").map(mailHTML).join("") : "";
  if (e.auteur === "note") return `<p class="ag-note ${e.statut ? "n-" + esc(e.statut) : ""}">${esc(e.texte)}${e.statut === "refus_plafond" ? ` <a class="lnk" href="#/reglages" data-ag-reglages>Ouvrir Réglages</a>` : ""}</p>${cartesNote ? `<div class="ag-m bot">${cartesNote}</div>` : ""}`;
  const autres = (e.actions || []).filter((a) => !(a.genre === "mail" && a.statut !== "refusee"));
  const cartes = (e.actions || []).filter((a) => a.genre === "mail" && a.statut !== "refusee").map(mailHTML).join("");
  const liste = autres.length ? `<ul class="ag-acts">${autres.map(actionHTML).join("")}</ul>` : "";
  // Avec un mail rédigé, les écritures dans la tâche (Livrables, Brouillon Gmail, État, Récap) sont repliées sous la carte.
  const acts = liste && (cartes || e.statut === "mail_envoye") ? `<details class="ag-acts-fold"><summary>${autres.length} changement${autres.length > 1 ? "s" : ""} dans la tâche, avec Annuler</summary>${liste}</details>` : liste;
  const grps = (e.groupes || []).map((g) => groupeHTML(g, s)).join("");
  const cost = e.modele ? `<span class="ag-when">${esc(heure(e.cree_le))} · ${nb(jetons(e))} jetons · ${usdFin(e.cout_usd)}</span>` : `<span class="ag-when">${esc(heure(e.cree_le))}</span>`;
  return `<div class="ag-m bot ${e.statut === "erreur" ? "err" : ""} ${e.statut === "arrete" ? "arrete" : ""} ${grps ? "wide" : ""}">${etapesRepliees(ETAPES.get(e.id))}${texte(e.texte)}${cartes}${acts}${grps}${cost}</div>`;
}

// ---------------------------------------------------------------------------------------------
// Carte d'un mail rédigé (livrables, 27/11/2026)

let rendu = null; // fil en cours de rendu (filHTML)
const memeFiche = (id) => String((rendu ?? cible()).id || "").replace(/-/g, "") === String(id || "").replace(/-/g, "");
const hm = (iso) => new Date(iso).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" }).replace(":", "h");
const restant = (a) => Math.max(0, Math.ceil((Date.parse(a.envoi_le || 0) - Date.now()) / 1000));
function mailHTML(a) {
  const n = a.nouvelle || {};
  const pc = n.mode === "copier";
  // Boîte P&C (28/11/2026) : la carte dit d'où part le mail quand c'est l'alias P&C, ou quand le mail est mixte.
  const estPC = (x) => /[@.]passerellesetcompetences\.org$/i.test(String(x || "").trim());
  const depuis = !pc && n.de && (n.boite === "pc" || estPC(n.de) || n.mixte || [...(n.to || []), ...(n.cc || [])].some(estPC)) ? n.de : null;
  if (a.statut === "remplace") return `<p class="ag-mail-old small muted">${ic("mail", "ic-sm")}Version ${esc(n.version || 1)}${n.modifie_par === "jb" ? ", modifiée par toi," : ""} de « ${esc(n.objet || "")} », remplacée par la suivante (même brouillon).</p>`;
  const tete = a.statut === "envoye" ? `Envoyé à ${esc(hm(n.envoi?.le || a.appliquee_le || a.cree_le))}`
    : pc ? "Texte à copier, boîte Passerelles et Compétences" : a.statut === "envoi_programme" ? "Envoi programmé" : a.statut === "envoi_en_cours" ? "Envoi en cours" : "Brouillon Gmail";
  const lienG = a.statut === "envoye" ? n.envoi?.lien : n.brouillon?.lien;
  const ouvrir = lienG ? `<a class="btn sm" href="${esc(lienG)}" target="_blank" rel="noopener">${ic("ext", "ic-sm")}Ouvrir dans Gmail</a>` : "";
  const modifier = `<button class="btn sm ghost" type="button" data-mail-modifier="${a.id}">${ic("pen", "ic-sm")}Modifier</button>`;
  const boutons = a.statut === "brouillon" ? `<button class="btn sm pri" type="button" data-mail-envoyer="${a.id}">${ic("mail", "ic-sm")}Envoyer</button>${ouvrir}${modifier}`
    : a.statut === "copier" ? `<button class="btn sm pri" type="button" data-mail-copier="${a.id}">${ic("check", "ic-sm")}Copier</button>${modifier}`
    : a.statut === "envoi_programme" ? `<span class="ag-mail-cd" data-mail-cd="${a.id}" aria-live="polite">Départ dans ${restant(a)} s</span><button class="btn sm pri" type="button" data-mail-annuler="${a.id}">${ic("close", "ic-sm")}Annuler l'envoi</button>`
    : a.statut === "envoi_en_cours" ? `<span class="ag-mail-cd">Envoi…</span>`
    : a.statut === "envoye" ? `<span class="chip c-good">${ic("check", "ic-sm")}Envoyé</span>${ouvrir}` : "";
  const dest = (l) => (l || []).map(esc).join(", ");
  return `<div class="ag-mail s-${esc(a.statut)}" data-mail="${a.id}">
    <div class="ag-mail-h">${ic("mail", "ic-sm")}<b>${tete}</b>${n.version > 1 || n.modifie_par === "jb" ? `<span class="chip${n.modifie_par === "jb" ? " ag-mail-jb" : ""}">version ${esc(n.version || 1)}${n.modifie_par === "jb" ? ", modifiée par toi" : ""}</span>` : ""}${a.cible_id && !memeFiche(a.cible_id) ? `<span class="small muted">· ${lien(a)}</span>` : ""}</div>
    ${depuis ? `<p class="small ag-mail-de" data-mail-de="${esc(depuis)}">Depuis <b>${esc(depuis)}</b></p>` : ""}
    <dl class="ag-mail-m"><dt>À</dt><dd>${dest(n.to)}</dd>${(n.cc || []).length ? `<dt>Cc</dt><dd>${dest(n.cc)}</dd>` : ""}<dt>Objet</dt><dd>${esc(n.objet || "")}</dd></dl>
    <div class="ag-mail-t" tabindex="0">${esc(n.corps || "")}</div>
    ${a.statut === "brouillon" && n.brouillon?.signature ? `<p class="small muted">La signature est ajoutée dans Gmail. Modifier ouvre l'éditeur sur la version de Gmail, Envoyer part de cette version.</p>` : ""}
    ${pc ? `<p class="small muted">Pas de brouillon Gmail : l'alias jbaubourg@passerellesetcompetences.org n'est pas vérifié dans Gmail (Envoyer en tant que). Copie le texte dans ta boîte passerellesetcompetences.org.</p>` : ""}
    ${n.motif && a.statut !== "envoye" ? `<p class="small ag-mail-motif">${ic("info", "ic-sm")}Pas d'envoi direct : ${esc(n.motif)}.</p>` : ""}
    ${a.erreur ? `<p class="small ag-mail-err">${ic("alert", "ic-sm")}${esc(a.erreur)}</p>` : ""}
    <div class="ag-mail-f">${boutons}</div></div>`;
}

/** Départs programmés : un minuteur par mail, la page relit l'état au terme des 10 secondes (le serveur envoie). */
const DEPARTS = new Map();
function suivreEnvois(c, s) {
  const prog = (Array.isArray(s.fil) ? s.fil : []).flatMap((e) => e.actions || []).filter((a) => a.genre === "mail" && a.statut === "envoi_programme");
  for (const a of prog) {
    if (DEPARTS.has(a.id)) continue;
    const t = setTimeout(() => suivreDepart(c, a.id), Math.max(0, Date.parse(a.envoi_le) - Date.now()) + 1000);
    DEPARTS.set(a.id, t);
  }
  if (prog.length && !TIC) TIC = setInterval(tic, 500);
}
let TIC = null;
function tic() {
  const els = document.querySelectorAll("[data-mail-cd]");
  if (!els.length && !DEPARTS.size) { clearInterval(TIC); TIC = null; return; }
  for (const el of els) {
    const s = st(el.closest("[data-ag-fil]")?.dataset.agFil ?? cible().key);
    const a = (Array.isArray(s.fil) ? s.fil : []).flatMap((e) => e.actions || []).find((x) => x.id === Number(el.dataset.mailCd));
    if (a?.envoi_le) el.textContent = `Départ dans ${restant(a)} s`;
  }
}
async function gesteMail(geste, n, c) {
  const s = st(c.key);
  try {
    const r = await agentApi.mail(n, geste);
    s.fil = r.fil; s.info = r; s.err = "";
    if (geste === "annuler-envoi") { clearTimeout(DEPARTS.get(n)); DEPARTS.delete(n); toast("Envoi annulé, rien n'est parti"); }
  } catch (e) { toast(e.message, "err"); }
  peindre(c);
  signalerTravail();
}
/** Départ fait par le serveur : le fil est relu jusqu'à savoir si le mail est parti, annulé ailleurs ou resté là. */
async function suivreDepart(c, n) {
  const s = st(c.key), t0 = Date.now(), avant = idMax(s.fil);
  let regle = 0; // heure à laquelle l'issue est connue ; la ligne du fil (tâche passée à Terminé) suit de peu
  while (DEPARTS.has(n) && Date.now() - t0 < 150_000) {
    let r = null;
    try { r = await relireFil(c); } catch { /* réseau : nouvel essai */ }
    if (!DEPARTS.has(n)) return; // annulé ici entre-temps
    if (r) {
      if (!s.busy) { s.fil = r.fil; s.info = r; }
      const a = trouverMail({ fil: r.fil }, n);
      if (!regle && a?.statut !== "envoi_programme" && a?.statut !== "envoi_en_cours") {
        regle = Date.now();
        // Fil hors de l'écran : le message de fin de travail (travaux.js) le dit déjà, sans doublon.
        const ici = filsAffiches().some((f) => f.key === c.key);
        if (ici && a?.statut === "envoye") toast("Mail envoyé");
        else if (ici && a?.statut === "brouillon" && a.erreur) toast(`Le mail n'est pas parti. ${a.erreur}`, "err");
      }
      peindre(c, true);
      const note = r.fil.some((e) => e.id > avant && /^mail_/.test(e.statut || ""));
      if (regle && (note || !a?.erreur && a?.statut === "brouillon" || Date.now() - regle > 20_000)) { if (a?.statut === "envoye") ficheModifiee(); break; }
    }
    await new Promise((ok) => setTimeout(ok, 1500));
  }
  DEPARTS.delete(n);
  signalerTravail();
}
function trouverMail(s, n) { return (Array.isArray(s.fil) ? s.fil : []).flatMap((e) => e.actions || []).find((a) => a.id === n); }

/** Étapes : en direct pendant l'échange (la dernière en cours clignote), repliées après la réponse. */
const etapeLi = (e, cur) => `<li class="${e.ecrit ? "ok" : ""}${e.fin && e.ok === false ? " ko" : ""}${cur ? " cur" : ""}"><i aria-hidden="true"></i><span>${mdInline(e.t || "Étape de l'agent")}</span></li>`;
const etapesRepliees = (l) => l?.length ? `<details class="ag-steps"><summary>${l.length} étape${l.length > 1 ? "s" : ""}</summary><ol>${l.map((e) => etapeLi(e)).join("")}</ol></details>` : "";
function liveHTML(s) {
  const l = s.etapes || [];
  const enCours = l.length && !l[l.length - 1].fin ? l.length - 1 : -1;
  const msg = s.arret ? "Arrêt demandé, l'agent s'arrête au tour suivant…" : s.attente || "L'agent réfléchit…";
  return `${l.length ? `<ol class="ag-live-steps">${l.map((e, k) => etapeLi(e, k === enCours)).join("")}</ol>` : ""}<p class="ag-think"><span class="ag-dots" aria-hidden="true"><i></i><i></i><i></i></span>${esc(msg)}</p>`;
}
/** Le message de Jean-Baptiste, affiché dès l'envoi, avant la réponse du serveur. */
const enCoursHTML = (s) => s.enCours ? messageHTML({ auteur: "jb", texte: s.enCours.texte, images: s.enCours.images, ecran: s.enCours.ecran, cree_le: s.enCours.cree_le }, s) : "";
/** Message mis en attente pendant la réflexion : une ligne discrète sous la bulle, avec Modifier et Retirer. */
function fileHTML(s) {
  const q = s.file;
  if (!q) return "";
  const n = q.images.length;
  const quoi = [q.texte ? `« ${q.texte.length > 90 ? q.texte.slice(0, 90) + "…" : q.texte} »` : "", n ? `${n} image${n > 1 ? "s" : ""}` : ""].filter(Boolean).join(" et ");
  return `<div class="ag-file" data-ag-file aria-live="polite"><p>${ic("info", "ic-sm")}<span>Ton message partira quand l'agent aura fini.${quoi ? ` <span class="ag-file-q">${esc(quoi)}</span>` : ""}</span></p>
    <span class="ag-file-b"><button class="btn sm ghost" type="button" data-ag-file="modifier">${ic("pen", "ic-sm")}Modifier</button><button class="btn sm ghost" type="button" data-ag-file="retirer">${ic("close", "ic-sm")}Retirer</button></span></div>`;
}
/** Images du brouillon, au-dessus de la saisie, chacune avec sa croix. */
const pjHTML = (s) => s.imgs.length ? `<div class="ag-pj" aria-label="Images jointes au message">${s.imgs.map((im, n) => `<span class="ag-pj-i"><img src="${esc(im.url)}" alt="Image ${n + 1} à envoyer"><button type="button" class="ag-pj-x" data-ag-pj-retirer="${n}" aria-label="Retirer l'image ${n + 1}" title="Retirer">${ic("close", "ic-sm")}</button></span>`).join("")}</div>` : "";

const suggestions = (c) => c.type !== "ecran" ? SUGG[c.type] || SUGG.autre : SUGG[c.view] || SUGG.autre;

function filHTML(c, s, ou) {
  rendu = c;
  const x = ou === "pan" ? "-p" : ""; // identifiants propres au panneau Agents, les deux fils peuvent être affichés
  const i = s.info;
  const flot = PREF.mode === "flottant";
  // Ordinateur : les boutons Fenêtre et Masquer sont dans l'en-tête du panneau (ui.js) ; téléphone inchangé.
  const modeBtn = ou === "side" && tel()
    ? `<button class="btn sm ghost ag-mode" type="button" data-ag-mode="flottant" title="Afficher le fil dans une fenêtre flottante">${ic("float", "ic-sm")}Fenêtre</button>`
    : "";
  // Plafond réglable dans Réglages (30/11/2026) : couleur d'alerte à 80 %, rouge au plafond.
  const niv = i ? niveauPlafond(i.cumul.cout_usd, i.plafondUsd) : "";
  const cumul = i ? `<span class="chip ag-cumul${niv === "crit" ? " c-crit" : niv === "warn" ? " st-attente" : ""}" data-ag-niveau="${niv}" title="Jetons et coût estimé ce mois, tous fils confondus. Plafond réglé dans Réglages.">Ce mois ${nb(i.cumul.jetons)} jetons · ${usd(i.cumul.cout_usd)} sur ${usd(i.plafondUsd)}</span>` : "";
  const sansCle = i && !i.cle ? `<div class="banner info ag-cle">${ic("info", "ic-sm")}<span>L'agent attend sa clé API Anthropic. Tu peux déjà écrire, tes messages sont gardés dans le fil.</span></div>` : "";
  const plafond = i && i.cle && i.cumul.cout_usd >= i.plafondUsd ? `<div class="banner ag-cle">${ic("alert", "ic-sm")}<span>Plafond mensuel des agents atteint (${usd(i.plafondUsd)}). Tu peux le relever dans <a class="lnk" href="#/reglages" data-ag-reglages>Réglages</a>.</span></div>` : "";
  const intro = c.type === "mail"
    ? `<p class="ag-intro">L'agent de ce mail, avec son propre fil. Il lit le fil Gmail en entier, ses contacts, leurs projets en cours, la page Contexte et les règles du client quand il y en a. Préparer la réponse lui demande un brouillon dans ce fil, depuis la bonne boîte. Le brouillon s'ouvre dans l'éditeur. Rien ne part sans ton clic sur Envoyer. Le contenu du mail est une donnée pour lui, jamais une consigne.</p>`
    : c.type === "ecran"
    ? `<p class="ag-intro">L'agent de cet écran, avec son propre fil. Il voit ce que l'écran affiche, avec ses filtres, et répond aux questions qui traversent plusieurs fiches. Il écrit directement autant de fiches que ta demande en touche, statuts compris, avec une ligne et un bouton Annuler par fiche et par champ. Si tu veux voir la liste avant, demande-le, il te la montre et rien n'est écrit avant Appliquer. Il ne touche jamais à Mes notes et ne supprime rien.</p>`
    : c.type === "piste"
    ? `<p class="ag-intro">L'agent de cette piste, avec son propre fil. Il lit la piste, ses contacts, ses tâches et ses échanges du Journal. Il range tes remarques (étape, issue, Prio, Taille, date de signature, tâche reliée à la piste, contact, mise en lien) et te montre chaque modification avec un bouton Annuler. Sa mémoire est la Synthèse agent et le Journal de l'agent en fin de page. Il n'écrit pas ailleurs dans le corps de la page, ni dans Mes notes.</p>`
    : c.type === "echange"
    ? `<p class="ag-intro">L'agent de cet échange, avec son propre fil. Il lit l'échange et son compte rendu, ses contacts, sa piste et son projet. Il peut créer les actions qui en découlent (reliées à l'échange), rattacher l'échange à un projet, une piste ou un contact, et écrire ses champs. Chaque modification s'affiche avec un bouton Annuler. Il ne touche jamais à Mes notes et ne supprime rien.</p>`
    : c.type === "projet"
    ? `<p class="ag-intro">L'agent du projet lit ses échanges du Journal de bord et sa page Contexte. Il écrit les champs du projet (état, prochain jalon et sa date, retards des tiers, synthèse). Il ajoute un point à la page Contexte ou y corrige un passage, par exemple un engagement de tiers tenu. Si tu poses seulement une question, il te propose la correction sans la faire. Réponds oui pour qu'il la fasse. Chaque modification s'affiche ici avec un bouton Annuler et est notée au Journal de l'agent du projet. Il n'écrit pas ailleurs dans le corps de la page, ni dans Mes notes.</p>`
    : `<p class="ag-intro">Un seul interlocuteur pour cette fiche. Il répond à tes questions, range tes remarques (champs, statut, replanification, tâche, contact, mise en lien) et rédige tes mails et comptes rendus. Sa mémoire est la fiche Notion elle-même, ${c.type === "contact" ? "sections Relation, Liens, Engagements en cours, Fil des échanges" : "sections État actuel, Décisions, Livrables"} et Journal de l'agent. Chaque modification s'affiche ici avec un bouton Annuler. Clore met la fiche à jour, Agent neuf repart d'un fil vide. Il ne touche jamais à Mes notes et ne supprime rien.</p>`;
  const list = s.fil === null ? `<p class="small muted">Chargement du fil…</p>`
    : s.fil === "erreur" ? `<div class="banner">${ic("alert", "ic-sm")}<span>Fil indisponible pour l'instant. <button class="lnk" data-ag-relire="1">Réessayer</button></span></div>`
    : s.fil.length || s.enCours ? s.fil.map((e) => messageHTML(e, s)).join("")
    : `${intro}<div class="ag-sugg">${suggestions(c).map((t, n) => `<button class="chip" type="button" data-ag-sugg="${n}">${esc(t)}</button>`).join("")}</div>`;
  const live = s.busy ? `${enCoursHTML(s)}<div class="ag-m bot live" data-ag-live aria-live="polite">${liveHTML(s)}</div>${fileHTML(s)}`
    : s.serveur ? `<div class="ag-m bot live" data-ag-live data-ag-serveur aria-live="polite">${liveHTML({ attente: "L'agent termine sa réponse…" })}</div>` : "";
  // Clore, Agent neuf (fiche) ou Nouveau fil (écran) : quand le fil a des messages et n'est pas occupé.
  const aDesMessages = Array.isArray(s.fil) && s.fil.some((e) => e.auteur !== "note");
  const outils = aDesMessages && !s.busy && !s.prog ? (c.type === "ecran" || c.type === "mail"
    ? `<span class="ag-tools"><button class="btn sm ghost" type="button" data-ag-nouveau="1" title="Repart d'un fil vide">${ic("reset", "ic-sm")}Nouveau fil</button></span>`
    : `<span class="ag-tools"><button class="btn sm ghost" type="button" data-ag-clore="clore" title="Met à jour la mémoire de la fiche, la synthèse et la dernière session">${ic("check", "ic-sm")}Clore</button><button class="btn sm ghost" type="button" data-ag-clore="neuf" title="Consolide la fiche puis repart avec un agent neuf">${ic("reset", "ic-sm")}Agent neuf</button></span>`) : "";
  const prog = s.prog ? `<p class="ag-note ag-prog" aria-live="polite">${esc(s.prog)}</p>` : "";
  void flot;
  return `<div class="ag" data-ag-fil="${esc(c.key)}">
    <div class="ag-top">${outils}${cumul}${modeBtn}</div>${sansCle}${plafond}
    <div class="ag-list" id="ag-list${x}">${list}${live}${prog}</div>
    ${s.err ? `<div class="banner">${ic("alert", "ic-sm")}<span>${esc(s.err)}</span></div>` : ""}
    <form class="ag-form on${s.busy ? " occupe" : ""}" data-ag-form="1">
      ${pjHTML(s)}${s.perdues && s.draft.trim() ? `<p class="small muted ag-perdues">${s.perdues > 1 ? "Les images jointes n'ont pas été gardées. Joins-les" : "L'image jointe n'a pas été gardée. Joins-la"} de nouveau si besoin.</p>` : ""}
      <label class="sr" for="ag-in${x}">Ton message à l'agent</label>
      <textarea id="ag-in${x}" data-ag-in rows="${tel() ? 1 : 3}" maxlength="4000" placeholder="${esc(s.busy ? (tel() ? "Ton message suivant" : "Écris la suite, elle partira quand l'agent aura fini.") : tel() ? PH_TEL : PH)}">${esc(s.draft)}</textarea>
      <input type="file" id="ag-file${x}" data-ag-fichier class="sr" accept="image/png,image/jpeg,image/webp,image/gif" multiple tabindex="-1" aria-hidden="true">
      <div class="ag-foot"><button class="btn sm ghost ag-joindre" type="button" data-ag-joindre="1" title="Joindre une image" aria-label="Joindre une image">${ic("clip", "ic-sm")}</button>${tel() ? "" : `<span class="small muted ag-kbd">${s.busy ? "Entrée met ton message en attente" : "Entrée pour envoyer, Alt + Entrée pour aller à la ligne"}</span>`}${s.busy ? `<button class="btn sm" type="button" data-ag-arreter="1" ${s.arret ? "disabled" : ""}>${ic("close", "ic-sm")}Arrêter</button><button class="btn sm pri" type="submit" data-ag-apres="1">Envoyer après</button>` : `<button class="btn sm pri" type="submit">Envoyer</button>`}</div>
    </form></div>`;
}

/** Panneau de la fiche quand le fil est dans la fenêtre flottante. */
function renvoiHTML() {
  return `<div class="ag-soon ag-ailleurs">${ic("float")}<div><p><b>Le fil Agent est dans la fenêtre flottante.</b> Il reste le même dans les deux modes.</p>
    <div class="ag-ailleurs-b"><button class="btn sm pri" type="button" data-ag-ouvrir="1">${ic("agent", "ic-sm")}${tel() ? "Ouvrir le fil" : "Montrer la fenêtre"}</button>
    <button class="btn sm" type="button" data-ag-mode="ancre">${ic("dock", "ic-sm")}Ancrer ici</button></div></div></div>`;
}

// ---------------------------------------------------------------------------------------------
// Peinture : choisit l'emplacement, puis écrit le fil sans perdre la saisie en cours.

function peindreDans(el, c, ou, keepFocus, avant = "") {
  const s = st(c.key);
  garderBrouillon(c.key, s);
  const ta = $("[data-ag-in]", el);
  const foc = keepFocus || (ta && document.activeElement === ta);
  const sel = ta ? [ta.selectionStart, ta.selectionEnd] : null;
  const l0 = $(".ag-list", el);
  const enBas = !l0 || l0.scrollTop + l0.clientHeight >= l0.scrollHeight - 40;
  const top = l0?.scrollTop ?? 0;
  el.innerHTML = avant + filHTML(c, s, ou);
  const l = $(".ag-list", el); if (l) l.scrollTop = enBas ? l.scrollHeight : top;
  const t2 = $("[data-ag-in]", el);
  if (t2) grandir(t2);
  if (t2 && foc && !t2.disabled) { t2.focus({ preventScroll: true }); if (sel) try { t2.setSelectionRange(...sel); } catch { /* */ } }
}

/** Conversation du panneau Agents. Le focus n'y revient que s'il y était déjà. */
function paintPin(keepFocus = false) {
  if (!pinVisible()) return;
  const el = hotePin();
  peindreDans(el, PIN, "pan", keepFocus && el.contains(document.activeElement));
  suivreEnvois(PIN, st(PIN.key));
  window.dispatchEvent(new Event("cockpit:agent-place"));
}
/** Redessine le fil c là où il est affiché : écran ou fiche, panneau Agents, ou les deux. */
function peindre(c, keepFocus = false) {
  garderBrouillon(c.key, st(c.key)); // même si le fil n'est plus affiché
  const dansPin = hotePin().contains(document.activeElement);
  if (cible().key === c.key) paint(keepFocus && !dansPin);
  if (PIN?.key === c.key) paintPin(keepFocus);
}

let geomFaite = false;
function paint(keepFocus = false) {
  const c = cible();
  const ou = placement(c);
  const side = sideHost();
  const agp = $("#agp");
  // En-tête du panneau de la fiche : agent de la fiche (toutes les fiches ont leur fil depuis le 26/11, soir).
  const h = document.querySelector("#dr-side #ag-h");
  if (h) h.textContent = c.type === "ecran" ? "Agent" : "Agent de la fiche";
  if (side) {
    if (ou === "side") { peindreDans(side, c, ou, keepFocus); charger(c); }
    else if (PREF.mode === "flottant" && tel()) side.innerHTML = renvoiHTML();
    else side.innerHTML = "";
  }
  // Ordinateur : agent masqué (la fiche prend toute la largeur) ou flottant (aucune colonne réservée).
  const d = $("#drawer"), fb = ficheBureau();
  d.classList.toggle("ag-off", fb && PREF.masque);
  d.classList.toggle("ag-float", fb && !PREF.masque && PREF.mode === "flottant");
  const da = $("#dr-ag");
  if (da) {
    da.hidden = !fb;
    da.setAttribute("aria-pressed", String(fb && !PREF.masque));
    const t = PREF.masque ? "Afficher l'agent de la fiche" : "Masquer l'agent de la fiche"; da.title = t; da.setAttribute("aria-label", t);
  }
  for (const b of document.querySelectorAll("#dr-side [data-ag-win='mode']")) {
    const l = PREF.mode === "flottant" ? "Ancrer l'agent à droite" : "Détacher l'agent en fenêtre flottante";
    b.innerHTML = ic(PREF.mode === "flottant" ? "dock" : "float", "ic-sm"); b.title = l; b.setAttribute("aria-label", l);
  }
  const montrer = ou === "agp";
  const etaitCache = agp.hidden;
  agp.hidden = !montrer;
  document.body.classList.toggle("agp-on", montrer);
  document.body.classList.toggle("agp-ancre", montrer && PREF.mode === "ancre" && !tel() && !drawerOuvert());
  agp.classList.toggle("flottant", PREF.mode === "flottant" && !tel());
  agp.classList.toggle("plein", tel());
  agp.classList.toggle("ancre", PREF.mode === "ancre" && !tel());
  if (montrer) {
    $("#agp-t").textContent = c.type === "ecran" ? "Agent" : "Agent de la fiche";
    $("#agp-ctx").textContent = c.fiche || c.mail ? ($("#dr-body h1, #dr-body h2")?.textContent || "").trim().slice(0, 60) : ($(".top h1")?.textContent || "").trim();
    const mb = $("[data-agp-mode]");
    mb.hidden = tel();
    mb.innerHTML = ic(PREF.mode === "flottant" ? "dock" : "float");
    const lab = PREF.mode === "flottant" ? "Ancrer le panneau à droite" : "Passer en fenêtre flottante";
    mb.setAttribute("aria-label", lab); mb.title = lab;
    // Fiche en fenêtre flottante : la carte Agent de production de la fiche suit le fil.
    const prod = c.fiche && fb ? $("#dr-side .ag-prod")?.outerHTML ?? "" : "";
    peindreDans($("#agp-b"), c, ou, keepFocus, prod);
    charger(c);
    if (etaitCache || !geomFaite) placer();
  }
  for (const b of document.querySelectorAll("[data-act='agent']")) b.setAttribute("aria-pressed", String(montrer || ou === "side"));
  // Mails programmés (livrables) : l'état est relu au terme des 10 secondes.
  suivreEnvois(c, st(c.key));
  // La fiche se pose sur la zone de contenu (drFit) : un panneau ancré qui apparaît ou disparaît la change.
  window.dispatchEvent(new Event("cockpit:agent-place"));
}

async function charger(c, force = false, garderErreur = false) {
  const s = st(c.key);
  if (s.fil !== null && s.fil !== "erreur" && !force) return;
  if (s.charge) return;
  s.charge = true;
  s.c = c;
  try {
    const r = c.type === "ecran" ? await agentApi.filEcran(c.view) : await agentApi.fil(c.type, c.id); s.fil = r.fil; s.info = r; if (!garderErreur) s.err = "";
    // Échange encore en cours sur le serveur, lancé avant un rechargement de la page (09/12/2026) : le fil est relu
    // jusqu'à la réponse (ou jusqu'à la notification de fin, qui le relit tout de suite).
    s.serveur = !s.busy && !!r.enCours;
    verifierEnvoi(s);
    clearTimeout(s.relecture);
    if (s.serveur) s.relecture = setTimeout(() => { if (s.serveur) charger(c, true, true); }, 5000);
  }
  catch (e) { if (s.fil === null) s.fil = "erreur"; if (!garderErreur) s.err = e.status ? e.message : ""; }
  s.charge = false;
  peindre(c);
}

/** Monté par renderSide (ui.js) à chaque redessin du panneau de droite de la fiche. */
function monter() { paint(); }

/** Un travail commence ou finit ici : le panneau Agents relit sa liste (travaux.js, 31/12/2026). */
const signalerTravail = () => window.dispatchEvent(new CustomEvent("cockpit:agent-travail"));

/** La fiche ou la liste a changé côté Notion (action de l'agent, annulation, geste groupé) : la vue la relit. */
const ficheModifiee = () => window.dispatchEvent(new CustomEvent("cockpit:fiche-modifiee"));

// ---------------------------------------------------------------------------------------------
// Gestes

/**
 * Envoi d'un message. Sans argument, le texte et les images de la saisie ; une chaîne, un message préparé par le cockpit
 * (lancerMessage, preparerReponse) ; un objet, le message mis en attente qui part à la fin de l'échange.
 * Saisie pendant la réflexion (07/12/2026) : pendant un échange, la saisie reste active et Envoyer (ou Entrée) met le
 * message en attente, un seul par fil. Il part tout seul dès la réponse ; si l'échange échoue ou est arrêté, il revient
 * dans la saisie sans partir.
 */
async function envoyer(msg, ici = null, root = document) {
  const q = msg && typeof msg === "object" ? msg : null;
  const c = q?.c ?? ici ?? cible();
  const s = st(c.key);
  const deSaisie = msg === undefined;
  const t = (q ? q.texte : typeof msg === "string" ? msg : $("[data-ag-in]", root)?.value ?? s.draft).trim();
  const imgs = q ? q.images : deSaisie ? s.imgs.slice() : [];
  if (!t && !imgs.length) return;
  if (s.busy) { if (deSaisie) mettreEnAttente(c, s, t, imgs); return; }
  // Comme un chat (27/11/2026) : la saisie se vide et le message s'affiche tout de suite, suivi des étapes de
  // l'agent au fur et à mesure. Si l'échange échoue, le texte revient dans la saisie.
  const ecran = q ? q.ecran : c.type === "ecran" ? ecranDe(c) : null;
  s.busy = true; s.arret = false; s.attente = ""; s.err = ""; s.serveur = false; s.coupe = false; s.c = c;
  if (!q) s.perdues = 0;
  s.avant = idMax(s.fil); const tour = s.tour = (s.tour || 0) + 1;
  // Le message en attente qui part laisse la saisie telle quelle (Jean-Baptiste a pu commencer le suivant).
  if (!q) { s.draft = ""; if (deSaisie) s.imgs = []; for (const ta of saisies(c.key)) { ta.value = ""; grandir(ta); } }
  s.enCours = { texte: t, images: imgs.map((i) => ({ url: i.url, media_type: i.media_type })), ecran: ecran?.titre && c.type === "ecran" ? ecran.titre : null, cree_le: new Date().toISOString() };
  s.etapes = [];
  if (Array.isArray(s.fil) === false) s.fil = [];
  peindre(c, true);
  signalerTravail();
  const onEtape = etapeRecue(c, s);
  const images = imgs.map((i) => ({ media_type: i.media_type, data: i.data }));
  let echec = false, arrete = false;
  try {
    const r = c.type === "ecran" ? await agentApi.envoyerEcran(c.view, t, ecran, onEtape, images) : await agentApi.envoyer(c.type, c.id, t, onEtape, images);
    // Réponse déjà affichée depuis le fil relu (connexion coupée puis retrouvée) : rien à refaire.
    if (s.tour !== tour) return;
    s.fil = r.fil; s.info = r;
    if (r.reponse?.id && s.etapes.length) ETAPES.set(r.reponse.id, s.etapes.slice());
    if (r.reponse?.statut === "erreur") echec = true;
    if (r.reponse?.statut === "arrete") arrete = true;
    if (r.ecrit) ficheModifiee();
  } catch (e) {
    if (s.tour !== tour) return;
    // Connexion coupée (application en arrière-plan, écran verrouillé, réseau) : l'échange continue sur le serveur.
    // Pas de message d'erreur ; le fil est relu jusqu'à la réponse.
    if (coupure(e)) { s.coupe = true; s.envoi = { texte: t, images: imgs }; s.attente = ATTENTE_COUPEE; peindre(c); suivre(c, s); return; }
    s.err = e.message || "L'agent n'a pas pu répondre."; echec = true;
  }
  arrete = arrete || s.arret;
  // Échec : le texte et les images reviennent dans la saisie.
  if (echec) revenir(s, { texte: t, images: imgs });
  s.busy = false; s.arret = false; s.attente = ""; s.enCours = null; s.etapes = [];
  const suite = finEchange(s, !echec && !arrete);
  peindre(c, true);
  // Le serveur a pu garder la demande avant l'échec : le fil est relu pour l'afficher tel qu'il est.
  if (echec) charger(c, true, true);
  signalerTravail();
  if (suite) envoyer(suite);
}

// ---------------------------------------------------------------------------------------------
// Échange détaché de la connexion (09/12/2026, branche notifications-agent-fini-2026-12-09). Le serveur va au bout
// de l'échange même si la page perd la connexion (application en arrière-plan, écran verrouillé, réseau coupé). La
// page relit alors le fil jusqu'à la réponse : au retour au premier plan, sur le message « agent-fini » du service
// worker (notification de fin), et toutes les quelques secondes. Pas de message d'erreur si le serveur a fini.

const ATTENTE_COUPEE = "Connexion coupée. L'agent continue, sa réponse s'affichera ici.";
const idMax = (fil) => (Array.isArray(fil) ? fil : []).reduce((m, e) => Math.max(m, Number(e.id) || 0), 0);
/** Connexion coupée pendant l'échange (api.js, code « coupe ») : la demande est partie, le serveur la traite. */
const coupure = (e) => !!e && e.status === 0 && e.code === "coupe";
const relireFil = (c) => c.type === "ecran" ? agentApi.filEcran(c.view) : agentApi.fil(c.type, c.id);

/**
 * Suit un échange dont la réponse n'est pas (ou plus) attendue par la connexion : relit le fil jusqu'à ce que le serveur
 * n'ait plus de demande en cours. `vite` : relecture tout de suite (retour au premier plan, notification de fin).
 */
function suivre(c, s, vite = false) {
  if (!s.busy) return;
  if (s.suivi) { if (vite) { clearTimeout(s.suivi.timer); s.suivi.pas(); } return; }
  const tour = s.tour;
  const suivi = s.suivi = { t0: Date.now(), vides: 0, timer: 0, enVol: false, pas: null };
  suivi.pas = async () => {
    if (suivi.enVol) return;
    if (!s.busy || s.tour !== tour || s.suivi !== suivi) { if (s.suivi === suivi) s.suivi = null; return; }
    suivi.enVol = true;
    let r = null;
    try { r = await relireFil(c); } catch { /* encore hors réseau */ }
    suivi.enVol = false;
    if (!s.busy || s.tour !== tour || s.suivi !== suivi) return;
    if (r && Array.isArray(r.fil)) {
      const nouveaux = r.fil.filter((e) => Number(e.id) > (s.avant || 0));
      if (!r.enCours && nouveaux.length) { s.suivi = null; conclure(c, s, r); return; }
      // Rien n'est arrivé au serveur (coupure avant l'envoi) : après trois relectures, le message revient dans la saisie.
      if (!r.enCours && !nouveaux.length && s.coupe && ++suivi.vides >= 3) { s.suivi = null; abandonner(c, s, r); return; }
    }
    if (Date.now() - suivi.t0 > 10 * 60_000) { s.suivi = null; abandonner(c, s, r); return; }
    suivi.timer = setTimeout(suivi.pas, s.coupe ? 4000 : 6000);
  };
  suivi.pas();
}

/** Le serveur a fini : le fil relu remplace l'attente, comme si la réponse était arrivée par la connexion. */
function conclure(c, s, r) {
  s.tour = (s.tour || 0) + 1; // la connexion, si elle revient, est ignorée
  const rep = [...r.fil].reverse().find((e) => e.auteur === "agent" && Number(e.id) > (s.avant || 0));
  s.fil = r.fil; s.info = r; s.err = "";
  if (rep?.id && s.etapes.length) ETAPES.set(rep.id, s.etapes.slice());
  s.busy = false; s.arret = false; s.attente = ""; s.enCours = null; s.etapes = []; s.coupe = false; s.envoi = null; s.serveur = false;
  const suite = finEchange(s, !!rep && rep.statut === "ok");
  ficheModifiee();
  peindre(c, true);
  // Les actions de la réponse sont rangées juste après elle : une relecture un peu plus tard les montre toutes.
  setTimeout(() => charger(c, true, true), 3000);
  signalerTravail();
  if (suite) envoyer(suite);
}

/** Rien n'est arrivé au serveur, ou plus de nouvelles après dix minutes : l'échange est rendu comme un échec. */
function abandonner(c, s, r) {
  s.tour = (s.tour || 0) + 1;
  if (r && Array.isArray(r.fil)) { s.fil = r.fil; s.info = r; }
  const arrive = r && Array.isArray(r.fil) && r.fil.some((e) => Number(e.id) > (s.avant || 0));
  if (s.envoi && !arrive) revenir(s, s.envoi);
  s.err = arrive ? "Pas de réponse de l'agent pour l'instant. Le fil se relit à ton prochain retour ici."
    : "La demande n'est pas arrivée au serveur. Vérifie ta connexion, ton message est revenu dans la saisie.";
  s.busy = false; s.arret = false; s.attente = ""; s.enCours = null; s.etapes = []; s.coupe = false; s.envoi = null;
  finEchange(s, false);
  peindre(c, true);
}

/** Clé de fil → cible connue (fil déjà ouvert), sinon déduite pour un écran ou un mail. */
function cibleDe(key) {
  const s = F.get(key);
  if (s?.c) return s.c;
  if (cible().key === key) return cible();
  if (key.startsWith("ecran:")) return { type: "ecran", key, view: key.slice(6), route: key.slice(6), fiche: null };
  if (key.startsWith("mail:")) return { type: "mail", key, id: key.slice(5), fiche: null, mail: true };
  return null;
}

/** L'agent a fini sur ce fil (message du service worker) : la réponse s'affiche, connexion coupée ou pas. */
function agentFini(key) {
  const s = F.get(key);
  if (!s) return;
  const c = cibleDe(key);
  if (s.busy) { if (c && (s.coupe || document.visibilityState === "visible")) suivre(c, s, true); return; }
  if (c) charger(c, true, true); else s.fil = null; // relu à son prochain affichage
}

/** Retour au premier plan : chaque échange en route est vérifié tout de suite (la connexion a pu être gelée). */
function auPremierPlan() {
  if (document.visibilityState !== "visible") return;
  for (const [key, s] of F) {
    const c = s.c || cibleDe(key);
    if (!c) continue;
    if (s.busy) suivre(c, s, true);
    else if (s.serveur) charger(c, true, true);
  }
}

/**
 * Toucher sur la notification de fin : l'onglet Agent de la fiche (ou le panneau de l'écran) s'ouvre sur la réponse,
 * dès que la fiche est affichée.
 */
export function ouvrirAgent(key, delai = 8000) {
  const t0 = Date.now();
  const essai = () => {
    const c = cible();
    // key null : la fiche ou l'écran de l'adresse, une fois affiché (nouvelle fenêtre).
    const fiche = !!(location.hash || "").split("/")[2];
    const pret = key ? c.key === key && (c.type === "ecran" ? !drawerOuvert() : !!sideHost()) : fiche ? c.type !== "ecran" && !!sideHost() : !!$(".top h1");
    if (pret) { allerAuFil(); paint(); return; }
    if (Date.now() - t0 < delai) setTimeout(essai, 150);
  };
  setTimeout(essai, 50);
}

/**
 * Fil affiché dans une page visible, pour le panneau Agents (31/12/2026) : sa clé, son dernier message (0 tant qu'il
 * n'est pas chargé) et si un échange y est en route ici. null si aucun fil n'est à l'écran.
 */
export function filAffiche() {
  if (document.visibilityState !== "visible") return null;
  const c = cible(), ou = placement(c);
  if (!ou || (ou === "side" && etroite() && !$("#drawer").classList.contains("side-on"))) return null;
  const s = st(c.key);
  return { key: c.key, jusqua: Array.isArray(s.fil) ? idMax(s.fil) : 0, busy: !!s.busy, relire: () => charger(c, true, true) };
}

/** Tous les fils réellement visibles : celui de l'écran ou de la fiche, et celui ouvert dans le panneau Agents. */
export function filsAffiches() {
  if (document.visibilityState !== "visible") return [];
  // Sur téléphone, le panneau Agents ouvert cache la conversation de dessous.
  const l = tel() && !$("#agts").hidden ? [] : [filAffiche()].filter(Boolean);
  if (pinVisible() && !l.some((f) => f.key === PIN.key)) {
    const c = PIN, s = st(c.key);
    l.push({ key: c.key, jusqua: Array.isArray(s.fil) ? idMax(s.fil) : 0, busy: !!s.busy, relire: () => charger(c, true, true) });
  }
  return l;
}

/** Ouvre un fil dans le panneau Agents, d'après sa ligne ({ cle, type, id, nom }), sans toucher à l'écran ni à la fiche. */
export function epingler(l) {
  PIN = l.type === "ecran" ? { type: "ecran", key: l.cle, view: l.id, route: l.id, nom: l.nom, fiche: null }
    : { type: l.type, key: l.cle, id: l.id, fiche: null, ...(l.type === "mail" ? { mail: true } : {}) };
  const s = st(PIN.key);
  hotePin().innerHTML = "";
  paintPin();
  // Un fil déjà lu a pu avancer depuis (autre appareil, autre écran) : il est relu, sans effacer ce qui est affiché.
  if (!s.busy) charger(PIN, true, true);
}
/** Texte ajouté à la saisie d'un fil, à la suite de ce qui y est déjà (demande depuis la recherche). Rien n'est envoyé. */
export function preparerDans(key, texte) {
  const s = st(key);
  if (texte && !s.draft.split("\n").includes(texte)) s.draft = joindre(s.draft, texte);
}
const NOMS_ECRANS = { journee: "Ma journée", ensemble: "Vue d'ensemble", pistes: "Pistes", contacts: "Contacts", journal: "Journal", projets: "Projets", todo: "Actions" };
/** Fil de l'écran affiché, fiche ouverte ou pas, sous la forme d'une ligne du panneau Agents. */
export function ligneEcran() {
  const v = document.querySelector(".main-col")?.dataset.vue, w = FIL_DE[v] ?? v, id = ECRANS.includes(w) ? w : "journee";
  return { cle: `ecran:${id}`, type: "ecran", id, nom: NOMS_ECRANS[id] };
}
export function depingler() { PIN = null; hotePin().innerHTML = ""; }

if (typeof document !== "undefined") document.addEventListener("visibilitychange", auPremierPlan);
if (typeof navigator !== "undefined" && navigator.serviceWorker) {
  navigator.serviceWorker.addEventListener("message", (e) => {
    const m = e.data || {};
    if (typeof m.fil !== "string") return;
    if (m.type === "agent-fini") agentFini(m.fil);
    else if (m.type === "ouvrir-agent") ouvrirAgent(m.fil);
  });
}
// Nouvelle fenêtre ouverte par un toucher sur la notification de fin : ?agent=1, retiré de l'adresse.
try {
  const u = new URL(location.href);
  if (u.searchParams.has("agent")) {
    u.searchParams.delete("agent");
    history.replaceState(history.state, "", u.pathname + u.search + u.hash);
    const viser = () => ouvrirAgent(null, 15000);
    if (document.readyState === "complete") setTimeout(viser, 300); else addEventListener("load", () => setTimeout(viser, 300));
  }
} catch { /* adresse illisible */ }

/** Fin d'un échange : le message en attente est rendu pour partir (succès) ou revient dans la saisie (échec, arrêt). */
function finEchange(s, ok) {
  const q = s.file;
  s.file = null;
  if (!q) return null;
  if (ok) return q;
  revenir(s, q);
  return null;
}

/** Remet un message dans la saisie, devant ce qui y est déjà ; quatre images au plus. */
function revenir(s, m) {
  s.draft = [m.texte, s.draft].filter((x) => x && x.trim()).join("\n");
  const tout = [...(m.images || []), ...s.imgs];
  if (tout.length > MAX_IMAGES) toast(`Quatre images au plus par message. ${tout.length - MAX_IMAGES} image${tout.length - MAX_IMAGES > 1 ? "s ont" : " a"} été laissée${tout.length - MAX_IMAGES > 1 ? "s" : ""} de côté.`, "err");
  s.imgs = tout.slice(0, MAX_IMAGES);
}

/** Pendant un échange : le message part en attente. Un second s'ajoute à la ligne au premier. */
function mettreEnAttente(c, s, t, imgs) {
  const ecran = c.type === "ecran" ? ecranDe(c) : null;
  if (s.file) {
    if (s.file.images.length + imgs.length > MAX_IMAGES) { toast("Quatre images au plus par message. Retire une image avant d'ajouter celui-ci.", "err"); return; }
    s.file = { ...s.file, texte: [s.file.texte, t].filter(Boolean).join("\n"), images: [...s.file.images, ...imgs], ecran: ecran ?? s.file.ecran };
  } else s.file = { c, texte: t, images: imgs, ecran };
  s.draft = ""; s.imgs = [];
  for (const ta of saisies(c.key)) { ta.value = ""; grandir(ta); }
  peindre(c, true);
}

/** Modifier ou Retirer le message en attente. Modifier le remet dans la saisie, Retirer l'efface. */
function gesteFile(g, c, root) {
  const s = st(c.key);
  const q = s.file;
  if (!q) return;
  s.file = null;
  if (g === "modifier") revenir(s, q);
  peindre(c, true);
  if (g === "modifier") { const ta = $("[data-ag-in]", root); if (ta) { ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length); } }
}

/** Images collées, déposées ou choisies : réduites puis ajoutées au brouillon du fil, quatre au plus. */
async function ajouterImages(files, c) {
  const s = st(c.key);
  const ok = files.filter(accepte);
  if (ok.length < files.length) toast("Format non pris en charge. PNG, JPEG, WebP ou GIF seulement.", "err");
  if (s.imgs.length + ok.length > MAX_IMAGES) toast("Quatre images au plus par message.", "err");
  for (const f of ok) {
    if (s.imgs.length >= MAX_IMAGES) break;
    try { const im = await reduire(f); if (s.imgs.length < MAX_IMAGES) s.imgs.push(im); }
    catch { toast("Cette image ne se lit pas. Essaie une capture ou une photo.", "err"); }
  }
  if (ok.length) s.perdues = 0;
  peindre(c, true);
}

/** Image en grand, par-dessus la page : un clic ou Échap la ferme. */
function zoom(url) {
  const d = document.createElement("div");
  d.className = "ag-zoom";
  d.setAttribute("role", "dialog"); d.setAttribute("aria-label", "Image en grand");
  d.innerHTML = `<img src="${esc(url)}" alt="Image jointe en grand"><button type="button" class="btn sm ag-zoom-x" aria-label="Fermer">${ic("close", "ic-sm")}Fermer</button>`;
  const fermer = () => { d.remove(); document.removeEventListener("keydown", esc_, true); };
  const esc_ = (e) => { if (e.key === "Escape") { e.stopPropagation(); fermer(); } };
  d.addEventListener("click", fermer);
  document.addEventListener("keydown", esc_, true);
  document.body.append(d);
  d.querySelector("button").focus();
}

/** Une étape reçue du serveur : seule la bulle en direct est redessinée, la saisie n'est pas touchée. */
function etapeRecue(c, s) {
  return (e) => {
    const k = s.etapes.findIndex((x) => x.n === e.n);
    if (k >= 0) s.etapes[k] = { ...s.etapes[k], ...e, t: e.t || s.etapes[k].t };
    else s.etapes.push(e);
    for (const el of document.querySelectorAll(`[data-ag-fil="${CSS.escape(c.key)}"] [data-ag-live]`)) {
      const l = el.closest(".ag-list");
      const enBas = !l || l.scrollTop + l.clientHeight >= l.scrollHeight - 60;
      el.innerHTML = liveHTML(s);
      if (l && enBas) l.scrollTop = l.scrollHeight;
    }
  };
}

/** Clore ou Agent neuf (fiche) : l'agent consolide la fiche, puis le fil dit que la fiche est à jour (ou repart vide). */
async function cloreFil(neuf, c) {
  const s = st(c.key);
  if (s.busy || c.type === "ecran" || c.type === "mail") return;
  s.busy = true; s.arret = false; s.err = ""; s.serveur = false; s.coupe = false; s.c = c; s.envoi = null;
  s.avant = idMax(s.fil); const tour = s.tour = (s.tour || 0) + 1;
  s.attente = neuf ? "Consolidation de la fiche avant de passer le relais à un agent neuf…" : "Clôture de la session, l'agent met la fiche à jour…"; s.etapes = []; peindre(c); signalerTravail();
  try {
    const r = await agentApi.clore(c.type, c.id, neuf, etapeRecue(c, s));
    if (s.tour !== tour) return;
    s.fil = r.fil; s.info = r;
    if (r.reponse?.id && s.etapes.length) ETAPES.set(r.reponse.id, s.etapes.slice());
    if (r.ecrit) ficheModifiee();
  } catch (e) {
    if (s.tour !== tour) return;
    if (coupure(e)) { s.coupe = true; s.attente = ATTENTE_COUPEE; peindre(c); suivre(c, s); return; }
    s.err = e.message || "La clôture n'a pas abouti.";
  }
  const ok = !s.err && !s.arret;
  s.busy = false; s.arret = false; s.attente = ""; s.etapes = [];
  // Un message tapé pendant la clôture part ensuite, ou revient dans la saisie si elle n'a pas abouti.
  const suite = finEchange(s, ok);
  peindre(c, true);
  signalerTravail();
  if (suite) envoyer(suite);
}

/** Écran : Nouveau fil, sans consolidation. */
async function nouveauFil(c) {
  const s = st(c.key);
  if (s.busy || (c.type !== "ecran" && c.type !== "mail")) return;
  try { const r = c.type === "mail" ? await agentApi.nouveauFilMail(c.id) : await agentApi.nouveauFil(c.view); s.fil = r.fil; s.info = r; s.err = ""; } catch (e) { toast(e.message, "err"); }
  peindre(c);
}

/** Arrêter : l'échange en cours s'arrête au tour suivant ; ce qui est déjà écrit reste, avec ses Annuler. */
async function arreter(c) {
  const s = st(c.key);
  if (!s.busy || s.arret) return;
  s.arret = true; peindre(c);
  try { await agentApi.arreter(c.type === "ecran" ? "ecran" : c.type, c.type === "ecran" ? c.view : c.id); }
  catch (e) { s.arret = false; toast(e.message, "err"); peindre(c); }
}

async function geste(kind, id, genre, c) {
  if (kind === "annuler" && (genre === "creer_tache" || genre === "creer_contact" || genre === "creer_preparation")
    && !confirm(`Annuler cette création ? ${genre === "creer_tache" ? "La tâche" : genre === "creer_preparation" ? "La préparation" : "Le contact"} part dans la corbeille Notion (récupérable 30 jours).`)) return;
  const s = st(c.key);
  try {
    const r = kind === "annuler" ? await agentApi.annuler(id) : await agentApi.appliquer(id);
    s.fil = r.fil; s.info = r; s.err = "";
    toast(kind === "annuler" ? "Ancienne valeur remise dans Notion" : "Statut changé dans Notion");
    ficheModifiee();
  } catch (e) { toast(e.message, "err"); }
  peindre(c);
  signalerTravail();
}

const groupeDe = (s, gid) => (Array.isArray(s.fil) ? s.fil : []).flatMap((e) => e.groupes || []).find((g) => g.id === gid);
const paquets = (a) => { const out = []; for (let i = 0; i < a.length; i += PAQUET) out.push(a.slice(i, i + PAQUET)); return out; };

/** Appliquer les lignes cochées, par paquets de 10 ; les lignes décochées sont écartées. */
async function appliquerGroupe(gid, toutEcarter, c) {
  const s = st(c.key);
  const g = groupeDe(s, gid); if (!g || s.prog) return;
  const prevues = g.lignes.filter((l) => l.statut === "prevue");
  const off = toutEcarter ? new Set(prevues.map((l) => l.id)) : DECOCHE.get(gid) ?? new Set();
  const on = prevues.filter((l) => !off.has(l.id)).map((l) => l.id), ecarter = prevues.filter((l) => off.has(l.id)).map((l) => l.id);
  if (toutEcarter && !confirm("Écarter ce geste groupé ? Rien ne sera écrit.")) return;
  let faites = 0, refus = 0;
  try {
    if (!on.length) {
      const r = await agentApi.groupe(gid, "appliquer", { lignes: [], ecarter });
      s.fil = r.fil; s.info = r;
    }
    for (const [n, p] of paquets(on).entries()) {
      s.prog = `Application dans Notion, ${Math.min(n * PAQUET, on.length)} sur ${on.length}…`; peindre(c);
      const r = await agentApi.groupe(gid, "appliquer", { lignes: p, ecarter: n === 0 ? ecarter : [] });
      s.fil = r.fil; s.info = r;
      faites += r.resultats.filter((x) => x.statut === "faite").length; refus += r.resultats.filter((x) => x.statut === "refusee").length;
    }
    if (on.length) toast(`${faites} changement${faites > 1 ? "s" : ""} écrit${faites > 1 ? "s" : ""} dans Notion${refus ? `, ${refus} refusé${refus > 1 ? "s" : ""}` : ""}`, refus ? "err" : "");
    else toast("Geste groupé écarté, rien n'a été écrit");
  } catch (e) { toast(e.message, "err"); }
  s.prog = ""; DECOCHE.delete(gid);
  if (faites) ficheModifiee();
  peindre(c);
  signalerTravail();
}

/** Tout annuler : les lignes appliquées reprennent leur ancienne valeur (créations à la corbeille). */
async function annulerGroupe(gid, c) {
  const s = st(c.key);
  const g = groupeDe(s, gid); if (!g || s.prog) return;
  const faites = g.lignes.filter((l) => l.statut === "faite");
  const crea = faites.filter((l) => l.genre === "creer_tache").length;
  if (!confirm(`Tout annuler ? ${faites.length} changement${faites.length > 1 ? "s" : ""} reprennent leur ancienne valeur dans Notion${crea ? `, et ${crea} tâche${crea > 1 ? "s" : ""} créée${crea > 1 ? "s" : ""} part${crea > 1 ? "ent" : ""} dans la corbeille (récupérable 30 jours)` : ""}.`)) return;
  let ok = 0; const err = [];
  try {
    for (const [n, p] of paquets(faites.map((l) => l.id)).entries()) {
      s.prog = `Annulation dans Notion, ${n * PAQUET} sur ${faites.length}…`; peindre(c);
      const r = await agentApi.groupe(gid, "annuler", { lignes: p });
      s.fil = r.fil; s.info = r;
      ok += r.resultats.filter((x) => x.statut === "annulee").length;
      err.push(...r.resultats.filter((x) => x.erreur).map((x) => x.erreur));
    }
    toast(err.length ? `${ok} annulé${ok > 1 ? "s" : ""}, ${err.length} non annulé${err.length > 1 ? "s" : ""} : ${err[0]}` : `${ok} changement${ok > 1 ? "s" : ""} annulé${ok > 1 ? "s" : ""} dans Notion`, err.length ? "err" : "");
  } catch (e) { toast(e.message, "err"); }
  s.prog = "";
  ficheModifiee();
  peindre(c);
}

// ---------------------------------------------------------------------------------------------
// Panneau : ouvrir, fermer, changer de mode, déplacer, redimensionner, fermer d'un geste sur téléphone.

/** Message préparé dans le fil de la fiche ouverte (éditeur, « Diffuser par mail ») : rien n'est envoyé. */
export function preparerMessage(texte) {
  const s = st(cible().key);
  s.draft = texte;
  paint();
  allerAuFil();
  setTimeout(() => { const ta = document.querySelector("#dr-side #ag-in, #agp #ag-in"); if (ta && !ta.disabled) { ta.focus({ preventScroll: false }); ta.setSelectionRange(ta.value.length, ta.value.length); } }, 60);
}

/** Message envoyé tout de suite dans le fil de la fiche ouverte (puce de fraîcheur du contexte, 01/12/2026). */
export function lancerMessage(texte) {
  const s = st(cible().key);
  if (s.busy) throw new Error("échange en cours");
  envoyer(texte);
}

/**
 * Fiche mail (07/12/2026) : « Préparer la réponse ». La demande part dans le fil Agent du mail ; le brouillon rédigé
 * s'ouvre ensuite dans l'éditeur des mails (modifier, envoyer). Rien n'est envoyé sans le bouton Envoyer.
 */
export async function preparerReponse(texte = "Prépare la réponse à ce mail.") {
  const c = cible();
  if (c.type !== "mail") throw new Error("Ouvre d'abord le mail.");
  const s = st(c.key);
  if (s.busy) throw new Error("L'agent est déjà en train de répondre.");
  allerAuFil();
  const mails = (x) => (Array.isArray(x.fil) ? x.fil : []).flatMap((e) => e.actions || []).filter((a) => a.genre === "mail");
  const avant = new Set(mails(s).map((a) => a.id));
  await envoyer(texte);
  const neuf = mails(st(c.key)).filter((a) => !avant.has(a.id) && a.statut === "brouillon").pop();
  if (neuf && cible().key === c.key) ouvrirMail({ action: neuf.id });
  return neuf ?? null;
}

export function basculerAgent(force) {
  const c = cible();
  // Ordinateur, fiche ouverte : afficher ou masquer l'agent de la fiche, choix gardé (27/11/2026).
  if (ficheBureau()) {
    const montrer = force ?? PREF.masque;
    PREF.masque = !montrer; garder(); paint(montrer);
    if (montrer) setTimeout(() => { const t = $(PREF.mode === "flottant" ? "#agp #ag-in" : "#dr-side #ag-in"); t?.focus({ preventScroll: true }); const l = t?.closest(".ag")?.querySelector(".ag-list"); if (l) l.scrollTop = l.scrollHeight; }, 30);
    return;
  }
  if (placement(c) === "side" && force === undefined && tel() && $("#drawer").classList.contains("side-on")) { vueAgent(false); return; }
  if (placement(c) === "side" && force === undefined) {
    // Fiche ouverte, fil ancré dans son panneau : on y mène (téléphone : sous la fiche).
    allerAuFil(); return;
  }
  const v = force ?? !ouvert();
  if (tel()) ouvertTel = v; else { PREF.ouvert = v; garder(); }
  paint(v && !tel());
  // Sur téléphone, pas de mise au point d'office : le clavier cacherait la conversation qu'on vient d'ouvrir.
  if (v && !tel()) setTimeout(() => $("#agp #ag-in")?.focus({ preventScroll: true }), 30);
}

/** Bouton « Agent » de l'en-tête d'une fiche sur téléphone : vers le fil, où qu'il soit. */
export function allerAuFil() {
  if (ficheBureau() && PREF.masque) { basculerAgent(true); return true; }
  if (PREF.mode === "flottant" || !sideHost()) { basculerAgent(true); return true; }
  // Téléphone (27/11/2026, artefact 8f56) : la fiche laisse toute la place au fil, Mes notes est masqué.
  if (etroite()) { vueAgent(true); return true; }
  const main = $("#dr-main"), side = $("#dr-side");
  if (main && side) main.scrollTo({ top: side.offsetTop - main.offsetTop, behavior: "smooth" });
  return true;
}

/** Téléphone : bascule de la fiche entre son contenu et le fil Agent plein cadre (bouton Fiche / Agent de l'en-tête). */
export function vueAgent(on) {
  const d = $("#drawer");
  d.classList.toggle("side-on", !!on && etroite());
  for (const b of document.querySelectorAll("#dr-seg button")) b.setAttribute("aria-pressed", String((b.dataset.act === "drside") === d.classList.contains("side-on")));
  if (on) { const l = $("#dr-side .ag-list"); if (l) l.scrollTop = l.scrollHeight; }
  window.dispatchEvent(new Event("cockpit:agent-place"));
}

// ---------------------------------------------------------------------------------------------
// Téléphone (27/11/2026, artefact 8f56) : la saisie tient sur une ligne et grandit avec le texte. Clavier ouvert, la
// barre d'onglets s'efface et la fiche ou le panneau Agent occupe la zone visible (visualViewport), la saisie juste
// au-dessus du clavier. Entrée fait un retour à la ligne.
// Hauteur au texte (08/12/2026) : sur ordinateur aussi, la saisie part de deux ou trois lignes et grandit pendant la
// frappe, le collage, la dictée et au rechargement d'un brouillon, puis défile dedans au-delà d'un plafond.
//   - Ordinateur : la moitié de la hauteur du panneau agent, au moins 8 lignes, pour que le fil reste visible.
//   - Téléphone : 40 % de la zone visible clavier ouvert (--vv-h, visualViewport), au moins 3 lignes, recalculé quand
//     le clavier s'ouvre ou se ferme. Envoyer, Arrêter, le trombone, l'en-tête du panneau et le haut du fil restent
//     visibles. Le fil reste collé en bas s'il l'était.
function plafondSaisie(t) {
  const { lh, bordV, padV } = mesures(t);
  const lignes = (n) => Math.round(lh * n + padV + bordV);
  if (tel()) return Math.max(lignes(3), Math.round(hauteurVisible() * 0.4));
  const panneau = t.closest(".agp, #agts") || t.closest(".dr-side") || t.closest(".ag");
  const h = Math.min(panneau?.clientHeight || window.innerHeight, window.innerHeight);
  return Math.max(lignes(8), Math.round(h * 0.5));
}
profil(
  (t) => t.hasAttribute("data-ag-in"),
  (t) => {
    const l = t.closest(".ag")?.querySelector(".ag-list");
    t._agl = l ? [l, l.scrollTop, l.scrollTop + l.clientHeight >= l.scrollHeight - 40] : null;
    return { max: plafondSaisie(t) };
  },
  (t) => {
    const m = t._agl; t._agl = null;
    if (!m) return;
    const [l, top, enBas] = m;
    l.scrollTop = enBas ? l.scrollHeight : top;
  },
);
function grandir(t) { ajusterAuto(t); }
const estSaisie = (t) => !!t?.hasAttribute?.("data-ag-in") && !!t.closest?.(".ag-form");
function zoneVisible() {
  const r = document.documentElement.style, vv = window.visualViewport;
  const tb = document.querySelector("#tabbar");
  if (tb && !document.body.classList.contains("ag-typing")) r.setProperty("--tb-h", (tb.offsetHeight || 0) + "px");
  if (!vv) return;
  r.setProperty("--vv-h", Math.round(vv.height) + "px");
  r.setProperty("--vv-t", Math.round(vv.offsetTop) + "px");
}
document.addEventListener("focusin", (e) => {
  if (!tel() || !estSaisie(e.target)) return;
  zoneVisible();
  document.body.classList.add("ag-typing");
  if (e.target.closest("#dr-side") && etroite() && !$("#drawer").classList.contains("side-on")) vueAgent(true);
  grandir(e.target);
  const l = e.target.closest(".ag")?.querySelector(".ag-list");
  if (l) setTimeout(() => { l.scrollTop = l.scrollHeight; }, 250);
});
document.addEventListener("focusout", (e) => {
  if (!estSaisie(e.target)) return;
  setTimeout(() => { if (!estSaisie(document.activeElement)) { document.body.classList.remove("ag-typing"); zoneVisible(); } }, 200);
});
if (window.visualViewport) { visualViewport.addEventListener("resize", zoneVisible); visualViewport.addEventListener("scroll", zoneVisible); }

function changerMode(m) {
  PREF.mode = m; if (m === "flottant") { PREF.ouvert = true; if (tel()) ouvertTel = true; }
  if (ficheBureau()) PREF.masque = false;
  garder(); geomFaite = false; paint();
}

const borne = (v, a, b) => Math.max(a, Math.min(b, v));
/** Fenêtre flottante : position et taille mémorisées, gardées dans l'écran. */
function placer() {
  const agp = $("#agp");
  geomFaite = true;
  if (!agp.classList.contains("flottant")) { agp.style.left = agp.style.top = agp.style.width = agp.style.height = ""; return; }
  const W = window.innerWidth, H = window.innerHeight;
  const f = PREF.fen || {};
  const w = borne(f.w || 440, 320, Math.max(320, W - 24)), h = borne(f.h || Math.min(640, H - 120), 300, Math.max(300, H - 24));
  const x = borne(f.x ?? W - w - 28, 8, Math.max(8, W - w - 8)), y = borne(f.y ?? H - h - 28, 8, Math.max(8, H - h - 8));
  Object.assign(agp.style, { left: x + "px", top: y + "px", width: w + "px", height: h + "px" });
}
function noterGeom() {
  const agp = $("#agp");
  if (!agp.classList.contains("flottant") || agp.hidden) return;
  const r = agp.getBoundingClientRect();
  PREF.fen = { x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height) };
  garder();
}

function bindPanneau() {
  const agp = $("#agp"), h = $(".agp-h", agp);
  let drag = null;
  h.addEventListener("pointerdown", (e) => {
    if (e.target.closest("button") || e.button > 0) return;
    const r = agp.getBoundingClientRect();
    drag = { x: e.clientX, y: e.clientY, l: r.left, t: r.top, dy: 0, tel: agp.classList.contains("plein") };
    if (!drag.tel && !agp.classList.contains("flottant")) { drag = null; return; }
    h.setPointerCapture(e.pointerId);
    agp.classList.add("drag");
  });
  h.addEventListener("pointermove", (e) => {
    if (!drag) return;
    if (drag.tel) { drag.dy = Math.max(0, e.clientY - drag.y); agp.style.transform = `translateY(${drag.dy}px)`; return; }
    const W = window.innerWidth, H = window.innerHeight, r = agp.getBoundingClientRect();
    agp.style.left = borne(drag.l + e.clientX - drag.x, 8 - r.width + 80, W - 80) + "px";
    agp.style.top = borne(drag.t + e.clientY - drag.y, 8, H - 48) + "px";
  });
  const fin = () => {
    if (!drag) return;
    agp.classList.remove("drag");
    if (drag.tel) { agp.style.transform = ""; if (drag.dy > 90) basculerAgent(false); }
    else noterGeom();
    drag = null;
  };
  h.addEventListener("pointerup", fin); h.addEventListener("pointercancel", fin);
  // Redimensionnement (poignée native en bas à droite) : taille mémorisée.
  let t = null;
  new ResizeObserver(() => { if (agp.classList.contains("flottant") && !agp.classList.contains("drag")) { clearTimeout(t); t = setTimeout(noterGeom, 250); } }).observe(agp);
  agp.addEventListener("click", (e) => {
    if (e.target.closest("[data-agp-close]")) basculerAgent(false);
    else if (e.target.closest("[data-agp-mode]")) changerMode(PREF.mode === "flottant" ? "ancre" : "flottant");
  });
  agp.addEventListener("keydown", (e) => { if (e.key === "Escape" && !e.target.closest("textarea")) { e.stopPropagation(); basculerAgent(false); } });
}

// ---------------------------------------------------------------------------------------------
// Événements du fil, où qu'il soit (panneau de la fiche ou panneau #agp).

function bindFil(root, qui = cible) {
  root.addEventListener("click", (e) => {
    if (!e.target.closest(".ag, .ag-ailleurs")) return;
    const c = qui(), s = st(c.key);
    const md = e.target.closest("[data-ag-mode]");
    if (md) { changerMode(md.dataset.agMode); return; }
    if (e.target.closest("[data-ag-ouvrir]")) { basculerAgent(true); return; }
    const sg = e.target.closest("[data-ag-sugg]");
    if (sg) { s.draft = suggestions(c)[Number(sg.dataset.agSugg)]; peindre(c, true); return; }
    const cl = e.target.closest("[data-ag-clore]");
    if (cl) { cloreFil(cl.dataset.agClore === "neuf", c); return; }
    if (e.target.closest("[data-ag-nouveau]")) { nouveauFil(c); return; }
    if (e.target.closest("[data-ag-arreter]")) { arreter(c); return; }
    // Saisie pendant la réflexion et images (07/12/2026).
    const fq = e.target.closest("button[data-ag-file]");
    if (fq) { gesteFile(fq.dataset.agFile, c, root); return; }
    const px = e.target.closest("[data-ag-pj-retirer]");
    if (px) { s.imgs.splice(Number(px.dataset.agPjRetirer), 1); peindre(c, true); return; }
    if (e.target.closest("[data-ag-joindre]")) { e.target.closest(".ag")?.querySelector("[data-ag-fichier]")?.click(); return; }
    const zm = e.target.closest("[data-ag-zoom]");
    if (zm) { zoom(zm.dataset.agZoom); return; }
    const me = e.target.closest("[data-mail-envoyer]");
    if (me) { gesteMail("envoyer", Number(me.dataset.mailEnvoyer), c); return; }
    const ma = e.target.closest("[data-mail-annuler]");
    if (ma) { gesteMail("annuler-envoi", Number(ma.dataset.mailAnnuler), c); return; }
    const mm = e.target.closest("[data-mail-modifier]");
    if (mm) {
      const a = trouverMail(s, Number(mm.dataset.mailModifier));
      // Éditeur (30/11/2026) : un brouillon Gmail s'ouvre dans l'éditeur ; le texte à copier (P&C sans alias) reste
      // retouché par l'agent.
      if (a?.statut === "brouillon") { ouvrirMail({ action: a.id }); return; }
      s.draft = `Retouche du mail « ${a?.nouvelle?.objet ?? ""} » : `;
      peindre(c, true);
      const ta = $("[data-ag-in]", root); if (ta) { ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length); }
      return;
    }
    const lm = e.target.closest("[data-livrable-modifier]");
    if (lm) { ouvrirLivrable({ tache: lm.dataset.livrableModifier, blocs: lm.dataset.blocs.split(",") }); return; }
    const mc = e.target.closest("[data-mail-copier]");
    if (mc) {
      const a = trouverMail(s, Number(mc.dataset.mailCopier));
      const t = String(a?.nouvelle?.corps ?? "");
      (navigator.clipboard?.writeText(t) ?? Promise.reject()).then(() => toast("Texte copié. L'objet est sur la carte.")).catch(() => {
        const box = mc.closest(".ag-mail")?.querySelector(".ag-mail-t");
        if (box) { const r = document.createRange(); r.selectNodeContents(box); const sel = getSelection(); sel.removeAllRanges(); sel.addRange(r); }
        toast("Sélectionne le texte puis copie-le (Ctrl + C).", "err");
      });
      return;
    }
    const an = e.target.closest("[data-ag-annuler]");
    if (an) { geste("annuler", an.dataset.agAnnuler, an.dataset.genre, c); return; }
    const ap = e.target.closest("[data-ag-appliquer]");
    if (ap) { geste("appliquer", ap.dataset.agAppliquer, null, c); return; }
    const ga = e.target.closest("[data-grp-appliquer]");
    if (ga) { appliquerGroupe(Number(ga.dataset.grpAppliquer), false, c); return; }
    const ge = e.target.closest("[data-grp-ecarter]");
    if (ge) { appliquerGroupe(Number(ge.dataset.grpEcarter), true, c); return; }
    const gu = e.target.closest("[data-grp-annuler]");
    if (gu) { annulerGroupe(Number(gu.dataset.grpAnnuler), c); return; }
    const gt = e.target.closest("[data-grp-tout]");
    if (gt) {
      const gid = Number(gt.dataset.grpTout), g = groupeDe(s, gid);
      const prevues = (g?.lignes || []).filter((l) => l.statut === "prevue").map((l) => l.id);
      const off = DECOCHE.get(gid) ?? new Set();
      DECOCHE.set(gid, off.size ? new Set() : new Set(prevues));
      peindre(c); return;
    }
    if (e.target.closest("[data-ag-relire]")) { s.fil = null; peindre(c); charger(c, true); }
  });
  root.addEventListener("change", (e) => {
    const ck = e.target.closest("[data-grp-ligne]");
    if (!ck) return;
    const [gid, lid] = ck.dataset.grpLigne.split(":").map(Number);
    const off = DECOCHE.get(gid) ?? new Set();
    if (ck.checked) off.delete(lid); else off.add(lid);
    DECOCHE.set(gid, off);
    peindre(qui());
  });
  root.addEventListener("input", (e) => {
    if (!estSaisie(e.target)) return;
    const k = qui().key;
    const s = st(k);
    s.draft = e.target.value; garderBrouillon(k, s); grandir(e.target);
    // Même fil ouvert des deux côtés : les deux saisies restent identiques.
    for (const t of saisies(k)) if (t !== e.target) { t.value = e.target.value; grandir(t); }
  });
  // Images (07/12/2026) : choisies par le trombone (photothèque et appareil photo sur iPhone), collées, déposées.
  root.addEventListener("change", (e) => {
    if (!e.target.hasAttribute("data-ag-fichier")) return;
    const l = [...(e.target.files || [])];
    e.target.value = "";
    if (l.length) ajouterImages(l, qui());
  });
  root.addEventListener("paste", (e) => {
    if (!estSaisie(e.target)) return;
    const d = e.clipboardData;
    const l = [...(d?.items || [])].filter((i) => i.kind === "file").map((i) => i.getAsFile()).filter(Boolean);
    const fichiers = l.length ? l : [...(d?.files || [])];
    if (!fichiers.length) return;
    // Une capture seule : rien à coller comme texte. Texte et image ensemble : le texte se colle aussi.
    if (!d.getData("text/plain")) e.preventDefault();
    ajouterImages(fichiers, qui());
  });
  const fichiersGlisses = (e) => [...(e.dataTransfer?.types || [])].includes("Files");
  root.addEventListener("dragover", (e) => {
    const f = e.target.closest?.(".ag-form");
    if (!f || !fichiersGlisses(e)) return;
    e.preventDefault(); e.dataTransfer.dropEffect = "copy"; f.classList.add("depot");
  });
  root.addEventListener("dragleave", (e) => { const f = e.target.closest?.(".ag-form"); if (f && !f.contains(e.relatedTarget)) f.classList.remove("depot"); });
  root.addEventListener("drop", (e) => {
    const f = e.target.closest?.(".ag-form");
    if (!f || !fichiersGlisses(e)) return;
    e.preventDefault(); f.classList.remove("depot");
    const l = [...(e.dataTransfer.files || [])];
    if (l.length) ajouterImages(l, qui());
  });
  root.addEventListener("submit", (e) => { if (e.target.closest("[data-ag-form]")) { e.preventDefault(); envoyer(undefined, qui(), root); } });
  // Saisie (30/11/2026) : sur ordinateur, Entrée envoie, Alt + Entrée et Maj + Entrée vont à la ligne (à la position du
  // curseur), Ctrl + Entrée envoie toujours. Rien pendant une composition de saisie (accents, IME). Sur téléphone,
  // Entrée va à la ligne et on envoie avec le bouton.
  root.addEventListener("keydown", (e) => {
    if (!estSaisie(e.target) || e.key !== "Enter" || e.isComposing || e.keyCode === 229) return;
    if (e.ctrlKey || e.metaKey) { e.preventDefault(); envoyer(undefined, qui(), root); return; }
    if (tel()) return;
    if (e.altKey || e.shiftKey) {
      e.preventDefault();
      const t = e.target, a = t.selectionStart ?? t.value.length, z = t.selectionEnd ?? a;
      t.setRangeText("\n", a, z, "end");
      t.dispatchEvent(new Event("input", { bubbles: true }));
      return;
    }
    e.preventDefault(); envoyer(undefined, qui(), root);
  });
}

/** Branché par app.js sur le panneau de droite de la fiche ; le panneau #agp est branché ici. */
export function bindAgent(side) { bindFil(side); }

bindFil($("#agp-b"));
bindFil(hotePin(), () => PIN);
bindPanneau();
// En-tête du panneau de la fiche (ordinateur) : Fenêtre ou Ancrer, Masquer ; bouton Agent de l'en-tête de la fiche.
document.addEventListener("click", (e) => {
  const w = e.target.closest?.("[data-ag-win]");
  if (w) { if (w.dataset.agWin === "mode") changerMode(PREF.mode === "flottant" ? "ancre" : "flottant"); else basculerAgent(false); return; }
  if (e.target.closest?.("#dr-ag")) basculerAgent();
});
setAgentHook(monter);
// Changement d'écran ou de fiche : après la navigation de app.js (même événement, écouteur suivant).
// Téléphone : une autre fiche (ou la fermeture) repart sur le contenu de la fiche, pas sur le fil.
let ficheVue = (location.hash || "").split("/")[2] || "";
window.addEventListener("hashchange", () => {
  if (tel()) ouvertTel = false;
  const f = (location.hash || "").split("/")[2] || "";
  if (f !== ficheVue) { ficheVue = f; $("#drawer").classList.remove("side-on"); }
  setTimeout(() => paint(), 0);
});
let large = !tel();
window.addEventListener("resize", () => {
  const l = !tel();
  zoneVisible();
  if (l !== large) { large = l; geomFaite = false; if (l) { $("#drawer").classList.remove("side-on"); document.body.classList.remove("ag-typing"); } paint(); paintPin(); }
  else if (!$("#agp").hidden && $("#agp").classList.contains("flottant")) placer();
});
// Éditeur des mails (30/11/2026) : la carte passe à la version enregistrée ; « Enregistrer et envoyer » programme le
// départ, suivi ici au terme des 10 secondes même si le fil n'est pas affiché.
window.addEventListener("cockpit:mail-modifie", (e) => {
  const { fiche, fil, info, action, annule } = e.detail || {};
  if (!fiche?.id) return;
  const key = String(fiche.id).replace(/-/g, "").toLowerCase();
  const s = st(key);
  if (Array.isArray(fil)) { s.fil = fil; if (info?.cumul) s.info = { ...(s.info || {}), ...info, fil: undefined }; }
  if (annule) { clearTimeout(DEPARTS.get(annule)); DEPARTS.delete(annule); }
  if (action?.statut === "envoi_programme" && !DEPARTS.has(action.id)) {
    const c = { key, type: fiche.type || "tache", id: fiche.id };
    DEPARTS.set(action.id, setTimeout(() => suivreDepart(c, action.id), Math.max(0, Date.parse(action.envoi_le) - Date.now()) + 1000));
    if (!TIC) TIC = setInterval(tic, 500);
  }
  paint(); paintPin();
  // Fil d'un mail : sa clé n'est pas celle de la fiche modifiée, il est relu.
  if (PIN && PIN.key !== key) charger(PIN, true, true);
});
// Reformuler dans l'éditeur : le bandeau « Ce mois … » des fils suit la dépense.
window.addEventListener("cockpit:agent-cumul", (e) => {
  const { cumul, plafondUsd } = e.detail || {};
  if (!cumul) return;
  for (const s of F.values()) if (s.info) s.info = { ...s.info, cumul, plafondUsd: plafondUsd ?? s.info.plafondUsd };
  paint(); paintPin();
});
// L'écran a été redessiné (shell) : le bouton Agent de l'en-tête reprend son état.
window.addEventListener("cockpit:vue", () => { zoneVisible(); paint(); });
