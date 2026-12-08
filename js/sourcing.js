// Pistes du sourcing (08/12/2026). Le rituel de sourcing dépose ses pistes à l'étape « 🤖Sourcing agent ». Elles sont
// hors du pipe actif : un groupe à part en tête de l'écran Pistes (lignes et tableau), avec deux gestes.
//   - Retenir : formulaire de prochaine action (intitulé et échéance obligatoires). La fonction pistes crée la tâche
//     TO DO liée, passe la piste à « Prospect identifié » et « Trié le » au jour. Annuler 6 secondes remet tout et met
//     la tâche à la corbeille.
//   - Écarter : issue Perdu et « Trié le » au jour, l'étape reste Sourcing agent. Annuler 6 secondes.
// La règle (estSourcing) est la même que celle de la fonction pistes (pistes/model.ts), écrite une fois ici pour la page.
import { pistesApi } from "./api.js";
import { esc, ic, toast, toastUndo } from "./ui.js";

const lab = (v) => (v == null ? "" : String(v).replace(/^[^\p{L}\p{N}]+/u, "").trim());
export const ETAPE_SOURCING = "Sourcing agent";
export const ETAPE_RETENUE = "Prospect identifié";
/** Vrai si la piste (ou le libellé d'étape donné) est à l'étape Sourcing agent, quelle que soit son issue. */
export const estSourcing = (x) => lab(x != null && typeof x === "object" ? x.etape : x) === ETAPE_SOURCING;
/** Étapes du pipe, dans l'ordre de Notion, sans Sourcing agent. */
export const etapesPipe = (etapes) => (etapes || []).filter((e) => !estSourcing(e));
/** Étape par défaut d'une nouvelle piste : Prospect identifié, sinon la première du pipe (jamais Sourcing agent ni Gagné). */
export const etapeParDefaut = (etapes) => { const p = etapesPipe(etapes); return p.find((e) => lab(e) === ETAPE_RETENUE) || p.find((e) => lab(e) !== "Gagné") || ""; };
/** Piste à trier : étape Sourcing agent, issue En cours ou vide. */
export const aTrier = (p) => estSourcing(p) && ["En cours", ""].includes(lab(p.issue));
/** Gris fixe de l'étape Sourcing agent (hors de la gamme des étapes du pipe). */
export const SOURCING_COL = "#8a9291";

const today = () => new Intl.DateTimeFormat("fr-CA", { timeZone: "Europe/Paris" }).format(new Date());
const CLE = "cockpit.pistes.sourcing";
const replie = () => { try { return localStorage.getItem(CLE) === "replie"; } catch { return false; } };
const garder = (r) => { try { localStorage.setItem(CLE, r ? "replie" : "ouvert"); } catch { /* stockage indisponible */ } };

/** Tri du groupe : Score DUR décroissant, puis création la plus récente. */
const ordre = (a, b) => (b.scoreDur ?? -1) - (a.scoreDur ?? -1) || String(b.cree || "").localeCompare(String(a.cree || ""));

/** Mesure courte pour le Pilotage : à trier, retenues et écartées sur les 4 dernières semaines. */
export function ligneMesure(sy) {
  const m = sy?.sourcing; if (!m) return "";
  const s4 = (m.semaines || []).slice(-4), n = (k) => s4.reduce((t, s) => t + (s[k] || 0), 0);
  const r = n("retenues"), e = n("ecartees");
  return `<p class="so-mesure small">🤖 Sourcing, <b>${m.aTrier}</b> à trier, <b>${r}</b> retenue${r > 1 ? "s" : ""} et <b>${e}</b> écartée${e > 1 ? "s" : ""} sur 4 semaines.</p>`;
}

/**
 * Groupe « 🤖 Sourcing agent » : compteur, repli gardé sur l'appareil, cartes triées. `ctx` : S (items, cn, busy, so),
 * planForm, render. `q` : recherche du mode Lignes, appliquée au nom, au résumé et aux contacts.
 */
export function groupeSourcing(ctx, q = "") {
  const S = ctx.S, nrm = (s) => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
  const tous = (S.items || []).filter(aTrier);
  if (!tous.length) return "";
  const list = (q ? tous.filter((p) => nrm([p.nom, p.resume, p.voie, ...(p.contacts || []).map((id) => S.cn[id] || "")].join(" ")).includes(nrm(q))) : tous).sort(ordre);
  const ferme = replie();
  return `<section class="so-grp" aria-label="Pistes du sourcing à trier">
    <button class="so-h" type="button" data-soplie aria-expanded="${!ferme}"><span class="so-ic" aria-hidden="true">🤖</span><span class="so-t">Sourcing agent</span><span class="cnt">${list.length}${q && list.length !== tous.length ? ` sur ${tous.length}` : ""}</span><span class="so-sub">à trier, hors du pipe</span>${ic("chev", "ic-sm so-chev")}</button>
    ${ferme ? "" : `<div class="so-list">${list.map((p) => carte(ctx, p)).join("") || `<p class="empty">Aucune piste du sourcing avec cette recherche.</p>`}</div>`}
  </section>`;
}

function carte(ctx, p) {
  const S = ctx.S, busy = S.busy.has("so:" + p.id), plan = S.so?.plan === p.id;
  const cs = (p.contacts || []).map((id) => S.cn[id]).filter(Boolean);
  const dis = busy ? "disabled" : "";
  return `<article class="so-card" data-socard="${p.id}">
    <div class="so-top"><a class="so-n" href="#/pistes/${p.id}">${esc(String(p.nom).trim())}</a>
      ${p.scoreDur != null ? `<span class="chip so-dur" title="Score DUR">DUR ${esc(String(p.scoreDur))}/9</span>` : ""}${p.voie ? `<span class="chip so-voie">${esc(lab(p.voie))}</span>` : ""}</div>
    ${p.resume ? `<p class="so-res">${esc(p.resume)}</p>` : `<p class="so-res muted">Pas de résumé.</p>`}
    ${cs.length ? `<p class="so-cs small">${ic("users", "ic-sm")} ${esc(cs.slice(0, 3).join(", "))}${cs.length > 3 ? ` et ${cs.length - 3} autre${cs.length > 4 ? "s" : ""}` : ""}</p>` : ""}
    <div class="so-act">${plan ? "" : `<button class="btn sm pri" type="button" data-soret="${p.id}" ${dis}>${ic("check", "ic-sm")}Retenir</button>`}<button class="btn sm" type="button" data-soecart="${p.id}" ${dis}>${busy && !plan ? "Enregistrement…" : "Écarter"}</button></div>
    ${plan ? `<p class="small muted so-aide">Retenir crée la prochaine action dans TO DO et passe la piste à Prospect identifié.</p>${ctx.planForm(p.id, busy, "so", { go: "sogo", label: "Retenir", oblig: true })}<button class="lnk" type="button" data-sonon="${p.id}" ${dis}>Annuler</button>` : ""}
  </article>`;
}

const parId = (ctx, id) => (ctx.S.items || []).find((x) => x.id === id);
const nomDe = (p) => String(p?.nom || "Piste").trim();

/** Retenir : tâche TO DO, Status Prospect identifié, Trié le. Annuler remet les valeurs et met la tâche à la corbeille. */
async function retenir(ctx, id, nom, echeance) {
  const p = parId(ctx, id); if (!p) return;
  let r = null;
  await ctx.withBusy("so:" + id, async () => { r = await pistesApi.retenir(id, { nom, echeance }); });
  if (!r) return;
  ctx.S.so.plan = null; ctx.majPiste(id, r.piste);
  toastUndo(`${nomDe(p)} retenue. Prochaine action créée dans TO DO. Enregistré dans Notion.`, () =>
    ctx.withBusy("so:" + id, async () => {
      const a = await pistesApi.annulerRetenir(id, { tache: r.tache.id, avant: r.avant });
      ctx.majPiste(id, a.piste);
      toast(`${nomDe(p)} revient au sourcing. La tâche est à la corbeille.`);
    }));
}

/** Écarter : issue Perdu et Trié le, l'étape reste Sourcing agent. Annuler remet l'issue et la date d'avant. */
async function ecarter(ctx, id) {
  const p = parId(ctx, id); if (!p) return;
  const perdu = (ctx.S.issues || []).find((x) => lab(x) === "Perdu");
  if (!perdu) { toast("L'option « Perdu » de « Gagné/Perdu » est absente de Notion : geste indisponible.", "err"); return; }
  const avant = { "Gagné/Perdu": p.issue || null, "Trié le": p.trieLe || null };
  let ok = false;
  await ctx.withBusy("so:" + id, async () => { await ctx.update(id, { "Gagné/Perdu": perdu, "Trié le": today() }); ok = true; });
  if (!ok) return;
  toastUndo(`${nomDe(p)} écartée. Enregistré dans Notion.`, () =>
    ctx.withBusy("so:" + id, async () => { await ctx.update(id, avant); toast(`${nomDe(p)} revient au sourcing.`); }));
}

export function bindSourcing(root, ctx) {
  root.addEventListener("click", (e) => {
    if (!ctx.ici()) return;
    const S = ctx.S; S.so = S.so || { plan: null };
    if (e.target.closest("[data-soplie]")) { garder(!replie()); ctx.render(); return; }
    const r = e.target.closest("[data-soret]");
    if (r) { S.so.plan = r.dataset.soret; ctx.render(); setTimeout(() => root.querySelector(`#so-n-${CSS.escape(r.dataset.soret)}`)?.focus(), 0); return; }
    const n = e.target.closest("[data-sonon]");
    if (n) { S.so.plan = null; ctx.render(); return; }
    const x = e.target.closest("[data-soecart]");
    if (x) { ecarter(ctx, x.dataset.soecart); return; }
    const g = e.target.closest("[data-sogo]");
    if (g) {
      const id = g.dataset.sogo, f = g.closest("[data-plform]");
      const nom = f?.querySelector("[data-pln]")?.value.trim() || "", ech = f?.querySelector("[data-pld]")?.value || "";
      if (!nom) { toast("Donne un intitulé à la prochaine action.", "err"); f?.querySelector("[data-pln]")?.focus(); return; }
      if (!ech) { toast("Donne une échéance à la prochaine action.", "err"); f?.querySelector("[data-pld]")?.focus(); return; }
      retenir(ctx, id, nom, ech);
    }
  });
}
