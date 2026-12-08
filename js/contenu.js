// Compte rendu d'un échange (26/11/2026) : corps de la page Notion, rendu comme dans l'artefact
// « Pilotage RoseauSI » (mdToHtml, classe pgbody) : titres, listes, gras, liens, tableaux simples.
// Les blocs arrivent simplifiés de la fonction journal (GET /journal/:id/contenu) ; tout texte est échappé ici.
// Les bascules (transcript) et les sous-pages se lisent quand on les ouvre (GET /journal/:id/contenu/:bloc).
// 26/11/2026 : réutilisé pour l'onglet Mémoire de la fiche contact (GET /contacts/:id/memoire), via `src`.
// 30/11/2026 : et pour l'onglet Détail de la fiche tâche (GET /todo/:id/detail).
// 08/12/2026 : onglet « Détail » de la tâche, du contact, de la piste et de l'échange, modifiable au clic (option
// `edit` de contenuHTML) : paragraphe, titre, puce, liste numérotée ou case à cocher de texte simple, ouvert sur place,
// Entrée ou Enregistrer écrit dans Notion, Échap ou Annuler referme ; « + Ajouter une ligne » en fin de section et de
// page ; message avec Annuler ; refus « Ce passage a changé dans Notion » et relecture. Mentions, liens, couleurs,
// tableaux, bascules, sous-pages, colonnes et blocs synchronisés restent en lecture (_shared/contenu_edition.ts).
import { journalApi, contactsApi, todoApi, pistesApi, detailApi } from "./api.js";
import { esc, ic, toast, toastUndo } from "./ui.js";
import { ajusterAuto } from "./hauteur.js";

const ROUTE = { contacts: "contacts", todo: "todo", projets: "projets", pistes: "pistes", journal: "journal" };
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

// ---- Édition au clic (08/12/2026) ----
const EDITABLES = new Set(["paragraph", "titre", "bulleted_list_item", "numbered_list_item", "to_do"]);
/** Texte simple : ni mention, ni lien, ni couleur (le serveur refait la même vérification sur le bloc Notion). */
const simple = (r) => (r || []).every((s) => !s.page && !s.href && !s.m && !s.k);
const modifiable = (b, ctx) => !!(ctx.edit && b.id && EDITABLES.has(b.t) && (b.t !== "titre" || (b.niveau || 2) <= 3) && simple(b.r));
/** Texte brut exact du bloc (comparé par le serveur au texte actuel dans Notion). */
const brut = (r) => (r || []).map((s) => s.x).join("");
/** Segments → Markdown simple : **gras**, *italique*, __souligné__, ~~barré~~, `code` (même règle que le serveur). */
function segEnMd(s) {
  let t = s.c ? s.x.replace(/`/g, "") : s.x.replace(/[\\*`]/g, (c) => "\\" + c).replace(/__/g, "\\_\\_").replace(/~~/g, "\\~\\~");
  if (!t) return "";
  if (s.c) t = "`" + t + "`";
  if (s.s) t = `~~${t}~~`;
  if (s.u) t = `__${t}__`;
  if (s.i) t = `*${t}*`;
  if (s.b) t = `**${t}**`;
  return t;
}
export const segsEnMd = (r) => (r || []).map(segEnMd).join("");

let EDIT = null;           // { src, entree, bloc | ajout, md, md0, avant, titre, busy }
const DOCS = new Map();    // entrée → contenu affiché en mode édition (modifié sur place après chaque écriture)
const VUES = {};           // src → { redessiner, relire }
const EN_VOL = new Set();  // cases en cours d'écriture

const sale = () => !!EDIT && EDIT.md !== EDIT.md0;
const editeurHTML = (titre = false) => `<div class="ped${titre ? " ped-titre" : ""}" data-eform>
  <label class="sr" for="ped-x">${EDIT.ajout ? "Nouvelle ligne" : "Modifier le passage"}</label>
  <textarea id="ped-x" class="ped-x" data-etxt rows="1" spellcheck="true" enterkeyhint="done" ${EDIT.busy ? "disabled" : ""} placeholder="${EDIT.ajout ? "Nouvelle ligne" : ""}">${esc(EDIT.md)}</textarea>
  <div class="ped-b"><button type="button" class="btn sm pri" data-esave ${EDIT.busy ? "disabled" : ""}>${EDIT.busy ? "Enregistrement…" : "Enregistrer"}</button><button type="button" class="btn sm" data-eannul ${EDIT.busy ? "disabled" : ""}>Annuler</button><span class="small muted ped-h">Entrée enregistre, Maj+Entrée va à la ligne, Échap annule</span></div></div>`;
const enEdition = (b, ctx) => EDIT && !EDIT.ajout && EDIT.entree === ctx.entree && EDIT.bloc === b.id;
const attrs = (b) => ` data-ebloc="${esc(b.id)}" tabindex="0" title="Cliquer pour modifier"`;

function ajoutHTML(apres, ctx) {
  const cle = apres || "fin";
  if (EDIT?.ajout === cle && EDIT.entree === ctx.entree) return editeurHTML();
  return `<p class="ped-add"><button type="button" class="lnk ped-plus" data-eajout="${esc(cle)}">+ Ajouter une ligne</button></p>`;
}

function blocsHTML(blocs, ctx) {
  const out = [];
  let liste = null;
  const fermer = () => { if (liste) { out.push(liste === "ol" ? "</ol>" : "</ul>"); liste = null; } };
  const sous = { ...ctx, haut: false };
  (blocs || []).forEach((b, i) => {
    // Fin de section (titre de niveau 1 ou 2) : « + Ajouter une ligne » après le dernier bloc de la section.
    if (ctx.haut && b.t === "titre" && (b.niveau || 2) <= 2 && i > 0 && blocs[i - 1].id) { fermer(); out.push(ajoutHTML(blocs[i - 1].id, ctx)); }
    const l = LISTES[b.t];
    if (l) {
      if (liste !== l) { fermer(); out.push(l === "ol" ? "<ol>" : l === "todo" ? `<ul class="todo">` : "<ul>"); liste = l; }
      const ok = modifiable(b, ctx);
      const box = l !== "todo" ? ""
        : ok ? `<button type="button" class="tdbox ped-coche ${b.coche ? "on" : ""}" data-ecoche="${esc(b.id)}" aria-pressed="${b.coche ? "true" : "false"}" aria-label="${b.coche ? "Décocher" : "Cocher"} : ${esc(brut(b.r).slice(0, 80))}" ${EN_VOL.has(b.id) ? "disabled" : ""}>${b.coche ? "✓" : ""}</button>`
        : `<span class="tdbox ${b.coche ? "on" : ""}" role="img" aria-label="${b.coche ? "Fait" : "À faire"}">${b.coche ? "✓" : ""}</span>`;
      const corps = ok && enEdition(b, ctx) ? `<div class="ped-li">${editeurHTML()}</div>` : `<span${ok ? ` class="ped-ok"${attrs(b)}` : ""}>${rt(b.r, ctx.fiches)}</span>`;
      out.push(`<li${b.coche ? ` class="done"` : ""}>${box}${corps}${b.enfants?.length ? blocsHTML(b.enfants, sous) : ""}</li>`);
      return;
    }
    fermer();
    out.push(bloc(b, ctx));
  });
  fermer();
  if (ctx.haut && ctx.fin) out.push(ajoutHTML(null, ctx));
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
  // Enfants : modifiables sous un paragraphe (comme sous une puce), en lecture dans tout autre bloc.
  const kids = b.enfants?.length ? blocsHTML(b.enfants, { ...ctx, haut: false, edit: ctx.edit && b.t === "paragraph" }) : "";
  const ok = modifiable(b, ctx);
  if (ok && enEdition(b, ctx)) return editeurHTML(b.t === "titre") + kids;
  switch (b.t) {
    case "paragraph": { const h = rt(b.r, ctx.fiches); return h || kids ? `<p${ok && h ? ` class="ped-ok"${attrs(b)}` : ""}>${h}</p>${kids}` : ""; }
    case "titre": return `<h4 class="n${b.niveau || 2}${ok ? " ped-ok" : ""}"${ok ? attrs(b) : ""}>${rt(b.r, ctx.fiches)}</h4>`;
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
 * @param {{entree:string, url:string, erreur?:string}} o
 */
export function contenuHTML(c, o) {
  if (o.erreur) return `<div class="pgbody"><p class="empty">${esc(o.erreur)}</p></div>`;
  if (!c) return `<div class="pgbody"><p class="empty">Chargement depuis Notion…</p></div>`;
  const src = o.src || "journal";
  // Édition (08/12/2026) : jamais quand le corps est lu dans des sous-pages (les blocs sont ceux d'une autre page).
  const edit = !!o.edit && !c.suivies?.length && Array.isArray(c.blocs);
  if (edit) { DOCS.set(o.entree, c); if (EDIT?.entree === o.entree) setTimeout(focusEditeur, 0); }
  else if (EDIT?.entree === o.entree && !o.partiel) EDIT = null;
  const ctx = { entree: o.entree, url: o.url, fiches: c.fiches || {}, apres: o.apres || null, edit, haut: edit, fin: edit && !c.tronque };
  const attr = `data-pgentree="${esc(o.entree)}" data-pgsrc="${esc(src)}"${edit ? " data-pgedit" : ""}`;
  if (c.vide) return `<div class="pgbody" ${attr}><p class="empty">${esc(o.vide || "Pas de compte rendu dans Notion.")}</p>${ctx.fin ? ajoutHTML(null, ctx) : ""}</div>`;
  return `<div class="pgbody" ${attr}>${blocsHTML(c.blocs, ctx)}${c.tronque ? suite(ctx) : ""}</div>`;
}

const LIRE_BLOC = {
  journal: (e, b) => journalApi.bloc(e, b), contacts: (e, b) => contactsApi.memoireBloc(e, b), todo: (e, b) => todoApi.detailBloc(e, b),
  pistes: (e, b) => pistesApi.detailBloc(e, b),
};

// ---- Édition : recherche du bloc, écriture, Annuler ----

/** Bloc `id` dans le contenu (et la liste qui le contient). */
function trouver(blocs, id) {
  for (let i = 0; i < (blocs || []).length; i++) {
    const b = blocs[i];
    if (b.id === id) return { b, liste: blocs, i };
    const k = trouver(b.enfants, id);
    if (k) return k;
  }
  return null;
}
const blocDe = (entree, id) => trouver(DOCS.get(entree)?.blocs, id)?.b ?? null;
const vue = (src) => VUES[src] || { redessiner: () => {}, relire: () => {} };
const redessiner = (src) => vue(src).redessiner();
/** Conflit ou bloc disparu : message, puis la vue relit le corps dans Notion. */
function relire(src, entree, e) {
  if (EDIT?.entree === entree) EDIT = null;
  toast(e.message || "Ce passage a changé dans Notion, je relis la page.", "err");
  oublierBlocs(entree);
  vue(src).relire(entree);
}
const conflit = (e) => e?.status === 409 || e?.status === 404 || e?.code === "change" || e?.code === "bloc_absent";

function ouvrir(src, entree, bloc) {
  const b = blocDe(entree, bloc);
  if (!b) return;
  if (sale() && !(EDIT.entree === entree && EDIT.bloc === bloc)) { toast("Enregistre ou annule d'abord le passage en cours."); focusEditeur(true); return; }
  const md = segsEnMd(b.r);
  EDIT = { src, entree, bloc, md, md0: md, avant: brut(b.r), titre: b.t === "titre", busy: false, sel: null };
  redessiner(src);
}
function ouvrirAjout(src, entree, cle) {
  if (sale()) { toast("Enregistre ou annule d'abord le passage en cours."); focusEditeur(true); return; }
  EDIT = { src, entree, ajout: cle, md: "", md0: "", busy: false, sel: null };
  redessiner(src);
}
function fermerEditeur() { const src = EDIT?.src; EDIT = null; if (src) redessiner(src); }

async function enregistrer() {
  const E = EDIT;
  if (!E || E.busy) return;
  const md = E.titre ? E.md.replace(/\s*\n\s*/g, " ") : E.md;
  if (E.ajout ? !md.trim() : md === E.md0) { fermerEditeur(); return; }
  E.busy = true; redessiner(E.src);
  const { src, entree } = E;
  try {
    if (E.ajout) {
      const r = await detailApi.ligne(src, entree, { apres: E.ajout === "fin" ? null : E.ajout, texte: md });
      const doc = DOCS.get(entree);
      if (doc) {
        const nb = { t: "paragraph", id: r.bloc, r: r.r };
        const i = r.apres ? doc.blocs.findIndex((x) => x.id === r.apres) : -1;
        if (i >= 0) doc.blocs.splice(i + 1, 0, nb); else doc.blocs.push(nb);
        doc.vide = false;
      }
      if (EDIT === E) EDIT = null;
      redessiner(src);
      toastUndo("Ligne ajoutée dans Notion.", () => retirerAjout(src, entree, r));
    } else {
      const r = await detailApi.modifier(src, entree, E.bloc, { avant: E.avant, apres: md });
      const b = blocDe(entree, E.bloc);
      if (b) b.r = r.r;
      if (EDIT === E) EDIT = null;
      redessiner(src);
      toastUndo("Enregistré dans Notion.", () => annulerModif(src, entree, r));
    }
  } catch (e) {
    if (conflit(e)) { relire(src, entree, e); return; }
    E.busy = false;
    toast(e.message || "Notion n'a pas répondu, rien n'a changé.", "err");
    redessiner(src);
  }
}

async function annulerModif(src, entree, r) {
  try {
    const x = await detailApi.annuler(src, entree, { bloc: r.bloc, apres: r.apres, riche: r.riche_avant, coche_avant: r.coche_avant, coche_apres: r.coche_apres });
    const b = blocDe(entree, r.bloc);
    if (b) { b.r = x.r; if (typeof x.coche === "boolean") b.coche = x.coche; }
    redessiner(src);
    toast(r.coche_avant !== r.coche_apres && r.avant === r.apres ? "Case remise comme avant dans Notion." : "Texte d'avant remis dans Notion.");
  } catch (e) { if (conflit(e)) relire(src, entree, e); else toast(e.message, "err"); }
}
async function retirerAjout(src, entree, r) {
  try {
    await detailApi.annuler(src, entree, { retirer: r.bloc, texte: r.texte });
    const k = trouver(DOCS.get(entree)?.blocs, r.bloc);
    if (k) k.liste.splice(k.i, 1);
    redessiner(src);
    toast("Ligne retirée (corbeille de Notion).");
  } catch (e) { if (conflit(e)) relire(src, entree, e); else toast(e.message, "err"); }
}

async function cocher(src, entree, id) {
  const b = blocDe(entree, id);
  if (!b || EN_VOL.has(id)) return;
  const avant = !!b.coche;
  b.coche = !avant; EN_VOL.add(id); redessiner(src);
  try {
    const r = await detailApi.modifier(src, entree, id, { avant: brut(b.r), coche: !avant });
    EN_VOL.delete(id);
    if (typeof r.coche === "boolean") b.coche = r.coche;
    redessiner(src);
    toastUndo(b.coche ? "Case cochée dans Notion." : "Case décochée dans Notion.", () => annulerModif(src, entree, r));
  } catch (e) {
    EN_VOL.delete(id); b.coche = avant;
    if (conflit(e)) { relire(src, entree, e); return; }
    toast(e.message, "err"); redessiner(src);
  }
}

/** Boutons visibles même clavier ouvert (téléphone) : la fiche défile juste ce qu'il faut. */
function voirBoutons() {
  const b = document.querySelector("[data-eform] .ped-b");
  if (!b) return;
  const vv = window.visualViewport, bas = vv ? vv.offsetTop + vv.height : window.innerHeight;
  const r = b.getBoundingClientRect();
  if (r.bottom > bas - 8 || r.top < 0) b.scrollIntoView({ block: "nearest" });
  const r2 = b.getBoundingClientRect();
  if (r2.bottom > bas - 8) { let el = b.parentElement; while (el && el.scrollHeight <= el.clientHeight) el = el.parentElement; if (el) el.scrollTop += r2.bottom - bas + 12; }
}
window.visualViewport?.addEventListener("resize", () => { if (EDIT) voirBoutons(); });

function focusEditeur(forcer = false) {
  const ta = document.querySelector("textarea[data-etxt]");
  if (!ta) return;
  ajusterAuto(ta); // hauteur qui suit le texte, plafond commun du cockpit (hauteur.js)
  const a = document.activeElement;
  if (a === ta) return;
  if (!forcer && a && a !== document.body && a.isConnected && !a.closest?.("[data-ebloc], [data-eajout], .pgbody")) return;
  if (ta.disabled) return;
  ta.focus({ preventScroll: true });
  const n = EDIT?.sel ?? ta.value.length;
  try { ta.setSelectionRange(n, n); } catch { /* */ }
  voirBoutons();
}

/** Ouverture d'une bascule ou d'une sous-page : lecture à la demande, puis redessin par la vue. */
export function bindContenu(root, redessiner, src = "journal", { relire } = {}) {
  VUES[src] = { redessiner, relire: relire || (() => redessiner()) };
  const dansSrc = (el) => { const box = el?.closest?.("[data-pgedit]"); return box && (box.dataset.pgsrc || "journal") === src ? box : null; };
  root.addEventListener("click", (e) => {
    const t = e.target;
    const box = dansSrc(t);
    if (!box) return;
    const entree = box.dataset.pgentree;
    if (t.closest("[data-esave]")) { e.preventDefault(); enregistrer(); return; }
    if (t.closest("[data-eannul]")) { e.preventDefault(); if (!EDIT?.busy) fermerEditeur(); return; }
    const cc = t.closest("[data-ecoche]");
    if (cc) { e.preventDefault(); cocher(src, entree, cc.dataset.ecoche); return; }
    const aj = t.closest("[data-eajout]");
    if (aj) { e.preventDefault(); ouvrirAjout(src, entree, aj.dataset.eajout); return; }
    const bl = t.closest("[data-ebloc]");
    if (!bl || t.closest("a, button, textarea, input, summary")) return;
    if (String(window.getSelection?.() || "").trim()) return; // texte sélectionné pour être copié : pas d'édition
    ouvrir(src, entree, bl.dataset.ebloc);
  });
  root.addEventListener("keydown", (e) => {
    const t = e.target;
    if (!dansSrc(t)) return;
    if (t.matches?.("textarea[data-etxt]")) {
      if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); if (EDIT) EDIT.md = t.value; enregistrer(); }
      else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); if (!EDIT?.busy) fermerEditeur(); }
      return;
    }
    if ((e.key === "Enter" || e.key === " ") && t.matches?.("[data-ebloc]")) { e.preventDefault(); ouvrir(src, dansSrc(t).dataset.pgentree, t.dataset.ebloc); }
  });
  root.addEventListener("input", (e) => {
    const t = e.target;
    if (!t.matches?.("textarea[data-etxt]") || !dansSrc(t) || !EDIT) return;
    EDIT.md = t.value; EDIT.sel = t.selectionStart; // hauteur suivie par hauteur.js
  });
  root.addEventListener("focusin", (e) => { if (e.target.matches?.("textarea[data-etxt]") && dansSrc(e.target)) setTimeout(voirBoutons, 250); });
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
export function oublierBlocs(entree) { for (const k of [...LUS.keys()]) if (k.startsWith(entree + ":")) LUS.delete(k); if (EDIT?.entree === entree && !EDIT.busy) EDIT = null; }

/** Passage en cours de modification non enregistré (la vue peut prévenir avant de quitter l'onglet). */
export const editionEnCours = () => sale();
