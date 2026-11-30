// Croix « Annuler la tâche » sur chaque ligne de tâche ouverte (30/11/2026, artefact `8f56`, dayRow : bouton
// data-act="cancel:…"). L'artefact ne l'a que dans Ma journée ; l'appli la met dans toutes les listes de tâches.
//
// Un clic passe l'État à Annulé dans Notion (fonction todo, Notion d'abord puis le miroir), sans confirmation, puis
// un message « Tâche « … » annulée » avec « Annuler » pendant 12 secondes, qui remet l'État d'avant. Rien n'est
// supprimé : Annulé est un état. Chaque vue se met à jour sur l'évènement « cockpit:tache-etat ».
import { todoApi } from "./api.js";
import { esc, ic, toast, toastUndo } from "./ui.js";

const FINIS = new Set(["Terminé", "Annulé"]);
export const UNDO_MS = 12_000;

/** Bouton croix d'une tâche ouverte ; rien pour une tâche faite ou annulée, ou sans identifiant. */
export function croixAnnuler(t) {
  if (!t?.id || FINIS.has(t.etat)) return "";
  return `<button type="button" class="btn sm xannul" data-tannul="${esc(t.id)}" data-tetat="${esc(t.etat || "")}" data-tnom="${esc(t.nom || "")}" title="Annuler cette tâche" aria-label="Annuler cette tâche">${ic("close", "ic-sm")}</button>`;
}

const signaler = (id, etat, task) => window.dispatchEvent(new CustomEvent("cockpit:tache-etat", { detail: { id, etat, task } }));
const EN_COURS = new Set();

async function annuler(id, avant, nom, btn) {
  if (EN_COURS.has(id)) return;
  EN_COURS.add(id);
  const ligne = btn?.closest(".row, .arow, .dli, .kwrap, .dayrow");
  if (btn) btn.disabled = true;
  ligne?.classList.add("annulant");
  try {
    const r = await todoApi.update(id, { "État": "Annulé" });
    signaler(id, "Annulé", r.task);
    const retour = avant && !FINIS.has(avant) ? avant : "A faire";
    toastUndo(`Tâche « ${nom || "sans nom"} » annulée`, async () => {
      try { const r2 = await todoApi.update(id, { "État": retour }); signaler(id, retour, r2.task); toast(`Tâche « ${nom || "sans nom"} » rétablie.`); }
      catch (e) { toast(e.message, "err"); }
    }, UNDO_MS);
  } catch (e) {
    toast(e.message, "err");
    if (btn) btn.disabled = false;
    ligne?.classList.remove("annulant");
  } finally { EN_COURS.delete(id); }
}

// Un seul écouteur, en capture : la croix n'ouvre jamais la ligne, même posée dans un lien ou une carte.
document.addEventListener("click", (e) => {
  const b = e.target.closest?.("[data-tannul]");
  if (!b) return;
  e.preventDefault(); e.stopPropagation();
  annuler(b.dataset.tannul, b.dataset.tetat, b.dataset.tnom, b);
}, true);
// Glisser une carte du kanban depuis la croix : ignoré.
document.addEventListener("dragstart", (e) => { if (e.target.closest?.("[data-tannul]")) e.preventDefault(); }, true);
