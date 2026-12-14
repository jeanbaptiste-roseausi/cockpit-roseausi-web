// Compte rendu d'un échange (26/11/2026) : corps de la page Notion, rendu comme dans l'artefact
// « Pilotage RoseauSI » (mdToHtml, classe pgbody) : titres, listes, gras, liens, tableaux simples.
// Les blocs arrivent simplifiés de la fonction journal (GET /journal/:id/contenu) ; tout texte est échappé ici.
// Les bascules (transcript) et les sous-pages se lisent quand on les ouvre (GET /journal/:id/contenu/:bloc).
// 26/11/2026 : réutilisé pour l'onglet Mémoire de la fiche contact (GET /contacts/:id/memoire), via `src`.
// 30/11/2026 : et pour l'onglet Détail de la fiche tâche (GET /todo/:id/detail).
// 08/12/2026 : onglet « Détail » de la tâche, du contact, de la piste et de l'échange, modifiable (option `edit` de
// contenuHTML). Le même jour, l'édition au clic passage par passage est remplacée par un bouton « Éditer » en haut de
// l'onglet : tout le corps s'ouvre en Markdown (GET /<base>/:id/detail/markdown, une ligne par bloc, lignes protégées
// ⟦…⟧ pour ce qui se modifie dans Notion), Enregistrer ou un clic en dehors de la zone écrit les seules lignes
// changées (POST /<base>/:id/detail/markdown, _shared/contenu_markdown.ts), Échap referme sans enregistrer. Message
// avec Annuler (même enregistrement en sens inverse). Page changée dans Notion entre-temps ou ligne protégée touchée :
// rien n'est écrit, le texte reste ouvert avec la raison.
// 11/12/2026 : le même éditeur s'ouvre depuis l'onglet Synthèse de l'échange (boutonEditer, editionOuverte).
// 14/12/2026 : et depuis la section « Page Notion » de la fiche d'une activité (src « activites »).
import { journalApi, contactsApi, todoApi, pistesApi, detailApi, activitesApi } from "./api.js";
import { esc, ic, toast, toastUndo } from "./ui.js";
import { ajusterAuto } from "./hauteur.js";

const ROUTE = { contacts: "contacts", todo: "todo", projets: "projets", pistes: "pistes", journal: "journal", activites: "activites" };
const notionUrl = (id) => `https://www.notion.so/${String(id).replace(/-/g, "")}`;

// Blocs repliés déjà lus et ouverts, par entrée : la fiche se redessine sans les refermer.
const LUS = new Map();     // `${entree}:${bloc}` → { blocs, fiches } | { erreur }
const OUVERTS = new Set(); // `${entree}:${bloc}`
const EN_COURS = new Set();

function seg(s, fiches) {
  let t = esc(s.x).replace(/\n/g, "<br>");
  if (s.c) t = `<code>${t}</code>`;
  if (s.b) t = `<b>${t}</b>`;
  if (s.i) t = `<i>${t}</i>`;
  if (s.s) t = `<s>${t}</s>`;
  if (s.u) t = `<u>${t}</u>`;
  if (s.page) {
    const f = fiches?.[s.page];
    // Comme l'artefact : « [Terminé] Envoyer… » devient « Envoyer… » suivi d'une pastille.
    let lab = s.x, st = "";
    const m = lab.match(/^\s*\[([^\]]{2,20})\]\s*/);
    if (m) { lab = lab.slice(m[0].length); st = /termin/i.test(m[1]) ? ` <span class="stb done">faite</span>` : /annul/i.test(m[1]) ? ` <span class="stb">annulée</span>` : ""; }
    const inner = esc(lab || f?.titre || "Page");
    return f && ROUTE[f.base] ? `<a class="lnk" href="#/${ROUTE[f.base]}/${s.page}">${inner}</a>${st}` : `<a href="${esc(notionUrl(s.page))}" target="_blank" rel="noopener">${inner}</a>${st}`;
  }
  if (s.href) return `<a href="${esc(s.href)}" target="_blank" rel="noopener">${t}</a>`;
  return t;
}
const rt = (r, fiches) => (r || []).map((s) => seg(s, fiches)).join("");
/** Texte enrichi d'une ligne (segments simplifiés), pour Ma journée bâtie sur le brief (28/11/2026). */
export const segsHTML = rt;
const plain = (r) => (r || []).map((s) => s.x).join("").trim();

const LISTES = { bulleted_list_item: "ul", numbered_list_item: "ol", to_do: "todo" };

function blocsHTML(blocs, ctx) {
  const out = [];
  let liste = null;
  const fermer = () => { if (liste) { out.push(liste === "ol" ? "</ol>" : "</ul>"); liste = null; } };
  (blocs || []).forEach((b) => {
    const l = LISTES[b.t];
    if (l) {
      if (liste !== l) { fermer(); out.push(l === "ol" ? "<ol>" : l === "todo" ? `<ul class="todo">` : "<ul>"); liste = l; }
      const box = l === "todo" ? `<span class="tdbox ${b.coche ? "on" : ""}" role="img" aria-label="${b.coche ? "Fait" : "À faire"}">${b.coche ? "✓" : ""}</span>` : "";
      out.push(`<li${b.coche ? ` class="done"` : ""}>${box}<span>${rt(b.r, ctx.fiches)}</span>${b.enfants?.length ? blocsHTML(b.enfants, ctx) : ""}</li>`);
      return;
    }
    fermer();
    out.push(bloc(b, ctx));
  });
  fermer();
  return out.join("");
}

function enfantsDiffere(b, ctx) {
  const k = `${ctx.entree}:${b.page || b.id}`;
  const lu = LUS.get(k);
  if (!lu) return `<div class="pgkids" data-kids><p class="empty">Chargement depuis Notion…</p></div>`;
  if (lu.erreur) return `<div class="pgkids" data-kids><p class="empty">${esc(lu.erreur)}</p></div>`;
  return `<div class="pgkids" data-kids>${blocsHTML(lu.blocs, { ...ctx, fiches: { ...ctx.fiches, ...lu.fiches } }) || `<p class="empty">Vide.</p>`}${lu.tronque ? suite(ctx) : ""}</div>`;
}
const suite = (ctx) => `<p class="small muted">La suite est trop longue pour le cockpit, <a href="${esc(ctx.url)}" target="_blank" rel="noopener">à lire dans Notion</a>.</p>`;

function bloc(b, ctx) {
  // Éditeur (30/11/2026) : boutons posés après un bloc précis (livrables de la fiche tâche).
  const plus = b.id && ctx.apres?.[b.id] ? ctx.apres[b.id] : "";
  return blocSeul(b, ctx) + plus;
}
function blocSeul(b, ctx) {
  const kids = b.enfants?.length ? blocsHTML(b.enfants, ctx) : "";
  switch (b.t) {
    case "paragraph": { const h = rt(b.r, ctx.fiches); return h || kids ? `<p>${h}</p>${kids}` : ""; }
    case "titre": return `<h4 class="n${b.niveau || 2}">${rt(b.r, ctx.fiches)}</h4>`;
    case "quote": return `<blockquote>${rt(b.r, ctx.fiches)}${kids}</blockquote>`;
    case "callout": return `<div class="pgcallout">${b.icone ? `<span aria-hidden="true">${esc(b.icone)}</span>` : ""}<div>${rt(b.r, ctx.fiches)}${kids}</div></div>`;
    case "code": return `<pre><code>${esc(plain(b.r))}</code></pre>`;
    case "divider": return `<hr>`;
    case "groupe": return kids;
    case "table": return table(b, ctx);
    case "toggle": {
      const id = b.id, k = `${ctx.entree}:${id}`;
      const open = b.differe ? OUVERTS.has(k) : (b.ouvert && !OUVERTS.has(`ferme:${k}`)) || OUVERTS.has(k);
      const titre = rt(b.r, ctx.fiches) || "Détails";
      return `<details class="pgtg ${b.niveau ? "h" + b.niveau : ""}" data-bloc="${esc(id)}" ${b.differe ? "data-differe" : ""} ${open ? "open" : ""}><summary>${titre}</summary>${b.differe ? (open ? enfantsDiffere(b, ctx) : `<div class="pgkids" data-kids></div>`) : `<div class="pgkids">${kids}</div>`}</details>`;
    }
    case "page": {
      const k = `${ctx.entree}:${b.page}`, open = OUVERTS.has(k);
      const f = ctx.fiches?.[b.page];
      const lien = f && ROUTE[f.base] ? `<a class="lnk" href="#/${ROUTE[f.base]}/${b.page}">Ouvrir la fiche</a>` : `<a href="${esc(notionUrl(b.page))}" target="_blank" rel="noopener">Ouvrir dans Notion</a>`;
      return `<details class="pgsub" data-bloc="${esc(b.page)}" data-differe ${open ? "open" : ""}><summary>${ic("note", "ic-sm")}<span>${esc(b.titre || "Sous-page")}</span><small>Sous-page</small></summary>${open ? enfantsDiffere(b, ctx) : `<div class="pgkids" data-kids></div>`}<p class="small">${lien}</p></details>`;
    }
    case "sous_page": return `<div class="pgsec"><p class="small muted">${ic("note", "ic-sm")} Compte rendu lu dans la sous-page <a href="${esc(b.url)}" target="_blank" rel="noopener"><b>${esc(b.titre)}</b></a></p>${kids || `<p class="empty">Page vide.</p>`}</div>`;
    case "lien": return `<p><a href="${esc(b.url)}" target="_blank" rel="noopener">${ic("ext", "ic-sm")} ${esc(b.titre)}</a></p>`;
    case "fichier": return `<p class="small">📎 ${b.url ? `<a href="${esc(b.url)}" target="_blank" rel="noopener">${esc(b.nom)}</a>` : `${esc(b.nom)}, <a href="${esc(ctx.url)}" target="_blank" rel="noopener">à ouvrir dans Notion</a>`}</p>`;
    case "tronque": return suite(ctx);
    case "inconnu": return `<p class="small muted">Un bloc Notion (${esc(b.nom || "inconnu")}) ne se lit pas ici, <a href="${esc(ctx.url)}" target="_blank" rel="noopener">voir la page dans Notion</a>.</p>`;
    default: return kids;
  }
}

// Tableau simple. Sur téléphone, chaque ligne devient une carte (intitulé de colonne devant chaque cellule).
function table(b, ctx) {
  const rows = b.lignes || [];
  if (!rows.length) return "";
  const head = b.entete ? rows[0] : null, body = b.entete ? rows.slice(1) : rows;
  const labs = head ? head.map((c) => plain(c)) : [];
  return `<div class="pgtbl${head ? " stack" : ""}"><table>${head ? `<thead><tr>${head.map((c) => `<th>${rt(c, ctx.fiches)}</th>`).join("")}</tr></thead>` : ""}<tbody>${body.map((r) => `<tr>${r.map((c, i) => `<td${labs[i] ? ` data-l="${esc(labs[i])}"` : ""}>${rt(c, ctx.fiches)}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`;
}


/**
 * HTML du compte rendu.
 * @param {object|null} c réponse de GET /journal/:id/contenu (null : chargement)
 * @param {{entree:string, url:string, erreur?:string, edit?:boolean, src?:string}} o
 */
export function contenuHTML(c, o) {
  const src = o.src || "journal";
  const ouvert = !!o.edit && MD?.entree === o.entree && MD.src === src;
  const attr = `data-pgentree="${esc(o.entree)}" data-pgsrc="${esc(src)}"`;
  // Édition en Markdown ouverte : elle remplace la lecture, même pendant une relecture du corps.
  if (ouvert) { setTimeout(focusMd, 0); return `<div class="pgbody" ${attr} data-pgedit>${editeurMd()}</div>`; }
  if (o.erreur) return `<div class="pgbody"><p class="empty">${esc(o.erreur)}</p></div>`;
  if (!c) return `<div class="pgbody"><p class="empty">Chargement depuis Notion…</p></div>`;
  // Jamais quand le corps est lu dans des sous-pages (les blocs sont ceux d'une autre page).
  const edit = !!o.edit && !c.suivies?.length && Array.isArray(c.blocs);
  const ctx = { entree: o.entree, url: o.url, fiches: c.fiches || {}, apres: o.apres || null };
  const barre = edit ? BARRE : "";
  if (c.vide) return `<div class="pgbody" ${attr}${edit ? " data-pgedit" : ""}>${barre}<p class="empty">${esc(o.vide || "Pas de compte rendu dans Notion.")}</p></div>`;
  return `<div class="pgbody" ${attr}${edit ? " data-pgedit" : ""}>${barre}${blocsHTML(c.blocs, ctx)}${c.tronque ? suite(ctx) : ""}</div>`;
}


const BARRE = `<div class="pmd-bar"><button type="button" class="btn sm" data-pmdouvrir aria-label="Éditer le texte de la page en Markdown">${ic("pen", "ic-sm")}Éditer</button></div>`;

/** Édition en Markdown ouverte sur cette entrée (onglet Synthèse de l'échange, 11/12/2026). */
export const editionOuverte = (entree, src = "journal") => MD?.entree === entree && MD.src === src;

/**
 * Bouton « Éditer » seul, posé au-dessus d'un affichage qui n'est pas le corps brut (Synthèse de l'échange,
 * 11/12/2026). Mêmes règles que l'onglet Détail : rien tant que le corps n'est pas lu, rien s'il est lu dans des
 * sous-pages. Il ouvre le même éditeur que Détail (contenuHTML avec `edit`).
 */
export function boutonEditer(c, o) {
  if (!c || !Array.isArray(c.blocs) || c.suivies?.length) return "";
  return `<div class="pgbody pgedit-seul" data-pgentree="${esc(o.entree)}" data-pgsrc="${esc(o.src || "journal")}" data-pgedit>${BARRE}</div>`;
}

const LIRE_BLOC = {
  journal: (e, b) => journalApi.bloc(e, b), contacts: (e, b) => contactsApi.memoireBloc(e, b), todo: (e, b) => todoApi.detailBloc(e, b),
  pistes: (e, b) => pistesApi.detailBloc(e, b), activites: (e, b) => activitesApi.detailBloc(e, b),
};

// ---- Édition en Markdown (08/12/2026) ----

let MD = null; // { src, entree, md0, md, etat: "lecture" | "ouvert" | "envoi", erreur, conflit, bloque, sel, top }
const VUES = {}; // src → { redessiner, relire }
const vue = (src) => VUES[src] || { redessiner: () => {}, relire: () => {} };
const sale = () => !!MD && MD.etat !== "lecture" && MD.md !== MD.md0;

const AIDE = `<details class="pmd-aide"><summary>Aide Markdown</summary><ul class="small">
  <li><code># Titre</code>, <code>## Sous-titre</code>, <code>### Petit titre</code></li>
  <li><code>- puce</code>, <code>1. ligne numérotée</code>, <code>- [ ] case</code>, <code>- [x] case cochée</code>, <code>&gt; citation</code>, <code>---</code> séparateur</li>
  <li><code>**gras**</code>, <code>*italique*</code>, <code>__souligné__</code>, <code>~~barré~~</code>, <code>\`code\`</code></li>
  <li>Deux espaces en début de ligne : sous la ligne du dessus (puce imbriquée).</li>
  <li><code>\\</code> en fin de ligne : retour à la ligne dans le même paragraphe.</li>
  <li>Une ligne vide est un paragraphe vide. Une ligne effacée part à la corbeille de Notion.</li>
  <li>Les lignes <code>⟦…⟧</code> sont des blocs qui se modifient dans Notion (tableau, bascule, lien, mention…) : laisse-les telles quelles et à leur place.</li>
</ul></details>`;

function editeurMd() {
  const E = MD;
  if (E.etat === "lecture") return `<div class="pmd" data-pmd><p class="empty">Ouverture du texte depuis Notion…</p></div>`;
  const busy = E.etat === "envoi";
  const banniere = E.conflit
    ? `<div class="pmd-msg err" role="alert"><p>${esc(E.erreur)}</p><p><button type="button" class="btn sm" data-pmdrepartir>Copier mon texte et repartir de Notion</button></p></div>`
    : E.erreur ? `<div class="pmd-msg err" role="alert"><p>${esc(E.erreur)}</p></div>` : "";
  return `<div class="pmd" data-pmd>
  <div class="pmd-bar pmd-tete"><button type="button" class="btn sm pri" data-pmdsave ${busy ? "disabled" : ""}>${busy ? "Enregistrement…" : "Enregistrer"}</button><button type="button" class="btn sm" data-pmdfermer ${busy ? "disabled" : ""}>Fermer sans enregistrer</button><span class="small muted pmd-h">Un clic en dehors enregistre, Échap ferme sans enregistrer</span></div>
  ${banniere}
  <label class="sr" for="pmd-x">Texte de la page en Markdown</label>
  <textarea id="pmd-x" class="pmd-x" data-pmdtxt rows="8" spellcheck="true" autocapitalize="sentences" ${busy ? "readonly" : ""}>${esc(E.md)}</textarea>
  ${AIDE}</div>`;
}

/** Barre Enregistrer collée sous la barre d'onglets de la fiche (elle-même collée en haut, sur une ou deux lignes). */
function placerBarre() {
  const tete = document.querySelector("[data-pmd] .pmd-tete");
  if (!tete) return;
  let haut = 0;
  for (let p = tete.parentElement; p; p = p.parentElement) {
    const cs = getComputedStyle(p);
    if (/(auto|scroll)/.test(cs.overflowY)) {
      const nav = p.querySelector(".cnav");
      if (nav && getComputedStyle(nav).position === "sticky") haut = Math.max(0, nav.getBoundingClientRect().height + (parseFloat(getComputedStyle(nav).top) || 0));
      break;
    }
  }
  tete.style.top = `${Math.round(haut)}px`;
}
window.addEventListener("resize", placerBarre);

function focusMd() {
  const ta = document.querySelector("textarea[data-pmdtxt]");
  if (!ta || !MD) return;
  placerBarre();
  ajusterAuto(ta); // hauteur qui suit le texte, plafond commun du cockpit (hauteur.js)
  if (MD.top != null) ta.scrollTop = MD.top;
  if (document.activeElement === ta || MD.etat !== "ouvert" || !MD.focus) return;
  MD.focus = false;
  ta.focus({ preventScroll: true });
  const n = MD.sel ?? 0;
  try { ta.setSelectionRange(n, n); } catch { /* */ }
}

const redessinerMd = () => { if (MD) vue(MD.src).redessiner(); };

async function ouvrirMd(src, entree) {
  if (MD && MD.entree !== entree && sale()) { toast("Enregistre ou ferme d'abord le texte en cours.", "err"); return; }
  const E = MD = { src, entree, etat: "lecture", md0: "", md: "", erreur: "", conflit: false, bloque: false, sel: 0, top: 0, focus: true };
  redessinerMd();
  try {
    const r = await detailApi.markdown(src, entree);
    if (MD !== E) return;
    Object.assign(E, { etat: "ouvert", md0: r.md, md: r.md });
  } catch (e) {
    if (MD === E) MD = null;
    toast(e.message || "Notion n'a pas répondu, le texte ne s'ouvre pas.", "err");
  }
  vue(src).redessiner();
}

function fermerMd() {
  if (!MD || MD.etat === "envoi") return;
  const src = MD.src;
  MD = null;
  vue(src).redessiner();
}

const nb = (n, un, plusieurs) => `${n} ${n > 1 ? plusieurs : un}`;
const bilan = (r) => [r.modifiees && nb(r.modifiees, "modifiée", "modifiées"), r.ajoutees && nb(r.ajoutees, "ajoutée", "ajoutées"), r.retirees && nb(r.retirees, "retirée", "retirées")].filter(Boolean).join(", ");

async function enregistrerMd() {
  const E = MD;
  if (!E || E.etat !== "ouvert") return;
  if (E.md === E.md0) { fermerMd(); return; }
  E.etat = "envoi"; E.erreur = ""; E.conflit = false;
  redessinerMd();
  const { src, entree, md0 } = E;
  try {
    const r = await detailApi.enregistrer(src, entree, { avant: md0, md: E.md });
    if (MD === E) MD = null;
    vue(src).relire(entree);
    const n = r.modifiees + r.ajoutees + r.retirees;
    if (!n) { toast("Rien à changer dans Notion."); return; }
    toastUndo(`Enregistré dans Notion : ${bilan(r)}.`, () => annulerMd(src, entree, r.md, md0), 8000);
  } catch (e) {
    if (e?.code === "partiel") {
      if (MD === E) MD = null;
      toast(e.message, "err");
      vue(src).relire(entree);
      return;
    }
    E.etat = "ouvert"; E.bloque = true; E.focus = true;
    E.conflit = e?.status === 409 || e?.code === "change";
    E.erreur = e?.message || "Notion n'a pas répondu, rien n'a été enregistré.";
    if (MD === E) redessinerMd();
    else toast(E.erreur, "err");
  }
}

async function annulerMd(src, entree, apres, avant) {
  try {
    await detailApi.enregistrer(src, entree, { avant: apres, md: avant, annuler: true });
    toast("Texte d'avant remis dans Notion.");
  } catch (e) {
    toast(e?.status === 409 || e?.code === "change" ? "La page a changé dans Notion depuis, Annuler n'a rien écrit." : (e.message || "Notion n'a pas répondu, rien n'a changé."), "err");
  }
  vue(src).relire(entree);
}

/** Conflit : le brouillon part dans le presse-papiers, le texte de Notion est rouvert. */
async function repartirMd() {
  const E = MD;
  if (!E) return;
  let copie = false;
  try { await navigator.clipboard.writeText(E.md); copie = true; } catch { /* refusé */ }
  E.etat = "lecture"; redessinerMd();
  try {
    const r = await detailApi.markdown(E.src, E.entree);
    if (MD !== E) return;
    Object.assign(E, { etat: "ouvert", md0: r.md, md: r.md, erreur: "", conflit: false, bloque: false, sel: 0, top: 0, focus: true });
    toast(copie ? "Texte de Notion rouvert, le tien est dans le presse-papiers." : "Texte de Notion rouvert.");
  } catch (e) {
    if (MD === E) { E.etat = "ouvert"; E.erreur = e.message || "Notion n'a pas répondu."; }
  }
  redessinerMd();
}

// Clic en dehors de la zone : enregistre (sauf message de refus encore affiché, ou message Annuler).
document.addEventListener("click", (e) => {
  if (!MD || MD.etat !== "ouvert") return;
  const t = e.target;
  if (!(t instanceof Element) || !t.isConnected || t.closest("[data-pmd], #toast, [data-pmdouvrir]")) return;
  if (!document.querySelector("[data-pmd]")) return; // onglet déjà quitté : le texte reste ouvert pour le retour
  if (MD.md === MD.md0) { fermerMd(); return; }
  if (MD.bloque) return;
  enregistrerMd();
}, true);
window.addEventListener("beforeunload", (e) => { if (sale()) { e.preventDefault(); e.returnValue = ""; } });

/** Bouton Éditer, zone Markdown, bascules et sous-pages lues à la demande ; redessin par la vue. */
export function bindContenu(root, redessiner, src = "journal", { relire } = {}) {
  VUES[src] = { redessiner, relire: relire || (() => redessiner()) };
  const dansSrc = (el) => { const box = el?.closest?.("[data-pgedit]"); return box && (box.dataset.pgsrc || "journal") === src ? box : null; };
  root.addEventListener("click", (e) => {
    const t = e.target;
    const box = dansSrc(t);
    if (!box) return;
    if (t.closest("[data-pmdouvrir]")) { e.preventDefault(); ouvrirMd(src, box.dataset.pgentree); return; }
    if (t.closest("[data-pmdsave]")) { e.preventDefault(); enregistrerMd(); return; }
    if (t.closest("[data-pmdfermer]")) { e.preventDefault(); fermerMd(); return; }
    if (t.closest("[data-pmdrepartir]")) { e.preventDefault(); repartirMd(); }
  });
  root.addEventListener("keydown", (e) => {
    const t = e.target;
    if (!t.matches?.("textarea[data-pmdtxt]") || !dansSrc(t) || !MD) return;
    if (e.key === "Escape") {
      e.preventDefault(); e.stopPropagation();
      if (MD.etat === "envoi") return;
      if (sale() && !window.confirm("Fermer sans enregistrer tes changements ?")) return;
      fermerMd();
    } else if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); MD.md = t.value; enregistrerMd(); }
  });
  root.addEventListener("input", (e) => {
    const t = e.target;
    if (!t.matches?.("textarea[data-pmdtxt]") || !dansSrc(t) || !MD || MD.etat !== "ouvert") return;
    MD.md = t.value; MD.sel = t.selectionStart; MD.top = t.scrollTop; MD.bloque = false; // hauteur suivie par hauteur.js
  });
  root.addEventListener("scroll", (e) => { if (MD && e.target.matches?.("textarea[data-pmdtxt]")) { MD.top = e.target.scrollTop; MD.sel = e.target.selectionStart; } }, true);
  root.addEventListener("focusout", (e) => { if (MD && e.target.matches?.("textarea[data-pmdtxt]")) MD.sel = e.target.selectionStart; });
  root.addEventListener("toggle", async (e) => {
    const d = e.target;
    if (!(d instanceof HTMLDetailsElement) || !d.dataset.bloc) return;
    const box = d.closest("[data-pgentree]");
    const entree = box?.dataset.pgentree;
    if (!entree || (box.dataset.pgsrc || "journal") !== src) return;
    const k = `${entree}:${d.dataset.bloc}`;
    if (!("differe" in d.dataset)) { if (d.open) { OUVERTS.add(k); OUVERTS.delete(`ferme:${k}`); } else { OUVERTS.delete(k); OUVERTS.add(`ferme:${k}`); } return; }
    if (!d.open) { OUVERTS.delete(k); return; }
    OUVERTS.add(k);
    if ((LUS.has(k) && !LUS.get(k).erreur) || EN_COURS.has(k)) return;
    EN_COURS.add(k);
    const kids = d.querySelector(":scope > [data-kids]");
    if (kids) kids.innerHTML = `<p class="empty">Chargement depuis Notion…</p>`;
    try { const r = await LIRE_BLOC[src](entree, d.dataset.bloc); LUS.set(k, { blocs: r.blocs, fiches: r.fiches || {}, tronque: r.tronque }); }
    catch (err) { LUS.set(k, { erreur: err.message || "Notion n'a pas répondu." }); }
    finally { EN_COURS.delete(k); }
    redessiner();
  }, true);
}

/** Relecture forcée (bouton « Relire dans Notion ») : les blocs dépliés de l'entrée sont relus aussi. */
export function oublierBlocs(entree) { for (const k of [...LUS.keys()]) if (k.startsWith(entree + ":")) LUS.delete(k); if (MD?.entree === entree && !sale() && MD.etat === "ouvert") MD = null; }

/** Texte en cours de modification non enregistré (la vue peut prévenir avant de quitter l'onglet). */
export const editionEnCours = () => sale();
