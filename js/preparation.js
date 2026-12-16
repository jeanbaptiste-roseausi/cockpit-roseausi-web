// Préparer une réunion (04/12/2026). Formulaire partagé par Ma journée (rendez-vous, prochain rendez-vous), le
// Journal, les fiches projet et contact : titre, date et heure, projet, contacts, piste, texte de préparation.
// 11/12/2026 : la zone Préparation s'ouvre vide (aide grisée en placeholder, jamais enregistrée), plus de gabarit.
// L'enregistrement crée dans Notion une carte du Journal de bord taguée « Prépa » (fonction journal), puis la fiche de
// la carte s'ouvre. La synchro Plaud de nuit la reconnaît et la complète après la réunion.
//
// Les cartes Prépa connues (de la veille aux jours suivants) sont gardées ici : un rendez-vous qui a déjà sa
// préparation montre « Préparation » au lieu de « Préparer ».
// 16/12/2026 : l'écart de 90 minutes est abandonné. Une carte va au rendez-vous du même jour qui porte son titre, à
// défaut au rendez-vous à 15 minutes au plus, et jamais à plus d'un rendez-vous (associerPrepas, prepa_rdv.js). Les
// rendez-vous connus du jour (Ma journée, Journal sur 14 jours) sont gardés ici pour que chaque écran tranche pareil.
import { journalApi } from "./api.js";
import { associerPrepas, jourParis } from "./prepa_rdv.js";
import { jetonsHTML } from "./jetons.js";
import { $, esc, ic, nrm, toast } from "./ui.js";

/** Aide grisée de la zone Préparation (placeholder, jamais enregistrée). */
export const AIDE_PREPARATION = "Objectifs, questions à poser, points à aborder…";

const heureParis = (iso) => iso && /T/.test(iso) ? new Intl.DateTimeFormat("fr-FR", { timeZone: "Europe/Paris", hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date(iso)) : "";
const plusJours = (iso, n) => { const d = new Date(iso + "T12:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };

// ---------------- Cartes Prépa connues ----------------

const P = { liste: null, loading: false, at: 0, abonnes: new Set() };

/** Relit les cartes Prépa (depuis la veille) ; les vues abonnées se redessinent. */
export async function chargerPrepas(frais = false) {
  if (P.loading || (!frais && P.at && Date.now() - P.at < 60_000)) return P.liste;
  P.loading = true;
  try { P.liste = (await journalApi.preparations(plusJours(jourParis(new Date().toISOString()), -1))).preparations || []; }
  catch { P.liste = P.liste || []; }
  finally { P.loading = false; P.at = Date.now(); P.abonnes.forEach((f) => { try { f(); } catch { /* vue fermée */ } }); }
  return P.liste;
}
/** La vue `f` se redessine quand les cartes Prépa changent. */
export function suivrePrepas(f) { P.abonnes.add(f); }

// ---------------- Rendez-vous connus et association ----------------

/** Rendez-vous de l'agenda déjà lus, par clé (agenda et identifiant). */
const RDV = new Map();
const cleRdv = (r) => `${r.agenda || ""}:${r.id ?? ""}`;

/**
 * Retient les rendez-vous lus par un écran (liste complète, avant tout filtre). Ceux des mêmes jours, lus avant, sont
 * remplacés : un rendez-vous supprimé de l'agenda ne garde pas une carte.
 */
export function connaitreRdvs(liste) {
  const rs = (liste || []).filter((r) => r?.debut && r.id != null);
  const jours = new Set(rs.map((r) => jourParis(r.debut)));
  for (const [k, r] of RDV) if (jours.has(jourParis(r.debut))) RDV.delete(k);
  for (const r of rs) RDV.set(cleRdv(r), r);
}

/**
 * Carte Prépa d'un rendez-vous (16/12/2026) : association commune (associerPrepas) avec les autres rendez-vous connus
 * du même jour, ou ceux de `rdvs` s'ils sont donnés. Sans autre rendez-vous connu, titre égal ou 15 minutes au plus.
 */
export function prepaDuRdv(r, rdvs) {
  if (!r?.debut || !P.liste?.length) return null;
  const j = jourParis(r.debut), k = r.id != null ? cleRdv(r) : null;
  const autres = (rdvs || [...RDV.values()]).filter((x) => x !== r && x?.debut && (k == null || x.id == null || cleRdv(x) !== k) && jourParis(x.debut) === j);
  return associerPrepas([r, ...autres], P.liste).get(r) || null;
}

/** Cartes des rendez-vous donnés, en une fois : Map rendez-vous → carte (cartes Prépa connues par défaut). */
export function prepasDesRdvs(rdvs, cartes = P.liste) {
  return associerPrepas(rdvs, cartes || []);
}

// ---------------- Boutons ----------------

const PREREMPLI = new Map();
let nPre = 0;
function retenir(v) { const k = `p${++nPre}`; PREREMPLI.set(k, v); if (PREREMPLI.size > 400) PREREMPLI.delete(PREREMPLI.keys().next().value); return k; }

/** Préremplissage tiré d'un rendez-vous de l'agenda (titre, heure, projet, contacts et piste de ses fiches). */
export function depuisRdv(r) {
  const de = (b) => (r.fiches || []).filter((f) => f.base === b).map((f) => f.id);
  return { titre: r.titre || "", debut: r.debut, projet: de("projets")[0] || "", contacts: de("contacts"), piste: de("pistes")[0] || "" };
}

/**
 * Bouton d'un rendez-vous à venir : « Préparer » (formulaire prérempli) ou « Préparation » (ouvre la carte).
 * Rien pour un rendez-vous d'une journée entière ou déjà passé.
 */
export function boutonRdv(r, { cls = "btn sm" } = {}) {
  if (!r || r.journee || !r.debut || Date.parse(r.fin || r.debut) <= Date.now()) return "";
  const p = prepaDuRdv(r);
  if (p) return `<a class="${cls} prep-ok" href="#/journal/${esc(p.id)}" data-prep-carte="${esc(p.id)}">${ic("note", "ic-sm")}Préparation</a>`;
  return `<button type="button" class="${cls}" data-prep="${retenir(depuisRdv(r))}">${ic("note", "ic-sm")}Préparer</button>`;
}

/** Attribut d'un élément qui ouvre le formulaire prérempli (ligne « À venir » du Journal, 07/12/2026). */
export const attrPreparer = (v = {}) => `data-prep="${retenir(v)}"`;

/** Bouton « Préparer une réunion » d'un écran ou d'une fiche, avec son préremplissage. */
export function boutonPreparer(v = {}, { cls = "btn sm", label = "Préparer une réunion" } = {}) {
  return `<button type="button" class="${cls}" data-prep="${retenir(v)}">${ic("note", "ic-sm")}${esc(label)}</button>`;
}

// ---------------- Formulaire ----------------

const F = { open: false, v: null, choix: null, busy: false, err: null };
let ov = null;

function heureDefaut() {
  // Demain à 10 h, heure de Paris.
  return { date: plusJours(jourParis(new Date().toISOString()), 1), heure: "10:00" };
}

/** Ouvre le formulaire, prérempli au mieux. `v` : { titre, debut (ISO), projet, contacts, piste, contact }. */
export async function ouvrirPreparation(v = {}) {
  const d = v.debut && /T/.test(v.debut) ? { date: jourParis(v.debut), heure: heureParis(v.debut) } : heureDefaut();
  F.v = { titre: v.titre || "", date: d.date, heure: d.heure, projet: v.projet || "", contacts: [...new Set(v.contacts || [])], piste: v.piste || "", texte: "" };
  F.open = true; F.busy = false; F.err = null;
  render();
  try {
    F.choix = await journalApi.choix(v.contact || (v.contacts?.length === 1 ? v.contacts[0] : null));
    // Fiche contact : son projet en cours, s'il n'en a qu'un.
    if (!F.v.projet && F.choix.projetsContact?.length === 1) F.v.projet = F.choix.projetsContact[0];
  } catch (e) { F.err = e.message; }
  if (F.open) { lireChamps(); render(); }
}

function fermer() { F.open = false; render(); }

/** Ce qui a été saisi, gardé avant de redessiner. */
function lireChamps() {
  if (!ov || !F.v) return;
  const val = (s) => $(s, ov)?.value;
  for (const [k, s] of [["titre", "#prep-t"], ["date", "#prep-d"], ["heure", "#prep-h"], ["projet", "#prep-p"], ["piste", "#prep-pi"], ["texte", "#prep-x"]]) {
    const x = val(s); if (x !== undefined) F.v[k] = x;
  }
}

function projetsOptions() {
  const ps = F.choix?.projets || [];
  const opt = (p) => `<option value="${esc(p.id)}" ${p.id === F.v.projet ? "selected" : ""}>${esc(p.nom)}</option>`;
  const enCours = ps.filter((p) => p.etat === "En cours"), autres = ps.filter((p) => p.etat !== "En cours");
  const inconnu = F.v.projet && !ps.some((p) => p.id === F.v.projet) ? `<option value="${esc(F.v.projet)}" selected>Projet du rendez-vous</option>` : "";
  return `<option value="">Aucun projet</option>${inconnu}${enCours.length ? `<optgroup label="En cours">${enCours.map(opt).join("")}</optgroup>` : ""}${autres.length ? `<optgroup label="Autres projets">${autres.map(opt).join("")}</optgroup>` : ""}`;
}
function pistesOptions() {
  const ps = F.choix?.pistes || [];
  const inconnu = F.v.piste && !ps.some((p) => p.id === F.v.piste) ? `<option value="${esc(F.v.piste)}" selected>Piste du rendez-vous</option>` : "";
  return `<option value="">Aucune piste</option>${inconnu}${ps.map((p) => `<option value="${esc(p.id)}" ${p.id === F.v.piste ? "selected" : ""}>${esc(p.nom)}${p.active ? "" : " (close)"}</option>`).join("")}`;
}
function contactsHTML() {
  const cs = F.choix?.contacts || [];
  const nom = (id) => cs.find((c) => c.id === id)?.nom || "Contact";
  return jetonsHTML({
    id: "prep-c", label: "Contacts de la réunion", placeholder: F.choix ? "Ajouter un contact" : "Chargement des contacts…", busy: F.busy || !F.choix,
    items: F.v.contacts.map((id) => ({ id, nom: nom(id), icon: "users" })),
    choices: cs.map((c) => ({ id: c.id, nom: c.nom, sub: c.actif ? "" : "inactif" })),
    onAdd: (id) => { if (!F.v.contacts.includes(id)) F.v.contacts.push(id); redessinerContacts(); },
    onRemove: (id) => { F.v.contacts = F.v.contacts.filter((x) => x !== id); redessinerContacts(); },
  });
}
function redessinerContacts() { const w = $("#prep-cw", ov); if (w) w.innerHTML = contactsHTML(); }

function render() {
  if (!F.open) { ov?.remove(); ov = null; document.body.classList.remove("prep-on"); return; }
  if (!ov) {
    ov = document.createElement("div");
    ov.className = "prep-ov";
    document.body.append(ov);
    document.body.classList.add("prep-on");
  }
  const v = F.v, off = F.busy ? "disabled" : "";
  ov.innerHTML = `<form class="prep card" data-prepform role="dialog" aria-modal="true" aria-labelledby="prep-titre" novalidate>
    <div class="prep-h"><h2 id="prep-titre">Préparer une réunion</h2><button type="button" class="iconbtn" data-prepx aria-label="Fermer">${ic("close")}</button></div>
    <div class="prep-b">
      ${F.err ? `<div class="banner">${ic("alert", "ic-sm")}<span>${esc(F.err)}</span></div>` : ""}
      <div class="fld"><label for="prep-t">Titre</label><input id="prep-t" required maxlength="300" value="${esc(v.titre)}" placeholder="Point avec…" ${off}></div>
      <div class="prep-row"><div class="fld"><label for="prep-d">Date</label><input id="prep-d" type="date" required value="${esc(v.date)}" ${off}></div>
        <div class="fld"><label for="prep-h">Heure de début</label><input id="prep-h" type="time" required value="${esc(v.heure)}" ${off}></div></div>
      <div class="fld"><label for="prep-p">Projet</label><select id="prep-p" ${off}>${projetsOptions()}</select></div>
      <div class="fld"><span class="lb">Contacts <span class="small muted">facultatif</span></span><div id="prep-cw">${contactsHTML()}</div></div>
      <div class="fld"><label for="prep-pi">Piste <span class="small muted">facultatif</span></label><select id="prep-pi" ${off}>${pistesOptions()}</select></div>
      <div class="fld"><label for="prep-x">Préparation</label><textarea id="prep-x" rows="10" spellcheck="true" placeholder="${esc(AIDE_PREPARATION)}" ${off}>${esc(v.texte)}</textarea>
        <span class="small muted">Facultatif. Titres en « ## », une puce par ligne en « - ». Tu pourras la reprendre ensuite dans la fiche.</span></div>
    </div>
    <div class="prep-f"><button type="button" class="btn sm" data-prepx ${off}>Annuler</button><button type="submit" class="btn sm pri" ${off}>${F.busy ? "Enregistrement…" : "Enregistrer"}</button></div>
  </form>`;
  if (!F.busy && !$("#prep-t", ov).value) $("#prep-t", ov).focus();
}

async function enregistrer() {
  lireChamps();
  const v = F.v;
  if (!v.titre.trim()) { toast("Donne un titre à la réunion.", "err"); $("#prep-t", ov)?.focus(); return; }
  if (!v.date || !v.heure) { toast("Donne la date et l'heure de début.", "err"); $(v.date ? "#prep-h" : "#prep-d", ov)?.focus(); return; }
  F.busy = true; render();
  try {
    const r = await journalApi.preparer({ titre: v.titre.trim(), debut: `${v.date}T${v.heure}`, projets: v.projet ? [v.projet] : [], contacts: v.contacts, piste: v.piste || null, texte: v.texte });
    const e = r.entree;
    P.liste = [...(P.liste || []), { id: e.id, titre: e.titre, date: e.date, projets: e.projets, contacts: e.contacts, pistes: e.pistes, url: e.url, tenue: false }];
    P.abonnes.forEach((f) => { try { f(); } catch { /* */ } });
    F.open = false; render();
    toast("Préparation enregistrée dans le Journal de bord.");
    window.dispatchEvent(new CustomEvent("cockpit:preparation", { detail: { id: e.id } }));
    location.hash = `#/journal/${e.id}`;
  } catch (err) {
    F.busy = false; F.err = err.message; render();
  }
}

document.addEventListener("click", (e) => {
  const b = e.target.closest?.("[data-prep]");
  if (b) { e.preventDefault(); e.stopPropagation(); ouvrirPreparation(PREREMPLI.get(b.dataset.prep) || {}); return; }
  if (!ov) return;
  if (e.target === ov || e.target.closest?.("[data-prepx]")) { if (!F.busy) fermer(); }
}, true);
document.addEventListener("submit", (e) => {
  if (!e.target.closest?.("[data-prepform]")) return;
  e.preventDefault();
  if (!F.busy) enregistrer();
});
document.addEventListener("keydown", (e) => { if (e.key === "Escape" && F.open && !F.busy && !e.target.closest?.(".pk-list")) fermer(); });
