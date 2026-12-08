// Météo d'un projet (08/12/2026, branche projets-meteo-forcee-2026-12-08) : seule source du texte qui explique son
// calcul (fiche projet, Paramètres, info-bulle de origines.js), et marqueur de la météo forcée (fiche, cartes de la
// liste Projets, Météo des missions de Aujourd'hui). La règle elle-même est celle de l'automate de nuit « Contexte
// projets », corrigée le 08/12 (rouge seulement au-delà de 100 % du budget).
import { esc } from "./ui.js";

export const METEO_REGLES = {
  rouge: [
    "le budget vendu est dépassé (plus de 100 %)",
    "le plafond est dépassé",
    "le prochain jalon daté est passé sans avoir été tenu",
    "3 engagements de tiers ont plus de 21 jours de retard",
  ],
  orange: [
    "le budget est consommé à 80 % ou plus (100 % compris)",
    "1 ou 2 engagements de tiers ont plus de 14 jours de retard",
    "il n'y a eu aucun échange depuis 21 jours",
    "un hors périmètre reste ouvert plus de 7 jours",
  ],
};
export const METEO_AUTOMATE = "Recalculée chaque nuit par l'automate, sauf quand elle est forcée.";
export const METEO_FORCAGE = "Changer la météo dans Paramètres la force jusqu'à une date. L'automate ne la touche pas avant, sauf si tu lui rends la main.";

const phrase = (couleur, l) => `${couleur} si ${l.slice(0, -1).join(", si ")}, ou si ${l[l.length - 1]}.`;
/** Les quatre phrases de la règle, en texte simple. */
export const meteoPhrases = () => [phrase("Rouge", METEO_REGLES.rouge), phrase("Orange", METEO_REGLES.orange), "Vert sinon.", METEO_AUTOMATE];
/** Texte d'une ligne, pour une info-bulle. */
export const meteoRegleTexte = () => meteoPhrases().join(" ");

/** Ligne repliable « Comment est calculée la météo », fermée par défaut, sans tableau. */
export const meteoRegleHTML = () => `<details class="meteo-regle"><summary>Comment est calculée la météo</summary>
  ${meteoPhrases().map((t) => `<p>${esc(t)}</p>`).join("")}<p class="muted">${esc(METEO_FORCAGE)}</p></details>`;

/** « JJ/MM » d'une date AAAA-MM-JJ. */
export const jjmm = (iso) => `${String(iso).slice(8, 10)}/${String(iso).slice(5, 7)}`;
/** Puce « Forcée jusqu'au JJ/MM » (fiche), ou marqueur court « Forcée » (cartes). Rien sans forçage en cours. */
export const forceeChip = (iso, court = false) => !iso ? "" : court
  ? `<span class="chip forcee" title="Météo forcée jusqu'au ${jjmm(iso)}, l'automate ne la réécrit pas avant">Forcée</span>`
  : `<span class="chip forcee" title="L'automate de nuit ne réécrit pas la météo avant cette date">Forcée jusqu'au ${jjmm(iso)}</span>`;
