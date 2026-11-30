// Éditeur des mails et livrables (30/11/2026, branche editeur-livrables-2026-11-30).
//
// Jean-Baptiste retouche lui-même un mail ou un livrable préparé par l'agent dans une tâche.
//   - Mail : l'éditeur part du brouillon tel qu'il est dans Gmail (corrections faites dans Gmail comprises). À, Cc
//     (adresses en jetons) et Objet modifiables, Depuis affiché pour l'alias P&C, corps dans une grande zone de texte
//     (correcteur du navigateur, français), signature hors de la zone. Enregistrer met à jour le même brouillon Gmail ;
//     Enregistrer et envoyer laisse ensuite 10 secondes pour Annuler l'envoi, comme Envoyer sur la carte.
//   - Livrable (compte rendu, note…) de la section Livrables : Markdown simple, aperçu à côté sur ordinateur, bouton
//     Aperçu sur téléphone. Enregistrer remplace dans Notion les blocs de ce livrable seulement, avec Annuler.
//   - Reformuler : sur la sélection, ou sur tout le texte sans sélection. Plus court, Plus clair, Plus chaleureux ou une
//     consigne libre. La proposition s'affiche en comparaison, rien n'est enregistré avant Enregistrer.
// Fermer avec des changements demande « Garder les changements ? ». Ctrl + S enregistre. Le texte en cours est gardé
// dans ce navigateur (brouillon local), effacé après enregistrement : un rechargement de la page le retrouve.
// Place : la fiche entière sur ordinateur (le panneau de droite de la fiche fait moins de 640 px), plein écran sur
// téléphone, au-dessus du clavier.
import { agentApi } from "./api.js";
import { esc, ic, toast, toastUndo } from "./ui.js";
import { mdInline } from "./agent.js";

const tel = () => window.matchMedia("(max-width: 900px)").matches;
const CLE = (k, id) => `cockpit.editeur.${k}.${id}`;
const CLE_OUVERT = "cockpit.editeur.ouvert";
const lireLocal = (k) => { try { return JSON.parse(localStorage.getItem(k) || "null"); } catch { return null; } };
const ecrireLocal = (k, v) => { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, JSON.stringify(v)); } catch { /* stockage indisponible */ } };
const EMAIL = /^[^@\s<>(),;:"[\]\\]+@[^@\s<>(),;:"[\]\\]+\.[^@\s<>(),;:"[\]\\]+$/;

/** État de l'éditeur ouvert (un seul à la fois). */
let E = null;

const instantane = (v) => JSON.stringify(E?.kind === "mail" ? { to: v.to, cc: v.cc, objet: v.objet, corps: v.corps } : { corps: v.corps });
const modifie = () => !!E && !E.chargement && !E.erreurOuverture && instantane(E.val) !== instantane(E.base);

// ---------------------------------------------------------------------------------------------
// Ouverture

/** Éditeur du mail : par sa carte (action) ou par la tâche (Brouillon Gmail). */
export function ouvrirMail(ref) { ouvrir({ kind: "mail", ref: { action: ref.action ?? null, tache: ref.tache ?? null } }); }
/** Éditeur d'un livrable de la section Livrables : tâche et un identifiant de bloc du livrable. */
export function ouvrirLivrable(ref) { ouvrir({ kind: "livrable", ref: { tache: ref.tache, blocs: ref.blocs || [ref.bloc], titre: ref.titre || null } }); }

async function ouvrir({ kind, ref }) {
  if (E && !(await fermer())) return;
  E = { kind, ref, chargement: true, val: { to: [], cc: [], objet: "", corps: "" }, base: null, srv: null, sel: [0, 0], prop: null, busy: "", err: "", apercu: false, local: null };
  ecrireLocal(CLE_OUVERT, { kind, ref, hash: location.hash });
  monter();
  try {
    if (kind === "mail") {
      const r = await agentApi.edition.mail(ref.action ? { action: ref.action } : { tache: ref.tache });
      const m = r.mail;
      E.srv = m; E.id = `${m.tache.id}.${m.brouillon.id}`;
      E.base = { to: m.to.slice(), cc: m.cc.slice(), objet: m.objet, corps: m.corps };
    } else {
      const r = await agentApi.edition.livrables(ref.tache);
      const ids = new Set((ref.blocs || []).map((x) => String(x).replace(/-/g, "")));
      // Par ses blocs ; sinon par sa première ligne (onglet Détail lu avant une modification faite dans Notion).
      const l = (r.livrables || []).find((x) => x.blocs.some((b) => ids.has(String(b).replace(/-/g, ""))))
        ?? (ref.titre ? (r.livrables || []).filter((x) => x.titre === ref.titre).at(-1) : null);
      if (!l) throw Object.assign(new Error("Livrable introuvable dans la section Livrables de la tâche (déplacé ou retiré dans Notion ?)."), { code: "livrable" });
      if (!l.modifiable) throw new Error(`Ce livrable ne se modifie pas ici : ${l.raison}.`);
      E.srv = { ...l, tache: ref.tache }; E.id = `${ref.tache}.${l.id}`;
      E.base = { corps: l.md };
    }
    E.val = JSON.parse(JSON.stringify(E.base));
    // Brouillon local : le texte en cours d'avant un rechargement revient, la version de Gmail ou de Notion reste la base.
    const loc = lireLocal(CLE(kind, E.id));
    if (loc?.val && instantane(loc.val) !== instantane(E.base)) {
      E.val = { ...E.val, ...loc.val };
      E.local = loc.base && loc.base !== instantane(E.base) ? "change" : "repris";
    }
  } catch (e) { E.erreurOuverture = e.message || "Ouverture impossible."; }
  E.chargement = false;
  monter();
  const ta = document.querySelector("#ed-t");
  if (ta && !tel()) { ta.focus({ preventScroll: true }); ta.setSelectionRange(0, 0); }
}

/** Garde le texte en cours dans ce navigateur (effacé après enregistrement ou abandon). */
let tGarde = null;
function garderLocal() {
  clearTimeout(tGarde);
  tGarde = setTimeout(() => { if (E?.id && E.base) ecrireLocal(CLE(E.kind, E.id), modifie() ? { val: E.val, base: instantane(E.base), le: new Date().toISOString() } : null); }, 250);
}

// ---------------------------------------------------------------------------------------------
// Rendu

function racine() {
  let el = document.querySelector("#ed");
  if (!el) {
    el = document.createElement("section");
    el.id = "ed"; el.className = "ed"; el.setAttribute("role", "dialog"); el.setAttribute("aria-modal", "true"); el.setAttribute("aria-labelledby", "ed-titre");
    document.body.append(el);
    brancher(el);
  }
  return el;
}

function monter() {
  const el = racine();
  el.hidden = false;
  document.body.classList.add("ed-on");
  el.classList.toggle("liv", E.kind === "livrable");
  el.innerHTML = htmlEditeur();
  const ta = el.querySelector("#ed-t");
  if (ta) { ta.value = E.val.corps; grandir(ta); }
  apercu();
  etat();
  placer();
}

const titre = () => E.kind === "mail" ? "Modifier le mail" : "Modifier le livrable";

function htmlEditeur() {
  const tete = `<header class="ed-h"><div class="ed-ht"><b id="ed-titre">${titre()}</b>${E.srv && E.kind === "mail" ? `<span class="chip">version ${esc(E.srv.version || 1)}</span>` : ""}<span class="ed-etat small muted" data-ed-etat aria-live="polite"></span></div>
    <button class="iconbtn" type="button" data-ed="fermer" aria-label="Fermer l'éditeur" title="Fermer">${ic("close")}</button></header>`;
  if (E.chargement) return `${tete}<div class="ed-b"><p class="empty">${E.kind === "mail" ? "Lecture du brouillon dans Gmail…" : "Lecture du livrable dans Notion…"}</p></div>`;
  if (E.erreurOuverture) return `${tete}<div class="ed-b"><div class="banner">${ic("alert", "ic-sm")}<span>${esc(E.erreurOuverture)}</span></div></div><footer class="ed-f"><button class="btn" type="button" data-ed="fermer">Fermer</button></footer>`;
  const s = E.srv;
  const local = E.local === "repris" ? `<div class="banner info ed-local">${ic("info", "ic-sm")}<span>Ton texte en cours, pas encore enregistré, a été retrouvé. <button class="lnk" type="button" data-ed="repartir">Repartir de ${E.kind === "mail" ? "Gmail" : "Notion"}</button></span></div>`
    : E.local === "change" ? `<div class="banner ed-local">${ic("alert", "ic-sm")}<span>Ton texte en cours a été retrouvé, mais ${E.kind === "mail" ? "le brouillon a changé dans Gmail" : "le livrable a changé dans Notion"} depuis. <button class="lnk" type="button" data-ed="repartir">Repartir de ${E.kind === "mail" ? "Gmail" : "Notion"}</button></span></div>` : "";
  const champs = E.kind === "mail" ? `<div class="ed-champs">
      ${s.alias ? `<p class="ed-de small">Depuis <b>${esc(s.de)}</b></p>` : ""}
      ${jetonsHTML("to", "À")}
      ${jetonsHTML("cc", "Cc")}
      <label class="ed-l" for="ed-objet">Objet</label>
      <div class="ed-v"><input id="ed-objet" class="ed-inp" type="text" maxlength="400" spellcheck="true" lang="fr" value="${esc(E.val.objet)}" ${s.enReponse ? `readonly aria-describedby="ed-objet-n"` : ""}>
        ${s.enReponse ? `<small id="ed-objet-n" class="muted">Réponse dans un fil, l'objet suit le message d'origine.</small>` : ""}</div>
    </div>` : `<p class="ed-livt small"><b>${esc(s.titre)}</b></p>`;
  const zone = `<div class="ed-zone">
      <label class="sr" for="ed-t">${E.kind === "mail" ? "Texte du mail" : "Texte du livrable, en Markdown simple"}</label>
      <textarea id="ed-t" class="ed-t" spellcheck="true" lang="fr" autocapitalize="sentences" ${E.kind === "livrable" ? `placeholder="Texte du livrable. ## pour un titre, - pour une puce, **gras**."` : ""}></textarea>
      ${E.kind === "mail" ? `<p class="ed-sig small">${s.signature ? "La signature est ajoutée par Gmail sous ce texte." : "Ce brouillon n'a pas de signature dans Gmail."}${s.citation ? " Le message cité de la réponse reste en dessous." : ""}</p>` : `<p class="ed-sig small">Titres, puces, **gras** et *italique*. Un titre devient une ligne en gras dans Notion.</p>`}
    </div>`;
  const ap = E.kind === "livrable" ? `<div class="ed-ap" data-ed-ap aria-label="Aperçu"></div>` : "";
  return `${tete}<div class="ed-b">${local}${champs}${barreHTML()}<div data-ed-prop></div>
      <div class="ed-corps${E.kind === "livrable" ? " avec-ap" : ""}${E.apercu ? " ap-on" : ""}">${zone}${ap}</div>
      <div data-ed-err></div></div>
    <footer class="ed-f">
      <button class="btn pri" type="button" data-ed="enregistrer">${ic("check", "ic-sm")}Enregistrer</button>
      ${E.kind === "mail" ? `<button class="btn" type="button" data-ed="envoyer">${ic("mail", "ic-sm")}Enregistrer et envoyer</button>` : ""}
      ${E.kind === "livrable" ? `<button class="btn ghost ed-apb" type="button" data-ed="apercu" aria-pressed="${E.apercu}">Aperçu</button>` : ""}
      <button class="btn ghost ed-fermer" type="button" data-ed="fermer">Fermer</button>
      ${tel() ? "" : `<span class="small muted ed-kbd">Ctrl + S pour enregistrer</span>`}
    </footer>`;
}

function jetonsHTML(champ, lab) {
  return `<span class="ed-l" id="ed-l-${champ}">${lab}</span>
    <div class="ed-v"><div class="ed-jetons" data-ed-jetons="${champ}" role="group" aria-labelledby="ed-l-${champ}">${jetons(champ)}
      <input class="ed-jin" data-ed-jin="${champ}" type="email" inputmode="email" autocomplete="email" autocapitalize="off" spellcheck="false" aria-label="Ajouter une adresse en ${lab}" placeholder="${E.val[champ].length ? "" : "Ajouter une adresse"}"></div>
      <small class="ed-jerr" data-ed-jerr="${champ}" aria-live="polite"></small></div>`;
}
const jetons = (champ) => E.val[champ].map((a, i) => `<span class="ed-tok">${esc(a)}<button type="button" data-ed-retirer="${champ}:${i}" aria-label="Retirer ${esc(a)}">${ic("close", "ic-sm")}</button></span>`).join("");

function barreHTML() {
  return `<div class="ed-ref" role="group" aria-label="Reformuler avec l'agent">
    <span class="ed-ref-l small" data-ed-refl>${libelleRef()}</span>
    <span class="ed-ref-c">
      <button class="chip" type="button" data-ed-ref="court">Plus court</button>
      <button class="chip" type="button" data-ed-ref="clair">Plus clair</button>
      <button class="chip" type="button" data-ed-ref="chaleureux">Plus chaleureux</button>
      <button class="chip ed-ref-autre" type="button" data-ed="consigne" aria-expanded="false">Autre consigne</button>
    </span>
    <form class="ed-ref-f" data-ed-refform><label class="sr" for="ed-consigne">Consigne libre</label>
      <input id="ed-consigne" class="ed-inp" type="text" maxlength="400" placeholder="Ou ta consigne, par exemple « plus direct »" lang="fr">
      <button class="btn sm" type="submit">Reformuler</button></form>
  </div>`;
}
const libelleRef = () => {
  const [a, z] = E.sel;
  return z > a ? `Reformuler la sélection (${z - a} caractère${z - a > 1 ? "s" : ""})` : E.kind === "mail" ? "Reformuler le mail entier" : "Reformuler tout le livrable";
};

function etat() {
  const el = document.querySelector("[data-ed-etat]");
  if (el) el.textContent = E.busy || (modifie() ? "Modifications non enregistrées" : E.chargement || E.erreurOuverture ? "" : E.kind === "mail" ? "À jour avec Gmail" : "À jour avec Notion");
  for (const b of document.querySelectorAll("#ed [data-ed='enregistrer'], #ed [data-ed='envoyer']")) b.disabled = !!E.busy;
  for (const b of document.querySelectorAll("#ed [data-ed-ref], #ed [data-ed-refform] button")) b.disabled = !!E.busy;
  const l = document.querySelector("[data-ed-refl]");
  if (l) l.textContent = E.busy === "L'agent reformule…" ? E.busy : libelleRef();
  const er = document.querySelector("[data-ed-err]");
  if (er) er.innerHTML = E.err ? `<div class="banner">${ic("alert", "ic-sm")}<span>${esc(E.err)}</span></div>` : "";
}

function grandir(ta) {
  const b = ta.closest(".ed-b"), top = b?.scrollTop ?? 0;
  ta.style.height = "auto";
  ta.style.height = Math.max(ta.scrollHeight + 2, tel() ? 220 : 320) + "px";
  if (b) b.scrollTop = top;
}

// ---------------------------------------------------------------------------------------------
// Aperçu du livrable (Markdown simple, même rendu que le fil Agent pour le texte en ligne)

export function mdApercu(md) {
  const out = [];
  let liste = null, para = [], cit = [];
  const fl = () => { if (liste) { out.push(liste === "ol" ? "</ol>" : "</ul>"); liste = null; } };
  const fp = () => { if (para.length) { out.push(`<p>${para.map(mdInline).join("<br>")}</p>`); para = []; } };
  const fc = () => { if (cit.length) { out.push(`<blockquote>${cit.map(mdInline).join("<br>")}</blockquote>`); cit = []; } };
  for (const l of String(md || "").replace(/\r\n?/g, "\n").split("\n")) {
    let m;
    if ((m = l.match(/^\s*>\s?(.*)$/))) { fp(); fl(); cit.push(m[1]); continue; }
    fc();
    if (!l.trim()) { fp(); fl(); continue; }
    if ((m = l.match(/^#{1,6}\s+(.+?)\s*#*$/))) { fp(); fl(); out.push(`<p class="ed-aph"><b>${mdInline(m[1].replace(/\*\*/g, ""))}</b></p>`); continue; }
    if ((m = l.match(/^\s*[-*•]\s+\[( |x|X)\]\s+(.*)$/))) { fp(); if (liste !== "todo") { fl(); out.push(`<ul class="todo">`); liste = "todo"; } out.push(`<li${m[1] !== " " ? ` class="done"` : ""}><span class="tdbox ${m[1] !== " " ? "on" : ""}">${m[1] !== " " ? "✓" : ""}</span><span>${mdInline(m[2])}</span></li>`); continue; }
    if ((m = l.match(/^\s*[-*•]\s+(.*)$/))) { fp(); if (liste !== "ul") { fl(); out.push("<ul>"); liste = "ul"; } out.push(`<li>${mdInline(m[1])}</li>`); continue; }
    if ((m = l.match(/^\s*\d+[.)]\s+(.*)$/))) { fp(); if (liste !== "ol") { fl(); out.push("<ol>"); liste = "ol"; } out.push(`<li>${mdInline(m[1])}</li>`); continue; }
    fl(); para.push(l);
  }
  fp(); fc(); fl();
  return out.join("") || `<p class="empty">Rien à afficher.</p>`;
}
let tAp = null;
function apercu() {
  const ap = document.querySelector("[data-ed-ap]");
  if (!ap) return;
  clearTimeout(tAp);
  tAp = setTimeout(() => { ap.innerHTML = `<div class="pgbody">${mdApercu(E.val.corps)}</div>`; }, 120);
}

// ---------------------------------------------------------------------------------------------
// Comparaison (Reformuler) : mots supprimés barrés, mots ajoutés soulignés.

export function comparer(a, b) {
  const A = String(a).split(/(\s+)/).filter((x) => x !== ""), B = String(b).split(/(\s+)/).filter((x) => x !== "");
  if (A.length * B.length > 400_000) return `<del>${esc(a)}</del> <ins>${esc(b)}</ins>`;
  const n = A.length, m = B.length;
  const L = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) L[i][j] = A[i] === B[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
  const out = [];
  let i = 0, j = 0, del = [], ins = [];
  const vider = () => { if (del.length) out.push(`<del>${esc(del.join(""))}</del>`); if (ins.length) out.push(`<ins>${esc(ins.join(""))}</ins>`); del = []; ins = []; };
  while (i < n && j < m) {
    if (A[i] === B[j]) { vider(); out.push(esc(A[i])); i++; j++; }
    else if (L[i + 1][j] >= L[i][j + 1]) del.push(A[i++]);
    else ins.push(B[j++]);
  }
  while (i < n) del.push(A[i++]);
  while (j < m) ins.push(B[j++]);
  vider();
  return out.join("");
}

function propHTML() {
  const p = E.prop;
  if (!p) return "";
  return `<div class="ed-prop" role="region" aria-label="Proposition de l'agent">
    <p class="small muted">${p.tout ? "Proposition pour tout le texte" : "Proposition pour la sélection"}, en comparaison. Rien n'est enregistré avant Enregistrer.</p>
    <div class="ed-cmp">${comparer(p.ancien, p.nouveau)}</div>
    <div class="ed-prop-f"><button class="btn sm pri" type="button" data-ed-prop="remplacer">${ic("check", "ic-sm")}Remplacer</button>
      <button class="btn sm ghost" type="button" data-ed-prop="garder">Garder l'ancien</button>
      <small class="muted">${esc(p.cout)}</small></div></div>`;
}
const peindreProp = () => { const el = document.querySelector("[data-ed-prop]"); if (el) el.innerHTML = propHTML(); };

async function reformuler(choix, consigne = "") {
  const ta = document.querySelector("#ed-t");
  if (!ta || E.busy) return;
  const v = ta.value;
  let [a, z] = E.sel;
  if (a > v.length || z > v.length) a = z = 0;
  const tout = !(z > a);
  if (tout) { a = 0; z = v.length; }
  const texte = v.slice(a, z);
  if (!texte.trim()) { E.err = "Rien à reformuler : écris d'abord le texte."; etat(); return; }
  E.busy = "L'agent reformule…"; E.err = ""; E.prop = null; peindreProp(); etat();
  try {
    const r = await agentApi.edition.reformuler({ texte, choix: consigne ? null : choix, consigne, tout, avant: tout ? "" : v.slice(Math.max(0, a - 600), a), apres: tout ? "" : v.slice(z, z + 600), genre: E.kind, tache: tacheId() });
    E.prop = { a, z, ancien: texte, nouveau: r.proposition, tout, cout: `${r.jetons} jetons · ${Number(r.cout_usd || 0).toFixed(3).replace(".", ",")} $` };
    window.dispatchEvent(new CustomEvent("cockpit:agent-cumul", { detail: { cumul: r.cumul, plafondUsd: r.plafondUsd } }));
  } catch (e) { E.err = e.code === "plafond" ? e.message : `Reformulation impossible : ${e.message}`; }
  E.busy = "";
  peindreProp(); etat();
  document.querySelector(".ed-prop")?.scrollIntoView({ block: "nearest" });
}

function appliquerProp(oui) {
  const p = E.prop, ta = document.querySelector("#ed-t");
  E.prop = null; peindreProp();
  if (!oui || !p || !ta) { ta?.focus({ preventScroll: true }); return; }
  if (ta.value.slice(p.a, p.z) !== p.ancien) { E.err = "Le texte a changé depuis la demande. Sélectionne de nouveau le passage."; etat(); return; }
  ta.focus({ preventScroll: true });
  ta.setSelectionRange(p.a, p.z);
  // setRangeText garde l'annulation du navigateur quand execCommand n'est pas disponible.
  if (!document.execCommand?.("insertText", false, p.nouveau) || ta.value.slice(p.a, p.a + p.nouveau.length) !== p.nouveau) {
    ta.value = ta.value.slice(0, p.a) + p.nouveau + ta.value.slice(p.z);
  }
  ta.setSelectionRange(p.a, p.a + p.nouveau.length);
  E.val.corps = ta.value; E.sel = [p.a, p.a + p.nouveau.length]; E.err = "";
  grandir(ta); apercu(); etat(); garderLocal();
}

const tacheId = () => E.kind === "mail" ? E.srv?.tache?.id : E.srv?.tache;

// ---------------------------------------------------------------------------------------------
// Jetons d'adresses

function ajouterAdresses(champ, brut) {
  const parts = String(brut || "").split(/[\s,;]+/).map((x) => x.replace(/^.*<([^>]+)>.*$/, "$1").trim().toLowerCase()).filter(Boolean);
  const mauvaises = [];
  for (const p of parts) {
    if (!EMAIL.test(p)) { mauvaises.push(p); continue; }
    if (!E.val[champ].includes(p)) E.val[champ].push(p);
  }
  peindreJetons(champ);
  const err = document.querySelector(`[data-ed-jerr="${champ}"]`);
  if (err) err.textContent = mauvaises.length ? `Adresse invalide, ${mauvaises.join(", ")}` : "";
  etat(); garderLocal();
  return mauvaises.join(" ");
}
function peindreJetons(champ) {
  const box = document.querySelector(`[data-ed-jetons="${champ}"]`);
  if (!box) return;
  for (const t of box.querySelectorAll(".ed-tok")) t.remove();
  box.insertAdjacentHTML("afterbegin", jetons(champ));
  const inp = box.querySelector("[data-ed-jin]");
  if (inp) inp.placeholder = E.val[champ].length ? "" : "Ajouter une adresse";
}

// ---------------------------------------------------------------------------------------------
// Enregistrer, envoyer, fermer

async function enregistrer({ envoyer = false } = {}) {
  if (!E || E.busy || E.chargement || E.erreurOuverture) return false;
  // Adresse en cours de saisie : ajoutée avant d'enregistrer.
  for (const inp of document.querySelectorAll("#ed [data-ed-jin]")) if (inp.value.trim()) inp.value = ajouterAdresses(inp.dataset.edJin, inp.value);
  if (document.querySelector("#ed [data-ed-jin]")?.value?.trim()) { E.err = "Une adresse est invalide, corrige-la avant d'enregistrer."; etat(); return false; }
  if (E.kind === "mail" && !E.val.to.length) { E.err = "Il faut au moins un destinataire dans À."; etat(); return false; }
  if (!E.val.corps.trim()) { E.err = "Le texte est vide."; etat(); return false; }
  if (!envoyer && !modifie()) { toast(E.kind === "mail" ? "Rien à enregistrer, le brouillon Gmail est à jour." : "Rien à enregistrer, le livrable est à jour."); return true; }
  E.busy = envoyer ? "Enregistrement puis envoi…" : "Enregistrement…"; E.err = ""; etat();
  try {
    if (E.kind === "mail") {
      const s = E.srv;
      const r = await agentApi.edition.enregistrerMail({ action: s.action, tache: s.tache.id, brouillon: s.brouillon.id, to: E.val.to, cc: E.val.cc, objet: E.val.objet, corps: E.val.corps, envoyer });
      ecrireLocal(CLE("mail", E.id), null);
      window.dispatchEvent(new CustomEvent("cockpit:mail-modifie", { detail: { fiche: r.fiche, fil: r.fil, info: r, action: r.action } }));
      window.dispatchEvent(new CustomEvent("cockpit:fiche-modifiee"));
      const v = r.action?.nouvelle?.version;
      E.busy = "";
      fermerSansQuestion();
      if (envoyer && r.action?.statut === "envoi_programme") compteARebours(r.action, r.fiche);
      else toast(`Mail enregistré dans Gmail${v ? `, version ${v}` : ""}${r.notes?.length ? `. Attention : ${r.notes.join(" ; ")}` : ""}`, r.notes?.length ? "err" : "");
    } else {
      const s = E.srv;
      const r = await agentApi.edition.enregistrerLivrable(s.tache, s.id, { md: E.val.corps, base: E.base.corps });
      ecrireLocal(CLE("livrable", E.id), null);
      window.dispatchEvent(new CustomEvent("cockpit:fiche-modifiee"));
      const rem = r.remplacement;
      E.busy = "";
      fermerSansQuestion();
      toastUndo("Livrable enregistré dans Notion", async () => {
        try { await agentApi.edition.annulerLivrable(s.tache, { anciens: rem.anciens, nouveaux: rem.nouveaux, journal: rem.journal }); toast("Livrable remis comme avant."); window.dispatchEvent(new CustomEvent("cockpit:fiche-modifiee")); }
        catch (e) { toast(e.message, "err"); }
      }, 12_000);
    }
    return true;
  } catch (e) {
    if (E) { E.busy = ""; E.err = e.message || "Enregistrement impossible."; etat(); }
    return false;
  }
}

/** Enregistrer et envoyer : 10 secondes pour Annuler l'envoi, puis le départ (comme Envoyer sur la carte). */
function compteARebours(action, fiche) {
  const fin = Date.parse(action.envoi_le || 0) || Date.now() + 10_000;
  let fini = false;
  const t = document.querySelector("#toast");
  toastUndo("", async () => {
    fini = true;
    try {
      const r = await agentApi.mail(action.id, "annuler-envoi");
      window.dispatchEvent(new CustomEvent("cockpit:mail-modifie", { detail: { fiche, fil: r.fil, info: r, action: r.mail, annule: action.id } }));
      toast("Envoi annulé, rien n'est parti. Le brouillon est à jour dans Gmail.");
    } catch (e) { toast(e.message, "err"); }
  }, Math.max(1000, fin - Date.now()));
  const maj = () => {
    if (fini || !t.classList.contains("undo")) return;
    const s = Math.max(0, Math.ceil((fin - Date.now()) / 1000));
    if (t.firstChild?.nodeType === 3) t.firstChild.textContent = `Mail enregistré, départ dans ${s} s `;
    if (s > 0) setTimeout(maj, 300);
  };
  t.insertBefore(document.createTextNode(""), t.firstChild);
  maj();
  // Le départ est demandé par le fil Agent (cockpit:mail-modifie), même si le fil n'est pas affiché.
}

/** Fermer : avec des changements, « Garder les changements ? ». Renvoie vrai si l'éditeur est fermé. */
function fermer() {
  if (!E) return Promise.resolve(true);
  if (!modifie()) { abandonner(); return Promise.resolve(true); }
  return new Promise((ok) => {
    const el = racine();
    el.querySelector(".ed-q")?.remove();
    el.insertAdjacentHTML("beforeend", `<div class="ed-q" role="alertdialog" aria-modal="true" aria-labelledby="ed-q-t"><div class="ed-q-in">
      <p id="ed-q-t"><b>Garder les changements ?</b></p><p class="small muted">${E.kind === "mail" ? "Le brouillon Gmail n'a pas encore ta version." : "Notion n'a pas encore ta version du livrable."}</p>
      <div class="ed-q-f"><button class="btn pri" type="button" data-q="enregistrer">Enregistrer</button><button class="btn" type="button" data-q="abandonner">Abandonner</button><button class="btn ghost" type="button" data-q="continuer">Continuer</button></div></div></div>`);
    const q = el.querySelector(".ed-q");
    q.querySelector("[data-q='enregistrer']").focus();
    q.addEventListener("click", async (e) => {
      const b = e.target.closest("[data-q]");
      if (!b) return;
      q.remove();
      if (b.dataset.q === "abandonner") { abandonner(); ok(true); }
      else if (b.dataset.q === "enregistrer") ok(await enregistrer());
      else { document.querySelector("#ed-t")?.focus({ preventScroll: true }); ok(false); }
    });
  });
}
function abandonner() { if (E?.id) ecrireLocal(CLE(E.kind, E.id), null); fermerSansQuestion(); }
function fermerSansQuestion() {
  ecrireLocal(CLE_OUVERT, null);
  E = null;
  const el = document.querySelector("#ed");
  if (el) { el.hidden = true; el.innerHTML = ""; }
  document.body.classList.remove("ed-on");
}
export const editeurOuvert = () => !!E;

// ---------------------------------------------------------------------------------------------
// Place : la fiche entière sur ordinateur, plein écran au-dessus du clavier sur téléphone.

function placer() {
  const el = document.querySelector("#ed");
  if (!el || el.hidden) return;
  const st = el.style;
  if (tel()) {
    const vv = window.visualViewport;
    st.left = "0px"; st.width = "100%";
    st.top = `${vv ? vv.offsetTop : 0}px`;
    st.height = `${vv ? vv.height : window.innerHeight}px`;
    el.classList.add("plein"); el.classList.remove("cadre");
    return;
  }
  el.classList.remove("plein");
  const side = document.querySelector("#drawer.on #dr-side");
  const dr = document.querySelector("#drawer.on");
  const r = side && side.offsetWidth >= 640 ? side.getBoundingClientRect() : dr ? dr.getBoundingClientRect() : null;
  if (r && r.width > 300) {
    st.left = `${r.left}px`; st.top = `${r.top}px`; st.width = `${r.width}px`; st.height = `${r.height}px`;
    el.classList.add("cadre");
  } else {
    const w = Math.min(900, window.innerWidth - 32), h = window.innerHeight - 32;
    st.left = `${(window.innerWidth - w) / 2}px`; st.top = "16px"; st.width = `${w}px`; st.height = `${h}px`;
    el.classList.add("cadre");
  }
}
window.addEventListener("resize", placer);
window.visualViewport?.addEventListener("resize", placer);
window.visualViewport?.addEventListener("scroll", placer);

// ---------------------------------------------------------------------------------------------
// Événements

function brancher(el) {
  el.addEventListener("click", (e) => {
    if (!E) return;
    const d = e.target.closest("[data-ed]");
    if (d) {
      const k = d.dataset.ed;
      if (k === "fermer") fermer();
      else if (k === "enregistrer") enregistrer();
      else if (k === "envoyer") enregistrer({ envoyer: true });
      else if (k === "apercu") { E.apercu = !E.apercu; el.querySelector(".ed-corps")?.classList.toggle("ap-on", E.apercu); d.setAttribute("aria-pressed", String(E.apercu)); apercu(); }
      else if (k === "consigne") { const r = el.querySelector(".ed-ref"); const on = !r.classList.contains("consigne-on"); r.classList.toggle("consigne-on", on); d.setAttribute("aria-expanded", String(on)); if (on) el.querySelector("#ed-consigne")?.focus(); }
      else if (k === "repartir") { E.val = JSON.parse(JSON.stringify(E.base)); E.local = null; ecrireLocal(CLE(E.kind, E.id), null); monter(); }
      return;
    }
    const rt = e.target.closest("[data-ed-retirer]");
    if (rt) { const [c, i] = rt.dataset.edRetirer.split(":"); E.val[c].splice(Number(i), 1); peindreJetons(c); etat(); garderLocal(); el.querySelector(`[data-ed-jin="${c}"]`)?.focus(); return; }
    const rf = e.target.closest("[data-ed-ref]");
    if (rf) { reformuler(rf.dataset.edRef); return; }
    const pr = e.target.closest("[data-ed-prop]");
    if (pr && pr.tagName === "BUTTON") { appliquerProp(pr.dataset.edProp === "remplacer"); return; }
    const jb = e.target.closest(".ed-jetons");
    if (jb && e.target === jb) jb.querySelector("[data-ed-jin]")?.focus();
  });
  // Un geste sur la barre Reformuler ne doit pas faire perdre la sélection du texte (iPhone compris).
  el.addEventListener("mousedown", (e) => { if (e.target.closest("[data-ed-ref]")) e.preventDefault(); });
  el.addEventListener("submit", (e) => {
    if (!e.target.closest("[data-ed-refform]")) return;
    e.preventDefault();
    const inp = el.querySelector("#ed-consigne");
    const c = inp?.value.trim();
    if (!c) { inp?.focus(); return; }
    reformuler(null, c);
  });
  el.addEventListener("input", (e) => {
    if (!E) return;
    if (e.target.id === "ed-t") {
      E.val.corps = e.target.value; grandir(e.target); apercu(); etat(); garderLocal(); noterSel(e.target);
      // Saisie en fin de texte : la ligne en cours reste visible (la zone grandit au lieu de défiler).
      if (e.target.selectionEnd >= e.target.value.length - 1) { const b = el.querySelector(".ed-b"); if (b) b.scrollTop = b.scrollHeight; }
    } else if (e.target.id === "ed-objet") { E.val.objet = e.target.value; etat(); garderLocal(); }
    else if (e.target.dataset.edJin && /[,;]\s*$/.test(e.target.value)) { e.target.value = ajouterAdresses(e.target.dataset.edJin, e.target.value); }
  });
  el.addEventListener("keydown", (e) => {
    if (!E) return;
    if ((e.ctrlKey || e.metaKey) && !e.altKey && (e.key === "s" || e.key === "S")) { e.preventDefault(); enregistrer(); return; }
    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); if (el.querySelector(".ed-q")) return; if (E.prop) { appliquerProp(false); return; } fermer(); return; }
    const jin = e.target.dataset?.edJin;
    if (jin && !e.isComposing) {
      if ((e.key === "Enter" || e.key === "Tab") && e.target.value.trim()) { e.preventDefault(); e.target.value = ajouterAdresses(jin, e.target.value); return; }
      if (e.key === "Enter") { e.preventDefault(); return; }
      if (e.key === "Backspace" && !e.target.value && E.val[jin].length) { E.val[jin].pop(); peindreJetons(jin); etat(); garderLocal(); }
    }
    if (e.target.id === "ed-objet" && e.key === "Enter") e.preventDefault();
  });
  el.addEventListener("focusout", (e) => { const jin = e.target.dataset?.edJin; if (jin && e.target.value.trim()) e.target.value = ajouterAdresses(jin, e.target.value); });
  el.addEventListener("paste", (e) => {
    const jin = e.target.dataset?.edJin;
    if (!jin) return;
    const t = e.clipboardData?.getData("text") || "";
    if (/[\s,;]/.test(t.trim())) { e.preventDefault(); e.target.value = ajouterAdresses(jin, e.target.value + " " + t); }
  });
  for (const ev of ["select", "keyup", "mouseup", "touchend"]) el.addEventListener(ev, (e) => { if (e.target.id === "ed-t") noterSel(e.target); });
}
// Sélection gardée même quand un bouton prend le focus (téléphone).
document.addEventListener("selectionchange", () => { const ta = document.activeElement; if (E && ta?.id === "ed-t") noterSel(ta); });
function noterSel(ta) {
  E.sel = [ta.selectionStart ?? 0, ta.selectionEnd ?? 0];
  const l = document.querySelector("[data-ed-refl]");
  if (l && !E.busy) l.textContent = libelleRef();
}

// Quitter la page avec un texte non enregistré : il est gardé dans ce navigateur, le navigateur demande confirmation.
window.addEventListener("beforeunload", (e) => {
  if (!modifie()) return;
  if (E?.id && E.base) ecrireLocal(CLE(E.kind, E.id), { val: E.val, base: instantane(E.base), le: new Date().toISOString() });
  e.preventDefault(); e.returnValue = "";
});

// Après un rechargement : l'éditeur ouvert sur cette adresse se rouvre, avec le texte en cours.
let repris = false;
window.addEventListener("cockpit:vue", () => {
  if (repris) return;
  repris = true;
  const o = lireLocal(CLE_OUVERT);
  if (!o?.kind || !o.ref) return;
  if (o.hash !== location.hash) { ecrireLocal(CLE_OUVERT, null); return; }
  setTimeout(() => { if (!E) ouvrir({ kind: o.kind, ref: o.ref }); }, 400);
});
