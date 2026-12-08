// Échanges en fil chronologique (08/12/2026, branche echanges-fil-2026-12-08). Composant commun des fiches contact et
// piste, modèle choisi par Jean-Baptiste : un fil vertical, une pastille ronde par canal reliée par un trait, le titre
// en gras, une ligne de détail, des étiquettes en puces, la date et l'heure à droite (sous le titre sur téléphone).
// Au-dessus, des filtres en puces (Tout, Rendez-vous, Mails, LinkedIn, Messages, Comptes rendus) et la règle du
// registre.
//
// Les lignes viennent de la fonction (GET /contacts/:id/echanges, GET /pistes/:id/echanges) : Journal de bord,
// mails et rendez-vous trouvés dans Gmail et l'agenda, LinkedIn. Un clic ouvre la fiche de la ligne, le fil
// d'Ariane s'allonge : carte du Journal (#/journal/<id>), fiche mail (#/echange/mail/<fil Gmail>), fiche courte d'un
// rendez-vous ou d'une ligne LinkedIn (#/echange/rdv/<id>, #/echange/linkedin/<id>, vue echangeView ci-dessous).
//
// « + Échange » : formulaire court (canal, date et heure, sens, une phrase). WhatsApp, SMS et appel créent une entrée
// du Journal de bord dans Notion, LinkedIn une ligne du registre. Annuler, dans les secondes qui suivent, met l'entrée
// à la corbeille de Notion (comme les cartes de prépa).
import { contactsApi } from "./api.js";
import { attrPreparer } from "./preparation.js";
import { $, esc, ic, fd, toast, toastUndo, setDrawerOwner, ownsDrawer, ficheTop } from "./ui.js";
import { ouvrirFicheMail } from "./mail.js";

export const REGLE = "Le registre trace qui, quand et par quel canal. Le contenu des mails n'est jamais conservé.";
const FILTRES = [["tout", "Tout"], ["rdv", "Rendez-vous"], ["mail", "Mails"], ["linkedin", "LinkedIn"], ["messages", "Messages"], ["cr", "Comptes rendus"]];
const PASTILLE = { mail: "mail", rdv: "cal", linkedin: "in", whatsapp: "chat", sms: "sms", appel: "call", reunion: "reunion", atelier: "atelier", note: "note" };
const CANAUX = [["whatsapp", "WhatsApp"], ["sms", "SMS"], ["appel", "Appel"], ["linkedin", "LinkedIn"]];

const TZ = "Europe/Paris";
const jourParis = (d) => new Intl.DateTimeFormat("fr-CA", { timeZone: TZ }).format(d);
const hm = (iso) => new Date(iso).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit", timeZone: TZ }).replace(":", " h ");

/** Adresse de la fiche d'une ligne. */
export function hrefLigne(l) {
  const f = l.fiche || {};
  if (f.type === "journal") return `#/journal/${f.id}`;
  return `#/echange/${f.type}/${encodeURIComponent(f.id)}`;
}

// ---------------- Branchement de la fiche qui affiche le fil ----------------
// La fiche (contact ou piste) se déclare à chaque rendu : redessiner, relire le fil, montrer l'onglet Échanges.
let B = null;
const SAISIE = { open: false, cle: null, v: null, busy: false, err: null, ctx: null };
let FILTRE = "tout";

/** `o` : { cle, owner, rerender(), recharger(), montrer(), ctx: { contacts: [{ id, nom }], piste } }. */
export function brancherFil(o) { B = o; if (SAISIE.open && SAISIE.cle !== o.cle) SAISIE.open = false; }

// ---------------- Fil ----------------

function puces(l) {
  return l.etiquettes.map((e) => `<span class="xf-e${e === "À venir" ? " avenir" : e === "Saisie" ? " saisie" : ""}">${esc(e)}</span>`).join("");
}

function ligneHTML(l) {
  const date = l.journee ? fd(String(l.quand).slice(0, 10)) : fd(jourParis(new Date(l.quand)));
  const heure = l.journee ? "Journée" : hm(l.quand);
  return `<li class="xf-i${l.aVenir ? " avenir" : ""}" data-xf-cats="${esc(l.categories.join(" "))}">
    <a class="xf-l" href="${esc(hrefLigne(l))}" data-xf-ref="${esc(l.ref)}">
      <span class="xf-p xf-${esc(l.canal)}" aria-hidden="true">${ic(PASTILLE[l.canal] || "note", "ic-sm")}</span>
      <span class="xf-m"><b class="xf-t">${esc(l.titre)}</b>${l.detail ? `<span class="xf-d">${esc(l.detail)}</span>` : ""}<span class="xf-es">${puces(l)}</span></span>
      <time class="xf-q" datetime="${esc(l.quand)}">${esc(date)}<span>${esc(heure)}</span></time>
    </a></li>`;
}

const garde = (l) => FILTRE === "tout" || l.categories.includes(FILTRE);

function etatGoogle(g) {
  if (!g) return "";
  if (g.etat === "non_relie") return `<p class="small muted xf-g">Google n'est pas relié : mails et rendez-vous ne sont pas lus (Réglages).</p>`;
  if (g.etat === "erreur") return `<p class="small muted xf-g">${esc(g.message || "Gmail ou l'agenda n'ont pas répondu")}. Le fil montre ce qui est déjà connu.</p>`;
  return "";
}

/**
 * Fil d'une fiche. `etat` : undefined (chargement), "error", ou la réponse de la fonction. `court` : les trois
 * derniers échanges passés (synthèse), sans filtres.
 */
export function filHTML(etat, { court = false, cle = "" } = {}) {
  if (etat === undefined) return `<p class="empty">Chargement des échanges…</p>`;
  if (etat === "error" || !etat) return `<p class="empty">Échanges indisponibles pour l'instant.</p>`;
  const fil = etat.fil || [];
  if (court) {
    const d = etat.derniers || [];
    return d.length ? `<ol class="xf court">${d.map(ligneHTML).join("")}</ol>` : `<p class="empty">Aucun échange.</p>`;
  }
  const n = (k) => k === "tout" ? fil.length : fil.filter((l) => l.categories.includes(k)).length;
  const vis = fil.filter(garde);
  return `${SAISIE.open && SAISIE.cle === cle ? saisieHTML() : ""}
    <div class="xf-f" role="group" aria-label="Filtrer les échanges">${FILTRES.map(([k, lab]) => `<button type="button" class="xf-fb${FILTRE === k ? " on" : ""}" data-xfiltre="${k}" aria-pressed="${FILTRE === k}">${esc(lab)}<span>${n(k)}</span></button>`).join("")}</div>
    <p class="xf-r">${esc(etat.regle || REGLE)}</p>
    ${etatGoogle(etat.google)}
    ${!etat.lu ? `<p class="small muted xf-g">Le Journal de bord n'a pas pu être lu (miroir).</p>` : ""}
    ${vis.length ? `<ol class="xf">${vis.map(ligneHTML).join("")}</ol>` : `<p class="empty">${fil.length ? "Aucun échange de ce type." : "Aucun échange."}</p>`}`;
}

/** Bouton « + Échange » d'une fiche. */
export const boutonEchange = (dis = false) => `<button type="button" class="btn sm pri" data-xsaisie ${dis ? "disabled" : ""} title="Noter un WhatsApp, un SMS, un appel ou un message LinkedIn">${ic("plus", "ic-sm")}Échange</button>`;

// ---------------- Saisie ----------------

const z = (n) => String(n).padStart(2, "0");
function maintenant() {
  const d = new Date();
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-GB", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false }).formatToParts(d).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, heure: `${z(+p.hour % 24)}:${p.minute}` };
}

function ouvrirSaisie() {
  if (!B) return;
  const m = maintenant();
  SAISIE.open = true; SAISIE.cle = B.cle; SAISIE.busy = false; SAISIE.err = null; SAISIE.ctx = B.ctx;
  SAISIE.v = { canal: "whatsapp", sens: "recu", date: m.date, heure: m.heure, texte: "", contacts: (B.ctx?.contacts || []).slice(0, 1).map((c) => c.id) };
  B.montrer();
  setTimeout(() => $("#xs-t")?.focus(), 30);
}

function saisieHTML() {
  const v = SAISIE.v, cs = SAISIE.ctx?.contacts || [], off = SAISIE.busy ? "disabled" : "";
  const seg = (attr, opts, cur) => `<div class="seg">${opts.map(([k, lab]) => `<button type="button" class="${cur === k ? "on" : ""}" ${attr}="${k}" aria-pressed="${cur === k}" ${off}>${esc(lab)}</button>`).join("")}</div>`;
  const ou = v.canal === "linkedin" ? "le registre du cockpit" : "le Journal de bord (Notion)";
  return `<form class="xs" data-xsform onsubmit="return false" aria-label="Noter un échange">
    <div class="xs-h"><b>Noter un échange</b><span class="small muted">Enregistré dans ${ou}.</span></div>
    <div class="xs-r"><span class="lb">Canal</span>${seg("data-xcanal", CANAUX, v.canal)}</div>
    <div class="xs-r"><span class="lb">Sens</span>${seg("data-xsens", [["recu", "Reçu"], ["envoye", "Envoyé"]], v.sens)}</div>
    <div class="xs-r xs-q"><label class="lb" for="xs-d">Quand</label><input id="xs-d" type="date" value="${esc(v.date)}" ${off}><input id="xs-h" type="time" value="${esc(v.heure)}" aria-label="Heure" ${off}></div>
    ${cs.length > 1 ? `<div class="xs-r"><span class="lb">Avec</span><div class="xs-c">${cs.map((c) => `<label class="chip pp"><input type="checkbox" data-xcontact="${esc(c.id)}" ${v.contacts.includes(c.id) ? "checked" : ""} ${off}>${esc(c.nom || "Contact")}</label>`).join("")}</div></div>`
      : cs.length ? `<div class="xs-r"><span class="lb">Avec</span><span>${esc(cs[0].nom || "")}</span></div>` : `<p class="small muted">Ajoute d'abord un contact à la fiche.</p>`}
    <div class="xs-r xs-t"><label class="lb" for="xs-t">En une phrase</label><textarea id="xs-t" rows="2" maxlength="1000" placeholder="Maÿlis confirme le déjeuner de jeudi" ${off}>${esc(v.texte)}</textarea></div>
    ${SAISIE.err ? `<div class="banner">${ic("alert", "ic-sm")}<span>${esc(SAISIE.err)}</span></div>` : ""}
    <div class="xs-f"><button type="button" class="btn sm" data-xs="fermer" ${off}>Annuler</button><button type="submit" class="btn sm pri" data-xs="ok" ${off || (!cs.length ? "disabled" : "")}>${SAISIE.busy ? "Enregistrement…" : "Enregistrer"}</button></div>
  </form>`;
}

function lireSaisie(root) {
  if (!SAISIE.v) return;
  const val = (s) => $(s, root)?.value;
  for (const [k, s] of [["date", "#xs-d"], ["heure", "#xs-h"], ["texte", "#xs-t"]]) { const x = val(s); if (x !== undefined) SAISIE.v[k] = x; }
  const cases = root.querySelectorAll("[data-xcontact]");
  if (cases.length) SAISIE.v.contacts = [...cases].filter((x) => x.checked).map((x) => x.dataset.xcontact);
}

async function enregistrer(root) {
  lireSaisie(root);
  const v = SAISIE.v, b = B;
  if (!v.texte.trim()) { SAISIE.err = "Écris une phrase qui résume l'échange."; b?.rerender(); return; }
  if (!v.contacts.length) { SAISIE.err = "Choisis au moins un contact."; b?.rerender(); return; }
  SAISIE.busy = true; SAISIE.err = null; b?.rerender();
  try {
    const r = await contactsApi.saisieEchange({ canal: v.canal, sens: v.sens, quand: `${v.date}T${v.heure || "12:00"}`, texte: v.texte, contacts: v.contacts, piste: SAISIE.ctx?.piste || null });
    SAISIE.open = false; SAISIE.busy = false;
    b?.recharger();
    toastUndo(`${r.nom} noté${r.ou === "journal" ? " dans le Journal de bord" : ""}.`, async () => {
      try {
        await contactsApi.annulerEchange(r.annulation);
        toast(r.ou === "journal" ? "Saisie annulée, l'entrée est dans la corbeille de Notion." : "Saisie annulée.");
      } catch (e) { toast(e.message, "err"); }
      b?.recharger();
    }, 10_000);
  } catch (e) { SAISIE.busy = false; SAISIE.err = e.message; }
  b?.rerender();
}

/** Gestes du fil et de la saisie, sur le corps de la fiche (une seule fois, app.js). */
export function bindEchangesEvents(root) {
  root.addEventListener("click", (e) => {
    if (!B || !ownsDrawer(B.owner)) return;
    if (e.target.closest("[data-xsaisie]")) { ouvrirSaisie(); return; }
    const f = e.target.closest("[data-xfiltre]");
    if (f) { FILTRE = f.dataset.xfiltre; B.rerender(); return; }
    if (!SAISIE.open) return;
    const c = e.target.closest("[data-xcanal]");
    if (c) { lireSaisie(root); SAISIE.v.canal = c.dataset.xcanal; B.rerender(); return; }
    const s = e.target.closest("[data-xsens]");
    if (s) { lireSaisie(root); SAISIE.v.sens = s.dataset.xsens; B.rerender(); return; }
    const a = e.target.closest("[data-xs]")?.dataset.xs;
    if (a === "fermer") { SAISIE.open = false; B.rerender(); return; }
    if (a === "ok" && !SAISIE.busy) enregistrer(root);
  });
  root.addEventListener("input", (e) => { if (SAISIE.open && e.target.closest?.("[data-xsform]")) lireSaisie(root); });
  root.addEventListener("change", (e) => { if (SAISIE.open && e.target.closest?.("[data-xsform]")) lireSaisie(root); });
  root.addEventListener("keydown", (e) => {
    if (SAISIE.open && e.key === "Enter" && (e.metaKey || e.ctrlKey) && e.target.id === "xs-t") { e.preventDefault(); enregistrer(root); }
  });
}

// ---------------- Fiches courtes : rendez-vous et LinkedIn (#/echange/<canal>/<id>) ----------------

const C = { cle: null, data: null, error: null };
let host = null;

export const echangeView = {
  id: "echange",
  label: "Échange",
  icon: "note",
  mount(container, drawer) {
    host = drawer;
    container.innerHTML = `<p class="empty">Les échanges se lisent dans l'onglet Échanges des fiches contact et piste.</p>`;
  },
  open(canal, id) {
    if (!canal || !id) return;
    if (canal === "mail") { ouvrirFicheMail(decodeURIComponent(id || "")); return; }
    ouvrirCourte(canal, id);
  },
  close() { C.cle = null; },
};

async function ouvrirCourte(canal, id) {
  setDrawerOwner("echange");
  host = $("#dr-body");
  const cle = `${canal}/${id}`;
  if (C.cle !== cle) { C.cle = cle; C.data = null; C.error = null; }
  rendreCourte(canal);
  try {
    const r = await contactsApi.echange(canal, id);
    if (C.cle !== cle) return;
    C.data = r.echange; C.error = null;
  } catch (e) { if (C.cle === cle) C.error = e.message; }
  rendreCourte(canal);
}

const quandLong = (x) => {
  if (!x.quand) return "";
  if (x.journee) return `${fd(String(x.quand).slice(0, 10))}, toute la journée`;
  return `${fd(jourParis(new Date(x.quand)))} à ${hm(x.quand)}${x.fin ? ` jusqu'à ${hm(x.fin)}` : ""}`;
};

function rendreCourte(canal) {
  if (!host || !ownsDrawer("echange")) return;
  const rdv = canal === "rdv";
  ficheTop({ kind: rdv ? "Rendez-vous" : "LinkedIn", url: null, side: false });
  const x = C.data;
  if (!x) {
    host.innerHTML = C.error ? `<div class="banner">${ic("alert", "ic-sm")}<span>${esc(C.error)}</span></div>`
      : `<div class="dh"><span class="ifmt">${ic(rdv ? "cal" : "in")}</span><div><h1>${rdv ? "Rendez-vous" : "LinkedIn"}</h1><div class="sub">Lecture…</div></div></div>`;
    return;
  }
  const aVenir = x.quand && Date.parse(x.journee ? x.quand + "T23:59:00" : x.quand) > Date.now();
  const contacts = x.contacts.filter((c) => c.nom).map((c) => `<a class="chip pp" href="#/contacts/${esc(c.id)}">${esc(c.nom)}</a>`).join("");
  const pistes = x.pistes.filter((p) => p.nom).map((p) => `<a class="chip pp" href="#/pistes/${esc(p.id)}">${ic("target", "ic-sm")}${esc(p.nom)}</a>`).join("");
  const autres = rdv ? x.participants.filter((p) => p.email).map((p) => `<span class="chip" title="${esc(p.email)}">${esc(p.nom || p.email)}</span>`).join("") : "";
  const noms = x.contacts.map((c) => c.nom).filter(Boolean);
  const titre = rdv ? x.titre || "(Sans titre)" : `${noms[0] || x.participants[0]?.nom || "LinkedIn"} · LinkedIn`;
  const prep = rdv && aVenir && !x.journee
    ? `<button type="button" class="btn sm pri" ${attrPreparer({ titre: x.titre, debut: x.quand, contacts: x.contacts.map((c) => c.id), contact: x.contacts.length === 1 ? x.contacts[0].id : undefined, piste: x.pistes[0]?.id || "" })}>${ic("note", "ic-sm")}Préparer</button>` : "";
  const ext = x.lien ? `<a class="btn sm" href="${esc(x.lien)}" target="_blank" rel="noopener">${ic("ext", "ic-sm")}${rdv ? "Google Agenda" : "Ouvrir sur LinkedIn"}</a>` : "";
  const etiq = [rdv ? "Rendez-vous" : "LinkedIn", x.sens === "recu" ? "Reçu" : x.sens === "envoye" ? "Envoyé" : "", x.origine === "saisie" ? "Saisie" : "", rdv ? (aVenir ? "À venir" : "Passé") : "", x.agenda === "pc" ? "Agenda P&C" : ""].filter(Boolean);
  host.innerHTML = `
    <div class="dh"><div class="dact">${prep}${ext}</div><span class="ifmt">${ic(rdv ? "cal" : "in")}</span><div style="flex:1;min-width:0"><h1>${esc(titre)}</h1>
      <div class="sub">${esc(quandLong(x))}</div>
      <div class="xf-es" style="margin-top:6px">${etiq.map((e) => `<span class="xf-e">${esc(e)}</span>`).join("")}</div></div></div>
    ${x.retire ? `<div class="banner">${ic("alert", "ic-sm")}<span>${rdv ? "Ce rendez-vous n'est plus dans l'agenda." : "Cette ligne a été annulée."}</span></div>` : ""}
    ${!rdv && x.titre ? `<h3 class="sh">Message</h3><p class="rec">${esc(x.titre)}</p>` : ""}
    ${contacts ? `<h3 class="sh">${rdv ? "Participants reliés" : "Avec"}</h3><div class="chips">${contacts}</div>` : ""}
    ${autres ? `<h3 class="sh">Participants</h3><div class="chips">${autres}</div>` : ""}
    ${pistes ? `<h3 class="sh">Pistes</h3><div class="chips">${pistes}</div>` : ""}
    <p class="small muted" style="margin-top:14px">${esc(REGLE)}${rdv ? " Le rendez-vous se modifie dans Google Agenda." : ""}</p>`;
}
