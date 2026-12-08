// Recherche globale (repris du POC) : contacts, tâches ouvertes et projets déjà lus par les vues, et pistes (lot 2).
// Depuis le 08/12/2026, les échanges du registre (mails, rendez-vous, LinkedIn) et du Journal de bord, cherchés par
// leur titre à la fonction pendant la frappe (lien vers leur fiche).
// 08/12/2026 : toujours visible en haut du menu de gauche sur ordinateur (Ctrl+K ou Cmd+K y met le focus, depuis
// n'importe quel écran ou fiche ; l'éditeur de livrable n'utilise que Ctrl+S). Sur téléphone, le menu de gauche est
// masqué : la loupe « Chercher » de la barre du bas ouvre le même champ en panneau haut, clavier ouvert.
import { projetsIndex, contactsApi } from "./api.js";
import { hrefLigne } from "./echanges.js";
import { contactIndex } from "./contacts.js";
import { taskIndex } from "./todo.js";
import { pisteIndex, lab as pisteLab } from "./pistes.js";
import { $, esc, ic, av, nrm, etatLabel, fd } from "./ui.js";

// Échanges : une lecture par texte cherché, gardée le temps de la session de recherche.
const ECH = new Map();
function echangesDe(q) {
  if (!ECH.has(q)) ECH.set(q, contactsApi.rechercheEchanges(q).then((r) => r.resultats || []).catch(() => null));
  return ECH.get(q);
}
const ICONE_ECH = { mail: "mail", rdv: "cal", linkedin: "in", journal: "note" };

let data = null, loading = null, box = null;
const MAC = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
const tel = () => window.matchMedia("(max-width: 900px)").matches;

/** Ouvre la recherche (panneau haut sur téléphone) et met le focus dans le champ. */
export function ouvrirRecherche() {
  if (!box) return;
  box.classList.add("open");
  const input = $("#gq", box);
  // Focus dans le même geste que le clic : le clavier du téléphone s'ouvre.
  input?.focus(); input?.select();
}
/** Ordinateur : la liste sort du menu de gauche (qui défile et la couperait), posée sous le champ, au-dessus de la fiche. */
function placer(input, res) {
  if (tel() || !box?.closest("#side")) { res.style.cssText = ""; return; }
  const r = input.getBoundingClientRect();
  Object.assign(res.style, { position: "fixed", left: `${Math.round(r.left)}px`, top: `${Math.round(r.bottom + 6)}px`, width: `${Math.min(440, window.innerWidth - r.left - 16)}px`, maxHeight: `${Math.max(200, window.innerHeight - r.bottom - 24)}px` });
}
function fermer() {
  if (!box) return;
  const r = $("#gres", box); if (r) r.hidden = true;
  box.classList.remove("open");
}

async function ensure() {
  if (data) return data;
  if (!loading) {
    loading = Promise.allSettled([contactIndex(), taskIndex(), projetsIndex(), pisteIndex()]).then(([c, t, p, pi]) => {
      data = { contacts: c.value || [], taches: t.value || [], projets: p.value || [], pistes: pi.value || [], partial: [c, t, p, pi].some((x) => x.status !== "fulfilled") };
      loading = null;
      return data;
    });
  }
  return loading;
}

export function mountSearch(el) {
  if (!el) return;
  box = el;
  data = null; ECH.clear(); // relu à chaque changement de vue pour rester à jour
  el.innerHTML = `${ic("search")}<label class="sr" for="gq">Rechercher un contact, une tâche, un projet, une piste, un échange</label>
    <input id="gq" type="search" placeholder="Rechercher" autocomplete="off" aria-keyshortcuts="${MAC ? "Meta+K" : "Control+K"}">
    <kbd class="s-kbd" aria-hidden="true">${MAC ? "⌘ K" : "Ctrl K"}</kbd>
    <button type="button" class="s-close" data-act="closesearch" aria-label="Fermer la recherche">${ic("close")}</button>
    <div class="sres" id="gres" hidden></div>`;
  const input = $("#gq", el), res = $("#gres", el);
  const paint = async () => {
    const q = nrm(input.value.trim());
    if (q.length < 2) { res.hidden = true; res.innerHTML = ""; return; }
    res.hidden = false;
    placer(input, res);
    if (!data) res.innerHTML = `<p class="small muted" style="padding:8px">Lecture depuis Notion…</p>`;
    const brut = input.value.trim();
    const [d, E] = await Promise.all([ensure(), new Promise((r) => setTimeout(r, 200)).then(() => nrm(input.value.trim()) === q ? echangesDe(brut) : null)]);
    if (nrm(input.value.trim()) !== q) return;
    const words = q.split(/\s+/);
    const hit = (s) => { const h = nrm(s); return words.every((w) => h.includes(w)); };
    const C = d.contacts.filter((c) => hit([c.nom, c.position, ...(c.typeOrg || [])].join(" "))).slice(0, 6);
    const T = d.taches.filter((t) => hit([t.nom, t.typeAction].join(" "))).slice(0, 6);
    const P = d.projets.filter((p) => hit(p.nom)).slice(0, 5);
    const PI = d.pistes.filter((p) => hit([p.nom, p.prochaine?.nom, p.noteLibre].join(" "))).slice(0, 5);
    const grp = (lab, items, fn) => items.length ? `<div class="sg">${lab}</div>${items.map(fn).join("")}` : "";
    const html = grp("Contacts", C, (c) => `<a href="#/contacts/${c.id}">${av(c)}<span>${esc(c.nom)}${c.position ? ` <span class="small muted">· ${esc(c.position)}</span>` : ""}</span></a>`)
      + grp("Tâches ouvertes", T, (t) => `<a href="#/todo/${t.id}"><span class="ifmt sm">${ic("todo", "ic-sm")}</span><span>${esc(t.nom)} <span class="small muted">· ${esc(etatLabel(t.etat))}</span></span></a>`)
      + grp("Projets", P, (p) => `<a href="#/projets/${p.id}"><span class="ifmt sm">${ic("folder", "ic-sm")}</span><span>${esc(p.nom)} <span class="small muted">· ${esc(p.etat || "")}</span></span></a>`)
      + grp("Pistes", PI, (p) => `<a href="#/pistes/${p.id}"><span class="ifmt sm">${ic("target", "ic-sm")}</span><span>${esc(p.nom)} <span class="small muted">· ${esc(pisteLab(p.etape))}</span></span></a>`)
      + grp("Échanges", (E || []).slice(0, 8), (x) => `<a href="${esc(hrefLigne({ fiche: { type: x.type, id: x.id } }))}"><span class="ifmt sm">${ic(ICONE_ECH[x.type] || "note", "ic-sm")}</span><span>${esc(x.titre)} <span class="small muted">· ${esc(x.canal || "")}${x.quand ? " · " + esc(fd(String(x.quand).slice(0, 10))) : ""}</span></span></a>`);
    res.innerHTML = (html || `<p class="small muted" style="padding:8px">Aucun résultat.</p>`)
      + (d.partial ? `<p class="small muted" style="padding:6px 8px">Une des bases n'a pas pu être lue, résultats incomplets.</p>` : "");
  };
  input.addEventListener("input", paint);
  input.addEventListener("focus", () => { ensure(); if (input.value.trim().length >= 2) paint(); });
  input.addEventListener("keydown", (e) => {
    if (e.key === "Escape") { input.value = ""; paint(); fermer(); input.blur(); e.stopPropagation(); }
    if (e.key === "Enter") { const a = res.querySelector("a"); if (a) { e.preventDefault(); location.hash = a.getAttribute("href"); } }
  });
  res.addEventListener("click", (e) => { if (e.target.closest("a")) { input.value = ""; fermer(); input.blur(); } });
}

// Fermeture au clic ailleurs ou sur la croix (téléphone), ouverture par la loupe de la barre du bas.
document.addEventListener("click", (e) => {
  if (!box) return;
  if (e.target.closest('[data-act="opensearch"]')) { ouvrirRecherche(); return; }
  if (e.target.closest('[data-act="closesearch"]')) { const i = $("#gq", box); if (i) { i.value = ""; i.blur(); } fermer(); return; }
  if (!e.target.closest("#search")) fermer();
});

// Ctrl+K (Cmd+K sur Mac) : focus dans la recherche, depuis n'importe quel écran ou fiche.
document.addEventListener("keydown", (e) => {
  if (!box || e.altKey || e.shiftKey || !(e.ctrlKey || e.metaKey) || (e.key !== "k" && e.key !== "K")) return;
  e.preventDefault();
  if (tel()) ouvrirRecherche(); else { const i = $("#gq", box); i?.focus(); i?.select(); }
});
