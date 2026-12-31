// Fil d'Ariane des fiches (03/12/2026, branche fil-ariane-2026-12-03), comme dans Odoo.
// En haut de la fiche, le chemin suivi : l'écran d'où la première fiche a été ouverte (libellé du menu), puis les
// fiches ouvertes à la suite (titre de la fiche, ou sa nature tant que le titre n'est pas chargé). Chaque élément,
// sauf le dernier, ramène à cette étape. Remplace la pile ficheStack et le bouton « Fiche précédente » de app.js.
//
// Règles (brief du 03/12) :
//   - une adresse de fiche déjà dans le fil coupe le fil à cette fiche (pas de doublon ; couvre aussi Précédent
//     du navigateur), une adresse nouvelle s'ajoute au bout ;
//   - une adresse sans fiche (menu, fermeture, écran de départ) remet le fil à zéro ;
//   - le fil est gardé dans localStorage, et repris au chargement seulement si l'adresse est celle de sa dernière fiche.
// Chaque entrée de l'historique du navigateur reçoit un numéro (history.state.ariane) : un clic sur une étape
// recule d'autant d'entrées (history.go), pour que Précédent et Suivant restent cohérents avec le fil. Si les
// numéros ne correspondent plus (appli relancée, historique perdu), le clic change simplement l'adresse.
//
// Depuis le 30/12/2026, chaque nom est précédé de l'icône de son type d'objet, déduite de l'adresse (iconeDe) : rien
// n'attend la fiche, rien de plus n'est gardé. Le type est aussi donné au survol et aux lecteurs d'écran.
import { $, esc, ic, ICONE_ECH } from "./ui.js";

const CLE = "cockpit.ariane";
const tel = () => window.matchMedia("(max-width: 900px)").matches;

let depart = null; // { vue, libelle }
let pile = [];     // [{ hash, vue, nature, titre, pos }]
let pos = Number.isInteger(history.state?.ariane) ? history.state.ariane : 0;
let libelleDe = (vue) => vue;
let iconeEcran = () => undefined;
let fermer = () => {};

function lire() {
  try { const o = JSON.parse(localStorage.getItem(CLE) || "null"); return o && o.depart && Array.isArray(o.pile) ? o : null; } catch { return null; }
}
function ecrire() {
  try { if (pile.length) localStorage.setItem(CLE, JSON.stringify({ depart, pile })); else localStorage.removeItem(CLE); } catch { /* stockage indisponible */ }
}

/** Numéro de l'entrée d'historique courante (posé à la première visite de l'entrée). */
let neuve = false; // l'entrée courante vient d'être numérotée (pas un rechargement ni un retour)
function numeroter() {
  const n = history.state?.ariane;
  neuve = !Number.isInteger(n);
  if (!neuve) pos = n;
  else {
    pos += 1;
    try { history.replaceState({ ...(history.state || {}), ariane: pos }, "", location.href); } catch { /* */ }
  }
  return pos;
}

export function configurerAriane(o) { libelleDe = o.libelle; iconeEcran = o.icone; fermer = o.fermer; }

/** Vue de l'écran de départ (fermeture de la fiche), ou null si aucun fil. */
export const vueDepart = () => depart?.vue ?? null;

/** Adresse sans fiche : le fil repart de zéro. */
export function arianeZero() {
  numeroter();
  if (!pile.length && !depart) return;
  pile = []; depart = null; ecrire(); planifier();
}

/**
 * Adresse de fiche : coupe le fil à cette fiche si elle y est déjà, sinon l'ajoute au bout.
 * `ecran` est la vue affichée avant la première fiche (écran de départ), `vue` celle de la fiche.
 */
export function arianeFiche(hash, vue, ecran) {
  const n = numeroter();
  if (!pile.length) {
    const s = lire();
    if (s && s.pile[s.pile.length - 1]?.hash === hash) {
      // Rechargement : l'historique du navigateur est le même. Appli relancée : il est perdu, les clics
      // changeront simplement l'adresse.
      depart = s.depart; pile = s.pile;
      if (neuve) for (const e of pile) e.pos = null;
      pile[pile.length - 1].pos = n;
    }
    else { depart = { vue: ecran || vue, libelle: libelleDe(ecran || vue) }; pile = []; }
  }
  const i = pile.findIndex((e) => e.hash === hash);
  if (i >= 0) { pile.length = i + 1; pile[i].pos = n; }
  else {
    // Formulaire de création validé (#/todo/new → #/todo/<id>) : la fiche créée prend sa place.
    if (/\/new(\/|$)/.test(pile[pile.length - 1]?.hash || "")) pile.pop();
    pile.push({ hash, vue, nature: "", titre: "", pos: n });
  }
  ecrire(); planifier();
}

/** Nature (#dr-kind) et titre (premier h1 ou h2 de la fiche) de la fiche courante. */
function lireFiche() {
  const e = pile[pile.length - 1];
  if (!e || e.hash !== location.hash || !$("#drawer")?.classList.contains("on")) return false;
  const nature = ($("#dr-kind")?.textContent || "").trim();
  const t = ($("#dr-body h1") || $("#dr-body h2"))?.textContent?.replace(/\s+/g, " ").trim() || "";
  let change = false;
  if (nature && nature !== e.nature) { e.nature = nature; change = true; }
  if (t && t !== e.titre) { e.titre = t; change = true; }
  return change;
}
// Relecture de la fiche et rendu à l'image suivante : la fiche est alors ouverte et rendue (mesure de la largeur).
let attente = 0;
function planifier() {
  if (attente) return;
  attente = requestAnimationFrame(() => { attente = 0; if (lireFiche()) ecrire(); rendre(); });
}
function observer() {
  const body = $("#dr-body");
  if (!body) return;
  new MutationObserver(() => {
    const e = pile[pile.length - 1];
    if (!e || e.hash !== location.hash) return;
    const t = ($("#dr-body h1") || $("#dr-body h2"))?.textContent?.replace(/\s+/g, " ").trim() || "";
    if ((t && t !== e.titre) || ($("#dr-kind")?.textContent || "").trim() !== e.nature) planifier();
  }).observe(body, { childList: true, subtree: true, characterData: true });
}

const libelle = (e) => e.titre || e.nature || "Fiche";

/**
 * Icône d'une fiche d'après son adresse. Une fiche porte l'icône de son écran (tâche, contact, projet, piste…), sauf
 * les échanges : mail ouvert depuis À traiter ou Ma journée, carte du Journal, fiches #/echange/<canal>/<id>.
 */
export function iconeDe(hash, vue) {
  if (vue === "a-traiter" || vue === "journee") return ICONE_ECH.mail;
  if (vue === "journal") return ICONE_ECH.journal;
  if (vue === "echange") return ICONE_ECH[hash.split("/")[2]] || "note";
  return iconeVue(vue);
}

/** Icône d'un écran (départ du fil, panneau Agents). */
export const iconeVue = (vue) => iconeEcran(vue) || "note";

/** Rendu dans #dr-fil : tout le chemin, ou (s'il ne tient pas sur une ligne) départ, « … », deux dernières fiches. */
function rendre() {
  const nav = $("#dr-fil");
  if (!nav) return;
  if (!depart || !pile.length) { nav.innerHTML = ""; return; }
  // Type et nom (« Projet, Factorial ») au survol et pour un lecteur d'écran. La fiche courante est un lien inactif
  // (role="link", aria-disabled) : sans rôle, un span n'annonce pas son aria-label.
  const item = (type, lab, icone, attrs, cur = false) => {
    const nom = esc(type && type !== lab ? `${type}, ${lab}` : lab), dedans = ic(icone) + esc(lab);
    return cur
      ? `<li class="fa-cur"><span role="link" aria-disabled="true" aria-current="page" aria-label="${nom}" title="${nom}">${dedans}</span></li>`
      : `<li><button type="button" ${attrs} aria-label="${nom}" title="${nom}">${dedans}</button></li>`;
  };
  const dep = item("Écran", depart.libelle, iconeVue(depart.vue), `data-fil="depart"`);
  const fiche = (e, i) => item(e.nature, libelle(e), iconeDe(e.hash, e.vue), `data-fil="${i}"`, i === pile.length - 1);
  const tout = () => dep + pile.map(fiche).join("");
  const court = () => {
    const cache = pile.slice(0, -2).map(libelle).join(" › ");
    return dep + `<li class="fa-ell"><span title="${esc(cache)}" aria-label="${esc(`Fiches masquées : ${cache}`)}">…</span></li>`
      + pile.slice(-2).map((e, k) => fiche(e, pile.length - 2 + k)).join("");
  };
  nav.classList.remove("court");
  nav.innerHTML = `<ol>${tout()}</ol>`;
  if (pile.length > 2) {
    // Trop long si les libellés, à leur largeur pleine (bornée par max-width), ne tiennent pas sur la ligne.
    const ol = nav.firstElementChild;
    nav.classList.add("mesure");
    const trop = ol.clientWidth > 0 && ol.scrollWidth > ol.clientWidth + 1;
    nav.classList.remove("mesure");
    if (trop) { nav.classList.add("court"); nav.innerHTML = `<ol>${court()}</ol>`; }
  }
}

function aller(i) {
  const e = pile[i];
  if (!e) return;
  const k = e.pos == null ? NaN : pos - e.pos;
  if (k > 0 && k < history.length && Number.isInteger(history.state?.ariane)) history.go(-k);
  else location.hash = e.hash;
}

export function bindAriane() {
  observer();
  $("#dr-fil")?.addEventListener("click", (ev) => {
    const b = ev.target.closest("[data-fil]");
    if (!b) return;
    if (b.dataset.fil === "depart") fermer();
    else aller(Number(b.dataset.fil));
  });
  let large = !tel();
  window.addEventListener("resize", () => { const l = !tel(); if (l !== large || pile.length > 2) { large = l; planifier(); } });
}
