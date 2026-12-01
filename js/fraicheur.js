// Puce de fraîcheur de la page Contexte (lot C du contexte, 01/12/2026), sur les fiches tâche (projet lié) et projet.
// « Contexte du 28/11 · 3 nouveautés », « Contexte à jour (28/11) » ou « Pas de page Contexte », calculée sans IA par
// la fonction agent (GET /agent/fraicheur/:type/:id, gardée 3 minutes). Un clic montre le détail des nouveautés
// (titre, date, type) et lance la mise à jour par l'agent de la fiche, une fois par ouverture de la page.
import { agentApi } from "./api.js";
import { esc, ic } from "./ui.js";
import { lancerMessage } from "./agent.js";

export const MSG_MAJ = "Mets à jour la page Contexte du projet avec les nouveautés (actualiser_contexte).";
const S = new Map();
const TYPE = { journal: "Journal", gmail: "Mail", tache: "Tâche" };
const fd = (iso) => /^\d{4}-\d\d-\d\d/.test(String(iso || "")) ? `${String(iso).slice(8, 10)}/${String(iso).slice(5, 7)}` : "";

function chip(k) {
  const s = S.get(k);
  if (!s || s.etat === "charge") return `<button type="button" class="chip pp pp-calc dash frp" data-frp="${esc(k)}" disabled>${ic("folder", "ic-sm")}Contexte…</button>`;
  if (s.etat === "err") return `<button type="button" class="chip pp pp-calc dash frp" data-frp="${esc(k)}" title="${esc(s.err || "")}">${ic("alert", "ic-sm")}Contexte illisible</button>`;
  const d = s.d;
  if (d.aucunProjet) return "";
  if (!d.contexte) return `<span class="chip pp dash frp">Pas de page Contexte</span>`;
  const cls = d.total ? "frp-new" : "pp-calc dash";
  const titre = [d.libelle, ...(d.notes || [])].join(". ");
  return `<button type="button" class="chip pp ${cls} frp" data-frp="${esc(k)}" aria-expanded="${s.ouvert ? "true" : "false"}" title="${esc(titre)}">${ic(d.total ? "alert" : "check", "ic-sm")}<span class="frp-t">${esc(d.libelle)}</span></button>`;
}

function panneau(k) {
  const s = S.get(k);
  if (!s?.ouvert || s.etat !== "ok" || !s.d?.contexte) return "";
  const d = s.d;
  const lignes = (d.nouveautes || []).map((n) => `<li><span class="frd-ty">${esc(TYPE[n.type] || n.type)}</span><span class="frd-ti">${n.lien ? `<a href="${esc(n.lien)}" target="_blank" rel="noopener">${esc(n.titre)}</a>` : esc(n.titre)}</span><span class="frd-da">${esc(fd(n.date))}</span></li>`).join("");
  const etat = !d.total ? "Aucune nouveauté depuis la dernière mise à jour de la page."
    : d.tropLongue ? "" : s.lance ? "Mise à jour lancée dans le fil de l'agent de la fiche." : "";
  return `<div class="frd" data-frd="${esc(k)}" role="region" aria-label="Nouveautés de la page Contexte">
    ${lignes ? `<ul>${lignes}</ul>` : ""}
    ${etat ? `<p class="small muted">${esc(etat)}</p>` : ""}
    ${(d.notes || []).map((n) => `<p class="small">${esc(n)}</p>`).join("")}
    <p class="small muted">${d.contexte?.url ? `<a href="${esc(d.contexte.url)}" target="_blank" rel="noopener">${ic("ext", "ic-sm")}Page Contexte</a>` : ""}</p></div>`;
}

const bloc = (k) => `<span class="frwrap" data-frk="${esc(k)}">${chip(k)}${panneau(k)}</span>`;

function repeindre(k) {
  for (const el of document.querySelectorAll(`[data-frk="${CSS.escape(k)}"]`)) el.outerHTML = bloc(k);
}

async function charger(k, force = false) {
  const s = S.get(k) || {};
  S.set(k, { ...s, etat: s.d ? s.etat : "charge" });
  const [type, id] = k.split(":");
  try {
    const d = await agentApi.fraicheur(type, id, force);
    S.set(k, { ...S.get(k), etat: "ok", d, t: Date.now() });
  } catch (e) {
    S.set(k, { ...S.get(k), etat: S.get(k)?.d ? "ok" : "err", err: e.message });
  }
  repeindre(k);
}

/** Puce de la bande de propriétés. type : "tache" ou "projet". */
export function puceFraicheur(type, id) {
  if (!id) return "";
  const k = `${type}:${id}`;
  const s = S.get(k);
  if (!s || (s.etat !== "charge" && Date.now() - (s.t || 0) > 3 * 60_000)) { S.set(k, { ...(s || {}), etat: s?.d ? "ok" : "charge" }); setTimeout(() => charger(k, false), 0); }
  return bloc(k);
}

if (typeof document !== "undefined") {
  document.addEventListener("click", (e) => {
    const b = e.target.closest?.("[data-frp]");
    if (!b || b.disabled) return;
    const k = b.dataset.frp, s = S.get(k);
    if (!s) return;
    if (s.etat === "err") { charger(k, true); return; }
    s.ouvert = !s.ouvert;
    // Un clic lance la mise à jour par l'agent de la fiche, une fois par ouverture de la page.
    if (s.ouvert && s.d?.total > 0 && !s.d.tropLongue && !s.lance) {
      s.lance = true;
      try { lancerMessage("remarque", MSG_MAJ); } catch { s.lance = false; }
    }
    repeindre(k);
  });
  // Après un échange de l'agent ou un Annuler : la puce se recalcule.
  window.addEventListener("cockpit:fiche-modifiee", () => { for (const k of S.keys()) if (document.querySelector(`[data-frk="${CSS.escape(k)}"]`)) charger(k, true); });
}
