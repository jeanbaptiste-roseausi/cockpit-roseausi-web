// Fiche mail (07/12/2026, branche mails-a-traiter-2026-12-07). Un clic sur une ligne de « Mails sans réponse » (Ma
// journée, À traiter) ouvre le fil Gmail dans le cockpit, comme les autres fiches : plein écran, fil d'Ariane, fil
// Agent à droite. Adresses #/a-traiter/<fil Gmail> et #/journee/<fil Gmail> (l'écran de départ reste affiché dessous).
//
// La fiche montre l'objet, les participants avec leurs fiches contact, et les messages du plus ancien au plus récent,
// texte entier sans les citations ni la signature. Le texte est lu à la demande dans Gmail (fonction google) et n'est
// jamais gardé dans le cockpit. Gestes : Préparer la réponse (fil Agent, brouillon ouvert dans l'éditeur des mails,
// rien ne part sans Envoyer), Archiver avec Annuler (08/12/2026, ex-Ignorer), En faire une tâche (TO DO), Gmail.
import { googleApi, todoApi } from "./api.js";
import { $, esc, ic, fd, toast, toastUndo, setDrawerOwner, ownsDrawer, ficheTop, renderSide } from "./ui.js";
import { confirmerArchive, ficheChip, gperime, masquerFil, remettreFil } from "./google.js";
import { preparerReponse } from "./agent.js";
import { blocActivites } from "./activites.js";

/** Identifiant d'un fil Gmail (pas un UUID de fiche Notion). */
export const FIL_GMAIL = /^[A-Za-z0-9_-]{6,64}$/;
const UUID = /^[0-9a-f]{8}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{12}$/i;
export const estFilGmail = (id) => FIL_GMAIL.test(String(id || "")) && !UUID.test(String(id || ""));

const M = { id: null, data: null, error: null, busy: new Set() };
let host = null;

const hm = (iso) => iso ? new Date(iso).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Paris" }).replace(":", " h ") : "";
const jour = (iso) => iso ? new Intl.DateTimeFormat("fr-CA", { timeZone: "Europe/Paris" }).format(new Date(iso)) : "";
const quand = (iso) => iso ? `${fd(jour(iso))} à ${hm(iso)}` : "";

/** Ouvre la fiche d'un fil Gmail (appelé par la vue de l'adresse). */
export function ouvrirFicheMail(id) {
  setDrawerOwner("mail");
  host = $("#dr-body");
  if (M.id !== id) { M.id = id; M.data = null; M.error = null; M.busy.clear(); }
  render();
  charger();
}

async function charger(frais = false) {
  const id = M.id;
  try {
    const d = await googleApi.fil(id, frais);
    if (M.id !== id) return;
    if (d?.relie === false) { M.error = d.message || "Google n'est pas relié au cockpit."; M.data = null; }
    else { M.data = d; M.error = null; }
  } catch (e) { if (M.id === id) { M.error = e.message; } }
  render();
}

/** Panneau de droite : seulement l'agent (un mail n'a pas de Mes notes). */
const sideMail = () => `<div class="side-in">
  <section class="side-agent" aria-labelledby="ag-h"><div class="ag-head"><b id="ag-h">Agent de la fiche</b><span class="ag-win"><button class="iconbtn sm" type="button" data-ag-win="mode" title="Détacher l'agent en fenêtre flottante" aria-label="Détacher l'agent en fenêtre flottante">${ic("float", "ic-sm")}</button><button class="iconbtn sm" type="button" data-ag-win="masquer" title="Masquer l'agent" aria-label="Masquer l'agent">${ic("close", "ic-sm")}</button></span></div>
    <div class="ag-host" data-agent-host></div></section></div>`;

const personne = (p) => p.contact ? ficheChip(p.contact) : `<span class="chip" title="${esc(p.email)}">${ic("mail", "ic-sm")}${esc(p.nom || p.email)}</span>`;

function messageHTML(m, k, n) {
  const de = m.deMoi ? "Toi" : (m.de?.nom || m.de?.email || "Expéditeur inconnu");
  const qui = m.contact && !m.deMoi ? ficheChip(m.contact) : `<b>${esc(de)}</b>`;
  const dest = [m.a?.length ? `À ${m.a.join(", ")}` : "", m.cc?.length ? `copie ${m.cc.join(", ")}` : ""].filter(Boolean).join(", ");
  return `<article class="mmsg ${m.deMoi ? "moi" : ""} ${k === n - 1 ? "dernier" : ""}" aria-label="Message ${k + 1} sur ${n}">
    <header class="mmsg-h"><span class="mmsg-de">${qui}</span><span class="mmsg-le">${esc(quand(m.le))}</span></header>
    ${dest ? `<p class="mmsg-a small muted">${esc(dest)}</p>` : ""}
    <div class="mmsg-t">${m.texte ? esc(m.texte) : `<span class="muted">Message sans texte (pièce jointe ou image seulement).</span>`}</div></article>`;
}

/**
 * Ce que la fiche mail sait pour une activité (08/12/2026) : contacts et pistes reconnus par leur adresse, le projet
 * quand il est seul, le lien Gmail, et les noms des participants pour le résumé « Vérifier le retour de… ».
 */
function ctxActivites(d) {
  const cs = d.contacts || [];
  return {
    liens: { contacts: d.suggestion?.contacts || [], pistes: cs.filter((c) => c.base === "pistes").map((c) => c.id), projets: d.suggestion?.projet ? [d.suggestion.projet.id] : [] },
    lien: d.lien,
    noms: (d.participants || []).map((p) => (p.contact && p.contact.base === "contacts" ? p.contact.nom : p.nom) || p.email).filter(Boolean),
  };
}

function render() {
  if (!host || !ownsDrawer("mail")) return;
  ficheTop({ kind: "Mail", url: null, side: true });
  renderSide("mail", sideMail());
  const d = M.data;
  if (!d) {
    host.innerHTML = M.error
      ? `<div class="banner">${ic("alert", "ic-sm")}<span>${esc(M.error)} <button class="lnk" data-mact="relire">Réessayer</button></span></div>`
      : `<div class="dh"><span class="ifmt gm">${ic("mail")}</span><div><h1>Mail</h1><div class="sub">Lecture du fil dans Gmail…</div></div></div>`;
    return;
  }
  const b = (k) => M.busy.has(k);
  const n = d.messages.length;
  const tache = d.tache
    ? `<a class="btn sm" href="#/todo/${esc(d.tache.id)}" data-mtache>${ic("todo", "ic-sm")}Tâche ouverte</a>`
    : `<button class="btn sm" type="button" data-mact="tache" ${b("tache") ? "disabled" : ""}>${ic("todo", "ic-sm")}${b("tache") ? "Création…" : "En faire une tâche"}</button>`;
  const ignore = d.ignore
    ? `<button class="btn sm" type="button" data-mact="retablir" ${b("ignorer") ? "disabled" : ""}>${ic("reset", "ic-sm")}Rétablir</button>`
    : `<button class="btn sm" type="button" data-mact="ignorer" ${b("ignorer") ? "disabled" : ""}>${ic("archive", "ic-sm")}${b("ignorer") ? "…" : "Archiver"}</button>`;
  const etats = [
    d.ignore ? `<div class="banner info">${ic("info", "ic-sm")}<span>Archivé le ${esc(quand(d.ignore.le))}. Ce mail est hors de la liste. Il y revient s'il reçoit un nouveau message.</span></div>` : "",
    d.tache ? `<div class="banner info">${ic("todo", "ic-sm")}<span>Tâche ouverte <a class="lnk" href="#/todo/${esc(d.tache.id)}">${esc(d.tache.nom)}</a>${d.tache.echeance ? `, échéance ${esc(fd(String(d.tache.echeance).slice(0, 10)))}` : ""}. Le mail ne compte plus parmi les mails sans réponse.</span></div>` : "",
    d.reponduLe ? `<div class="banner info">${ic("check", "ic-sm")}<span>Réponse envoyée depuis le cockpit le ${esc(quand(d.reponduLe))}.</span></div>` : "",
    d.invitation ? `<div class="banner info">${ic("info", "ic-sm")}<span>Invitation d'agenda. Elle ne compte pas parmi les mails sans réponse, on y répond dans l'agenda.</span></div>` : "",
  ].join("");
  host.innerHTML = `
    <div class="dh mail-dh"><div class="dact">
      <button class="btn sm pri" type="button" data-mact="preparer" ${b("preparer") ? "disabled" : ""}>${ic("agent", "ic-sm")}${b("preparer") ? "L'agent prépare…" : "Préparer la réponse"}</button>
      ${ignore}${tache}
      <a class="btn sm" href="${esc(d.lien)}" target="_blank" rel="noopener">${ic("ext", "ic-sm")}Gmail</a></div>
      <span class="ifmt gm">${ic("mail")}</span><div style="flex:1;min-width:0"><h1 class="mail-sujet">${esc(d.sujet)}</h1>
      <div class="sub">${n} message${n > 1 ? "s" : ""}${d.boite === "pc" ? " · fil Passerelles et Compétences" : ""}</div>
      <div class="chips mail-pers" style="margin-top:8px">${d.participants.map(personne).join("") || `<span class="chip dash">Aucun autre participant</span>`}</div></div></div>
    ${etats}
    ${blocActivites("mail", d.id, ctxActivites(d))}
    <section class="mail-fil" aria-label="Messages du fil">${d.messages.map((m, k) => messageHTML(m, k, n)).join("")}</section>
    <p class="small muted" style="margin-top:14px">Lu dans Gmail à ${esc(hm(d.lu))}${d.cache ? " (cache de quelques minutes)" : ""}. Le texte n'est pas gardé dans le cockpit. Citations et signatures retirées. <button class="lnk" data-mact="relire">Relire</button></p>`;
}

// ---------------------------------------------------------------------------------------------
// Gestes

const avertir = () => { gperime("a-traiter"); window.dispatchEvent(new CustomEvent("cockpit:mails")); };

/**
 * Archiver un fil (08/12/2026, ex-Ignorer), depuis la fiche ou une carte de « Mails sans réponse » (Ma journée, À
 * traiter). Le fil sort de la liste tout de suite, puis la fonction google le garde (POST /google/fils/<id>/ignorer,
 * table google.fils_ignores). Il revient s'il reçoit un nouveau message. Rien ne change dans Gmail. En cas d'échec,
 * il revient dans la liste avec un message.
 */
export async function archiverMail(id) {
  const ouvert = M.id === id;
  if (ouvert) { M.busy.add("ignorer"); render(); }
  masquerFil(id);
  window.dispatchEvent(new CustomEvent("cockpit:mails"));
  try {
    await googleApi.ignorer(id);
    confirmerArchive(id);
    if (M.id === id && M.data) M.data = { ...M.data, ignore: { le: new Date().toISOString() } };
    avertir();
    toastUndo("Mail archivé. Il revient s'il reçoit un nouveau message.", () => retablir(id, true), 8000);
  } catch (e) {
    remettreFil(id);
    avertir();
    toast(`Le mail n'a pas pu être archivé. ${e.message}`, "err");
  }
  if (ouvert) { M.busy.delete("ignorer"); render(); }
}

export async function retablir(id, annuler = false) {
  // Le fil revient tout de suite à sa place dans la liste (Annuler juste après Archiver), la relecture confirme.
  remettreFil(id);
  window.dispatchEvent(new CustomEvent("cockpit:mails"));
  try {
    await googleApi.retablir(id);
    if (M.id === id && M.data) { M.data = { ...M.data, ignore: null }; render(); }
    avertir();
    toast(annuler ? "Annulé, le mail est de retour dans la liste." : "Mail rétabli dans la liste.");
  } catch (e) { avertir(); toast(e.message, "err"); }
}

async function faireTache() {
  const d = M.data; if (!d || d.tache) return;
  M.busy.add("tache"); render();
  try {
    const values = {
      "Nom": `Répondre au mail « ${d.sujet} »`.slice(0, 200), "État": "A faire", "Type d'action": "Email", "Lien source": d.lien,
      ...(d.suggestion?.contacts?.length ? { "👱‍♀️ Contacts": d.suggestion.contacts } : {}),
      ...(d.suggestion?.projet ? { "Projets": [d.suggestion.projet.id] } : {}),
    };
    const r = await todoApi.create(values);
    if (M.id === d.id) M.data = { ...M.data, tache: { id: r.task.id, nom: r.task.nom, etat: r.task.etat ?? "A faire", echeance: null } };
    avertir();
    toast("Tâche créée dans TO DO. Le mail sort des mails sans réponse.");
  } catch (e) { toast(e.message, "err"); }
  M.busy.delete("tache"); render();
}

async function preparer() {
  if (M.busy.has("preparer")) return;
  M.busy.add("preparer"); render();
  try { await preparerReponse(); }
  catch (e) { toast(e.message, "err"); }
  M.busy.delete("preparer"); render();
  // Le brouillon et sa tâche trace changent la tâche du fil : la fiche est relue.
  charger();
}

export function bindMailEvents(root) {
  root.addEventListener("click", (e) => {
    const a = e.target.closest("[data-mact]")?.dataset.mact;
    if (!a || !ownsDrawer("mail")) return;
    if (a === "ignorer") archiverMail(M.id);
    else if (a === "retablir") retablir(M.id);
    else if (a === "tache") faireTache();
    else if (a === "preparer") preparer();
    else if (a === "relire") { M.error = null; render(); charger(true); }
  });
}

// Un mail envoyé depuis le cockpit (carte du fil Agent ou éditeur) : la liste est relue à son prochain affichage, la
// fiche ouverte est relue par app.js (vue.open).
window.addEventListener("cockpit:fiche-modifiee", () => gperime("a-traiter"));
