// Écran « Agenda » (ex-Journal, renommé le 07/12/2026 ; l'adresse #/journal et l'identifiant « journal » restent,
// avec le fil d'agent de l'écran). Ouvert sur la vue Semaine : entrées du Journal de bord du miroir et rendez-vous des
// agendas principal et P&C, colorés à la couleur de leur projet (couleurs.js). Vue Liste : entrées par semaine,
// reliées aux contacts, pistes et projets. Fiche d'une entrée plein écran, onglets de l'artefact : Synthèse,
// Compte rendu (corps de la page Notion, lu à la demande, 26/11/2026), Actions issues, Projet et initiative.
import { croixAnnuler } from "./annuler.js";
import { journalApi, googleApi, projetsApi } from "./api.js";
import { interRow } from "./journee.js";
import { jetonsHTML } from "./jetons.js";
import { gread, gstate, gsrc, filRow, jourLabel, agendaChip, agendasNonLus } from "./google.js";
import { contenuHTML, bindContenu, oublierBlocs, boutonEditer, editionOuverte } from "./contenu.js";
import { AIDE_PREPARATION, attrPreparer, boutonPreparer, chargerPrepas, connaitreRdvs, depuisRdv, prepasDesRdvs, suivrePrepas } from "./preparation.js";
import { classeCouleur, couleurDe, retenirCouleurs } from "./couleurs.js";
import { ppTxt, ppLink, ppBtn, ppBand, saFold } from "./props.js";
import { setTaskEtat } from "./todo.js";
import { blocActivites } from "./activites.js";
import { $, esc, ic, nrm, fd, toast, toastUndo, setDrawerOwner, ownsDrawer, ficheTop, renderSide, sideHTML, ficheTabs, etatChip, taSpan, chip, syncOf, syncSpan, staleBanner, isDone } from "./ui.js";

const JOURS = ["dimanche", "lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi"];
const MOIS = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"];
const MOIS_C = ["janv.", "févr.", "mars", "avr.", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."];
const TYPES = ["Email", "Compte rendu", "Relance", "Prise de contact", "Ordre du jour", "Production", "Recherche", "Point à creuser"];
const lab = (v) => (v == null ? "" : String(v).replace(/^[^\p{L}\p{N}]+/u, "").trim());
const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const day0 = (d) => { const x = new Date(d); x.setHours(0, 0, 0, 0); return x; };
const mondayOf = (d) => { const m = day0(d); m.setDate(m.getDate() - ((m.getDay() + 6) % 7)); return m; };
const parseD = (s) => new Date(/T/.test(s) ? s : s + "T00:00:00");
const kindOf = (f) => /atelier/i.test(f || "") ? "atelier" : /r[ée]union/i.test(f || "") ? "reunion" : /call|appel/i.test(f || "") ? "call" : null;
const mobile = () => window.matchMedia("(max-width: 900px)").matches;

// Vue Semaine par défaut (07/12/2026). Le choix Liste reste le temps de la session (état du module, non enregistré).
const S = { data: null, error: null, loading: false, f: { vue: "semaine", fmt: "", lien: "", q: "", wk: "", src: "", ouvert: { avenir: false, passe: false } }, open: null, busy: false, couleursDemandees: false };
let host = null, drawerHost = null;

export const journalView = {
  id: "journal",
  label: "Agenda",
  short: "Agenda",
  icon: "cal",
  async mount(container, drawer) { host = container; drawerHost = drawer; suivrePrepas(() => { if (host?.isConnected) render(); }); chargerPrepas(); render(); await load(!!S.data); },
  open: openEntree,
  close: () => { S.open = null; },
  reload: async () => { gread("journal-gmail", () => googleApi.journal(), render, { frais: true }); gread(CLE_AVENIR, lireAvenir, render, { frais: true }); if (S.f.vue === "semaine") lireSemaine(lundiAffiche(), true); chargerPrepas(true); await load(true); if (S.open) openEntree(S.open.id, true); },
};

async function load(silent = false) {
  if (S.loading) return;
  S.loading = true; if (!silent) { S.error = null; render(); }
  try { S.data = await journalApi.list(); S.error = null; couleurs(); }
  catch (e) { if (!silent || !S.data) S.error = e.message; else toast(e.message, "err"); }
  finally { S.loading = false; render(); }
}

/**
 * Couleurs des projets (07/12/2026) : lues avec les choix de rattachement. Si un projet ouvert n'en a pas encore, la
 * fonction projets lui donne la première couleur libre (écrite dans Notion), une fois par session.
 */
function couleurs() {
  const pr = S.data?.choix?.projets || [];
  retenirCouleurs(pr.filter((p) => p.couleur).map((p) => ({ id: p.id, couleur: p.couleur })));
  const manque = pr.some((p) => "couleur" in p && !p.couleur && !["Terminé", "Annulé"].includes(p.etat || ""));
  if (!manque || S.couleursDemandees) return;
  S.couleursDemandees = true;
  projetsApi.couleurs().then((r) => { retenirCouleurs(r.couleurs || {}); if (host?.isConnected) render(); }).catch(() => { /* sans couleur, l'écran reste lisible */ });
}

function filtered() {
  const f = S.f, d = S.data, q = nrm(f.q.trim());
  return d.entrees.filter((e) => {
    const k = kindOf(e.format);
    if (f.fmt && (f.fmt === "autre" ? k : k !== f.fmt)) return false;
    if (f.lien === "none" && (e.projets.length || e.pistes.length)) return false;
    if (f.lien === "pistes" && !e.pistes.length) return false;
    if (f.lien && !["none", "pistes"].includes(f.lien) && !e.projets.includes(f.lien)) return false;
    if (q && !nrm([e.titre, ...e.pistes.map((id) => d.pistesNoms[id]), ...e.projets.map((id) => d.projetsNoms[id]), ...e.contacts.map((id) => d.contactsNoms[id])].join(" ")).includes(q)) return false;
    return true;
  });
}

function render() {
  if (!host) return;
  if (S.error) { host.innerHTML = `<div class="banner">${ic("alert", "ic-sm")}<span>${esc(S.error)} <button class="lnk" data-act="reload">Réessayer</button></span></div>`; return; }
  const d = S.data;
  if (!d) { host.innerHTML = `<div class="card"><p class="empty">Chargement du Journal de bord…</p></div>`; return; }
  const f = S.f;
  const seg = (k, v, l) => `<button class="${f[k] === v ? "on" : ""}" data-jf="${k}:${v}">${l}</button>`;
  const prj = d.choix.projets.filter((p) => d.entrees.some((e) => e.projets.includes(p.id)));
  const head = `<div class="bar"><div class="seg" role="group" aria-label="Affichage">${seg("vue", "liste", ic("list", "ic-sm") + " Liste")}${seg("vue", "semaine", ic("grid", "ic-sm") + " Semaine")}</div>
    <div class="seg" role="group" aria-label="Format">${seg("fmt", "", "Tout")}${seg("fmt", "atelier", "Ateliers")}${seg("fmt", "reunion", "Réunions")}${seg("fmt", "call", "Appels")}${seg("fmt", "autre", "Sans format")}</div>
    <label class="sr" for="jf-l">Rattachement</label><select class="sel" id="jf-l" data-jfsel="lien"><option value="">Tous les rattachements</option><option value="pistes" ${f.lien === "pistes" ? "selected" : ""}>Liées à une piste</option><option value="none" ${f.lien === "none" ? "selected" : ""}>Non rattachées</option>${prj.map((p) => `<option value="${p.id}" ${f.lien === p.id ? "selected" : ""}>${esc(p.nom)}</option>`).join("")}</select>
    <label class="sr" for="jf-q">Filtrer</label><input class="inp grow" id="jf-q" type="search" placeholder="Titre, piste, projet, contact…" value="${esc(f.q)}" autocomplete="off">
    ${boutonPreparer({}, { cls: "btn sm pri" })}</div>`;
  const list = f.src === "gmail" ? [] : filtered();
  // Lot 5b : échanges Gmail des contacts, à côté des entrées du Journal de bord (vue Liste).
  const gm = f.src === "journal" || f.vue !== "liste" ? null : gread("journal-gmail", () => googleApi.journal(), render);
  const q = nrm(f.q.trim());
  const fils = gm?.data && !f.fmt && !f.lien ? gm.data.fils.filter((x) => !q || nrm([x.sujet, ...x.contacts.map((c) => c.nom)].join(" ")).includes(q)) : [];
  S.fils = fils;
  // Phrases d'explication grises (classe explic) : masquées sur téléphone (10/12/2026), les messages d'état restent.
  const gline = gm ? (gstate(gm, { quoi: "Gmail" }) ? `<div style="margin:-4px 0 10px">${gstate(gm, { quoi: "Gmail" })}</div>` : `<p class="small muted explic" style="margin:-4px 0 10px">${fils.length} échange${fils.length > 1 ? "s" : ""} Gmail avec tes contacts sur ${gm.data.jours} jours${f.fmt || f.lien ? " (masqués par le filtre de format ou de rattachement)" : ""}. ${gsrc(gm.data)}.</p>`) : "";
  const sources = `<div class="seg" role="group" aria-label="Source" style="margin:-4px 0 10px">${seg("src", "", "Tout")}${seg("src", "journal", "Journal de bord")}${seg("src", "gmail", ic("mail", "ic-sm") + " Gmail")}</div>`;
  const comptes = `${f.src === "gmail" ? "" : `<p class="small muted explic" style="margin:-4px 0 10px">${list.length} entrée${list.length > 1 ? "s" : ""} du Journal de bord depuis le ${esc(fd(d.depuis))}. ${esc(d.exclus)} ${syncSpan(syncOf(d), true)}${S.loading ? ", mise à jour…" : ""}.</p>`}${gline}`;
  const active = document.activeElement?.id, pos = document.activeElement?.selectionStart;
  host.innerHTML = head + staleBanner(syncOf(d)) + sources + (f.vue === "semaine" ? comptes + week(f.src === "gmail" ? [] : list) : vueListe(list, fils, comptes));
  if (active === "jf-q") { const i = $("#jf-q", host); i.focus(); try { i.setSelectionRange(pos, pos); } catch { /* */ } }
}

// Vue Liste (10/12/2026) : bloc « Aujourd'hui » ouvert, puis deux boutons pleine largeur qui déplient les jours à venir
// (13 jours suivants de l'agenda, cartes Prépa à leur date) et le passé (cartes Prépa de jours passés pas encore
// tenues, puis entrées du Journal de bord et fils Gmail par semaine). Repliés à l'ouverture de l'écran, choix gardé le
// temps de la session (S.f.ouvert) ; une recherche ouvre les deux sans changer ce choix ; source Gmail, passé seul ouvert.
// Événements de l'agenda principal et de l'agenda P&C sur 14 jours (07/12/2026, une seule lecture, CLE_AVENIR). Un
// événement sans carte ouvre le formulaire de préparation prérempli ; avec sa carte (associerPrepas, 16/12/2026), il
// ouvre la fiche de la carte, avec son agent. Rien n'est créé dans Notion sans l'enregistrement du formulaire.
const CLE_AVENIR = "agenda-14", JOURS_AVENIR = 14;
const lireAvenir = (frais) => googleApi.agenda(frais, JOURS_AVENIR);
const jourParis = (d) => new Intl.DateTimeFormat("fr-CA", { timeZone: "Europe/Paris" }).format(d);
const hmParis = (s) => new Date(s).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Paris" }).replace(":", " h ");

/** Calcul commun des trois blocs : aujourd'hui (terminés compris), jours suivants, cartes Prépa de jours passés. */
function agendaListe() {
  const d = S.data, q = nrm(S.f.q.trim()), today = jourParis(new Date());
  const ag = gread(CLE_AVENIR, lireAvenir, render);
  const maintenant = Date.now();
  // Cartes des 14 jours en une fois, avant la recherche (16/12/2026) : une carte ne va qu'à un rendez-vous.
  const tous = ag.data?.rendezVous || [];
  if (ag.data) connaitreRdvs(tous);
  const assoc = prepasDesRdvs(tous);
  // Un événement de plusieurs jours déjà commencé est rangé à aujourd'hui ; seuls ceux finis avant aujourd'hui sont écartés.
  const evs = tous
    .filter((r) => r.jour >= today || (r.journee ? (r.fin ? r.fin > today : false) : jourParis(new Date(Date.parse(r.fin || r.debut) - 1)) >= today))
    .filter((r) => !q || nrm([r.titre, ...r.fiches.map((f) => f.nom)].join(" ")).includes(q))
    .map((r) => ({ jour: r.jour < today ? today : r.jour, t: r.journee ? "" : r.debut, r, p: assoc.get(r) || null, fini: !r.journee && Date.parse(r.fin || r.debut) <= maintenant }));
  const liees = new Set(evs.map((x) => x.p?.id).filter(Boolean));
  const cartes = (d.preparations || []).filter((p) => !liees.has(p.id))
    .filter((p) => !q || nrm([p.titre, ...p.projets.map((id) => d.projetsNoms[id]), ...p.contacts.map((id) => d.contactsNoms[id])].join(" ")).includes(q))
    .map((p) => ({ jour: p.date ? (/T/.test(p.date) ? jourParis(new Date(p.date)) : p.date.slice(0, 10)) : "", t: p.date && /T/.test(p.date) ? p.date : "", p, carte: true }));
  const tri = (l) => l.sort((a, b) => (a.jour || "9999").localeCompare(b.jour || "9999") || (a.t ? Date.parse(a.t) : 0) - (b.t ? Date.parse(b.t) : 0));
  const tout = [...evs, ...cartes];
  return {
    ag, today, q,
    aujourdhui: tri(tout.filter((x) => x.jour === today)),
    suite: tri(tout.filter((x) => !x.jour || x.jour > today)),
    passees: tri(cartes.filter((x) => x.jour && x.jour < today)),
  };
}
// Couleur du projet (07/12/2026) : liseré de la ligne, carte d'abord, puis fiches reliées à l'événement.
const clAgenda = (x) => classeCouleur(couleurDe([...(x.p?.projets || []), ...(x.r ? projetsRdv(x.r) : [])]));
const ligneAgenda = (x) => x.carte ? prepaRow(x.p, clAgenda(x)) : evRow(x.r, x.p, clAgenda(x), x.fini);
function parJour(l, titreJour) {
  const jours = new Map();
  for (const x of l) { const k = x.jour || ""; if (!jours.has(k)) jours.set(k, []); jours.get(k).push(x); }
  return [...jours].map(([j, l]) => `<h3 class="lane">${esc(titreJour(j))} <small>${l.length}</small></h3><div class="list">${l.map(ligneAgenda).join("")}</div>`).join("");
}
function aujourdhui(A) {
  const { ag, q } = A;
  const etat = gstate(ag, { quoi: "Google Agenda" });
  const note = etat ? `<div style="margin:6px 0">${etat}</div>` : "";
  const src = ag.data ? `<p class="small muted explic" style="margin:2px 0 6px">Agenda principal et agenda Passerelles et Compétences, sur ${JOURS_AVENIR} jours. ${gsrc(ag.data)}</p>${agendasNonLus(ag.data)}` : "";
  const corps = A.aujourdhui.length ? `<div class="list">${A.aujourdhui.map(ligneAgenda).join("")}</div>` : ag.data || !etat ? `<p class="empty">Aucun événement aujourd'hui${q ? " pour ce filtre" : ""}.</p>` : "";
  return `<div class="card" data-aujourdhui><div class="wk">Aujourd'hui · ${A.aujourdhui.length}</div>${src}${note}${corps}</div>`;
}
function aVenirSuite(A) {
  const titreJour = (j) => !j ? "Sans date" : jourLabel(j, A.today);
  const corps = parJour(A.suite, titreJour);
  return `<div class="card" data-avenir-suite>${corps || `<p class="empty">Aucun événement dans les jours à venir${A.q ? " pour ce filtre" : ""}.</p>`}</div>`;
}
function prepasPassees(A) {
  if (!A.passees.length) return "";
  return `<div class="card" data-avenir-passe data-prepas-passees><div class="wk">Préparations pas encore tenues · ${A.passees.length}</div>${parJour(A.passees, (j) => `${fd(j)}, pas encore tenue`)}</div>`;
}
/** Bouton pleine largeur qui déplie ou replie un bloc. Ouvert d'office (recherche, source Gmail), il ne change rien. */
function boutonPlier(cle, libelle, n, ouvert, force) {
  return `<button type="button" class="plier" data-plier="${cle}" ${force ? `data-force title="Ouvert pendant la recherche"` : `data-jf="plier:${cle}"`} aria-expanded="${ouvert}"><span>${esc(libelle)} · ${n}</span>${ic("chev", "ic-sm plier-chev")}</button>`;
}
function vueListe(list, fils, comptes) {
  const f = S.f, gmail = f.src === "gmail", cherche = !!f.q.trim();
  const A = gmail ? null : agendaListe();
  const ouvAvenir = cherche || f.ouvert.avenir, forcePasse = cherche || gmail, ouvPasse = forcePasse || f.ouvert.passe;
  const nPasse = (A ? A.passees.length : 0) + list.length + fils.length;
  let html = "";
  if (A) {
    // data-avenir : aujourd'hui et jours à venir, d'une seule lecture de l'agenda (CLE_AVENIR).
    html += `<div data-avenir>${aujourdhui(A)}${boutonPlier("avenir", "Jours à venir", A.suite.length, ouvAvenir, cherche)}${ouvAvenir ? aVenirSuite(A) : ""}</div>`;
  }
  html += boutonPlier("passe", "Événements passés", nPasse, ouvPasse, forcePasse);
  if (ouvPasse) html += `<div data-passe>${A ? prepasPassees(A) : ""}${comptes}${weeks(list)}</div>`;
  return html;
}
/** Événement d'agenda : heure, titre, puce P&C, fiches reliées, « À préparer » ou « Prépa ». */
function evRow(r, p, cl = "", fini = false) {
  const h = r.journee ? "Journée" : hmParis(r.debut);
  const chips = `${agendaChip(r)}${r.fiches.map((f) => `<span class="chip ${f.base === "projets" ? "pj" : f.base === "pistes" ? "pi" : ""}">${ic(f.base === "projets" ? "folder" : f.base === "pistes" ? "target" : "users", "ic-sm")}${esc(f.nom)}</span>`).join("")}${p ? `<span class="chip prepa">Prépa</span>` : `<span class="chip st-attente">À préparer</span>`}`;
  const inner = `<span class="rdv-h">${esc(h)}</span><div class="rm"><div class="rt">${esc(r.titre)}</div><div class="chips" style="margin-top:6px">${fini ? `<span class="chip fini">Terminé</span>` : ""}${chips}</div></div>`;
  // Terminé (10/12/2026) : ligne grisée, toujours cliquable.
  if (fini) cl += " fini";
  if (p) return `<a class="row rdv avr ${cl}" href="#/journal/${esc(p.id)}" data-avenir-ev="${esc(r.id)}" data-prepa-row="${esc(p.id)}">${inner}</a>`;
  // Journée entière : préparée à 9 h ce jour-là.
  const v = r.journee ? { ...depuisRdv(r), debut: `${r.jour}T09:00` } : depuisRdv(r);
  return `<a class="row rdv avr ${cl}" href="#/journal" data-avenir-ev="${esc(r.id)}" ${attrPreparer(v)} title="Préparer ce rendez-vous">${inner}</a>`;
}
function prepaRow(p, cl = "") {
  const d = S.data;
  const pj = p.projets.map((id) => d.projetsNoms?.[id]).find(Boolean);
  const h = p.date && /T/.test(p.date) ? hmParis(p.date) : "";
  return `<a class="row rdv avr ${cl}" href="#/journal/${esc(p.id)}" data-prepa-row="${esc(p.id)}"><span class="rdv-h">${esc(h) || ic("note", "ic-sm")}</span>
    <div class="rm"><div class="rt">${esc(p.titre)}</div>
    <div class="chips" style="margin-top:6px"><span class="chip prepa">Prépa</span>${pj ? `<span class="chip pj">${ic("folder", "ic-sm")}${esc(pj)}</span>` : ""}${p.contacts.length ? `<span class="chip">${p.contacts.length} contact${p.contacts.length > 1 ? "s" : ""}</span>` : ""}</div></div></a>`;
}

function weeks(list) {
  // Entrées du journal et fils Gmail, du plus récent au plus ancien, groupés par semaine.
  const all = [...list.map((e) => ({ d: e.date, e })), ...(S.fils || []).map((g) => ({ d: g.dernier.le, g }))]
    .sort((a, b) => String(b.d).localeCompare(String(a.d)));
  if (!all.length) return `<div class="card"><p class="empty">Aucune entrée pour ces filtres.</p></div>`;
  const groups = new Map();
  for (const x of all) { const k = iso(mondayOf(parseD(x.g ? x.d.slice(0, 10) : x.d))); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(x); }
  const cur = iso(mondayOf(new Date()));
  let html = `<div class="card">`;
  for (const [k, items] of groups) html += `<div class="wk">${k === cur ? "Cette semaine" : `Semaine du ${esc(fd(k))}`} · ${items.length}</div><div class="list">${items.map((x) => x.g ? filRow(x.g) : interRow(x.e, S.data)).join("")}</div>`;
  return html + `</div>`;
}

// Calendrier à la semaine (POC) : colonnes par jour, échanges placés à leur heure ; sur téléphone, liste par jour.
// Écran Agenda (07/12/2026) : les rendez-vous des agendas principal et P&C de la semaine affichée s'y ajoutent (lus
// sur 8 semaines autour d'aujourd'hui au plus). Une carte Prépa et l'événement qu'elle prépare (associerPrepas)
// ne font qu'un bloc, marqué Prépa, qui ouvre la carte. Un événement sans carte ouvre le formulaire de préparation
// prérempli. Chaque bloc relié à un projet coloré prend la couleur du projet.
const H0 = 7, H1 = 22, HH = 58, SEMAINES_MAX = 8;
const lundiAffiche = () => S.f.wk ? parseD(S.f.wk) : mondayOf(new Date());
const cleSemaine = (du) => `agenda-semaine-${du}`;
/** Semaine lisible dans l'agenda : 8 semaines avant ou après celle d'aujourd'hui au plus. */
const semaineLisible = (mon) => Math.abs(Math.round((mon - mondayOf(new Date())) / (7 * 864e5))) <= SEMAINES_MAX;
function lireSemaine(mon, frais = false) {
  if (!semaineLisible(mon)) return null;
  const du = iso(mon);
  return gread(cleSemaine(du), (fr) => googleApi.agenda(fr, 7, du), render, { frais });
}
const hm = (d) => `${d.getHours()}h${String(d.getMinutes()).padStart(2, "0")}`;
const projetsRdv = (r) => (r.fiches || []).filter((f) => f.base === "projets").map((f) => f.id);
const pistesRdv = (r) => (r.fiches || []).filter((f) => f.base === "pistes").map((f) => f.id);

/** Rendez-vous de la semaine, sans filtre. */
function rdvSemaineTous(ag, mon, end) {
  return (ag?.data?.rendezVous || []).filter((r) => {
    const t = r.journee ? parseD(r.jour) : new Date(r.debut);
    const fin = r.journee && r.fin ? parseD(r.fin) : t;
    return t < end && (fin > mon || t >= mon);
  });
}
/** Rendez-vous de la semaine, filtrés par rattachement et recherche (le format ne s'applique pas à un rendez-vous). */
function rdvSemaine(ag, mon, end) {
  const f = S.f, q = nrm(f.q.trim());
  if (f.src) return [];
  return rdvSemaineTous(ag, mon, end).filter((r) => {
    const pj = projetsRdv(r), pi = pistesRdv(r);
    if (f.lien === "none" && (pj.length || pi.length)) return false;
    if (f.lien === "pistes" && !pi.length) return false;
    if (f.lien && !["none", "pistes"].includes(f.lien) && !pj.includes(f.lien)) return false;
    if (q && !nrm([r.titre, ...r.fiches.map((x) => x.nom)].join(" ")).includes(q)) return false;
    return true;
  });
}

/** Cartes Prépa pas encore tenues de la semaine (elles ne sont pas dans les entrées), mêmes filtres que les entrées. */
function prepasSemaine(mon, end) {
  const f = S.f, d = S.data, q = nrm(f.q.trim());
  if (f.src === "gmail" || f.fmt) return [];
  return (d.preparations || []).filter((p) => p.date && parseD(p.date) >= mon && parseD(p.date) < end).filter((p) => {
    if (f.lien === "none" && (p.projets.length || p.pistes.length)) return false;
    if (f.lien === "pistes" && !p.pistes.length) return false;
    if (f.lien && !["none", "pistes"].includes(f.lien) && !p.projets.includes(f.lien)) return false;
    if (q && !nrm([p.titre, ...p.projets.map((id) => d.projetsNoms[id]), ...p.contacts.map((id) => d.contactsNoms[id])].join(" ")).includes(q)) return false;
    return true;
  }).map((p) => ({ ...p, tags: ["Prépa"], prepaCarte: true, format: null, duree: null }));
}

/**
 * Éléments de la semaine : { k: "e" | "r", date, fin, journee, e?, r?, p?, couleur }. Un rendez-vous qui a sa carte
 * Prépa (parmi les cartes de la semaine) prend la carte avec lui, la carte n'est pas montrée une seconde fois.
 */
function elementsSemaine(list, mon, end) {
  const d = S.data;
  const entrees = [...list.filter((e) => { const x = parseD(e.date); return x >= mon && x < end; }), ...prepasSemaine(mon, end)];
  const ag = lireSemaine(mon);
  const rdvs = rdvSemaine(ag, mon, end);
  const cartes = entrees.filter((e) => e.prepaCarte || (e.tags || []).includes("Prépa"));
  // Association sur tous les rendez-vous de la semaine, avant les filtres (16/12/2026) : titre d'abord, puis l'heure à
  // 15 minutes au plus, une carte pour un seul rendez-vous, quel que soit l'ordre des rendez-vous.
  const assoc = prepasDesRdvs(rdvSemaineTous(ag, mon, end), cartes);
  const prises = new Set();
  const out = rdvs.map((r) => {
    const p = assoc.get(r) || null;
    if (p) prises.add(p.id);
    return { k: "r", r, p, journee: !!r.journee, date: r.journee ? r.jour : r.debut, couleur: couleurDe([...(p?.projets || []), ...projetsRdv(r)]) };
  });
  for (const e of entrees) if (!prises.has(e.id)) out.push({ k: "e", e, journee: !/T/.test(e.date), date: e.date, couleur: couleurDe(e.projets.length ? e.projets : [e.projetTag].filter(Boolean)) });
  return { out, ag, nbEntrees: out.filter((x) => x.k === "e").length, nbRdv: out.filter((x) => x.k === "r").length, totalMin: out.reduce((n, x) => n + (x.k === "e" ? x.e.duree || 0 : 0), 0), d };
}

/** Jours (AAAA-MM-JJ) couverts par un élément : un rendez-vous sur plusieurs journées entières est sur chacune. */
function joursDe(x) {
  if (x.k === "r" && x.r.journee && x.r.fin && x.r.fin > x.r.jour) {
    const out = []; for (let j = parseD(x.r.jour); iso(j) < x.r.fin && out.length < 31; j.setDate(j.getDate() + 1)) out.push(iso(j));
    return out;
  }
  return [x.k === "r" && x.journee ? x.r.jour : iso(parseD(x.date))];
}

/** Bloc de la grille : lien vers la fiche (entrée ou carte Prépa), ou formulaire de préparation (rendez-vous sans carte). */
function bloc(x, style = "") {
  const cl = classeCouleur(x.couleur);
  if (x.k === "e") {
    const e = x.e, t = parseD(e.date);
    const tag = e.prepaCarte || (e.tags || []).includes("Prépa") ? `<span class="evtag">Prépa</span>` : "";
    return `<a class="ev ${x.journee ? "ad" : ""} ${kindOf(e.format) || "none"} ${cl}" href="#/journal/${e.id}" data-entree="${esc(e.id)}" ${style ? `style="${style}"` : ""} title="${esc(e.titre)}"><b class="clamp2">${esc(e.titre)}</b>${x.journee ? (tag ? `<small>${tag}</small>` : "") : `<small>${tag}${hm(t)}${e.duree ? ` · ${e.duree} min` : ""}</small>`}</a>`;
  }
  const r = x.r, p = x.p;
  const fiches = r.fiches.map((f) => f.nom).join(", ");
  const titre = `${r.titre}${fiches ? ` (${fiches})` : ""}${p ? ", préparé" : ", cliquer pour préparer"}`;
  const tags = `${p ? `<span class="evtag">Prépa</span>` : ""}${r.agenda === "pc" ? `<span class="evtag pc">P&amp;C</span>` : ""}`;
  const quand = x.journee ? "" : `${hm(new Date(r.debut))}${r.fin ? ` · ${Math.round((Date.parse(r.fin) - Date.parse(r.debut)) / 60000)} min` : ""}`;
  const inner = `<b class="clamp2">${esc(r.titre)}</b>${tags || quand ? `<small>${tags}${esc(quand)}</small>` : ""}`;
  const attrs = `class="ev agd ${x.journee ? "ad" : ""} ${cl}" data-agenda-ev="${esc(r.id)}" ${style ? `style="${style}"` : ""} title="${esc(titre)}"`;
  if (p) return `<a ${attrs} href="#/journal/${esc(p.id)}" data-prepa-row="${esc(p.id)}">${inner}</a>`;
  const v = r.journee ? { ...depuisRdv(r), debut: `${r.jour}T09:00` } : depuisRdv(r);
  return `<a ${attrs} href="#/journal" ${attrPreparer(v)}>${inner}</a>`;
}

function week(list) {
  const mon = lundiAffiche();
  const days = [...Array(7)].map((_, i) => { const x = new Date(mon); x.setDate(x.getDate() + i); return x; });
  const end = new Date(mon); end.setDate(end.getDate() + 7);
  const prev = new Date(mon); prev.setDate(prev.getDate() - 7);
  const { out, ag, nbEntrees, nbRdv, totalMin } = elementsSemaine(list, mon, end);
  const byDay = days.map((x) => out.filter((o) => joursDe(o).includes(iso(x))).sort((a, b) => (a.journee ? 0 : 1) - (b.journee ? 0 : 1) || new Date(a.journee ? 0 : a.date) - new Date(b.journee ? 0 : b.date)));
  const last = days[6], tIso = iso(new Date());
  const title = mon.getMonth() === last.getMonth() ? `Semaine du ${mon.getDate()} au ${last.getDate()} ${MOIS[last.getMonth()]}` : `Semaine du ${mon.getDate()} ${MOIS[mon.getMonth()]} au ${last.getDate()} ${MOIS[last.getMonth()]}`;
  // Titre court pour le téléphone (10/12/2026) : « 7 – 13 décembre », « 29 déc. – 4 janv. ».
  const court = mon.getMonth() === last.getMonth() ? `${mon.getDate()} – ${last.getDate()} ${MOIS[last.getMonth()]}` : `${mon.getDate()} ${MOIS_C[mon.getMonth()]} – ${last.getDate()} ${MOIS_C[last.getMonth()]}`;
  const an = mon.getFullYear() !== new Date().getFullYear() ? " " + mon.getFullYear() : "";
  const compte = `${nbEntrees} entrée${nbEntrees > 1 ? "s" : ""} · ${nbRdv} rendez-vous${totalMin ? ` · ${Math.floor(totalMin / 60)} h ${String(totalMin % 60).padStart(2, "0")} enregistrées` : ""}`;
  // Navigation : pas plus loin que la limite de lecture de l'agenda.
  const nav = (x, lab, cls = "") => semaineLisible(x) ? `<button class="iconbtn ${cls}" data-jf="wk:${iso(x)}" aria-label="${lab}">${ic("back")}</button>` : `<button class="iconbtn ${cls}" disabled aria-label="${lab}, au-delà de ${SEMAINES_MAX} semaines">${ic("back")}</button>`;
  // En-tête (10/12/2026) : flèche, titre, flèche ; sur téléphone, comptage en petit sur sa ligne, titre sur une ligne.
  let html = `<div class="calnav" data-semaine="${iso(mon)}">${nav(prev, "Semaine précédente", "cn-prev")}
    <h2><span class="t-long">${title}${an}</span><span class="t-court">${court}${an}</span></h2>
    ${nav(end, "Semaine suivante", "flip cn-next")}
    <span class="count" data-compte>${compte}</span>
    ${iso(mon) === iso(mondayOf(new Date())) ? "" : `<button class="btn sm" data-jf="wk:">Cette semaine</button>`}</div>`;
  // État de la lecture de l'agenda : en cours, non relié, en panne, ou un agenda illisible.
  const etat = !S.f.src && ag ? gstate(ag, { quoi: "Google Agenda" }) : "";
  if (!S.f.src) html += etat ? `<div style="margin:-4px 0 10px">${etat}</div>` : ag?.data ? `${agendasNonLus(ag.data)}<p class="small muted explic" style="margin:-4px 0 10px">Rendez-vous de l'agenda principal et de l'agenda Passerelles et Compétences. ${gsrc(ag.data)}. Un clic sur un rendez-vous ouvre sa préparation.</p>` : ag ? "" : `<p class="small muted explic" style="margin:-4px 0 10px">L'agenda se lit sur ${SEMAINES_MAX} semaines autour d'aujourd'hui.</p>`;
  if (mobile()) {
    html += `<div class="agenda">`;
    days.forEach((x, k) => {
      if (!byDay[k].length && iso(x) !== tIso) return;
      const n = byDay[k].length;
      html += `<section class="aday card ${iso(x) === tIso ? "today" : ""}"><h3>${JOURS[x.getDay()]} ${x.getDate()} ${MOIS[x.getMonth()]}<span>${n || "rien"}${n ? ` élément${n > 1 ? "s" : ""}` : ""}</span></h3><div class="list">${byDay[k].map((o) => ligneMobile(o)).join("") || `<p class="empty">Rien de prévu ni de noté pour l'instant.</p>`}</div></section>`;
    });
    return html + (out.length ? "" : `<p class="empty">Rien cette semaine avec ces filtres.</p>`) + `</div>`;
  }
  const tot = (H1 - H0) * HH;
  let g = `<div class="cal-wrap"><div class="cal" style="--days:7;--hh:${HH}px"><div class="cal-h"></div>`;
  days.forEach((x) => { g += `<div class="cal-h ${iso(x) === tIso ? "today" : ""}"><span>${JOURS[x.getDay()].slice(0, 3)}.</span><b>${x.getDate()}</b></div>`; });
  g += `<div class="cal-adl">Sans heure</div>`;
  byDay.forEach((arr, k) => { g += `<div class="cal-ad" data-jour="${iso(days[k])}">${arr.filter((o) => o.journee).map((o) => bloc(o)).join("")}</div>`; });
  g += `<div class="cal-times" style="height:${tot}px">${[...Array(H1 - H0)].map((_, k) => `<span style="top:${k ? k * HH : 8}px">${H0 + k}h</span>`).join("")}</div>`;
  days.forEach((x, k) => {
    // Chevauchements placés en couloirs, comme le POC.
    const timed = byDay[k].filter((o) => !o.journee).map((o) => {
      const t = new Date(o.date); const st = t.getHours() * 60 + t.getMinutes();
      const dur = o.k === "r" ? (o.r.fin ? (Date.parse(o.r.fin) - Date.parse(o.r.debut)) / 60000 : 45) : (o.e.duree || 45);
      return { o, st, en: st + Math.max(Math.min(dur, 24 * 60 - st), 30) };
    });
    const lanes = []; let cluster = [], clEnd = -1; const out2 = [];
    const flush = () => { const n = Math.max(...cluster.map((c) => c.lane)) + 1; cluster.forEach((c) => { c.n = n; out2.push(c); }); cluster = []; lanes.length = 0; };
    for (const o of timed) {
      if (cluster.length && o.st >= clEnd) flush();
      let l = lanes.findIndex((en) => en <= o.st); if (l < 0) { l = lanes.length; lanes.push(0); }
      lanes[l] = o.en; o.lane = l; cluster.push(o); clEnd = Math.max(clEnd, o.en);
    }
    if (cluster.length) flush();
    const wkend = x.getDay() === 0 || x.getDay() === 6;
    g += `<div class="cal-day ${iso(x) === tIso ? "today" : ""} ${wkend ? "wkend" : ""}" data-jour="${iso(x)}" style="height:${tot}px">`;
    for (const c of out2) {
      const top = Math.max(0, Math.min(tot - 24, (c.st - H0 * 60) / 60 * HH));
      const h = Math.max(24, (c.en - c.st) / 60 * HH - 2);
      g += bloc(c.o, `top:${top}px;height:${h}px;left:calc(${c.lane / c.n * 100}% + 2px);width:calc(${100 / c.n}% - 4px)`);
    }
    if (iso(x) === tIso) { const n = new Date(); const m = n.getHours() * 60 + n.getMinutes(); if (m >= H0 * 60 && m <= H1 * 60) g += `<div class="nowline" style="top:${(m - H0 * 60) / 60 * HH}px"></div>`; }
    g += `</div>`;
  });
  return html + g + `</div></div>`;
}

/** Ligne de la liste par jour (téléphone) : entrée, carte Prépa, ou rendez-vous, à la couleur du projet. */
function ligneMobile(o) {
  const cl = classeCouleur(o.couleur);
  if (o.k === "e") return o.e.prepaCarte ? prepaRow(o.e, cl) : interRow(o.e, S.data, cl);
  return evRow(o.r, o.p, cl);
}

// ---------------- Fiche d'une entrée ----------------

async function openEntree(id, keepSec = false) {
  const fromList = S.data?.entrees.find((e) => e.id === id);
  const same = S.open?.id === id;
  const sec = keepSec && same ? S.open.sec : "synthese";
  S.open = { id, e: same ? S.open.e : null, partial: fromList, actions: same ? S.open.actions : null, choix: S.open?.choix ?? S.data?.choix ?? null, error: null, sec, form: same ? S.open.form : false,
    contenu: same ? S.open.contenu : null, cErr: null, inits: S.open?.inits ?? null, prep: same ? S.open.prep : null };
  setDrawerOwner("journal");
  renderDrawer();
  lireContenu(id);
  try {
    const r = await journalApi.get(id);
    if (S.open?.id !== id) return;
    Object.assign(S.open, { e: r.entree, actions: r.actions, choix: r.choix, synchro: syncOf(r), error: null });
    if (r.entree.prepaNonTenue && !S.open.prep?.sale) lirePrep(id);
  } catch (e) { if (S.open?.id === id) S.open.error = e.message; }
  renderDrawer();
}

/** Compte rendu : lu dans Notion par la fonction journal (cache court côté serveur), en même temps que la fiche. */
async function lireContenu(id, frais = false) {
  if (frais) oublierBlocs(id);
  try {
    const c = await journalApi.contenu(id, frais);
    if (S.open?.id !== id) return;
    Object.assign(S.open, { contenu: c, cErr: null });
  } catch (e) { if (S.open?.id === id) Object.assign(S.open, { cErr: e.message }); }
  renderDrawer();
}

/** Texte de préparation d'une carte Prépa pas encore tenue (04/12/2026), modifiable dans la fiche. */
async function lirePrep(id) {
  try {
    const r = await journalApi.preparation(id);
    if (S.open?.id !== id) return;
    S.open.prep = { ...r, brouillon: r.texte, sale: false };
  } catch (e) { if (S.open?.id === id) S.open.prep = { erreur: e.message }; }
  renderDrawer();
}

async function ecrirePrep(texte, avant, msg, undoable = true) {
  const o = S.open; if (!o || S.busy) return;
  const id = o.id;
  S.busy = true; renderDrawer();
  try {
    const r = await journalApi.ecrirePreparation(id, texte, avant);
    if (S.open?.id === id) { S.open.prep = { ...S.open.prep, texte: r.texte, brouillon: r.texte, sale: false, modifiable: true, raison: null }; S.open.contenu = null; lireContenu(id, true); }
    if (undoable && r.avant !== r.texte) toastUndo(msg, () => ecrirePrepAilleurs(id, r.avant, r.texte));
    else toast(msg);
  } catch (e) {
    toast(e.message, "err");
    if (e.status === 409 && S.open?.id === id) { S.open.prep = { ...S.open.prep, sale: false }; lirePrep(id); }
  } finally { S.busy = false; renderDrawer(); }
}
/** Annuler : l'ancien texte revient, que la fiche soit encore ouverte ou non. */
function ecrirePrepAilleurs(id, texte, avant) {
  if (S.open?.id === id) return ecrirePrep(texte, avant, "Préparation remise comme avant.", false);
  journalApi.ecrirePreparation(id, texte, avant).then(() => toast("Préparation remise comme avant."), (e) => toast(e.message, "err"));
}

/** Initiatives (base Thèmes, lue dans Notion), chargées à l'ouverture de l'onglet Projet et initiative. */
async function lireInitiatives() {
  const o = S.open; if (!o || o.inits || o.initsLoading) return;
  o.initsLoading = true;
  try { o.inits = await journalApi.initiatives(); } catch (e) { o.inits = { erreur: e.message }; }
  o.initsLoading = false;
  if (S.open === o) renderDrawer();
}

// Détail : ex-Compte rendu (08/12/2026), clé « cr » gardée (« detail » y mène aussi).
const SECS = { synthese: "Synthèse", cr: "Détail", actions: "Actions issues", liens: "Projet et initiative" };

function renderDrawer() {
  const o = S.open;
  if (!o || !drawerHost || !ownsDrawer("journal")) return;
  const e = o.e;
  ficheTop({ kind: "Échange", url: e?.url || o.partial?.url || null, side: true });
  renderSide("journal", sideHTML({ notes: [{ label: "Mes notes", text: e?.mesNotes }], notesHint: "Lues dans Notion, modifiables dans Notion", notesMissing: e ? "" : "Chargement…" }));
  if (!e) {
    const p = o.partial;
    drawerHost.innerHTML = o.error ? `<div class="banner">${ic("alert", "ic-sm")}<span>${esc(o.error)}</span></div>` : p ? `<div class="dh"><span class="ifmt">${ic(kindOf(p.format) || "note")}</span><div><h1>${esc(p.titre)}</h1><div class="sub">Chargement…</div></div></div>` : `<p class="empty">Chargement de l'entrée…</p>`;
    return;
  }
  const k = kindOf(e.format);
  const dt = new Date(e.date);
  const when = `${fd(e.date)}${/T/.test(e.date) ? " à " + dt.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" }).replace(":", " h ") : ""}`;
  const pj = e.projets.map((id) => ({ id, nom: e.projetsNoms[id] })), pi = e.pistes.map((id) => ({ id, nom: e.pistesNoms[id] }));
  const acts = o.actions || [];
  if (o.sec === "detail" || !SECS[o.sec]) o.sec = o.sec === "detail" ? "cr" : "synthese";
  const cur = o.sec;
  if (cur === "liens") lireInitiatives();
  const body = { synthese: () => synthese(o, e, pj, pi, acts, when), cr: () => compteRendu(o, e), actions: () => actions(o, e, acts), liens: () => liens(o, e, pj, pi) }[cur]();
  // Texte de préparation en cours de frappe : le curseur reste à sa place quand la fiche se redessine.
  const ae = document.activeElement, garde = ae?.id === "jprep-x" ? [ae.selectionStart, ae.selectionEnd, ae.scrollTop] : null;
  drawerHost.innerHTML = `
    <div class="dh"><div class="dact">
      <button class="btn sm pri" data-jact="action">${ic("todo", "ic-sm")}Action</button></div>
      <span class="ifmt ${k ? "" : "none"}">${ic(k || "note")}</span><div style="flex:1;min-width:0"><h1>${esc(e.titre)}</h1>
      <div class="sub">${esc(when)}${e.duree ? ` · ${e.duree} min` : ""}</div>
      ${ppBand([
        e.format ? ppTxt(`${ic(k || "note", "ic-sm")}${esc(lab(e.format))}`, "", "Format, se modifie dans Notion") : ppTxt("Format non précisé", "pp-calc dash", "Format, se modifie dans Notion"),
        ...pj.map((x) => ppLink(`#/projets/${x.id}`, `${ic("folder", "ic-sm")}${esc(x.nom || "Projet")}`, "pj", "Ouvrir le projet")),
        pj.length ? "" : ppBtn(`data-jsec="liens"`, "+ Projet", "pp-add dash", "Rattacher à un projet"),
        ...pi.map((x) => ppLink(`#/pistes/${x.id}`, `${ic("target", "ic-sm")}${esc((x.nom || "Piste").trim())}`, "pi", "Ouvrir la piste")),
        pi.length ? "" : ppBtn(`data-jsec="liens"`, "+ Piste", "pp-add dash", "Rattacher à une piste"),
        ...e.tags.map((t) => ppTxt(esc(t))),
      ])}</div></div>
    ${blocActivites("echange", e.id)}
    ${ficheTabs([["synthese", SECS.synthese], ["cr", SECS.cr], ["actions", SECS.actions, acts.length], ["liens", SECS.liens]], cur, "data-jsec")}
    <section class="cbody" aria-label="${esc(SECS[cur])}"><h2 class="ch">${esc(SECS[cur])}</h2>${body}</section>
    <p class="small muted" style="margin-top:14px">${syncSpan(o.synchro, true)}.</p>`;
  const x = garde && $("#jprep-x", drawerHost);
  if (x && !x.disabled) { x.focus(); try { x.setSelectionRange(garde[0], garde[1]); } catch { /* */ } x.scrollTop = garde[2]; }
}

const contactChips = (e, ids = e.contacts) => ids.length ? `<div class="chips">${ids.map((id) => `<a class="chip" href="#/contacts/${id}">${ic("users", "ic-sm")}${esc(e.contactsNoms[id] || "Contact")}</a>`).join("")}</div>` : `<p class="small muted">Aucun contact lié.</p>`;
// Ligne d'action de l'artefact (actRow) : case à cocher, intitulé, P1, état, projet, type d'action, échéance.
function taskRow(t) {
  const d = isDone(t), e = S.open?.e;
  const pj = (t.projets || []).map((id) => e?.projetsNoms?.[id]).find(Boolean);
  return `<div class="arow ${d ? "done" : ""}"><button class="chk ${d ? "done" : ""}" data-jdone="${t.id}" ${S.busy ? "disabled" : ""} aria-label="${d ? "Rouvrir la tâche" : "Marquer comme terminée"} : ${esc(t.nom)}">${d ? ic("check", "ic-sm") : ""}</button>
    <a class="am" href="#/todo/${t.id}"><div class="an">${esc(t.nom)}</div><div class="ameta chips">${t.prio === "P1" && !d ? chip("P1", "red") : ""}${etatChip(t.etat)}${pj ? `<span class="chip pj">${ic("folder", "ic-sm")}${esc(pj)}</span>` : ""}${taSpan(t.typeAction)}</div></a>${t.echeance ? `<span class="due">${esc(fd(t.echeance))}</span>` : ""}${d ? "" : croixAnnuler(t)}</div>`;
}

// Croix « Annuler la tâche » (30/11/2026, web/js/annuler.js) : la tâche suit son nouvel état dans la fiche ouverte.
window.addEventListener("cockpit:tache-etat", (e) => {
  const { id, etat } = e.detail || {};
  const o = S.open;
  if (!o || !Array.isArray(o.actions) || !id) return;
  const t = o.actions.find((x) => x.id === id);
  if (!t) return;
  t.etat = etat;
  renderDrawer();
});


// « La piste de cet échange est devenue le projet … » (relSuggest de l'artefact).
const suggestions = (e) => (e.suggestions || []).map((x) => `<div class="banner info">${ic("folder", "ic-sm")}<span>La piste de cet échange est devenue le projet <b>${esc(x.nom)}</b>.</span><button class="btn sm pri" data-jrelpj="${x.id}" ${S.busy ? "disabled" : ""}>Rattacher au projet</button></div>`).join("");

const crHTML = (o, e) => contenuHTML(o.contenu, { entree: o.id, url: e.url, erreur: o.cErr });

// Zone « Préparation » d'une carte Prépa (04/12/2026). Modifiable tant que la synchro Plaud ne l'a pas complétée
// (enregistrement explicite, Annuler remet le texte d'avant), lecture seule ensuite.
function zonePrep(o, e) {
  const p = o.prep;
  if (!p) return `<h3 class="sh">Préparation</h3><p class="empty">Lecture de la préparation…</p>`;
  if (p.erreur) return `<h3 class="sh">Préparation</h3><div class="banner">${ic("alert", "ic-sm")}<span>${esc(p.erreur)}</span></div>`;
  if (!p.modifiable) return `<h3 class="sh">Préparation</h3><p class="small muted">${esc(p.raison || "")}</p>${crHTML(o, e)}`;
  return `<div class="prep-zone"><h3 class="sh jprep-h">Préparation <span class="chip prepa">Prépa</span></h3>
    <p class="small muted">La réunion n'a pas encore eu lieu. Après la réunion, la synchro Plaud de la nuit complète cette carte avec le compte rendu.</p>
    <label class="sr" for="jprep-x">Texte de préparation</label><textarea id="jprep-x" data-jprep rows="12" spellcheck="true" placeholder="${esc(AIDE_PREPARATION)}" ${S.busy ? "disabled" : ""}>${esc(p.brouillon ?? p.texte)}</textarea>
    <div class="mfoot"><button class="btn sm pri" data-jact="prep-save" ${S.busy || !p.sale ? "disabled" : ""}>${S.busy ? "Enregistrement…" : "Enregistrer"}</button>
      <button class="btn sm" data-jact="prep-reset" ${S.busy || !p.sale ? "disabled" : ""}>Revenir au texte enregistré</button></div></div>`;
}

const SEC_TENUE = [["préparation", "Préparation"], ["compte rendu plaud", "Compte rendu Plaud"], ["bilan de la préparation", "Bilan de la préparation"]];
const titreDe = (b) => (b.r || []).map((x) => x.x).join("").toLowerCase().replace(/[’']/g, "'").replace(/\s+/g, " ").trim();
/** Carte complétée : Préparation, Compte rendu Plaud et Bilan (s'il existe), dans cet ordre, tirés du corps. */
function sectionsTenue(o, e) {
  const c = o.contenu;
  if (!c?.blocs) return null;
  // Le texte avant le premier titre connu est la préparation (le formulaire n'écrit pas de titre « Préparation »).
  const marques = new Map(SEC_TENUE.map(([k]) => [k, k === "préparation" ? [] : null]));
  let cur = "préparation";
  for (const b of c.blocs) {
    const t = b.t === "titre" ? titreDe(b) : null;
    if (t && marques.has(t)) { cur = t; marques.set(t, []); continue; }
    if (t === "journal de l'agent") { cur = null; continue; }
    if (cur) marques.get(cur).push(b);
  }
  const parts = SEC_TENUE.filter(([k]) => marques.get(k)?.length).map(([k, lab]) => `<section class="prep-sec"><h3 class="sh">${esc(lab)}</h3><div class="${k === "préparation" ? "prep-ro" : ""}">${contenuHTML({ ...c, blocs: marques.get(k) }, { entree: o.id, url: e.url, erreur: null })}</div></section>`);
  return parts.length ? parts.join("") : null;
}

// Synthèse modifiable (11/12/2026) : hors carte Prépa pas encore tenue, « Éditer » ouvre sur place l'éditeur Markdown
// de l'onglet Détail (contenu.js, même entrée, même route). Ouvert, il remplace la tête de l'onglet (sections de la
// carte tenue ou compte rendu) ; Enregistrer, Fermer ou Échap redessinent la Synthèse. Un seul éditeur à la fois :
// changer d'onglet est un clic en dehors (il enregistre, ou referme s'il n'y a rien de changé).
function teteSynthese(o, e) {
  if (e.prepaNonTenue) return zonePrep(o, e);
  if (editionOuverte(o.id)) return contenuHTML(o.contenu, { entree: o.id, url: e.url, erreur: o.cErr, edit: true });
  const lecture = (e.prepa && sectionsTenue(o, e)) || `<h3 class="sh">Compte rendu</h3>${crHTML(o, e)}`;
  return `${boutonEditer(o.contenu, { entree: o.id })}${lecture}`;
}

function synthese(o, e, pj, pi, acts, when) {
  const tete = teteSynthese(o, e);
  return `${tete}
    ${suggestions(e)}
    ${acts.length ? `<h3 class="sh">Actions issues <button class="lnk" data-jsec="actions">${acts.length}</button></h3><div class="list">${acts.slice(0, 4).map(taskRow).join("")}</div>` : ""}
    ${saFold(e.syntheseAgent)}`;
}

// Onglet Détail (ex-Compte rendu, 08/12/2026) : corps de la page, modifiable au clic. Une carte Prépa pas encore tenue
// reste en lecture ici : sa préparation se rédige dans la Synthèse (preparation.js, enregistrement explicite).
function compteRendu(o, e) {
  const c = o.contenu;
  const lu = c?.lu_le ? new Date(c.lu_le).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" }).replace(":", " h ") : null;
  const edit = !e.prepaNonTenue;
  const sous = c?.suivies?.length;
  return `<p class="small muted dtl-h">${edit && !sous ? "Corps de la page Notion de l'échange. « Éditer » ouvre le texte en Markdown, ici ou dans la Synthèse." : e.prepaNonTenue ? "La préparation se modifie dans la Synthèse, le reste dans Notion." : "Corps lu dans une sous-page, il se modifie dans Notion."} <a href="${esc(e.url)}" target="_blank" rel="noopener">${ic("ext", "ic-sm")}Ouvrir dans Notion</a></p>
    ${contenuHTML(o.contenu, { entree: o.id, url: e.url, erreur: o.cErr, edit })}
    <p class="small muted" style="margin-top:14px">${c ? `Lu dans Notion à ${esc(lu)}${sous ? `, dans ${c.suivies.length > 1 ? "les sous-pages" : "la sous-page"} ${c.suivies.map((x) => `« ${esc(x.titre)} »`).join(", ")}` : ""}. ` : ""}
      <button class="lnk" data-jact="relire">Relire dans Notion</button> · <a href="${esc(e.url)}" target="_blank" rel="noopener">Ouvrir la page</a></p>`;
}

function actions(o, e, acts) {
  const inTwo = new Date(Date.now() + 2 * 864e5);
  const form = `<form class="form card" data-jform="action" style="margin-bottom:14px">
      <div class="fld"><label for="ja-n">Intitulé</label><input id="ja-n" required maxlength="2000" placeholder="Envoyer le compte rendu, relancer…"></div>
      <div class="frow"><div class="fld"><label for="ja-e">Échéance</label><input id="ja-e" type="date" value="${iso(inTwo)}"></div>
        <div class="fld"><label for="ja-p">Priorité</label><select id="ja-p"><option value="">Non définie</option><option>P1</option><option selected>P2</option><option>P3</option></select></div></div>
      <div class="fld"><label for="ja-t">Type d'action</label><select id="ja-t"><option value="">Non défini</option>${TYPES.map((t) => `<option>${esc(t)}</option>`).join("")}</select></div>
      <p class="small muted">La tâche est créée dans TO DO, liée à cet échange (Réunion source)${e.projets.length || e.pistes.length || e.contacts.length ? ", à ses projets, pistes et contacts" : ""}.</p>
      <div class="mfoot"><button class="btn sm" type="button" data-jact="noform">Annuler</button><button class="btn sm pri" type="submit" ${S.busy ? "disabled" : ""}>${ic("plus", "ic-sm")}Créer la tâche</button></div></form>`;
  return `${o.form ? form : `<div class="dact" style="margin-bottom:10px"><button class="btn sm pri" data-jact="action">${ic("plus", "ic-sm")}Nouvelle action</button></div>`}
    ${acts.length ? `<div class="list">${acts.map(taskRow).join("")}</div>` : `<p class="empty">Aucune action rattachée à cet échange.</p>`}`;
}

// Projet et initiative (relForm de l'artefact) : projet, initiative, piste, contacts. Chaque ajout ou retrait part
// aussitôt dans Notion, avec « Annuler ». Choisir une initiative rattache aussi à son projet.
function liens(o, e, pj, pi) {
  const ch = o.choix || { projets: [], pistes: [], contacts: [] };
  const field = (id, rel, label, ph, items, list, more, href, icn, cls) => jetonsHTML({
    id, label, placeholder: ph, busy: S.busy, locked: more,
    items: items.map((x) => ({ id: x.id, nom: x.nom || "Sans nom", href: href(x.id), icon: icn, cls })),
    choices: list.map((x) => ({ id: x.id, nom: x.nom, sub: x.etat || (x.issue && x.issue !== "En cours" ? x.issue : "") })),
    onAdd: (xid) => rattacher(rel, { add: [xid] }), onRemove: (xid) => rattacher(rel, { remove: [xid] }),
  });
  const cs = e.contacts.map((id) => ({ id, nom: e.contactsNoms[id] || "Contact" }));
  const ded = (e.contactsParPiste || []);
  return `${suggestions(e)}<div class="form">
    <div class="fld"><span class="lb">Projet</span>${field("jl-pr", "Projets", "Projets de l'échange", "Rattacher à un projet", pj, ch.projets, e.projetsMore, (id) => `#/projets/${id}`, "folder", "pj")}</div>
    <div class="fld"><label for="jl-th">Initiative</label>${initiativeSel(o, e)}<span class="small muted">Choisir une initiative rattache aussi à son projet.</span></div>
    <div class="fld"><span class="lb">Piste</span>${field("jl-pi", "Piste/Opportunité", "Pistes de l'échange", "Rattacher à une piste", pi, ch.pistes, e.pistesMore, (id) => `#/pistes/${id}`, "target", "")}</div>
    <div class="fld"><span class="lb">Contacts</span>${field("jl-c", "Contacts", "Contacts de l'échange", "Ajouter un contact", cs, (ch.contacts || []), e.contactsMore, (id) => `#/contacts/${id}`, "users", "")}</div>
    <p class="small muted">Chaque ajout ou retrait part tout de suite dans Notion. Une erreur ? La croix retire le lien, et « Annuler » le remet. Rien ne se supprime : retirer un lien ne touche ni le projet ni la piste.</p></div>
    ${ded.length ? `<h3 class="sh">Aussi liés par la piste</h3>${contactChips(e, ded)}` : ""}`;
}

// Liste des initiatives groupées par projet, projets de l'échange en tête (thOptions de l'artefact).
function initiativeSel(o, e) {
  const I = o.inits;
  const cur = (e.themesIds || [])[0] || "";
  if (!I || I.erreur) return `<select class="sel" id="jl-th" disabled><option>${I?.erreur ? esc(I.erreur) : "Chargement des initiatives…"}</option></select>`;
  const groups = new Map();
  for (const t of I.initiatives) { const pr = t.projets[0]; if (!pr || !I.projetsNoms[pr]) continue; if (!groups.has(pr)) groups.set(pr, []); groups.get(pr).push(t); }
  const order = [...groups.keys()].sort((a, b) => (e.projets.includes(b) - e.projets.includes(a)) || I.projetsNoms[a].localeCompare(I.projetsNoms[b], "fr"));
  const known = I.initiatives.some((t) => t.id === cur);
  return `<select class="sel" id="jl-th" data-jth="1" ${S.busy || e.themesMore ? "disabled" : ""}><option value="">Aucune initiative</option>${cur && !known ? `<option value="${esc(cur)}" selected>Initiative actuelle</option>` : ""}${order.map((pid) => `<optgroup label="${esc(I.projetsNoms[pid])}">${groups.get(pid).map((t) => `<option value="${t.id}" ${t.id === cur ? "selected" : ""}>${esc(t.nom)}</option>`).join("")}</optgroup>`).join("")}</select>`;
}

async function choisirInitiative(th) {
  const o = S.open; if (!o?.e || S.busy) return;
  const e = o.e, cur = e.themesIds || [];
  const changes = { "Thèmes": th ? { add: [th], remove: cur.filter((x) => x !== th) } : { remove: cur } };
  const t = th ? o.inits?.initiatives?.find((x) => x.id === th) : null;
  const pr = t?.projets?.[0];
  if (pr && !e.projets.includes(pr)) changes["Projets"] = { add: [pr] };
  await ecrire(changes, th ? (changes["Projets"] ? "Initiative et projet rattachés dans Notion." : "Initiative rattachée dans Notion.") : "Initiative retirée dans Notion.");
}

async function rattacher(rel, change, undoable = true) {
  const o = S.open; if (!o || S.busy) return;
  const eid = o.id;
  const ok = await ecrire({ [rel]: change }, undoable ? null : (change.add ? "Lien remis dans Notion." : "Lien retiré de nouveau."));
  if (ok && undoable) toastUndo(change.add ? "Rattaché dans Notion." : "Lien retiré dans Notion.", () => {
    const inv = change.add ? { remove: change.add } : { add: change.remove };
    if (S.open?.id === eid) rattacher(rel, inv, false);
    else journalApi.rattacher(eid, { [rel]: inv }).then(() => { toast("Lien rétabli dans Notion."); load(true); }, (err) => toast(err.message, "err"));
  });
}

/** Écrit des rattachements dans Notion ; la fiche suit la page renvoyée par Notion, sans relire le miroir. */
async function ecrire(changes, msg) {
  const o = S.open; if (!o || S.busy) return false;
  S.busy = true; renderDrawer();
  try {
    const r = await journalApi.rattacher(o.id, changes);
    // Suites de l'échange (28/11/2026) : Dernière interaction des pistes, Dernier échange et Parcours réseau des personnes.
    const faites = (r.suites || []).filter((x) => !x.erreur && Object.keys(x.changes || {}).length);
    const echecs = (r.suites || []).filter((x) => x.erreur);
    const suite = faites.length ? ` ${faites.map((x) => `${x.nom || (x.base === "pistes" ? "Piste" : "Contact")} : ${Object.keys(x.changes).map((k) => k.replace(/^[^\p{L}\p{N}]+/u, "")).join(", ")}`).join(" ; ")} mis à jour.` : "";
    if (msg || suite) toast(`${msg || "Échange mis à jour dans Notion."}${suite}`);
    if (echecs.length) toast(`Mise à jour non faite pour ${echecs.length} fiche${echecs.length > 1 ? "s" : ""} liée${echecs.length > 1 ? "s" : ""} : ${echecs[0].erreur}`, "err");
    const nm = (list, id) => (list || []).find((x) => x.id === id)?.nom;
    const names = (ids, old, list, def) => Object.fromEntries(ids.map((id) => [id, old[id] ?? nm(list, id) ?? def]));
    Object.assign(o.e, {
      projets: r.entree.projets, pistes: r.entree.pistes, contacts: r.entree.contacts, themesIds: r.entree.themesIds,
      projetsNoms: names(r.entree.projets, o.e.projetsNoms, o.choix?.projets, "Projet"),
      pistesNoms: names(r.entree.pistes, o.e.pistesNoms, o.choix?.pistes, "Piste"),
      contactsNoms: { ...o.e.contactsNoms, ...names(r.entree.contacts, o.e.contactsNoms, o.choix?.contacts, "Contact") },
    });
    o.e.suggestions = (o.e.suggestions || []).filter((x) => !o.e.projets.includes(x.id));
    o.e.contactsParPiste = (o.e.contactsParPiste || []).filter((x) => !o.e.contacts.includes(x));
    load(true);
    return true;
  } catch (e) { toast(e.message, "err"); return false; }
  finally { S.busy = false; renderDrawer(); }
}

/** Case à cocher d'une action issue : même écriture que la vue TO DO. */
async function cocher(id) {
  const o = S.open; const t = o?.actions?.find((x) => x.id === id);
  if (!t || S.busy) return;
  S.busy = true; renderDrawer();
  try { const r = await setTaskEtat(id, isDone(t) ? "A faire" : "Terminé"); Object.assign(t, { etat: r?.etat ?? (isDone(t) ? "A faire" : "Terminé") }); }
  catch (e) { toast(e.message, "err"); }
  finally { S.busy = false; renderDrawer(); }
}

// Préparation créée (web/js/preparation.js) : la liste du Journal se relit, « À venir » la montre.
window.addEventListener("cockpit:preparation", () => { if (S.data) load(true); });

export function bindJournalEvents(root) {
  root.addEventListener("click", (e) => {
    const f = e.target.closest("[data-jf]");
    if (f) { const [k, v] = f.dataset.jf.split(/:(.*)/); if (k === "plier") { S.f.ouvert[v] = !S.f.ouvert[v]; render(); return; } S.f[k] = S.f[k] === v && k === "fmt" ? "" : v; render(); }
  });
  root.addEventListener("change", (e) => {
    const s = e.target.closest?.("[data-jfsel]");
    if (s) { S.f[s.dataset.jfsel] = s.value; render(); }
  });
  root.addEventListener("input", (e) => { if (e.target.id === "jf-q") { S.f.q = e.target.value; render(); } });
}

export function bindJournalDrawerEvents(root) {
  root.addEventListener("click", (e) => {
    if (!ownsDrawer("journal") || !S.open) return;
    const sec = e.target.closest("[data-jsec]");
    if (sec) { S.open.sec = sec.dataset.jsec; renderDrawer(); return; }
    const act = e.target.closest("[data-jact]")?.dataset.jact;
    if (act === "action") { S.open.sec = "actions"; S.open.form = true; renderDrawer(); $("#ja-n", root)?.focus(); return; }
    if (act === "noform") { S.open.form = false; renderDrawer(); return; }
    if (act === "relire") { S.open.contenu = null; renderDrawer(); lireContenu(S.open.id, true); return; }
    if (act === "prep-save" && S.open.prep?.sale) { ecrirePrep(S.open.prep.brouillon, S.open.prep.texte, "Préparation enregistrée dans Notion."); return; }
    if (act === "prep-reset" && S.open.prep) { S.open.prep.brouillon = S.open.prep.texte; S.open.prep.sale = false; renderDrawer(); return; }
    const dn = e.target.closest("[data-jdone]");
    if (dn && !dn.disabled) { cocher(dn.dataset.jdone); return; }
    const sp = e.target.closest("[data-jrelpj]");
    if (sp && !sp.disabled) { S.open.sec = "liens"; rattacher("Projets", { add: [sp.dataset.jrelpj] }); return; }
  });
  root.addEventListener("change", (e) => {
    const th = e.target.closest?.("[data-jth]");
    if (th && ownsDrawer("journal") && S.open) choisirInitiative(th.value);
  });
  bindContenu(root, () => { if (ownsDrawer("journal")) renderDrawer(); }, "journal",
    { relire: (id) => { if (ownsDrawer("journal") && S.open?.id === id) { S.open.contenu = null; renderDrawer(); lireContenu(id, true); } } });
  // Texte de préparation : gardé à la frappe, enregistré seulement sur « Enregistrer ».
  root.addEventListener("input", (e) => {
    const x = e.target.closest?.("[data-jprep]");
    if (!x || !ownsDrawer("journal") || !S.open?.prep) return;
    const p = S.open.prep;
    p.brouillon = x.value; p.sale = x.value !== p.texte;
    root.querySelectorAll("[data-jact='prep-save'], [data-jact='prep-reset']").forEach((b) => { b.disabled = S.busy || !p.sale; });
  });
  root.addEventListener("submit", async (e) => {
    const form = e.target.closest?.("[data-jform='action']");
    if (!form || !ownsDrawer("journal") || !S.open) return;
    e.preventDefault();
    if (S.busy) return;
    const values = { "Nom": $("#ja-n", form).value.trim(), "Échéance": $("#ja-e", form).value, "Prio": $("#ja-p", form).value, "Type d'action": $("#ja-t", form).value };
    if (!values["Nom"]) return;
    S.busy = true; renderDrawer();
    try {
      const r = await journalApi.action(S.open.id, values);
      toast("Tâche créée dans TO DO.");
      S.open.form = false;
      S.open.actions = [...(S.open.actions || []), r.tache];
      S.busy = false;
      openEntree(S.open.id, true);
    } catch (err) {
      toast(err.message, "err"); S.busy = false; renderDrawer();
      // Le formulaire est redessiné : on remet ce qui avait été saisi.
      for (const [id, k] of [["#ja-n", "Nom"], ["#ja-e", "Échéance"], ["#ja-p", "Prio"], ["#ja-t", "Type d'action"]]) { const el = $(id, root); if (el) el.value = values[k]; }
    }
  });
}
