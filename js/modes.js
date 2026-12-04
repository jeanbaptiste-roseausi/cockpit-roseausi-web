// Passage d'une vue à l'autre en gardant l'affichage choisi (26/11/2026, parcours réseau).
// Refonte Pistes, lot 4 (04/12/2026) : Contacts propose Liste, Cartes, À créer et Mises en lien. Le mode Parcours
// disparaît, le Parcours réseau vit dans l'écran Pistes (mode Lignes). Mises en lien reste la vue Réseau, qui n'a
// plus d'entrée dans le menu ; son adresse est #/reseau/carte. Un lien discret mène au Parcours réseau, dans Pistes.
// La vue d'arrivée lit le mode demandé au montage.
import { ic } from "./ui.js";

export const modeDemande = { contacts: null, reseau: null };

// [vue, mode, icône, libellé, adresse]
const MODES = [
  ["contacts", "liste", "list", "Liste", "#/contacts"],
  ["contacts", "cartes", "grid", "Cartes", "#/contacts"],
  ["contacts", "acreer", "plus", "À créer", "#/contacts"],
  ["reseau", "carte", "net", "Mises en lien", "#/reseau/carte"],
];

/** Lien vers le Parcours réseau, dans Pistes en Lignes avec le filtre d'origine Réseau (app.js). */
export const lienParcoursPistes = () => `<a class="vm-pistes" href="#/pistes" data-pistes-orig="reseau">${ic("target", "ic-sm")}Parcours réseau, dans Pistes</a>`;

/**
 * Barre d'affichage commune à Contacts et aux Mises en lien. Les modes de la vue courante sont des boutons
 * (attribut donné par `own(mode)`), ceux de l'autre vue des liens.
 */
export function modesSeg(view, cur, own) {
  return `<div class="seg vmodes" role="group" aria-label="Affichage">${MODES.map(([v, m, i, l, h]) => v === view
    ? `<button class="${cur === m ? "on" : ""}" ${own(m)} aria-pressed="${cur === m}">${ic(i, "ic-sm")} ${l}</button>`
    : `<a href="${h}" data-vmode="${v}:${m}">${ic(i, "ic-sm")} ${l}</a>`).join("")}</div>${lienParcoursPistes()}`;
}

document.addEventListener("click", (e) => {
  const a = e.target.closest?.("[data-vmode]");
  if (!a) return;
  const [v, m] = a.dataset.vmode.split(":");
  modeDemande[v] = m;
});
