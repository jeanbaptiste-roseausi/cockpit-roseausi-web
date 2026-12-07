// Couleur propre à chaque projet (07/12/2026, branche agenda-semaine-2026-12-07). Propriété « Couleur » de la base
// Projets dans Notion, options Bleu, Vert, Violet, Orange, Rose, Rouge, Jaune, Marron, Gris (couleurs Notion blue,
// green, purple, orange, pink, red, yellow, brown, gray). Chaque option a sa teinte dans styles.css (.pjc-<clé>),
// lisible en thème clair et en thème sombre : un liseré (--pjc) et un fond teinté (--pjc-bg).
//
// Les couleurs connues sont gardées ici, partagées par l'écran Agenda, la fiche projet et ses pastilles.
import { esc } from "./ui.js";

/** Option Notion → clé de teinte du cockpit. */
export const COULEURS = { Bleu: "blue", Vert: "green", Violet: "purple", Orange: "orange", Rose: "pink", Rouge: "red", Jaune: "yellow", Marron: "brown", Gris: "gray" };
export const PALETTE = Object.keys(COULEURS);

const nid = (id) => String(id || "").replace(/-/g, "").toLowerCase();
const connues = new Map();

/** Retient des couleurs : objet { id: "Bleu" } ou liste [{ id, couleur }]. Une couleur null efface. */
export function retenirCouleurs(src) {
  const paires = Array.isArray(src) ? src.map((p) => [p.id, p.couleur]) : Object.entries(src || {});
  for (const [id, c] of paires) {
    if (!id) continue;
    if (c && COULEURS[c]) connues.set(nid(id), c); else if (c === null) connues.delete(nid(id));
  }
}
/** Couleur connue d'un projet (nom de l'option Notion), ou null. */
export const couleurProjet = (id) => connues.get(nid(id)) ?? null;
/** Première couleur connue parmi des projets. */
export const couleurDe = (ids) => (ids || []).map(couleurProjet).find(Boolean) ?? null;

/** Classes d'un élément teinté par la couleur d'un projet, vide sans couleur. */
export const classeCouleur = (c) => (c && COULEURS[c] ? `pjc pjc-${COULEURS[c]}` : "");
/** Pastille ronde de la couleur, avec son nom pour les lecteurs d'écran. */
export const pastille = (c, titre = "") => (c && COULEURS[c] ? `<i class="pjdot pjc-${COULEURS[c]}" role="img" aria-label="${esc(titre || "Couleur " + c)}" title="${esc(titre || "Couleur " + c)}"></i>` : "");
