// Activités planifiées, lot A (08/12/2026, branche activites-socle-2026-12-08). Rappels datés posés sur une fiche,
// comme les activités d'Odoo : base Notion « Activités », lue et écrite par la fonction activites.
//
// Ce module porte :
//   - l'écran Activités (#/activites) : groupes En retard, Aujourd'hui, À venir, filtres par type, par origine et
//     par objet de la fiche liée (09/12/2026), recherche ;
//   - la fiche légère (#/activites/<id>) : liens, note, corps Notion ; depuis le 14/12/2026, résumé, type, échéance,
//     Note et Résultat (activité close) modifiables sur place, corps de la page édité en Markdown (bouton Éditer) ;
//     depuis le 15/12/2026, liens (croix sur chaque puce, bouton « + Lien ») et Lien source modifiables ;
//   - le bloc « Activités » des fiches contact, piste, projet, tâche, Journal et mail, avec le formulaire
//     « Planifier une activité » et l'historique replié ;
//   - le groupe « Activités » de Ma journée (en retard et du jour).
// Gestes sur chaque ligne ouverte : Fait, Reporter (+2 jours ouvrés, +1 semaine, date au choix), Annuler, chacun
// annulable quelques secondes. Une ligne close se rouvre. Rien n'est supprimé, Annulé est un état.
//
// Clôture automatique : à l'ouverture de l'écran et de Ma journée, POST /activites/verifier-retours (une minute au
// moins entre deux passages, côté fonction). Une activité Vérifier le retour ou Relancer posée sur un mail passe à
// Fait quand un tiers a répondu dans le fil. Un message le dit, avec Annuler qui la rouvre.
import { activitesApi } from "./api.js";
import { contenuHTML, bindContenu, oublierBlocs } from "./contenu.js";
import { ppOpts, ppSel, ppDate, ppTxt, ppBand } from "./props.js";
import { ajusterAuto } from "./hauteur.js";
import { jetonsHTML } from "./jetons.js";
import { $, esc, ic, fd, nrm, toast, toastUndo, toastAction, setDrawerOwner, ownsDrawer, ficheTop, swapHTML, syncSpan } from "./ui.js";

export const TYPES = ["Vérifier le retour", "Relancer", "Appeler", "Rappel"];
export const ORIGINES = ["Jean-Baptiste", "Agent", "Préparateur", "Radar", "Cockpit"];
const TYPE_IC = { "Vérifier le retour": "mail", Relancer: "refresh", Appeler: "call", Rappel: "clock" };
const GROUPES = [["echues", "En retard"], ["jour", "Aujourd'hui"], ["avenir", "À venir"]];
/** Types d'objet de la fiche liée (filtre de l'écran, 09/12/2026), dans l'ordre des puces. */
const OBJETS = [["tache", "Tâche"], ["contact", "Contact"], ["entreprise", "Entreprise"], ["piste", "Piste"], ["projet", "Projet"], ["echange", "Échange"], ["mail", "Mail"]];
/** Type d'objet de la fiche principale ; sans le champ objet (fonction plus ancienne), le type de fiche. */
const objetDe = (a) => a.fiche ? (a.fiche.objet || a.fiche.type) : null;

// ---------------------------------------------------------------------------------------------
// Dates (heure de Paris) et jours ouvrés, même règle que la fonction (google/model.ts) : lundi au vendredi, jours
// fériés de métropole exclus.

const TZ = "Europe/Paris";
export const aujourdhui = () => new Intl.DateTimeFormat("fr-CA", { timeZone: TZ }).format(new Date());
const plusJours = (iso, n) => new Date(Date.parse(iso + "T12:00:00Z") + n * 86_400_000).toISOString().slice(0, 10);
function paques(y) {
  const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const mois = Math.floor((h + l - 7 * m + 114) / 31), jour = ((h + l - 7 * m + 114) % 31) + 1;
  return `${y}-${String(mois).padStart(2, "0")}-${String(jour).padStart(2, "0")}`;
}
const feriesCache = new Map();
function feries(y) {
  if (!feriesCache.has(y)) {
    const p = paques(y);
    feriesCache.set(y, new Set([`${y}-01-01`, `${y}-05-01`, `${y}-05-08`, `${y}-07-14`, `${y}-08-15`, `${y}-11-01`, `${y}-11-11`, `${y}-12-25`, plusJours(p, 1), plusJours(p, 39), plusJours(p, 50)]));
  }
  return feriesCache.get(y);
}
const ouvre = (iso) => { const j = new Date(iso + "T12:00:00Z").getUTCDay(); return j !== 0 && j !== 6 && !feries(Number(iso.slice(0, 4))).has(iso); };
export function plusJoursOuvres(iso, n) {
  let d = iso;
  for (let k = 0, i = 0; k < n && i < 400; i++) { d = plusJours(d, 1); if (ouvre(d)) k++; }
  return d;
}
/** Raccourcis d'échéance du formulaire. */
const RACCOURCIS = [["demain", "Demain", (t) => plusJours(t, 1)], ["o2", "+2 j ouvrés", (t) => plusJoursOuvres(t, 2)], ["o5", "+5 j ouvrés", (t) => plusJoursOuvres(t, 5)], ["s1", "+1 sem.", (t) => plusJours(t, 7)]];
const echeanceDefaut = (type) => type === "Vérifier le retour" ? plusJoursOuvres(aujourdhui(), 5) : plusJoursOuvres(aujourdhui(), 2);
const jjmm = (iso) => iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}` : "";

// ---------------------------------------------------------------------------------------------
// Adresses des fiches liées

const HREF = {
  contact: (id) => `#/contacts/${id}`, piste: (id) => `#/pistes/${id}`, projet: (id) => `#/projets/${id}`,
  tache: (id) => `#/todo/${id}`, echange: (id) => `#/journal/${id}`, mail: (id) => `#/echange/mail/${encodeURIComponent(id)}`,
};
const REL = [["contacts", "contact", "users", "Contact"], ["pistes", "piste", "target", "Piste"], ["projets", "projet", "folder", "Projet"], ["taches", "tache", "todo", "Tâche"], ["echanges", "echange", "note", "Échange"]];
/** Propriété Notion de chaque relation (PATCH { changes }), par colonne. */
const PROP_REL = { contacts: "Contacts", pistes: "Pistes/Opportunités", projets: "Projets", taches: "Tâche", echanges: "Échange" };
/** Colonne de l'activité qui porte chaque type de fiche (bloc « Activités » d'une fiche). */
const COL_FICHE = { contact: "contacts", piste: "pistes", projet: "projets", tache: "taches", echange: "echanges" };
const memeId = (x, y) => String(x).replace(/-/g, "").toLowerCase() === String(y).replace(/-/g, "").toLowerCase();
/** L'activité est-elle liée à la fiche d'un bloc (« type:id ») ? */
function lieeA(a, cle) {
  const [type, ...reste] = cle.split(":");
  const id = reste.join(":");
  if (type === "mail") return a.fil === id;
  const col = COL_FICHE[type];
  return !!col && (a[col] || []).some((x) => memeId(x, id));
}

/**
 * Prochaine action d'une piste ou d'une personne (lot B, 08/12/2026) : une tâche TO DO, ou une activité ouverte
 * (`activite` : son type). Adresse de sa fiche et repère d'activité.
 */
export const hrefProchaine = (nx) => nx?.activite ? `#/activites/${nx.id}` : `#/todo/${nx?.id}`;
export const repereActivite = (nx) => nx?.activite ? `<span class="act-mk" title="Activité ${esc(nx.activite)}">${ic(TYPE_IC[nx.activite] || "clock", "ic-sm")}${esc(nx.activite)}</span>` : "";

// ---------------------------------------------------------------------------------------------
// État

const S = {
  liste: null, listeErr: null, listeLoading: null, // activités ouvertes (écran, Ma journée, badge)
  fiches: new Map(), // "type:id" → { data, err, loading }
  ctx: new Map(), // "type:id" → { liens, lien, noms } connus de la fiche (mail : participants, projet)
  noms: {}, // noms des fiches liées, cumulés
  busy: new Set(), rep: null, hist: new Set(),
  plan: null, // { cle, v: { type, titre, echeance, note }, busy, err, titreAuto }
  filtre: { type: null, origine: null, objet: null, q: "" },
};
const FL = { id: null, data: null, err: null }; // fiche légère
let ecran = null;
const ecouteurs = new Set();

/** Ma journée (et d'autres vues) se redessinent quand les activités changent. */
export function suivreActivites(fn) { ecouteurs.add(fn); return () => ecouteurs.delete(fn); }

function notifier() {
  majBlocs();
  if (ecran?.isConnected) renderEcran();
  if (FL.id && ownsDrawer("activites")) renderFiche();
  for (const fn of ecouteurs) { try { fn(); } catch { /* vue fermée */ } }
}

/** Activités ouvertes (une lecture à la fois). */
export function chargerListe(silencieux = false) {
  if (S.listeLoading) return S.listeLoading;
  if (!silencieux) { S.listeErr = null; }
  S.listeLoading = activitesApi.list()
    .then((r) => { S.liste = r; S.listeErr = null; Object.assign(S.noms, r.noms || {}); })
    .catch((e) => { if (!S.liste || !silencieux) S.listeErr = e.message; })
    .finally(() => { S.listeLoading = null; notifier(); });
  return S.listeLoading;
}

/** Nombre d'activités ouvertes en retard (badge du menu). */
export const nbEnRetard = () => (S.liste?.activites || []).filter((a) => a.ouverte && a.groupe === "echues").length;

/**
 * Activités ouvertes par groupe (pastilles du menu, 09/12/2026) : en retard, aujourd'hui, à venir (sans échéance
 * comprise), sans les filtres de l'écran. null tant que la liste n'est pas lue.
 */
export function compteParGroupe() {
  if (!S.liste) return null;
  const n = { echues: 0, jour: 0, avenir: 0 };
  for (const a of S.liste.activites || []) if (a.ouverte && a.groupe in n) n[a.groupe]++;
  return n;
}

/** Une activité modifiée (geste, création) prend sa place partout où elle est affichée. */
function remplacer(a, noms = {}) {
  Object.assign(S.noms, noms);
  const maj = (l) => { const k = l.findIndex((x) => x.id === a.id); if (k >= 0) l[k] = a; return k >= 0; };
  if (S.liste) {
    const l = S.liste.activites;
    if (a.ouverte) { if (!maj(l)) l.push(a); l.sort(ordre); }
    else { const k = l.findIndex((x) => x.id === a.id); if (k >= 0) l.splice(k, 1); }
  }
  // Bloc d'une fiche : l'activité y prend sa place, y apparaît si elle vient d'y être liée, en disparaît si le lien
  // vient d'être retiré (15/12/2026).
  for (const [cle, f] of S.fiches) {
    if (!f.data) continue;
    const l = f.data.activites, k = l.findIndex((x) => x.id === a.id), liee = lieeA(a, cle);
    if (k >= 0 && !liee) l.splice(k, 1);
    else if (k >= 0) { l[k] = a; l.sort(ordre); }
    else if (liee) { l.push(a); l.sort(ordre); }
  }
  if (FL.data?.activite?.id === a.id) { FL.data.activite = a; Object.assign(FL.data.noms, noms); }
}
const ordre = (x, y) => (x.echeance ?? "9999").localeCompare(y.echeance ?? "9999") || String(x.cree ?? "").localeCompare(String(y.cree ?? ""));

/** Toutes les activités connues de la page, pour retrouver celle d'un geste. */
function trouver(id) {
  if (FL.data?.activite?.id === id) return FL.data.activite;
  const l = S.liste?.activites.find((a) => a.id === id);
  if (l) return l;
  for (const f of S.fiches.values()) { const a = f.data?.activites.find((x) => x.id === id); if (a) return a; }
  return null;
}

/**
 * Après un changement venu d'ailleurs (agent, clôture automatique) : tout ce qui est affiché est relu. Les blocs gardés
 * en mémoire mais plus affichés sont oubliés, ils seront relus à leur prochain affichage (liens changés entre-temps).
 */
export function relireTout() {
  for (const [cle, f] of S.fiches) { if (document.querySelector(`[data-actbloc="${CSS.escape(cle)}"]`)) chargerFiche(cle, true); else S.fiches.delete(cle); }
  if (FL.id && ownsDrawer("activites")) chargerFicheLegere(FL.id);
  return chargerListe(true);
}

// ---------------------------------------------------------------------------------------------
// Ligne d'activité

function quand(a) {
  if (!a.ouverte) return a.etat === "Annulé" ? `Annulée${a.faitLe ? ` le ${fd(a.faitLe)}` : ""}` : `Faite${a.faitLe ? ` le ${fd(a.faitLe)}` : ""}`;
  if (!a.echeance) return "Sans échéance";
  if (a.groupe === "echues") return `${a.retard} j de retard, ${fd(a.echeance)}`;
  if (a.groupe === "jour") return "Aujourd'hui";
  return fd(a.echeance);
}

const pill = (type) => `<span class="act-ty" data-type="${esc(type || "")}">${ic(TYPE_IC[type] || "clock", "ic-sm")}<span>${esc(type || "Activité")}</span></span>`;

function lienFiche(a) {
  const f = a.fiche;
  if (!f) return "";
  return `<a class="act-fi" href="${esc(HREF[f.type]?.(f.id) || "#/activites/" + a.id)}">${esc(f.nom)}</a>`;
}

function reportHTML(a) {
  if (S.rep !== a.id) return "";
  const off = S.busy.has(a.id) ? "disabled" : "";
  return `<div class="act-rep" role="group" aria-label="Reporter ${esc(a.titre)}">
    <button type="button" class="btn sm" data-actpas="+2o" data-actid="${a.id}" ${off}>+2 j ouvrés</button>
    <button type="button" class="btn sm" data-actpas="+7j" data-actid="${a.id}" ${off}>+1 semaine</button>
    <label class="act-rd"><span>Date au choix</span><input type="date" data-actdate="${a.id}" min="${esc(aujourdhui())}" value="${esc(a.echeance || "")}" ${off} aria-label="Nouvelle échéance"></label></div>`;
}

/** Ligne d'activité. `fiche` : le lien vers la fiche liée est montré (écran, Ma journée), pas dans le bloc d'une fiche. */
function ligne(a, { fiche = true } = {}) {
  const off = S.busy.has(a.id) ? "disabled" : "";
  const g = a.ouverte
    ? `<button type="button" class="btn sm" data-actg="faire" data-actid="${a.id}" ${off}>${ic("check", "ic-sm")}Fait</button>
       <button type="button" class="btn sm" data-actg="reporter" data-actid="${a.id}" aria-expanded="${S.rep === a.id}" ${off}>${ic("cal", "ic-sm")}Reporter</button>
       <button type="button" class="btn sm" data-actg="annuler" data-actid="${a.id}" ${off}>${ic("close", "ic-sm")}Annuler</button>`
    : `<button type="button" class="btn sm" data-actg="rouvrir" data-actid="${a.id}" ${off}>${ic("refresh", "ic-sm")}Rouvrir</button>`;
  const cl = a.ouverte ? `g-${a.groupe}` : "g-clos";
  return `<div class="act-l ${cl}" data-actl="${a.id}">
    <div class="act-m">
      <div class="act-1">${pill(a.type)}<a class="act-t" href="#/activites/${a.id}">${esc(a.titre)}</a></div>
      <div class="act-2"><span class="act-q">${esc(quand(a))}</span>${fiche ? lienFiche(a) : ""}${a.origine && a.origine !== "Jean-Baptiste" ? `<span class="act-o">${esc(a.origine)}</span>` : ""}</div>
      ${!a.ouverte && a.resultat ? `<div class="act-r">${esc(a.resultat)}</div>` : ""}
    </div>
    <div class="act-g">${g}</div>
    ${a.ouverte ? reportHTML(a) : ""}</div>`;
}

// ---------------------------------------------------------------------------------------------
// Gestes

const MSG = { faire: "Activité faite", annuler: "Activité annulée", rouvrir: "Activité rouverte" };

async function geste(id, action, extra = {}, { undo = true } = {}) {
  if (S.busy.has(id)) return;
  S.busy.add(id); S.rep = null; notifier();
  try {
    const r = await activitesApi.patch(id, { action, ...extra });
    remplacer(r.activite, r.noms);
    S.busy.delete(id); notifier();
    if (!undo) { toast(MSG[action] || "Activité modifiée"); return r; }
    const av = r.avant || {};
    if (action === "reporter") {
      const msg = `Reportée au ${fd(r.activite.echeance)}`;
      if (av.echeance) toastUndo(msg, () => geste(id, "reporter", { echeance: av.echeance }, { undo: false }));
      else toast(msg);
    } else if (action === "rouvrir") {
      toast(MSG.rouvrir);
    } else {
      toastUndo(MSG[action], () => geste(id, "rouvrir", {}, { undo: false }));
    }
    return r;
  } catch (e) {
    S.busy.delete(id); notifier();
    toast(e.message, "err");
  }
}

// ---------------------------------------------------------------------------------------------
// Bloc « Activités » d'une fiche

/**
 * Bloc des activités d'une fiche, à placer sous l'en-tête. `type` : contact, piste, projet, tache, echange, mail ;
 * `id` : identifiant Notion, ou fil Gmail pour un mail. `ctx` : ce que la fiche sait déjà (liens: { contacts,
 * pistes, projets }, lien: adresse de la source, noms: personnes pour le résumé d'un mail).
 */
export function blocActivites(type, id, ctx = {}) {
  if (!type || !id) return "";
  const cle = `${type}:${id}`;
  S.ctx.set(cle, ctx);
  if (!S.fiches.has(cle)) { S.fiches.set(cle, { data: null, err: null, loading: false }); setTimeout(() => chargerFiche(cle), 0); }
  return `<section class="actbloc" data-actbloc="${esc(cle)}" aria-label="Activités">${blocInterieur(cle)}</section>`;
}

async function chargerFiche(cle, silencieux = false) {
  const f = S.fiches.get(cle) || { data: null, err: null, loading: false };
  S.fiches.set(cle, f);
  if (f.loading) return;
  f.loading = true; if (!silencieux) f.err = null;
  const [type, ...reste] = cle.split(":");
  try {
    const r = await activitesApi.list({ fiche: `${type}:${reste.join(":")}` });
    f.data = r; f.err = null; Object.assign(S.noms, r.noms || {});
  } catch (e) { if (!f.data || !silencieux) f.err = e.message; }
  f.loading = false;
  majBlocs(cle);
}

function blocInterieur(cle) {
  const f = S.fiches.get(cle);
  const ouvertes = (f?.data?.activites || []).filter((a) => a.ouverte);
  const closes = (f?.data?.activites || []).filter((a) => !a.ouverte).sort((x, y) => String(y.faitLe ?? y.modifie ?? "").localeCompare(String(x.faitLe ?? x.modifie ?? "")));
  const planOuvert = S.plan?.cle === cle;
  const corps = !f?.data
    ? (f?.err ? `<p class="empty">Activités indisponibles. <button type="button" class="lnk" data-actretry="${esc(cle)}">Réessayer</button></p>` : `<p class="empty">Chargement des activités…</p>`)
    : `${ouvertes.length ? `<div class="act-list">${ouvertes.map((a) => ligne(a, { fiche: false })).join("")}</div>` : planOuvert ? "" : `<p class="empty">Aucune activité prévue.</p>`}
      ${closes.length ? `<details class="act-hist" ${S.hist.has(cle) ? "open" : ""}><summary data-acthist="${esc(cle)}">Historique (${closes.length})</summary><div class="act-list">${closes.map((a) => ligne(a, { fiche: false })).join("")}</div></details>` : ""}`;
  return `<div class="actb-h"><h3>Activités</h3>${ouvertes.length ? `<span class="count">${ouvertes.length}</span>` : ""}
      ${planOuvert ? "" : `<button type="button" class="btn sm" data-actplan="${esc(cle)}">${ic("plus", "ic-sm")}Planifier une activité</button>`}</div>
    ${planOuvert ? formHTML() : ""}${corps}`;
}

/** Redessine les blocs affichés (tous, ou celui d'une fiche), sans perdre la saisie en cours. */
function majBlocs(cle = null) {
  document.querySelectorAll("[data-actbloc]").forEach((el) => {
    if (cle && el.dataset.actbloc !== cle) return;
    swapHTML(el, blocInterieur(el.dataset.actbloc));
  });
}

// ---------------------------------------------------------------------------------------------
// Formulaire « Planifier une activité »

function titreDefaut(cle, type) {
  const ctx = S.ctx.get(cle) || {};
  if (cle.startsWith("mail:") && type === "Vérifier le retour") {
    const n = (ctx.noms || []).filter(Boolean);
    if (!n.length) return "Vérifier le retour";
    return `Vérifier le retour de ${n.length > 2 ? `${n.slice(0, 2).join(", ")} et ${n.length - 2} autre${n.length > 3 ? "s" : ""}` : n.join(" et ")}`;
  }
  return "";
}

function ouvrirPlan(cle) {
  const type = cle.startsWith("mail:") ? "Vérifier le retour" : "Rappel";
  const titre = titreDefaut(cle, type);
  S.plan = { cle, v: { type, titre, echeance: echeanceDefaut(type), note: "" }, busy: false, err: null, titreAuto: titre, dateAuto: true };
  majBlocs(cle);
  setTimeout(() => { const t = $("#af-titre"); if (t) { t.focus(); t.select(); } }, 30);
}

function descLiens(cle) {
  const [type] = cle.split(":");
  const ctx = S.ctx.get(cle) || {};
  const n = (k) => (ctx.liens?.[k] || []).length;
  const parts = [{ contact: "ce contact", piste: "cette piste", projet: "ce projet", tache: "cette tâche", echange: "cet échange", mail: "ce fil Gmail" }[type] || "cette fiche"];
  if (n("contacts") && type !== "contact") parts.push(`${n("contacts")} contact${n("contacts") > 1 ? "s" : ""}`);
  if (n("pistes") && type !== "piste") parts.push(`${n("pistes")} piste${n("pistes") > 1 ? "s" : ""}`);
  if (n("projets") && type !== "projet") parts.push(`${n("projets")} projet${n("projets") > 1 ? "s" : ""}`);
  const fin = type === "tache" || type === "echange" || type === "piste" ? ", et ce que la fiche relie déjà" : "";
  return `Reliée à ${parts.join(", ")}${fin}.`;
}

function formHTML() {
  const p = S.plan, v = p.v, off = p.busy ? "disabled" : "";
  const t = aujourdhui();
  return `<form class="act-f" data-actform onsubmit="return false" aria-label="Planifier une activité">
    <div class="act-fr"><label for="af-type">Type</label><select id="af-type" class="sel" ${off}>${TYPES.map((x) => `<option ${x === v.type ? "selected" : ""}>${esc(x)}</option>`).join("")}</select></div>
    <div class="act-fr"><label for="af-titre">Résumé</label><input id="af-titre" maxlength="300" required value="${esc(v.titre)}" placeholder="Ce qu'il faudra faire" ${off}></div>
    <div class="act-fr"><label for="af-date">Échéance</label>
      <div class="act-rac" role="group" aria-label="Raccourcis d'échéance">${RACCOURCIS.map(([k, lab, f]) => { const d = f(t); return `<button type="button" class="act-rb${v.echeance === d ? " on" : ""}" data-actrac="${k}" aria-pressed="${v.echeance === d}" title="${esc(fd(d))}" ${off}>${esc(lab)}</button>`; }).join("")}</div>
      <input id="af-date" type="date" value="${esc(v.echeance)}" min="${esc(t)}" required ${off}></div>
    <div class="act-fr"><label for="af-note">Note</label><textarea id="af-note" rows="2" maxlength="2000" placeholder="Facultative" ${off}>${esc(v.note)}</textarea></div>
    <p class="small muted act-fl">${esc(descLiens(p.cle))} Échéance le ${esc(fd(v.echeance))}</p>
    ${p.err ? `<p class="act-err" role="alert">${esc(p.err)}</p>` : ""}
    <div class="act-fa"><button type="button" class="btn sm pri" data-actsave ${off}>${p.busy ? "Planification…" : "Planifier"}</button><button type="button" class="btn sm" data-actfermer ${off}>Fermer</button></div></form>`;
}

function lireForm() {
  const p = S.plan; if (!p) return;
  const ty = $("#af-type"), ti = $("#af-titre"), da = $("#af-date"), no = $("#af-note");
  if (ty && ty.value !== p.v.type) {
    const avant = p.v.type; p.v.type = ty.value;
    // Résumé et échéance proposés suivent le type tant qu'ils n'ont pas été changés à la main.
    if (ti && ti.value === p.titreAuto) { p.titreAuto = titreDefaut(p.cle, p.v.type); ti.value = p.titreAuto; }
    if (p.dateAuto && avant !== p.v.type) { p.v.echeance = echeanceDefaut(p.v.type); if (da) da.value = p.v.echeance; }
  }
  if (ti) p.v.titre = ti.value;
  if (da && da.value !== p.v.echeance) { p.v.echeance = da.value; p.dateAuto = false; }
  if (no) p.v.note = no.value;
}

async function planifier() {
  const p = S.plan; if (!p || p.busy) return;
  lireForm();
  const titre = p.v.titre.replace(/\s+/g, " ").trim();
  if (!titre) { p.err = "Donne un résumé."; majBlocs(p.cle); $("#af-titre")?.focus(); return; }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(p.v.echeance)) { p.err = "Choisis une échéance."; majBlocs(p.cle); return; }
  const [type, ...reste] = p.cle.split(":");
  const id = reste.join(":");
  const ctx = S.ctx.get(p.cle) || {};
  p.busy = true; p.err = null; majBlocs(p.cle);
  try {
    const r = await activitesApi.create({
      type: p.v.type, titre, echeance: p.v.echeance, note: p.v.note.trim() || undefined,
      fiche: { type, id }, lien: ctx.lien || undefined, liens: ctx.liens || undefined,
    });
    const a = r.activite;
    Object.assign(S.noms, r.noms || {});
    const f = S.fiches.get(p.cle);
    if (f?.data) { f.data.activites.push(a); f.data.activites.sort(ordre); }
    if (S.liste && a.ouverte) { S.liste.activites.push(a); S.liste.activites.sort(ordre); }
    S.plan = null;
    notifier();
    toastUndo(`Activité planifiée pour le ${fd(a.echeance)}`, () => geste(a.id, "annuler", { resultat: "Annulée juste après sa création" }, { undo: false }));
  } catch (e) {
    p.busy = false; p.err = e.message; majBlocs(p.cle);
  }
}

// ---------------------------------------------------------------------------------------------
// Ma journée : groupe « Activités » (en retard et du jour)

/** Activités ouvertes en retard ou du jour, triées par échéance. Rien tant qu'il n'y en a pas. */
export function groupeJournee() {
  const l = (S.liste?.activites || []).filter((a) => a.ouverte && (a.groupe === "echues" || a.groupe === "jour"));
  if (!l.length) return "";
  return `<section class="card actjour" aria-label="Activités"><div class="card-h"><h2>Activités</h2><span class="count">${l.length}</span><a class="lnk" href="#/activites">Toutes</a></div>
    <div class="act-list">${l.map((a) => ligne(a)).join("")}</div></section>`;
}

/** Clôture automatique, à l'ouverture de l'écran et de Ma journée. */
let verif = null;
export function verifierRetours() {
  if (verif) return verif;
  verif = activitesApi.verifier()
    .then(async (r) => {
      const c = r?.closes || [];
      if (!c.length) return;
      await relireTout();
      if (c.length === 1) toastUndo(`${c[0].resultat}. « ${c[0].titre} » passée à Fait`, () => geste(c[0].id, "rouvrir", {}, { undo: false }), 9000);
      else toastAction(`${c.length} activités passées à Fait, réponse reçue`, "Voir", () => { location.hash = "#/activites"; }, 9000);
    })
    .catch(() => { /* Google non relié ou injoignable : rien à dire ici */ })
    .finally(() => { verif = null; });
  return verif;
}

// ---------------------------------------------------------------------------------------------
// Écran Activités

export const activitesView = {
  id: "activites",
  label: "Activités",
  icon: "clock",
  mount(container) {
    ecran = container;
    renderEcran();
    chargerListe(!!S.liste);
    verifierRetours();
    if (!CONV.lu) essaiConversion();
  },
  open(id) { ouvrirFicheLegere(id); },
  close() { S.rep = null; },
  reload: () => { chargerListe(true); verifierRetours(); },
};

function garde(a) {
  const f = S.filtre;
  if (f.type && a.type !== f.type) return false;
  if (f.origine && a.origine !== f.origine) return false;
  if (f.objet && objetDe(a) !== f.objet) return false;
  if (f.q) {
    const t = nrm([a.titre, a.note, a.type, a.fiche?.nom, ...REL.flatMap(([k]) => (a[k] || []).map((x) => S.noms[x]))].filter(Boolean).join(" "));
    if (!nrm(f.q).split(/\s+/).filter(Boolean).every((m) => t.includes(m))) return false;
  }
  return true;
}

/** Puces d'un filtre. `valeurs` : libellés, ou paires [valeur, libellé]. */
function chips(attr, valeurs, cur, tous) {
  return [[null, tous], ...valeurs.map((v) => Array.isArray(v) ? v : [v, v])].map(([v, lab]) => `<button type="button" class="act-c${cur === v ? " on" : ""}" ${attr}="${esc(v ?? "")}" aria-pressed="${cur === v}">${esc(lab)}</button>`).join("");
}

function groupesHTML() {
  if (!S.liste) {
    if (S.listeErr) return `<div class="banner">${ic("alert", "ic-sm")}<span>${esc(S.listeErr)} <button class="lnk" data-actrelire>Réessayer</button></span></div>`;
    return `<p class="empty">Chargement des activités…</p>`;
  }
  const l = S.liste.activites.filter((a) => a.ouverte && garde(a));
  const vide = { echues: "Rien en retard.", jour: "Rien pour aujourd'hui.", avenir: "Rien de prévu." };
  return GROUPES.map(([g, lab]) => {
    const x = l.filter((a) => a.groupe === g);
    return `<section class="card act-grp g-${g}" aria-label="${esc(lab)}"><div class="card-h"><h2>${esc(lab)}</h2><span class="count">${x.length}</span></div>
      ${x.length ? `<div class="act-list">${x.map((a) => ligne(a)).join("")}</div>` : `<p class="empty">${vide[g]}</p>`}</section>`;
  }).join("");
}

// Conversion des tâches TO DO Relance (lot B, 08/12/2026) : l'essai (rien n'est écrit) est lu à l'ouverture de l'écran ;
// le panneau n'apparaît que s'il reste des tâches à convertir. « Convertir » lance la conversion réelle.
const CONV = { r: null, err: null, cours: false, fait: null, lu: false };

async function essaiConversion() {
  if (CONV.cours) return;
  try { CONV.r = await activitesApi.convertir("essai"); CONV.err = null; }
  catch (e) { CONV.err = e.message; }
  CONV.lu = true; renderEcran();
}

async function conversionReelle() {
  if (CONV.cours || !CONV.r?.total) return;
  CONV.cours = true; renderEcran();
  try {
    CONV.fait = await activitesApi.convertir("reel");
    toast(`${CONV.fait.faites.length} tâche${CONV.fait.faites.length > 1 ? "s" : ""} convertie${CONV.fait.faites.length > 1 ? "s" : ""} en activités${CONV.fait.erreurs.length ? `, ${CONV.fait.erreurs.length} en erreur` : ""}.`);
    CONV.r = null; await chargerListe(true);
  } catch (e) { CONV.err = e.message; }
  CONV.cours = false; essaiConversion();
}

function panneauConversion() {
  const f = CONV.fait;
  const bilan = f ? `<p class="small">${f.faites.length} tâche${f.faites.length > 1 ? "s" : ""} convertie${f.faites.length > 1 ? "s" : ""}${f.erreurs.length ? `, ${f.erreurs.length} en erreur : ${f.erreurs.map((x) => esc(x.message)).join(" ; ")}` : ""}.</p>` : "";
  const r = CONV.r;
  if (!r?.total) return f || CONV.err ? `<section class="card act-conv">${bilan}${CONV.err ? `<p class="small">${esc(CONV.err)}</p>` : ""}</section>` : "";
  return `<section class="card act-conv" aria-label="Relances TO DO à convertir"><div class="card-h"><h2>Relances TO DO à convertir</h2><span class="count">${r.total}</span></div>
    <p class="small muted">Chaque tâche ouverte de type Relance devient une activité Relancer (même nom, échéance, contacts, pistes, projets, corps), puis passe à Annulé avec la ligne « Convertie en activité le ${esc(r.today.slice(8, 10))}/${esc(r.today.slice(5, 7))} » dans son Récap. Rien n'est supprimé.</p>
    <ul class="act-conv-l">${r.liste.map((x) => `<li><a class="lnk" href="#/todo/${esc(x.tache)}">${esc(x.nom)}</a> <span class="small muted">${x.echeanceVide ? "sans échéance, aujourd'hui" : esc(fd(x.echeance))}${x.fil ? ", fil Gmail" : ""}${x.deja ? ", activité déjà créée" : ""}</span></li>`).join("")}</ul>
    ${bilan}<div class="dact"><button class="btn sm pri" data-actconv ${CONV.cours ? "disabled" : ""}>${CONV.cours ? "Conversion en cours…" : `Convertir ${r.total > 1 ? `les ${r.total} tâches` : "la tâche"}`}</button></div></section>`;
}

/**
 * Types d'objet présents dans les activités ouvertes chargées, dans l'ordre d'OBJETS. Le filtre actif reste proposé
 * même sans activité, pour qu'on puisse le retirer.
 */
function objetsProposes() {
  const vus = new Set((S.liste?.activites || []).filter((a) => a.ouverte).map(objetDe));
  return OBJETS.filter(([v]) => vus.has(v) || S.filtre.objet === v);
}

function renderEcran() {
  if (!ecran?.isConnected) return;
  const f = S.filtre;
  swapHTML(ecran, `<div class="act-ecran">
    <div class="act-bar">
      <input type="search" id="act-q" class="act-s" placeholder="Chercher une activité" aria-label="Chercher une activité" value="${esc(f.q)}">
      <div class="act-cs" role="group" aria-label="Filtrer par type">${chips("data-actftype", TYPES, f.type, "Tous les types")}</div>
      <div class="act-cs" role="group" aria-label="Filtrer par origine">${chips("data-actforig", ORIGINES, f.origine, "Toutes origines")}</div>
      <div class="act-cs" role="group" aria-label="Filtrer par objet">${chips("data-actfobj", objetsProposes(), f.objet, "Tous les objets")}</div>
    </div>
    <p class="small muted act-regle">${esc(S.liste?.regle || "")}${S.liste?.synchro ? ` ${syncSpan(S.liste.synchro)}` : ""}${S.listeLoading ? ", mise à jour…" : ""}</p>
    ${panneauConversion()}
    <div class="act-grps">${groupesHTML()}</div></div>`);
}

// ---------------------------------------------------------------------------------------------
// Fiche légère d'une activité

function ouvrirFicheLegere(id) {
  setDrawerOwner("activites");
  if (FL.id !== id) { FL.id = id; FL.data = null; FL.err = null; LK = null; }
  renderFiche();
  chargerFicheLegere(id);
}

async function chargerFicheLegere(id, frais = false) {
  if (frais) oublierBlocs(id);
  try {
    const r = await activitesApi.get(id, frais);
    if (FL.id !== id) return;
    FL.data = r; FL.err = null; Object.assign(S.noms, r.noms || {});
  } catch (e) { if (FL.id === id) FL.err = e.message; }
  renderFiche();
}

function renderFiche() {
  if (!ownsDrawer("activites")) return;
  const host = $("#dr-body");
  const a = FL.data?.activite;
  ficheTop({ kind: "Activité", url: a?.url || null, side: false });
  if (!a) {
    host.innerHTML = FL.err
      ? `<div class="banner">${ic("alert", "ic-sm")}<span>${esc(FL.err)}</span></div>`
      : `<div class="dh"><span class="ifmt">${ic("clock")}</span><div><h1>Activité</h1><div class="sub">Chargement…</div></div></div>`;
    return;
  }
  const noms = { ...S.noms, ...(FL.data.noms || {}) };
  const liens = liensHTML(a, noms);
  const c = FL.data.corps;
  const champ = (lab, v) => v ? `<div class="act-ch"><span>${esc(lab)}</span><b>${v}</b></div>` : "";
  swapHTML(host, `
    <div class="dh act-dh"><span class="ifmt">${ic(TYPE_IC[a.type] || "clock")}</span><div style="flex:1;min-width:0">${titreHTML(a)}
      ${bandeHTML(a)}</div></div>
    <div class="act-list act-solo">${ligne(a, { fiche: false })}</div>
    ${texteHTML(a, "Note")}
    ${!a.ouverte ? texteHTML(a, "Résultat") : a.resultat ? `<section class="act-sec"><h3>Résultat</h3><p class="act-note">${esc(a.resultat)}</p></section>` : ""}
    <section class="act-sec act-liens"><h3>Liens</h3>${liens}</section>
    <section class="act-sec act-chs">
      ${champ("Fait le", a.faitLe ? esc(fd(a.faitLe)) : "")}
      ${champ("Origine", esc(a.origine || ""))}
      ${champ("Créée le", a.cree ? esc(fd(String(a.cree).slice(0, 10))) : "")}
    </section>
    <section class="act-sec"><h3>Page Notion</h3>${contenuHTML(c && !c.erreur ? c : null, { entree: a.id, url: a.url, erreur: c?.erreur || null, src: "activites", edit: true, vide: "Rien dans le corps de la page Notion de cette activité." })}</section>
    <p class="small muted" style="margin-top:14px">${esc(FL.data.regle || "")}${FL.data.synchro ? ` ${syncSpan(FL.data.synchro, true)}.` : ""}</p>`);
  if (ED?.id === a.id) setTimeout(focusEd, 0);
  if (LK?.id === a.id && LK.focus) setTimeout(() => {
    const x = document.querySelector("#act-lk-pk input:not([disabled])");
    if (!x || !LK) return;
    LK.focus = false;
    if (document.activeElement !== x) x.focus({ preventScroll: false });
  }, 0);
}

// ---------------------------------------------------------------------------------------------
// Champs modifiables de la fiche (14/12/2026, branche activites-edition-2026-12-14)
//
// Résumé, Note et Résultat (activité close) : un clic ouvre la zone, Enregistrer ou un clic en dehors écrit, Échap
// referme sans rien écrire. Type et échéance : chips à trait plein de la bande (liste et calendrier natifs). Chaque
// écriture part dans Notion puis le miroir (PATCH /activites/:id { changes }), l'activité prend sa place partout
// (remplacer), et un message avec Annuler remet la valeur d'avant. État, Fait le, Origine, fil Gmail et liens ne se
// modifient pas ici.

const ED_LAB = { "Activité": "le résumé", "Note": "la note", "Résultat": "le résultat", "Lien source": "le lien source" };
const ED_MAX = { "Activité": 300, "Note": 2000, "Résultat": 2000, "Lien source": 500 };
const ED_INVITE = { "Note": "Ajouter une note", "Résultat": "Ajouter un résultat", "Lien source": "Ajouter un lien source" };
/** Champs sur une ligne (Entrée enregistre). */
const ED_LIGNE = ["Activité", "Lien source"];
/** Zone ouverte : { id, champ, v0, v, busy, err }. Une seule à la fois. */
let ED = null;
const valeurChamp = (a, champ) => champ === "Activité" ? a.titre : champ === "Note" ? (a.note || "") : champ === "Résultat" ? (a.resultat || "") : champ === "Lien source" ? (a.lien || "") : "";
const modifiable = (champ) => champ === "Activité" || champ === "Lien source" || FL.data?.modifiables?.[champ] !== false;

function zoneHTML(champ) {
  const E = ED, off = E.busy ? "disabled" : "";
  const saisie = champ === "Activité"
    ? `<input id="act-ed-x" class="act-ed-in" data-actedx maxlength="${ED_MAX[champ]}" value="${esc(E.v)}" aria-label="Résumé de l'activité" ${E.busy ? "readonly" : ""}>`
    : champ === "Lien source"
    ? `<input id="act-ed-x" class="act-ed-in" data-actedx type="url" inputmode="url" autocomplete="off" spellcheck="false" maxlength="${ED_MAX[champ]}" value="${esc(E.v)}" placeholder="https://…" aria-label="Lien source, une adresse https, vide pour le retirer" ${E.busy ? "readonly" : ""}>`
    : `<textarea id="act-ed-x" class="act-ed-ta" data-actedx rows="3" maxlength="${ED_MAX[champ]}" aria-label="${esc(champ)}" placeholder="${esc(ED_INVITE[champ])}" ${E.busy ? "readonly" : ""}>${esc(E.v)}</textarea>`;
  return `<div class="act-ed" data-acted="${esc(champ)}">${saisie}
    ${E.err ? `<p class="act-err" role="alert">${esc(E.err)}</p>` : ""}
    <div class="act-fa"><button type="button" class="btn sm pri" data-actedsave ${off}>${E.busy ? "Enregistrement…" : "Enregistrer"}</button><button type="button" class="btn sm" data-actedfermer ${off}>Fermer</button><span class="small muted act-ed-h">Échap ferme sans enregistrer</span></div></div>`;
}

function titreHTML(a) {
  if (ED?.id === a.id && ED.champ === "Activité") return `<h1 class="sr">${esc(a.titre)}</h1>${zoneHTML("Activité")}`;
  return `<h1 class="act-h1 ${a.ouverte ? "" : "strike"}"><button type="button" class="act-tbtn" data-actedit="Activité" title="Modifier le résumé" aria-label="Modifier le résumé, ${esc(a.titre)}">${esc(a.titre)}${ic("pen", "ic-sm")}</button></h1>`;
}

function bandeHTML(a) {
  const off = S.busy.has(a.id);
  const etat = ppTxt(esc(a.etat || "À faire"), a.etat === "Fait" ? "st-termine" : a.etat === "Annulé" ? "st-annule" : a.groupe === "echues" ? "c-crit" : "", "État, change avec Fait, Annuler ou Rouvrir");
  const type = ppSel(`data-actprop="Type" data-actid="${a.id}"`, ppOpts(TYPES, a.type), `${ic(TYPE_IC[a.type] || "clock", "ic-sm")}${esc(a.type || "Rappel")}`, "Type de l'activité", "act-pty", off);
  const ech = ppDate(`data-actprop="Échéance" data-actid="${a.id}"`, a.echeance, `${ic("cal", "ic-sm")}${a.echeance ? esc(fd(a.echeance)) : "Sans échéance"}`, "Échéance", a.ouverte && a.groupe === "echues" ? "c-crit" : "", off);
  return ppBand([type, ech, etat]);
}

function texteHTML(a, champ) {
  const v = valeurChamp(a, champ);
  let corps;
  if (ED?.id === a.id && ED.champ === champ) corps = zoneHTML(champ);
  else if (!modifiable(champ)) corps = `${v ? `<p class="act-note">${esc(v)}</p>` : ""}<p class="small muted">Ce texte a une mise en forme dans Notion. Il se modifie dans Notion pour ne pas la perdre.</p>`;
  else corps = `<button type="button" class="act-txt${v ? "" : " vide"}" data-actedit="${esc(champ)}" aria-label="${v ? `Modifier ${ED_LAB[champ]}` : ED_INVITE[champ]}">${v ? esc(v) : `${ic("plus", "ic-sm")}${esc(ED_INVITE[champ])}`}</button>`;
  return `<section class="act-sec act-sec-${champ === "Note" ? "note" : "res"}"><h3>${esc(champ)}</h3>${corps}</section>`;
}

function focusEd() {
  const x = document.querySelector("[data-actedx]");
  if (!x || !ED || ED.busy) return;
  if (x.tagName === "TEXTAREA") ajusterAuto(x);
  if (document.activeElement === x || !ED.focus) return;
  x.focus({ preventScroll: true });
  const n = x.value.length;
  try { x.setSelectionRange(n, n); } catch { /* */ }
  // Sur téléphone, le toucher qui a ouvert la zone peut reprendre le focus juste après : un second essai.
  if (!ED.relance) { ED.relance = true; setTimeout(() => { if (ED?.focus) focusEd(); if (ED) ED.focus = false; }, 150); }
}

async function ouvrirEd(champ) {
  const a = FL.data?.activite;
  if (!a || !modifiable(champ)) return;
  if (ED && ED.v !== ED.v0 && !(await enregistrerEd())) return;
  ED = { id: a.id, champ, v0: valeurChamp(a, champ), v: valeurChamp(a, champ), busy: false, err: null, focus: true, relance: false };
  renderFiche();
}

function fermerEd() { if (!ED || ED.busy) return; ED = null; renderFiche(); }

/**
 * Écrit des champs de l'activité. `avant` : textes affichés (Note, Résultat), pour le contrôle de conflit. Rend la
 * réponse, ou lève l'erreur (la fiche est relue sur un conflit).
 */
async function ecrire(id, changes, avant, { undo = true } = {}) {
  S.busy.add(id); notifier();
  try {
    const r = await activitesApi.modifier(id, changes, avant);
    remplacer(r.activite, r.noms);
    S.busy.delete(id); notifier();
    const champs = Object.keys(changes);
    const lab = champs.length === 1 ? { "Activité": "Résumé", "Type": "Type", "Échéance": "Échéance", "Note": "Note", "Résultat": "Résultat", "Lien source": "Lien source" }[champs[0]] : "Activité";
    if (!undo) { toast(`${lab} remis${lab === "Note" || lab === "Échéance" ? "e" : ""} comme avant`); return r; }
    const textes = Object.fromEntries(champs.filter((k) => k === "Note" || k === "Résultat").map((k) => [k, valeurChamp(r.activite, k)]));
    toastUndo(`${lab} enregistré${lab === "Note" || lab === "Échéance" ? "e" : ""} dans Notion`,
      () => ecrire(id, r.precedent, Object.keys(textes).length ? textes : undefined, { undo: false }).catch((e) => toast(e.message, "err")), 8000);
    return r;
  } catch (e) {
    S.busy.delete(id); notifier();
    if (e?.status === 409 && FL.id === id) chargerFicheLegere(id);
    throw e;
  }
}

/** Enregistre la zone ouverte. Rend vrai si elle est fermée (écrite ou inchangée). */
async function enregistrerEd() {
  const E = ED;
  if (!E || E.busy) return false;
  const v = E.champ === "Activité" ? E.v.replace(/\s+/g, " ").trim() : E.v.trim();
  if (v === E.v0.trim()) { ED = null; renderFiche(); return true; }
  if (E.champ === "Activité" && !v) { E.err = "Le résumé ne peut pas être vide."; E.focus = true; E.relance = false; renderFiche(); return false; }
  if (E.champ === "Lien source" && v && !/^https:\/\/[^\s<>"]+$/.test(v)) { E.err = "Le lien doit commencer par https:// et ne pas contenir d'espace."; E.focus = true; E.relance = false; renderFiche(); return false; }
  E.busy = true; E.err = null; renderFiche();
  try {
    await ecrire(E.id, { [E.champ]: v }, ED_LIGNE.includes(E.champ) ? undefined : { [E.champ]: E.v0 });
    if (ED === E) ED = null;
    renderFiche();
    return true;
  } catch (e) {
    E.busy = false; E.err = e.message || "Notion n'a pas répondu, rien n'a été enregistré."; E.focus = true; E.relance = false;
    if (e?.status === 409) { ED = null; toast(E.err, "err"); }
    renderFiche();
    return false;
  }
}

/** Type ou échéance changé dans la bande. */
async function changerPropriete(el) {
  const id = el.dataset.actid, prop = el.dataset.actprop, v = el.value;
  const a = trouver(id);
  if (!a || !v || v === (prop === "Type" ? a.type : a.echeance)) { renderFiche(); return; }
  try { await ecrire(id, { [prop]: v }); }
  catch (e) { toast(e.message, "err"); renderFiche(); }
}

// ---------------------------------------------------------------------------------------------
// Liens et Lien source modifiables depuis la fiche (15/12/2026, branche activites-liens-2026-12-15)
//
// Chaque puce de lien a une croix qui retire le lien tout de suite, avec un message et Annuler. « + Lien » ouvre le
// sélecteur : un type (contact, piste, projet, tâche, échange), puis la recherche (jetons.js, le sélecteur des tâches
// et des échanges), sur les fiches du miroir (GET /activites/choix). Le fil Gmail ne change pas ici. Le Lien source se
// modifie comme le résumé (Entrée enregistre, vide permis). Retirer le dernier lien est permis. L'activité renvoyée
// prend sa place partout (remplacer) : elle quitte le bloc de la fiche retirée, entre dans celui de la fiche ajoutée.

/** Sélecteur ouvert : { id, type }. */
let LK = null;
/** Fiches proposées par type : { list, err, loading }. */
const CHOIX = {};
const TYPE_LIEN = { contact: ["contacts", "un contact", "Contact"], piste: ["pistes", "une piste", "Piste"], projet: ["projets", "un projet", "Projet"], tache: ["taches", "une tâche", "Tâche"], echange: ["echanges", "un échange", "Échange"] };
const MSG_LIEN = { contacts: ["Contact ajouté", "Contact retiré"], pistes: ["Piste ajoutée", "Piste retirée"], projets: ["Projet ajouté", "Projet retiré"], taches: ["Tâche ajoutée", "Tâche retirée"], echanges: ["Échange ajouté", "Échange retiré"] };

function chargerChoix(type, force = false) {
  const c = CHOIX[type];
  if (c && (c.loading || (c.list && !force))) return;
  CHOIX[type] = { list: c?.list || null, err: null, loading: true };
  activitesApi.choix(type)
    .then((r) => { CHOIX[type] = { list: r.choix || [], err: null, loading: false }; })
    .catch((e) => { CHOIX[type] = { list: null, err: e.message, loading: false }; })
    .finally(() => { if (LK?.type === type) renderFiche(); });
}

function ouvrirLien(type = LK?.type || "contact") {
  const a = FL.data?.activite;
  if (!a) return;
  LK = { id: a.id, type, focus: true };
  chargerChoix(type);
  renderFiche();
}

const hote = (u) => { try { return new URL(u).hostname.replace(/^www\./, "") || "Source"; } catch { return "Source"; } };

function sourceHTML(a) {
  if (ED?.id === a.id && ED.champ === "Lien source") return `<div class="act-src"><span class="act-src-t">Lien source</span>${zoneHTML("Lien source")}</div>`;
  if (!a.lien) return `<div class="act-src"><button type="button" class="act-txt vide act-src-add" data-actedit="Lien source">${ic("plus", "ic-sm")}Ajouter un lien source</button></div>`;
  return `<div class="act-src"><span class="act-src-t">Lien source</span><div class="act-src-v"><a class="chip act-src-a" href="${esc(a.lien)}" target="_blank" rel="noopener" title="${esc(a.lien)}">${ic("ext", "ic-sm")}<span>${esc(hote(a.lien))}</span></a>
    <button type="button" class="btn sm" data-actedit="Lien source" aria-label="Modifier le lien source">${ic("pen", "ic-sm")}Modifier</button></div></div>`;
}

function panneauLien(a) {
  const busy = S.busy.has(a.id);
  const [col, article] = TYPE_LIEN[LK.type];
  const c = CHOIX[LK.type];
  const types = Object.entries(TYPE_LIEN).map(([t, [, , lab]]) => `<button type="button" class="act-c${t === LK.type ? " on" : ""}" data-actltype="${t}" aria-pressed="${t === LK.type}">${esc(lab)}</button>`).join("");
  let corps;
  if (c?.err && !c.list) corps = `<p class="small muted">Liste indisponible. <button type="button" class="lnk" data-actlretry>Réessayer</button></p>`;
  else if (!c?.list) corps = `<p class="small muted">Chargement de la liste…</p>`;
  else {
    const deja = a[col] || [];
    corps = jetonsHTML({
      id: "act-lk-pk", label: `Chercher ${article} à lier`, placeholder: `Chercher ${article}`, busy, items: [],
      choices: c.list.filter((x) => !deja.some((y) => memeId(x.id, y))),
      onAdd: (lid) => changerLien(a.id, col, "add", lid),
    });
  }
  return `<div class="act-lkp" role="group" aria-label="Ajouter un lien">
    <div class="act-cs" role="group" aria-label="Type de fiche">${types}</div>
    ${corps}
    <div class="act-fa"><button type="button" class="btn sm" data-actlfermer>Fermer</button></div></div>`;
}

/** Puces des liens (croix pour retirer), bouton « + Lien » ou sélecteur, Lien source. */
function liensHTML(a, noms) {
  const busy = S.busy.has(a.id) ? "disabled" : "";
  const puces = REL.flatMap(([k, t, icone, def]) => (a[k] || []).map((id) => {
    const n = noms[id] || def;
    return `<span class="chip act-lk"><a href="${esc(HREF[t](id))}">${ic(icone, "ic-sm")}<span>${esc(n)}</span></a><button type="button" class="act-lkx" data-actlrm="${k}" data-actlid="${esc(id)}" aria-label="Retirer le lien vers ${esc(n)}" title="Retirer ce lien" ${busy}>✕</button></span>`;
  }));
  if (a.fil) puces.unshift(`<a class="chip" href="${esc(HREF.mail(a.fil))}" title="Le fil Gmail ne se change pas ici">${ic("mail", "ic-sm")}Fil Gmail</a>`);
  const ajout = LK?.id === a.id ? "" : `<button type="button" class="btn sm act-lkadd" data-actladd aria-label="Ajouter un lien" ${busy}>${ic("plus", "ic-sm")}Lien</button>`;
  return `<div class="chips">${puces.join("") || `<span class="chip dash">Aucun lien</span>`}${ajout}</div>
    ${LK?.id === a.id ? panneauLien(a) : ""}
    ${sourceHTML(a)}`;
}

/**
 * Ajoute ou retire un lien (op : add, remove) et propose Annuler, qui renvoie l'opération inverse donnée par la
 * fonction (`precedent`). `undo` faux : c'est déjà l'annulation.
 */
async function changerLien(id, col, op, lid, { undo = true } = {}) {
  if (S.busy.has(id)) return;
  const prop = PROP_REL[col];
  S.busy.add(id); notifier();
  try {
    const r = await activitesApi.modifier(id, { [prop]: { [op]: [lid] } });
    remplacer(r.activite, r.noms);
    S.busy.delete(id);
    if (LK?.id === id) LK.focus = op === "add" && undo;
    notifier();
    const [aj, re] = MSG_LIEN[col];
    if (!undo) { toast(op === "add" ? `${aj} de nouveau` : `${re} de nouveau`); return; }
    const inv = r.precedent?.[prop];
    if (inv && (inv.add?.length || inv.remove?.length)) {
      toastUndo(`${op === "add" ? aj : re} dans Notion`, () => changerLien(id, col, inv.add?.length ? "add" : "remove", (inv.add?.length ? inv.add : inv.remove)[0], { undo: false }), 8000);
    } else toast(op === "add" ? "Ce lien existait déjà" : "Ce lien était déjà retiré");
  } catch (e) {
    S.busy.delete(id); notifier();
    toast(e.message || "Notion n'a pas répondu, rien n'a été enregistré.", "err");
  }
}

// Corps de la page Notion (bouton Éditer, contenu.js) : redessin de la fiche, relecture forcée après écriture.
// Lié à #dr-body comme les autres fiches : Échap dans l'éditeur s'arrête là et ne ferme pas la fiche.
bindContenu(document.getElementById("dr-body") || document, () => { if (FL.id && ownsDrawer("activites")) renderFiche(); }, "activites",
  { relire: (id) => { if (FL.id === id && ownsDrawer("activites")) chargerFicheLegere(id, true); } });

// ---------------------------------------------------------------------------------------------
// Événements (délégués sur le document : le bloc vit dans toutes les fiches)

// Clic en dehors de la zone ouverte (résumé, Note, Résultat) : enregistre, ou referme si rien n'a changé.
document.addEventListener("click", (e) => {
  if (!ED || ED.busy) return;
  const t = e.target;
  if (!(t instanceof Element) || !t.isConnected || t.closest("[data-acted], #toast, [data-actedit]")) return;
  if (ED.err && ED.v !== ED.v0) return; // message de refus affiché : la saisie reste ouverte
  enregistrerEd();
}, true);

document.addEventListener("click", (e) => {
  const t = e.target;
  const ed = t.closest("[data-actedit]");
  if (ed) { e.preventDefault(); ouvrirEd(ed.dataset.actedit); return; }
  if (t.closest("[data-actedsave]")) { e.preventDefault(); enregistrerEd(); return; }
  if (t.closest("[data-actedfermer]")) { e.preventDefault(); fermerEd(); return; }
  const lrm = t.closest("[data-actlrm]");
  if (lrm && FL.data?.activite) { e.preventDefault(); changerLien(FL.data.activite.id, lrm.dataset.actlrm, "remove", lrm.dataset.actlid); return; }
  if (t.closest("[data-actladd]")) { e.preventDefault(); ouvrirLien(); return; }
  const lty = t.closest("[data-actltype]");
  if (lty) { e.preventDefault(); ouvrirLien(lty.dataset.actltype); return; }
  if (t.closest("[data-actlretry]")) { e.preventDefault(); if (LK) { chargerChoix(LK.type, true); renderFiche(); } return; }
  if (t.closest("[data-actlfermer]")) { e.preventDefault(); LK = null; renderFiche(); setTimeout(() => document.querySelector("[data-actladd]")?.focus(), 0); return; }
  const g = t.closest("[data-actg]");
  if (g) {
    e.preventDefault();
    const id = g.dataset.actid, a = g.dataset.actg;
    if (a === "reporter") { S.rep = S.rep === id ? null : id; notifier(); setTimeout(() => document.querySelector(`[data-actpas][data-actid="${id}"]`)?.focus(), 20); return; }
    if (a === "annuler" || a === "faire" || a === "rouvrir") geste(id, a);
    return;
  }
  const pas = t.closest("[data-actpas]");
  if (pas) { e.preventDefault(); geste(pas.dataset.actid, "reporter", { pas: pas.dataset.actpas }); return; }
  const plan = t.closest("[data-actplan]");
  if (plan) { e.preventDefault(); ouvrirPlan(plan.dataset.actplan); return; }
  if (t.closest("[data-actsave]")) { e.preventDefault(); planifier(); return; }
  if (t.closest("[data-actfermer]")) { e.preventDefault(); const c = S.plan?.cle; S.plan = null; majBlocs(c); return; }
  const rac = t.closest("[data-actrac]");
  if (rac && S.plan) {
    e.preventDefault(); lireForm();
    const r = RACCOURCIS.find(([k]) => k === rac.dataset.actrac);
    if (r) { S.plan.v.echeance = r[2](aujourdhui()); S.plan.dateAuto = false; majBlocs(S.plan.cle); }
    return;
  }
  const retry = t.closest("[data-actretry]");
  if (retry) { e.preventDefault(); chargerFiche(retry.dataset.actretry); majBlocs(retry.dataset.actretry); return; }
  if (t.closest("[data-actconv]")) { e.preventDefault(); conversionReelle(); return; }
  if (t.closest("[data-actrelire]")) { e.preventDefault(); chargerListe(); renderEcran(); return; }
  const h = t.closest("[data-acthist]");
  if (h) { const c = h.dataset.acthist; const ouvert = !h.parentElement.open; if (ouvert) S.hist.add(c); else S.hist.delete(c); return; }
  const ft = t.closest("[data-actftype]");
  if (ft) { S.filtre.type = ft.dataset.actftype || null; renderEcran(); return; }
  const fo = t.closest("[data-actforig]");
  if (fo) { S.filtre.origine = fo.dataset.actforig || null; renderEcran(); return; }
  const fb = t.closest("[data-actfobj]");
  if (fb) { S.filtre.objet = fb.dataset.actfobj || null; renderEcran(); return; }
  // Un clic ailleurs referme le choix du report.
  if (S.rep && !t.closest(".act-rep")) { S.rep = null; notifier(); }
});

document.addEventListener("change", (e) => {
  const pr = e.target.closest?.("[data-actprop]");
  if (pr) { changerPropriete(pr); return; }
  const d = e.target.closest?.("[data-actdate]");
  if (d && /^\d{4}-\d{2}-\d{2}$/.test(d.value)) { geste(d.dataset.actdate, "reporter", { echeance: d.value }); return; }
  // Type et date redessinent le formulaire (résumé, raccourci actif) ; le résumé et la note non : leur « change »
  // arrive au départ du champ, souvent par un clic sur Planifier, qu'un nouveau dessin ferait perdre.
  if (e.target.id === "af-type" || e.target.id === "af-date") { lireForm(); majBlocs(S.plan?.cle); }
  else if (e.target.closest?.("[data-actform]")) lireForm();
});

document.addEventListener("input", (e) => {
  if (e.target.matches?.("[data-actedx]") && ED && !ED.busy) { ED.v = e.target.value; return; }
  if (e.target.id === "act-q") { S.filtre.q = e.target.value; renderEcran(); return; }
  if (e.target.closest?.("[data-actform]") && e.target.id !== "af-type") lireForm();
});

document.addEventListener("keydown", (e) => {
  // Zone ouverte (résumé, Note, Résultat) : Échap la referme sans rien écrire, même si le focus l'a quittée, et ne
  // ferme pas la fiche.
  if (ED && e.key === "Escape" && ownsDrawer("activites") && !e.target.matches?.("textarea[data-pmdtxt]")) { e.preventDefault(); e.stopPropagation(); fermerEd(); return; }
  if (ED && e.target.matches?.("[data-actedx]") && e.key === "Enter" && (ED_LIGNE.includes(ED.champ) || e.ctrlKey || e.metaKey)) { e.preventDefault(); ED.v = e.target.value; enregistrerEd(); return; }
  if (e.key === "Escape" && S.rep) { S.rep = null; notifier(); e.stopPropagation(); }
  // Sélecteur « + Lien » ouvert : Échap ferme d'abord la liste proposée (jetons.js), puis le sélecteur, pas la fiche.
  if (e.key === "Escape" && LK && ownsDrawer("activites") && !e.target.closest?.(".pk-list") && !document.querySelector("#act-lk-pk .pk-list:not([hidden])")) {
    e.preventDefault(); e.stopPropagation(); LK = null; renderFiche(); setTimeout(() => document.querySelector("[data-actladd]")?.focus(), 0); return;
  }
  if (e.key === "Enter" && e.target.id === "af-titre") { e.preventDefault(); planifier(); }
}, true);

// L'agent (ou une annulation dans son fil) a écrit dans Notion : les activités affichées sont relues.
window.addEventListener("cockpit:fiche-modifiee", () => { relireTout(); });
