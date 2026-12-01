// Santé des automates (01/12/2026, branche sante-automates-2026-12-01).
//
// Rubrique « Automates » des Réglages : une ligne par tâche programmée (nom, horaire, dernier signe de vie, état parmi
// OK, À vérifier, Non vérifiable, raison). Ligne discrète en tête de Ma journée, seulement quand un automate est
// « À vérifier », avec un lien vers la rubrique. Données de GET /journee/sante (lecture seule, miroir, sans IA).
import { journeeApi } from "./api.js";
import { esc, ic } from "./ui.js";

const S = { data: null, err: null, at: 0, enCours: null };
const abonnes = new Set();
let hote = null, allerAuxAutomates = false;

/** Relit l'état des automates (au plus une lecture à la fois ; gardé une minute sauf `force`). */
export function chargerSante(force = false) {
  if (S.enCours) return S.enCours;
  if (!force && S.data && Date.now() - S.at < 60_000) return Promise.resolve(S.data);
  S.enCours = journeeApi.sante()
    .then((d) => { S.data = d; S.err = null; S.at = Date.now(); })
    .catch((e) => { S.err = e.message; })
    .finally(() => { S.enCours = null; dessiner(); abonnes.forEach((f) => f()); });
  return S.enCours;
}
/** Appelé à chaque nouvelle lecture (Ma journée se redessine). */
export function suivreSante(f) { abonnes.add(f); }

/** Ligne d'alerte de Ma journée : rien quand aucun automate n'est à vérifier (ou tant que rien n'est lu). */
export function ligneSanteJournee() {
  const a = S.data?.alerte;
  if (!a) return "";
  return `<p class="sante-alerte" role="status" data-sante-alerte>${ic("alert", "ic-sm")}<span>${esc(a)} <a class="lnk" href="#/reglages" data-sante-voir>Voir les automates</a></span></p>`;
}

const ETAT_CLASSE = { ok: "st-termine", a_verifier: "c-crit", non_verifiable: "dash" };
const quand = (iso) => {
  const d = new Date(iso);
  const jour = d.toLocaleDateString("fr-FR", { weekday: "short", day: "numeric", month: "short", timeZone: "Europe/Paris" });
  const h = d.toLocaleTimeString("fr-FR", { hour: "numeric", minute: "2-digit", timeZone: "Europe/Paris" }).replace(":", " h ");
  return `${jour} à ${h}`;
};

function ligne(a) {
  return `<li class="au-l" data-automate="${esc(a.id)}" data-etat="${esc(a.etat)}">
    <div class="au-t"><b>${esc(a.nom)}</b><span class="chip ${ETAT_CLASSE[a.etat] || "dash"}">${esc(a.libelle)}</span></div>
    <div class="small muted">${esc(a.horaire)}</div>
    <div class="small">${a.dernierSigne ? `${esc(a.dernierSigneQuoi || "Dernier signe")} le ${esc(quand(a.dernierSigne))}` : "Aucun signe de vie lisible"}</div>
    <div class="small au-r">${esc(a.raison)}</div>
  </li>`;
}

function dessiner() {
  if (!hote || !hote.isConnected) return;
  const d = S.data;
  let corps;
  if (S.err && !d) corps = `<div class="banner">${ic("alert", "ic-sm")}<span>${esc(S.err)} <button class="lnk" type="button" data-au-relire>Réessayer</button></span></div>`;
  else if (!d) corps = `<p class="empty">Lecture des automates…</p>`;
  else {
    corps = `<ul class="au-liste">${d.automates.map(ligne).join("")}</ul>
      <p class="small muted" style="margin-top:8px">${esc(d.regles.etats)} ${esc(d.regles.source)}</p>
      <p class="small muted">Calculé le ${esc(quand(d.maintenant))}. <button class="lnk" type="button" data-au-relire ${S.enCours ? "disabled" : ""}>${S.enCours ? "Lecture…" : "Relire"}</button></p>`;
  }
  const n = d?.aVerifier ?? 0;
  hote.innerHTML = `<section class="card" style="margin-top:14px" id="automates" aria-labelledby="au-h"><div class="card-h"><h2 id="au-h">Automates</h2>${d ? `<span class="chip ${n ? "c-crit" : "dash"}">${n ? `${n} à vérifier` : "Rien à vérifier"}</span>` : ""}</div>
    <p class="small muted" style="margin-bottom:6px">Tâches programmées de Claude qui écrivent dans Notion. Le cockpit regarde ce qu'elles y laissent.</p>${corps}</section>`;
  if (allerAuxAutomates && d) { allerAuxAutomates = false; requestAnimationFrame(() => hote?.querySelector("#automates")?.scrollIntoView({ block: "start" })); }
}

/** Monte la rubrique « Automates » dans Réglages. */
export function monterCarteAutomates(el) {
  hote = el;
  el.addEventListener("click", (e) => { if (e.target.closest("[data-au-relire]")) { chargerSante(true); dessiner(); } });
  dessiner();
  chargerSante(true);
}

// Le lien de Ma journée ouvre Réglages et descend jusqu'à la rubrique.
document.addEventListener("click", (e) => { if (e.target.closest?.("[data-sante-voir]")) allerAuxAutomates = true; }, true);
