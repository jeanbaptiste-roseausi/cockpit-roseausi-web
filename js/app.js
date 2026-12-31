// Point d'entrée : connexion, navigation par adresse, fiche plein écran, recherche globale.
// Adresses : #/contacts, #/contacts/<id>, #/todo, #/todo/<id>, #/todo/new, #/todo/new/<id du contact>,
// #/contacts/new, #/contacts/new/piste/<id de la piste> (création d'un contact, 26/11/2026),
// #/todo/new/projet/<id du projet>, #/todo/new/piste/<id de la piste> (lot 2, suite), #/projets, #/projets/<id>, #/pistes, #/pistes/<id> (lot 2), #/reseau/carte (Mises en lien),
// #/activites, #/activites/<id> (activités planifiées, 08/12/2026),
// #/pilotage, #/pilotage/charge (onglets de l'écran Pilotage, 11/12/2026, sans fiche),
// #/journee (accueil), #/ensemble, #/journal, #/journal/<id> (lot 5a), #/a-traiter, #/reglages (lot 5b ; retour de Google
// en ?google=<issue>#/reglages), #/echange/mail/<fil Gmail>, #/echange/rdv/<id>, #/echange/linkedin/<id> (08/12/2026).
// Refonte Pistes, lot 4 (04/12/2026) : #/reseau sans mode, ou en mode Parcours (#/reseau/parcours), ouvre #/pistes
// en Lignes avec le filtre d'origine Réseau ; #/reseau/carte ouvre les Mises en lien ; #/reseau/<id> la fiche contact.
import { onAuth, sendMagicLink, signOut, isAllowed, lireSession, sessionEnregistree, suivreReveil, consumeUrlTokens, connexionParLien } from "./session.js";
import { enAppli, formulaireLien } from "./appli.js";
import { contactsView, bindContactEvents, bindDrawerEvents, bindNewContactEvents } from "./contacts.js";
import { todoView, bindTodoEvents, bindTodoDrawerEvents } from "./todo.js";
import { projetsView, bindProjetsEvents, bindProjetsDrawerEvents } from "./projets.js";
import { pistesView, bindPistesEvents, bindPistesDrawerEvents, pistesLignes } from "./pistes.js";
import { reseauView, bindReseauEvents } from "./reseau.js";
import { journeeView, ensembleView, bindJourneeEvents } from "./journee.js";
import { journalView, bindJournalEvents, bindJournalDrawerEvents } from "./journal.js";
import { aTraiterView, reglagesView, bindGoogleEvents, lireIssueGoogle } from "./google.js";
import { bindMailEvents } from "./mail.js";
import { echangeView, bindEchangesEvents } from "./echanges.js";
import { pilotageView } from "./pilotage.js";
import { activitesView, chargerListe as chargerActivites, compteParGroupe, suivreActivites } from "./activites.js";
import { mountSearch } from "./search.js";
import { $, esc, ic, tickSync, toast, bindNotes } from "./ui.js";
import { miroirApi } from "./api.js";
import { boutonAgents } from "./travaux.js";
import { bindAgent, basculerAgent, allerAuFil, vueAgent } from "./agent.js";
import "./hauteur.js"; // zones de saisie ajustées à la hauteur du texte (08/12/2026)
import { configurerMenu, menuMobile, chargerMenu } from "./menu.js";
import { configurerAriane, bindAriane, arianeFiche, arianeZero, vueDepart } from "./ariane.js";

// Vues disponibles. Menu aligné sur l'artefact « Pilotage RoseauSI », version 1795691780-62c5
// (poc/pilotage-2026-11-26.html) : Ma journée, Vue d'ensemble, Pistes, Contacts, Journal, Projets, Actions.
// L'artefact n'a plus d'entrée Réseau ni Mails (son entrée Contacts regroupe contacts et réseau). Depuis la refonte
// Pistes, lot 4 (04/12/2026), le cockpit non plus : le Parcours réseau vit dans Pistes (mode Lignes), et la vue
// Réseau, réduite aux Mises en lien, s'ouvre depuis la barre d'affichage de Contacts (ROUTES, hors du menu).
// Lot 5b : À traiter (file unique, mails sans réponse compris, pas encore maquettée dans l'artefact) après Ma
// journée, et Réglages (liaison Google) en dernier. L'entrée grisée « Mails » est retirée : les mails sont dans
// À traiter, Ma journée, le Journal et la fiche Contact.
// Activités planifiées, lot A (08/12/2026) : écran Activités après À traiter (« Plus » sur téléphone).
// Pilotage P1 (11/12/2026) : écran Pilotage après Vue d'ensemble (« Plus » sur téléphone, réglable vers la barre).
const VIEWS = [journeeView, aTraiterView, activitesView, ensembleView, pilotageView, pistesView, contactsView, journalView, projetsView, todoView, reglagesView];
/** Vues atteignables par l'adresse : celles du menu, plus les Mises en lien et les fiches d'échange (#/echange/<canal>/<id>, 08/12/2026). */
const ROUTES = [...VIEWS, reseauView, echangeView];
const UUID = /^[0-9a-f]{8}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{12}$/i;
/** Parcours réseau, dans Pistes : mode Lignes, filtre d'origine Réseau. */
// L'adresse change d'abord (synchrone) : l'écran Pistes déjà affiché se redessine alors tout de suite.
function parcoursDansPistes() { location.replace("#/pistes"); pistesLignes("reseau"); }
// Téléphone : cinq onglets en bas (MOB_TABS, quatre jusqu'au 08/12/2026, Agenda ajouté), la loupe « Chercher » (08/12/2026, toujours là, hors des
// onglets réglables) et « Plus » pour les autres vues. Depuis le 28/11/2026,
// ordre et onglets réglables dans Réglages (menu.js) ; MOB_TABS et l'ordre de VIEWS restent le choix par défaut.
const MOB_TABS = ["journee", "todo", "journal", "pistes", "contacts"];
const SOON = [];
configurerMenu({ vues: VIEWS, defautBarre: MOB_TABS, onChange: () => { if (current && $("#tabbar")) navMobile(); } });

/** Barre du bas et liste « Plus » du téléphone, dans l'ordre choisi (menu.js). */
function navMobileHTML() {
  const { barre, plus } = menuMobile();
  return `<nav id="tabbar"${barre.length >= 5 ? ' class="serre"' : ""} aria-label="Navigation">${barre.map((v) => `<button class="${v === current ? "on" : ""}" data-nav="${v.id}">${ic(v.icon)}${esc(v.short || v.label)}${badge(v, true)}</button>`).join("")}<button data-act="opensearch" aria-label="Rechercher">${ic("search")}Chercher</button><button class="${barre.includes(current) ? "" : "on"}" data-act="more" aria-expanded="false" aria-controls="morelist">${ic("list")}Plus</button></nav>
    <div id="morelist" class="morelist" hidden>${plus.map((v) => `<button class="${v === current ? "on" : ""}" data-nav="${v.id}">${ic(v.icon)}<span class="nl">${esc(v.label)}</span>${badge(v)}</button>`).join("")}${SOON.map((v) => `<button disabled>${ic(v.icon)}<span class="nl">${esc(v.label)}</span><span class="soon">bientôt</span></button>`).join("")}</div>`;
}
function navMobile() {
  $("#morelist")?.remove();
  $("#tabbar").outerHTML = navMobileHTML();
  window.dispatchEvent(new Event("resize")); // hauteur de la barre (fiche ouverte)
}

// Pastilles du menu. Depuis le 09/12/2026, seules les Activités en ont : Actions et Pistes n'en portent plus (retards et
// relances se suivent par les activités ; le compte des relances reste sur l'écran Pistes et dans Ma journée).
//   Activités (09/12/2026) : jusqu'à trois pastilles, rouge (en retard), orange (aujourd'hui), verte (à venir, sans
//   échéance comprise), comptées sur toutes les activités ouvertes, sans les filtres de l'écran. Pastille à 0 masquée.
//   Barre du bas du téléphone : une seule, la plus urgente non nulle.
const BADGE = { activites: { g: null } };
const ACT_G = [["echues", "crit", "en retard"], ["jour", "jour", "aujourd'hui"], ["avenir", "avenir", "à venir"]];
const libAct = (n, lib) => `${n} activité${n > 1 ? "s" : ""} ${lib}`;
/** Pastilles d'Activités : trois (menu, liste « Plus »), ou la plus urgente non nulle (`seul`, barre du bas). */
function badgesActivites(seul) {
  const g = BADGE.activites.g || {};
  if (seul) {
    const k = ACT_G.find(([x]) => g[x]) || ACT_G[0], n = g[k[0]] || 0, lab = n ? libAct(n, k[2]) : "";
    return `<span class="nbadge ${k[1]}" data-badge="activites" data-g="seul" role="img" title="${esc(lab)}" aria-label="${esc(lab)}" ${n ? "" : "hidden"}>${n || ""}</span>`;
  }
  return `<span class="nbadges">${ACT_G.map(([x, cl, lib]) => { const n = g[x] || 0, lab = n ? libAct(n, lib) : "";
    return `<span class="nbadge ${cl}" data-badge="activites" data-g="${x}" role="img" title="${esc(lab)}" aria-label="${esc(lab)}" ${n ? "" : "hidden"}>${n || ""}</span>`; }).join("")}</span>`;
}
const badge = (v, seul = false) => v.id === "activites" ? badgesActivites(seul) : "";
/** Met à jour les pastilles d'Activités déjà affichées (menu, barre du bas, liste « Plus »). */
function peindreActivites() {
  const g = BADGE.activites.g || {};
  document.querySelectorAll('[data-badge="activites"]').forEach((el) => {
    const k = el.dataset.g === "seul" ? (ACT_G.find(([x]) => g[x]) || ACT_G[0]) : ACT_G.find(([x]) => x === el.dataset.g);
    if (!k) return;
    const n = g[k[0]] || 0, lab = n ? libAct(n, k[2]) : "";
    el.hidden = !n; el.textContent = n || "";
    el.className = `nbadge ${k[1]}`; el.title = lab; el.setAttribute("aria-label", lab);
  });
}
// Après un geste sur une activité (Fait, Reporter, Annuler, Rouvrir, création) ou une relecture de la liste, sans
// attendre la minute de refreshBadges.
suivreActivites(() => { const g = compteParGroupe(); if (g) { BADGE.activites.g = g; peindreActivites(); } });
let badgesAt = 0;

async function refreshBadges(force = false) {
  if (!session || (!force && Date.now() - badgesAt < 60_000)) return;
  badgesAt = Date.now();
  await chargerActivites(true);
  BADGE.activites.g = compteParGroupe() ?? BADGE.activites.g;
  peindreActivites();
}

// Heure de la dernière lecture de chaque vue (relecture au retour sur la vue ou sur l'onglet du navigateur).
const seenAt = {};
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState !== "visible" || !current || !session) return;
  if (Date.now() - (seenAt[current.id] ?? 0) > 2 * 60_000) { seenAt[current.id] = Date.now(); current.reload?.(); refreshBadges(true); chargerMenu(); }
});

let session = null;
let current = null;
let pendingMsg = ""; // message à garder sur l'écran de connexion (lien expiré…)

function shell() {
  const nav = (v, on) => `<li><button class="${on ? "on" : ""}" data-nav="${v.id}">${ic(v.icon)}<span class="nl">${esc(v.label)}</span>${badge(v)}</button></li>`;
  const soon = (v) => `<li><button disabled title="Prochain jalon">${ic(v.icon)}<span class="nl">${esc(v.label)}</span><span class="soon">bientôt</span></button></li>`;
  $("#app").innerHTML = `
    <aside id="side">
      <div class="brand"><div class="wm">RoseauSI</div><div class="brand-sub">Cockpit de pilotage</div><span class="poc-tag">Lot 5b</span></div>
      <div class="search" id="search"></div><!-- recherche globale toujours visible (08/12/2026), Ctrl+K -->
      <ul class="nav">${VIEWS.map((v) => nav(v, v === current)).join("")}${SOON.map(soon).join("")}</ul>
      <div class="side-foot"><span>Connecté : <b>${esc(session?.user?.email)}</b></span>
        <div class="side-row"><button class="side-btn" data-act="reload">${ic("refresh", "ic-sm")}Actualiser</button><button class="side-btn" data-act="logout">${ic("logout", "ic-sm")}Déconnexion</button></div></div>
    </aside>
    <div class="main-col" data-vue="${esc(current.id)}">
      <div class="top"><span class="mbrand">RoseauSI</span><h1>${esc(current.label)}</h1>
        <button class="btn sm agbtn" data-act="agent" aria-pressed="false" title="Conversation avec l'agent de l'écran" aria-label="Conversation avec l'agent">${ic("agent", "ic-sm")}<span class="nl">Conversation</span></button>
        ${boutonAgents()}
        <button class="iconbtn mob-only" data-act="reload" aria-label="Actualiser">${ic("refresh")}</button>
        <button class="iconbtn mob-only" data-act="logout" aria-label="Déconnexion">${ic("logout")}</button></div>
      <main id="view"></main>
    </div>
    ${navMobileHTML()}`;
}

function loginScreen(msg = "", sent = false) {
  $("#drawer").classList.remove("on"); document.body.classList.remove("dr-open");
  $("#app").innerHTML = `
    <div class="login"><div class="login-card">
      <div class="wm">RoseauSI</div><p class="muted" style="margin:6px 0 18px">Cockpit de pilotage</p>
      ${sent ? `<div class="banner info">${ic("mail", "ic-sm")}<span>${enAppli()
        ? "Lien envoyé. Dans le mail, <b>appui long</b> sur le lien, <b>Copier le lien</b> (sans l'ouvrir), puis colle-le ci-dessous."
        : "Lien envoyé. Ouvre le mail <b>dans ce navigateur</b> et clique sur le lien pour te connecter."}</span></div>` : `
      <form class="form" id="login">
        <div class="fld"><label for="em">Adresse mail</label><input id="em" type="email" required autocomplete="email" placeholder="prenom@roseausi.fr"></div>
        <button class="btn pri" type="submit">${ic("mail", "ic-sm")}Recevoir un lien de connexion</button>
      </form>`}
      ${formulaireLien()}
      ${msg ? `<div class="banner" style="margin-top:12px">${ic("alert", "ic-sm")}<span>${esc(msg)}</span></div>` : ""}
    </div></div>`;
  $("#login")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const btn = e.target.querySelector("button"); btn.disabled = true;
    pendingMsg = "";
    try { await sendMagicLink($("#em").value); loginScreen("", true); }
    catch (err) { loginScreen(err.message); }
  });
  // Appli installée : lien du mail collé (voir connexionParLien).
  $("#login-lien")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const btn = e.target.querySelector("button"); btn.disabled = true;
    try { const s = await connexionParLien($("#lien").value); if (s) applySession(s); }
    catch (err) { loginScreen(err.message, sent); }
  });
}

/**
 * Réseau absent au démarrage alors qu'une session est enregistrée (session persistante, 08/12/2026) : pas d'écran de
 * connexion. La session est gardée et le cockpit revient seul au retour du réseau ou au prochain passage au premier plan.
 */
function ecranReseau() {
  if (session) return;
  $("#drawer").classList.remove("on"); document.body.classList.remove("dr-open");
  $("#app").innerHTML = `
    <div class="login" data-ecran="reseau"><div class="login-card">
      <div class="wm">RoseauSI</div><p class="muted" style="margin:6px 0 18px">Cockpit de pilotage</p>
      <div class="banner info">${ic("alert", "ic-sm")}<span>Pas de réseau pour l'instant. Ta session est gardée : le cockpit revient dès que le réseau est là.</span></div>
      <button class="btn pri" type="button" data-act="reprendre" style="margin-top:14px">${ic("refresh", "ic-sm")}Réessayer</button>
    </div></div>`;
}

// Fil d'Ariane des fiches (ariane.js, 03/12/2026) : il remplace la pile ficheStack et le bouton Retour de l'en-tête.
configurerAriane({ libelle: (id) => ROUTES.find((x) => x.id === id)?.label ?? id, icone: (id) => ROUTES.find((x) => x.id === id)?.icon, fermer: () => closeDrawer() });

function route() {
  if (!session) return;
  let [, view = "journee", id, extra, extra2] = (location.hash || "#/journee").split("/");
  // Écran Agenda (07/12/2026) : #/agenda ouvre l'écran d'identifiant « journal » (#/journal reste l'adresse principale).
  if (view === "agenda") view = "journal";
  // Anciennes adresses de la vue Réseau (lot 4) : seul le mode Mises en lien (« carte ») y reste.
  if (view === "reseau") {
    if (id === "carte") id = undefined;
    else if (!id || !UUID.test(id)) { parcoursDansPistes(); return; }
  }
  const v = ROUTES.find((x) => x.id === view) ?? VIEWS[0];
  // Onglet d'un écran (#/pilotage/charge, 11/12/2026) : pas de fiche, l'écran affiche l'onglet.
  const onglet = id && v.sousAdresse?.(id) ? id : null;
  if (onglet) id = undefined;
  // Écran affiché avant cette adresse : départ du fil si une première fiche s'ouvre.
  const ecran = $("#drawer").classList.contains("on") ? null : current?.id;
  // Le fil d'abord : une fiche ou un écran qui échoue à s'afficher ne le laisse pas en retard sur l'adresse.
  if (id) arianeFiche(location.hash, v.id, ecran); else arianeZero();
  if (v !== current) {
    current?.close?.(); current = v; shell(); v.mount($("#view"), $("#dr-body")); mountSearch($("#search"));
    // Retour sur une vue déjà lue : relue en arrière-plan si elle date de plus d'une minute (correctif du 26/11).
    if (seenAt[v.id] && Date.now() - seenAt[v.id] > 60_000) v.reload?.();
    seenAt[v.id] = Date.now();
    refreshBadges();
  }
  if (onglet) v.onglet?.(onglet);
  if (id) {
    if (id === "new" && v.openNew) openDrawer(() => v.openNew(extra, extra2));
    else openDrawer(() => v.open(id, extra));
  } else closeDrawer(false);
  // Lot 3 bis : le panneau Agent suit l'écran ouvert.
  window.dispatchEvent(new CustomEvent("cockpit:vue"));
}

/** Pose la fiche sur la zone de contenu : le menu de gauche reste visible sur ordinateur. */
function drFit() {
  const d = $("#drawer");
  let l = 0, r = 0, t = 0, b = 0;
  if (window.matchMedia("(max-width: 900px)").matches) b = $("#tabbar")?.offsetHeight || 0;
  else {
    const m = document.querySelector(".main-col");
    if (m) { const rc = m.getBoundingClientRect(); l = Math.round(rc.left); r = Math.max(0, Math.round(document.documentElement.clientWidth - rc.right)); }
    t = 16; b = 16;
  }
  for (const [k, v] of Object.entries({ l, r, t, b })) d.style.setProperty(`--dr-${k}`, v + "px");
}
window.addEventListener("resize", drFit);
// Lot 3 bis : le panneau Agent ancré change la largeur de la zone de contenu.
window.addEventListener("cockpit:agent-place", () => { if ($("#drawer").classList.contains("on")) drFit(); });

function openDrawer(load) {
  const wasOpen = $("#drawer").classList.contains("on");
  drFit();
  document.body.classList.add("dr-open");
  $("#drawer").classList.add("on");
  $("#dr-body").scrollTop = 0; $("#dr-main").scrollTop = 0; $("#dr-side").scrollTop = 0;
  load();
  if (!wasOpen) setTimeout(() => $("#drawer").focus({ preventScroll: true }), 50);
}
// Fermer la fiche (croix, Échap, écran de départ du fil) ramène à l'écran d'où la première fiche a été ouverte.
function closeDrawer(updateHash = true) {
  document.body.classList.remove("dr-open");
  $("#drawer").classList.remove("on");
  current?.close?.();
  if (updateHash && location.hash.split("/").length > 2 && location.hash !== "#/reseau/carte") {
    const dep = vueDepart() ?? current.id;
    location.hash = `#/${dep === "reseau" ? "reseau/carte" : dep}`;
  }
}

async function applySession(s) {
  if (s && !isAllowed(s.user?.email)) { await signOut("adresse non autorisée"); loginScreen("Cette adresse n'est pas autorisée à utiliser le cockpit."); return; }
  const changed = (s?.user?.id ?? null) !== (session?.user?.id ?? null);
  session = s;
  if (!s) { current = null; loginScreen(pendingMsg); return; }
  if (changed || !current) { current = null; route(); }
  if (changed) chargerMenu(); // menu du téléphone gardé dans le cockpit (la copie locale est déjà affichée)
}

// Actualiser : relecture incrémentale du miroir (pages modifiées dans Notion), puis la vue est relue.
let syncing = false;
async function actualiser() {
  if (syncing) return;
  syncing = true;
  toast("Relecture des changements dans Notion…");
  try {
    const r = await miroirApi.sync();
    const err = (r.resultats ?? []).find((x) => x.erreur);
    if (err) toast("Notion ne répond pas : affichage depuis la dernière synchronisation.", "err");
  } catch (e) {
    toast(e.status === 504 || e.code === "notion_unreachable" ? "Notion ne répond pas : affichage depuis la dernière synchronisation." : e.message, "err");
  } finally {
    syncing = false;
  }
  if (current) seenAt[current.id] = Date.now();
  current?.reload?.();
  refreshBadges(true);
  chargerMenu();
}
setInterval(() => tickSync(), 30_000);

// Événements globaux
document.addEventListener("click", (e) => {
  // Lien « Parcours réseau, dans Pistes » (barre d'affichage de Contacts et des Mises en lien, lot 4).
  const po = e.target.closest("[data-pistes-orig]");
  if (po) { e.preventDefault(); location.hash = "#/pistes"; pistesLignes(po.dataset.pistesOrig); return; }
  const nav = e.target.closest("[data-nav]");
  if (nav) { $("#morelist")?.setAttribute("hidden", ""); location.hash = `#/${nav.dataset.nav}`; return; }
  if (e.target.closest("[data-act='more']")) { const m = $("#morelist"); m.hidden = !m.hidden; e.target.closest("[data-act='more']").setAttribute("aria-expanded", String(!m.hidden)); return; }
  if (!e.target.closest("#morelist")) $("#morelist")?.setAttribute("hidden", "");
  const act = e.target.closest("[data-act]")?.dataset.act;
  if (act === "logout") signOut("bouton Se déconnecter");
  if (act === "reprendre") reprendre();
  if (act === "reload") actualiser();
  if (act === "close") closeDrawer();
  if (act === "agent") basculerAgent();
  // Fiche étroite (téléphone) : le panneau Mes notes et agent est sous la fiche, un geste y mène. Lot 3 bis :
  // on fait défiler la zone de la fiche elle-même (scrollIntoView faisait aussi défiler la fiche fixe dans son
  // cadre, d'où l'en-tête perdu et la bande blanche), ou on ouvre la fenêtre de l'agent si elle est détachée.
  if (act === "drside") allerAuFil();
  if (act === "drfiche") { vueAgent(false); $("#dr-main").scrollTo({ top: 0, behavior: "smooth" }); $("#dr-body").scrollTo({ top: 0, behavior: "smooth" }); }
});
document.addEventListener("keydown", (e) => { if (e.key === "Escape" && $("#drawer").classList.contains("on")) closeDrawer(); });
window.addEventListener("hashchange", route);
bindContactEvents($("#app"));
bindDrawerEvents($("#dr-body"));
bindNewContactEvents($("#dr-body"));
bindTodoEvents($("#app"));
bindTodoDrawerEvents($("#dr-body"));
bindProjetsEvents($("#app"));
bindProjetsDrawerEvents($("#dr-body"));
bindPistesEvents($("#app"));
bindPistesDrawerEvents($("#dr-body"));
bindReseauEvents($("#app"));
bindJourneeEvents($("#app"));
bindJournalEvents($("#app"));
bindJournalDrawerEvents($("#dr-body"));
bindGoogleEvents($("#app"));
bindMailEvents($("#dr-body"));
bindEchangesEvents($("#dr-body"));
bindNotes($("#dr-side"));
bindAgent($("#dr-side"));
bindAriane();
// Lot 3 : l'agent (ou une annulation) a écrit dans Notion : la fiche ouverte et la liste sont relues.
window.addEventListener("cockpit:fiche-modifiee", () => {
  const [, , id] = (location.hash || "").split("/");
  if (id && id !== "new" && current?.open) current.open(id);
  current?.reload?.();
});

// Erreur renvoyée par Supabase dans l'adresse (lien expiré, déjà utilisé…).
const urlErr = new URLSearchParams(location.hash.slice(1));
const qErr = new URLSearchParams(location.search);
const err = urlErr.get("error_description") || qErr.get("error_description");
if (err) {
  const code = urlErr.get("error_code") || qErr.get("error_code") || "";
  history.replaceState(null, "", location.pathname);
  pendingMsg = code === "otp_expired"
    ? "Ce lien a expiré ou a déjà servi. Demande un nouveau lien (ou une nouvelle invitation si ton compte n'est pas encore confirmé)."
    : "Lien de connexion invalide, demande-en un nouveau.";
  loginScreen(pendingMsg);
}

// Lot 5b : issue du retour de Google (relié, refus, autre compte…), lue une fois puis retirée de l'adresse.
lireIssueGoogle();

// INITIAL_SESSION est ignoré : le démarrage ci-dessous lit la session lui-même. supabase-js l'émet à null quand le
// renouvellement échoue faute de réseau, ce qui affichait l'écran de connexion alors que la session était gardée.
onAuth((s, evt) => { if (evt !== "INITIAL_SESSION") applySession(s); });

/**
 * Lecture de la session (démarrage, retour du réseau, réveil de l'appli). Une session enregistrée qu'on ne peut pas
 * renouveler faute de réseau donne l'écran Pas de réseau, jamais l'écran de connexion.
 */
let lecture = null;
function reprendre(premiere = false) {
  if (lecture || (!premiere && (session || !sessionEnregistree()))) return lecture;
  // Renouvellement lent (supabase-js réessaie jusqu'à 30 s sans réseau) : l'écran Pas de réseau s'affiche tout de suite
  // hors ligne, au bout de quelques secondes sinon.
  const attente = sessionEnregistree() ? setTimeout(ecranReseau, navigator.onLine === false ? 0 : 4000) : null;
  lecture = (premiere ? consumeUrlTokens().then((s) => (s ? { session: s } : lireSession())) : lireSession())
    .then(({ session: s, reseau }) => {
      if (s) return applySession(s);
      if (reseau) return ecranReseau();
      if (!premiere || !err) applySession(null);
    })
    .catch((e) => { pendingMsg = e.message; loginScreen(pendingMsg); })
    .finally(() => { clearTimeout(attente); lecture = null; });
  return lecture;
}
window.addEventListener("online", () => reprendre());
suivreReveil(() => reprendre());
// Lien d'invitation (jetons dans l'adresse) ou lien magique (?code=, sans session enregistrée) d'abord, sinon session
// déjà enregistrée.
reprendre(true);
