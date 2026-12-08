// Écran Pistes en lignes (refonte Pistes, lot 1 du 04/12/2026). Le Parcours réseau est fondu dans Pistes, avec son
// ergonomie : une liste en lignes, personnes du parcours et pistes ensemble, une frise en deux temps (Réseau, puis
// Pistes), les sorties en trois groupes, le tri par étape ou par échéance, un bouton vers l'étape suivante et le menu
// « ⋯ » sur chaque ligne, « Annuler » 6 secondes après chaque changement.
// Les personnes viennent de GET /reseau et s'écrivent par la vue Réseau (parcGo, setParcours, formBox, exportés de
// reseau.js). Les pistes viennent de GET /pistes et s'écrivent par la fonction pistes (update de pistes.js, passé
// dans `ctx`). Cet affichage ne change aucun calcul de la fonction pistes (pondération, relances dues, Pilotage).
import { esc, ic, nrm, fd, toast, toastUndo, initials } from "./ui.js";
import { reseauEtat, parcGo, formBox, pLab, pCol, optOf, P_ACT, isPers, isOrg, orgsOf, byOf, setParcours } from "./reseau.js";
import { estSourcing, etapesPipe, aTrier, groupeSourcing } from "./sourcing.js";
import { hrefProchaine, repereActivite } from "./activites.js";

const lab = (v) => (v == null ? "" : String(v).replace(/^[^\p{L}\p{N}]+/u, "").trim());
const today = () => new Intl.DateTimeFormat("fr-CA", { timeZone: "Europe/Paris" }).format(new Date());
const RESEAU_TAGS = ["Réseau", "Réseau inbound"];
const estReseau = (p) => (p.tags || []).some((t) => RESEAU_TAGS.includes(lab(t)));

// Sorties en trois groupes (décision du 04/12/2026). « Opportunité créée » et « Hors parcours » ne sont pas sur la frise.
// p : valeur du parcours d'une personne ; i : issue d'une piste (« Gagné/Perdu »).
const SORTIES = [
  ["Sorties réussies", true, [["Relais", { p: "Relais" }, null], ["Gagnée", { i: "Gagné" }, "#1f7a5a"], ["Partenaire", { i: "Partenaire" }, "#2e8b6a"]]],
  ["En attente", false, [["Nurturing", { p: "Nurturing", i: "Nurturing" }, null], ["Pas maintenant", { i: "Pas maintenant" }, "#8a6a4a"], ["Pas de réponse", { i: "Pas de réponse" }, "#7a7a7a"]]],
  ["Closes", false, [["Sans suite", { p: "Pas pertinent" }, null], ["Perdue", { i: "Perdu" }, "#6f7776"]]],
];
const SORTIE_COL = Object.fromEntries(SORTIES.flatMap(([, , l]) => l.map(([n, w, col]) => [n, col || pCol(w.p)])));
const SORTIE_P = Object.fromEntries(SORTIES.flatMap(([, , l]) => l.filter(([, w]) => w.p).map(([n, w]) => [w.p, n])));
const SORTIE_I = Object.fromEntries(SORTIES.flatMap(([, , l]) => l.filter(([, w]) => w.i).map(([n, w]) => [w.i, n])));
const ISSUE_LAB = { "Gagné": "Gagnée", "Perdu": "Perdue" };

/**
 * Une piste est en cours si son issue est En cours ou vide et son Status n'est ni Gagné ni Sourcing agent. Une piste
 * du sourcing n'est pas encore dans le pipe (08/12/2026) : la personne liée garde sa ligne du parcours réseau.
 */
export const pisteEnCours = (p) => ["En cours", ""].includes(lab(p.issue)) && lab(p.etape) !== "Gagné" && !estSourcing(p);

// ---------------- Lien entre la personne et sa piste (lot 3, 04/12/2026) ----------------
// Tout se calcule depuis GET /reseau (champs `pistes` et `recommandePar` des contacts) et GET /pistes (champ `contacts`).
// Les deux relations sont les deux faces de la même relation Notion ; on prend leur union.

const nid = (id) => String(id || "").replace(/-/g, "").toLowerCase();
const gagnee = (p) => lab(p.issue) === "Gagné" || lab(p.etape) === "Gagné";

/**
 * Liens calculés : pistes de chaque personne, recommandeurs (« via ») de chaque piste, et ce que chaque recommandeur
 * a apporté (pistes en cours et gagnées via lui). `pistes` : GET /pistes ; `contacts` : GET /reseau.
 */
export function liens(pistes, contacts) {
  pistes = pistes || []; contacts = contacts || [];
  const P = new Map(pistes.map((p) => [nid(p.id), p])), Cx = new Map(contacts.map((c) => [nid(c.id), c]));
  const deC = new Map(); // personne -> Map(piste)
  const add = (cid, p) => { const k = nid(cid); if (!deC.has(k)) deC.set(k, new Map()); deC.get(k).set(nid(p.id), p); };
  for (const p of pistes) for (const cid of p.contacts || []) add(cid, p);
  for (const c of contacts) for (const pid of c.pistes || []) { const p = P.get(nid(pid)); if (p) add(c.id, p); }
  const contactsDe = new Map(); // piste -> [contacts]
  for (const [cid, m] of deC) for (const k of m.keys()) { const c = Cx.get(cid); if (c) { if (!contactsDe.has(k)) contactsDe.set(k, []); contactsDe.get(k).push(c); } }
  const viaCache = new Map();
  const via = (p) => {
    const k = nid(p.id); if (viaCache.has(k)) return viaCache.get(k);
    const seen = new Map();
    for (const c of contactsDe.get(k) || []) for (const r of byOf(c)) if (r.id && !seen.has(nid(r.id))) seen.set(nid(r.id), r);
    const out = [...seen.values()]; viaCache.set(k, out); return out;
  };
  const apports = new Map(); // recommandeur -> { c, enCours: Set, gagnees: Set }
  for (const p of pistes) {
    const enC = pisteEnCours(p), win = gagnee(p);
    if (!enC && !win) continue;
    for (const r of via(p)) {
      const k = nid(r.id); if (!apports.has(k)) apports.set(k, { c: r, enCours: new Set(), gagnees: new Set() });
      apports.get(k)[enC ? "enCours" : "gagnees"].add(nid(p.id));
    }
  }
  const pistesDe = (cid) => [...(deC.get(nid(cid))?.values() || [])];
  // Repère « Passage vers une piste » : une piste à l'étape Sourcing agent ne compte pas (08/12/2026).
  const sourcees = new Set(pistes.filter(estSourcing).map((p) => nid(p.id)));
  return {
    pistesDe, contact: (id) => Cx.get(nid(id)),
    enCoursDe: (cid) => pistesDe(cid).filter(pisteEnCours),
    aUnePiste: (c) => pistesDe(c.id).some((p) => !estSourcing(p)) || (c.pistes || []).some((id) => !sourcees.has(nid(id))),
    via,
    apportDe: (cid) => apports.get(nid(cid)) || { enCours: new Set(), gagnees: new Set() },
    apports: () => [...apports.values()],
  };
}
const liensDe = (ctx) => liens(ctx.S.items, reseauEtat().items);

/** Personnes d'une étape du temps Réseau qui ont au moins une piste en cours : elles n'ont plus de ligne à elles. */
export function doublons(ctx, L = liensDe(ctx)) {
  const R = reseauEtat(), act = P_ACT.map(optOf).filter(Boolean);
  if (!R.items || !ctx.S.items) return [];
  return R.items.filter((c) => isPers(c) && act.includes(c.parcours) && L.enCoursDe(c.id).length);
}

/** Recommandeurs d'une piste (hors « moi, réseau perso »), pour la fiche piste. Vide tant que le réseau n'est pas lu. */
export const viaDe = (ctx, p) => (reseauEtat().items ? liensDe(ctx).via(p) : []);

const viaHTML = (rs) => rs.length ? `<span class="pr-s pl-via">via ${rs.map((r) => `<a href="#/contacts/${esc(r.id)}" title="Ouvrir la fiche de ${esc(r.nom.trim())}">${esc(r.nom.trim())}</a>`).join(", ")}</span>` : "";
const pl = (n, s, p = s + "s") => `${n} ${n > 1 ? p : s}`;

/** Ce qu'une personne en Relais a apporté : personnes recommandées, pistes en cours via elle. */
function apportTxt(c, L) {
  const n = (c.aRecommande || []).length, p = L.apportDe(c.id).enCours.size;
  return `a recommandé ${pl(n, "personne")}, ${p ? pl(p, "piste en cours", "pistes en cours") : "aucune piste en cours"} via elle`;
}

// ---------------- Lignes : une forme commune aux personnes et aux pistes ----------------

/**
 * Prochaine action d'une personne. Si GET /reseau donne le champ `prochaine` (tâche TO DO liée, lot 2), elle passe en
 * premier. Sinon, le texte « Prochaine action » et sa date, lus tels quels (jamais écrits ici).
 */
function prochainePersonne(c) {
  if ("prochaine" in c) {
    const t = c.prochaine;
    return { tache: t, texte: t?.nom || "", ech: t?.echeance || "", connue: c.prochaineCalculee !== false, a: !!t };
  }
  return { tache: null, texte: c.prochaineAction || "", ech: c.dateProchaineAction || "", connue: true, a: !!c.prochaineAction };
}

function personne(c) {
  const x = prochainePersonne(c), v = lab(c.parcours);
  const cle = P_ACT.includes(v) ? "r:" + c.parcours : SORTIE_P[v] ? "x:" + SORTIE_P[v] : null;
  const org = orgsOf(c).find(isOrg);
  return { kind: "c", id: c.id, x: c, cle, nom: c.nom.trim(), ech: x.ech, prio: null, sans: x.connue && !x.a, pa: x,
    q: nrm([c.nom, org?.nom, c.prochaineAction, c.prochaine?.nom].join(" ")) };
}

function piste(p, ctx, toutes) {
  const iss = lab(p.issue);
  // Piste du sourcing à trier : dans son groupe en tête, jamais dans les lignes à faire avancer (08/12/2026).
  const cle = !toutes && aTrier(p) ? null : toutes || pisteEnCours(p) ? "p:" + (p.etape || "") : iss === "Gagné" || lab(p.etape) === "Gagné" ? "x:Gagnée" : SORTIE_I[iss] ? "x:" + SORTIE_I[iss] : null;
  return { kind: "p", id: p.id, x: p, cle, nom: p.nom.trim(), ech: p.prochaine?.echeance || "", prio: ctx.starsN(p.prio), sans: !!p.prochaineCalculee && !p.prochaine,
    q: nrm([p.nom, p.prochaine?.nom, p.noteLibre, ...(p.contacts || []).map((id) => ctx.S.cn[id] || "")].join(" ")) };
}

/** Lignes après la recherche et les filtres d'origine, de priorité et d'origine précise (entonnoir), sans le filtre d'étape. */
function lignes(ctx, masque) {
  const S = ctx.S, f = S.lf, R = reseauEtat(), q = nrm(f.q.trim());
  const pistesSeules = f.orig === "commercial" || f.prio !== "" || f.tag != null;
  // Une personne du temps Réseau qui a une piste en cours figure dans la ligne de sa piste, pas dans une ligne à elle.
  const pers = pistesSeules || !R.items ? [] : R.items.filter((c) => isPers(c) && c.parcours && !masque.has(c.id)).map(personne);
  const pis = (S.items || []).filter((p) => {
    if (f.orig === "reseau" && !estReseau(p)) return false;
    if (f.orig === "commercial" && estReseau(p)) return false;
    if (f.prio !== "" && String(ctx.starsN(p.prio)) !== f.prio) return false;
    if (f.tag != null && (f.tag ? !p.tags.includes(f.tag) : p.tags.length)) return false;
    return true;
  }).map((p) => piste(p, ctx, f.toutes));
  return [...pers, ...pis].filter((l) => l.cle && (!q || l.q.includes(q)));
}

const parEch = (a, b) => String(a.ech || "9").localeCompare(String(b.ech || "9")) || (b.prio ?? -1) - (a.prio ?? -1) || a.nom.localeCompare(b.nom, "fr");
const dateCl = (d) => !d ? "" : d.slice(0, 10) < today() ? "late" : d.slice(0, 10) === today() ? "today" : "";
const dateTxt = (d) => !d ? "" : (dateCl(d) === "late" ? "En retard, " : dateCl(d) === "today" ? "Aujourd'hui, " : "") + esc(fd(d));
const pastille = (col, l) => `<span class="chip parc"><i class="dot" style="background:${col}"></i>${esc(l)}</span>`;

// ---------------- Vue ----------------

export function lignesHTML(ctx) {
  const S = ctx.S, f = S.lf, R = reseauEtat();
  // La frise commence à Prospect identifié : Sourcing agent a son groupe à part (08/12/2026).
  const ETP = etapesPipe(S.etapes).filter((e) => lab(e) !== "Gagné");
  const ACT_R = P_ACT.map(optOf).filter(Boolean);
  const temps = [["Réseau", ACT_R.map((v) => ["r:" + v, pLab(v), pCol(v)])], ["Pistes", ETP.map((e) => ["p:" + e, lab(e), ctx.stCol(e)])]];
  const libelle = Object.fromEntries([...temps.flatMap(([, l]) => l.map(([k, n, c]) => [k, [n, c]])), ...Object.entries(SORTIE_COL).map(([n, c]) => ["x:" + n, [n, c]])]);
  const enCoursCle = (k) => k.startsWith("r:") || k.startsWith("p:");

  const L = liensDe(ctx), dbl = doublons(ctx, L);
  const tout = lignes(ctx, new Set(dbl.map((c) => c.id)));
  const nb = {}; for (const l of tout) nb[l.cle] = (nb[l.cle] || 0) + 1;
  const act = tout.filter((l) => enCoursCle(l.cle));
  const dues = act.filter((l) => l.ech && l.ech.slice(0, 10) <= today()).length, sans = act.filter((l) => l.sans).length;
  const st = f.st && (libelle[f.st] || f.st.startsWith("p:")) ? f.st : "";
  const shown = st ? tout.filter((l) => l.cle === st) : act;

  const frise = `<div class="pfrise2">${temps.map(([t, l]) => `<div class="ptemps"><span class="pt-l">${t}</span><nav class="pfrise" aria-label="Étapes du temps ${t}">${l.map(([k, n, col]) => `<button class="${st === k ? "on" : ""} ${nb[k] ? "" : "z"}" data-plf="st:${st === k ? "" : esc(k)}" aria-pressed="${st === k}"><b>${nb[k] || 0}</b><span><i class="dot" style="background:${col}"></i>${esc(n)}</span></button>`).join("")}</nav></div>`).join("")}</div>
    <div class="pexits">${SORTIES.map(([g, win, l]) => `<span>${g}</span>${l.map(([n]) => { const k = "x:" + n; return `<button class="${win ? "win " : ""}${st === k ? "on" : ""}" data-plf="st:${st === k ? "" : esc(k)}" aria-pressed="${st === k}"><i class="dot" style="background:${SORTIE_COL[n]}"></i>${esc(n)} <b>${nb[k] || 0}</b></button>`; }).join("")}`).join("")}${st ? `<button class="lnk" data-plf="st:">Revenir aux étapes en cours</button>` : ""}</div>`;

  const ech = f.tri === "ech";
  const tri = `<div class="psort"><span>Trier par</span><button class="${ech ? "" : "on"}" data-plf="tri:" aria-pressed="${!ech}">étape</button><button class="${ech ? "on" : ""}" data-plf="tri:ech" aria-pressed="${ech}">échéance</button></div>`;
  const row = (l, avecEtape) => (l.kind === "c" ? rowPersonne(l, avecEtape ? libelle[l.cle] : null, L) : rowPiste(ctx, l, avecEtape ? libelle[l.cle] || [lab(l.x.etape) || "Étape absente", ctx.stCol(l.x.etape)] : null, L));
  let liste;
  if (ech) liste = shown.slice().sort(parEch).map((l) => row(l, !st)).join("");
  else {
    const ordre = [...temps.flatMap(([, l]) => l.map(([k]) => k)), ...Object.keys(SORTIE_COL).map((n) => "x:" + n)];
    const keys = st ? [st] : ordre.filter((k) => enCoursCle(k));
    liste = keys.map((k) => { const g = shown.filter((l) => l.cle === k).sort(parEch); if (!g.length) return ""; const [n, col] = libelle[k] || [lab(k.slice(2)) || "Étape absente", ctx.stCol(k.slice(2))];
      return `<h3 class="psec"><i class="dot" style="background:${col}"></i>${esc(n)}<span class="cnt">${g.length}</span></h3>${g.map((l) => row(l, false)).join("")}`; }).join("");
  }

  const seg = (v, l) => `<button class="${f.orig === v ? "on" : ""}" data-plf="orig:${v}" aria-pressed="${f.orig === v}">${l}</button>`;
  const filtres = `<div class="bar pl-bar"><label class="sr" for="pl-q">Chercher</label><input class="inp grow" id="pl-q" type="search" value="${esc(f.q)}" placeholder="Chercher un nom, une organisation, un contact, une action…" autocomplete="off">
    <div class="seg" role="group" aria-label="Origine">${seg("", "Tout")}${seg("reseau", "Réseau")}${seg("commercial", "Commercial")}</div>
    <label class="sr" for="pl-prio">Priorité</label><select class="sel" id="pl-prio" data-plsel="prio"><option value="">Toutes priorités</option>${[3, 2, 1, 0].map((n) => `<option value="${n}" ${f.prio === String(n) ? "selected" : ""}>${n ? "★".repeat(n) : "Froide"}</option>`).join("")}</select></div>
    ${f.tag != null ? `<div class="chips" style="margin-bottom:10px"><button class="chip st-encours" data-plf="tag:" title="Retirer ce filtre">Origine ${esc(f.tag ? lab(f.tag) : "absente")}${f.toutes ? ", closes comprises" : ""} ${ic("close", "ic-sm")}</button></div>` : ""}`;
  const note = R.error ? `<div class="banner">${ic("alert", "ic-sm")}<span>Personnes du parcours non lues. ${esc(R.error)} <button class="lnk" data-plf="relire:1">Réessayer</button></span></div>`
    : !R.items && f.orig !== "commercial" && f.prio === "" && f.tag == null ? `<p class="small muted">Chargement des personnes du parcours…</p>` : "";
  const range = f.range, n = dbl.length;
  const bandeau = !n ? "" : `<div class="banner info pl-dbl" role="status">${ic("link", "ic-sm")}<span><b>${n} personne${n > 1 ? "s ont" : " a"} déjà une piste en cours.</b> <span class="small">${esc(dbl.slice(0, 3).map((c) => c.nom.trim()).join(", "))}${n > 3 ? ` et ${n - 3} autre${n > 4 ? "s" : ""}` : ""}.</span> ${n > 1 ? "Elles figurent dans la ligne de leur piste" : "Elle figure dans la ligne de sa piste"}.</span>
    <button class="btn sm" data-plranger ${range ? "disabled" : ""}>${range ? "Enregistrement…" : n > 1 ? "Les passer à Piste créée" : "La passer à Piste créée"}</button></div>`;
  return `${filtres}${R.items ? formBox() : ""}${note}${bandeau}
    ${st || f.orig === "reseau" || f.prio !== "" || f.tag != null ? "" : groupeSourcing(ctx, f.q.trim())}
    <div class="parc-sum"><span><b>${act.length}</b> en cours</span><span class="${dues ? "alert" : ""}"><b>${dues}</b> action${dues > 1 ? "s" : ""} due${dues > 1 ? "s" : ""}</span><span><b>${sans}</b> sans prochaine action</span></div>
    ${frise}${tri}<div class="prlist">${liste || `<p class="empty">Rien ici avec ces filtres.</p>`}</div>`;
}

function rowPersonne(l, etape, L) {
  const c = l.x, by = byOf(c), to = c.aRecommande.length, org = orgsOf(c).find(isOrg), pa = l.pa;
  // Relais : ce que la personne a apporté (lot 3).
  const apport = l.cle === "x:Relais" ? apportTxt(c, L) : to ? `a recommandé ${to} contact${to > 1 ? "s" : ""}` : "";
  const sub = [org ? org.nom : c.position, by.length ? "par " + by.map((b) => b.nom.trim()).join(", ") : "", apport].filter(Boolean).join(" · ");
  const href = `#/contacts/${c.id}`, act = pa.tache ? hrefProchaine(pa.tache) : href; // activité ou tâche (lot B, 08/12/2026)
  return `<div class="prow pl-row" data-plrow="${href}" data-rzrow="${c.id}">
    <a class="pr-who pl-who" href="${href}"><span class="av" aria-hidden="true">${esc(initials(c.nom))}</span><span class="pl-wt"><span class="pr-n">${esc(c.nom.trim())}</span>${sub ? `<span class="pr-s">${esc(sub)}</span>` : ""}</span></a>
    <a class="pr-act ${pa.texte ? "" : "vide"}" href="${act}">${etape ? pastille(etape[1], etape[0]) : ""}${pa.tache ? (pa.tache.activite ? repereActivite(pa.tache) : ic("todo", "ic-sm")) : ""}<span>${pa.texte ? esc(pa.texte) : pa.connue ? "Prochaine action à définir" : "Prochaine action non calculée"}</span></a>
    <span class="pr-dt ${dateCl(pa.ech)}">${dateTxt(pa.ech)}</span>
    ${parcGo(c)}</div>`;
}

function rowPiste(ctx, l, etape, L) {
  const p = l.x, S = ctx.S, busy = S.busy.has(p.id), nx = p.prochaine;
  // Les personnes du parcours passent en tête des contacts : c'est ici qu'elles figurent quand la piste existe.
  const enParc = (id) => !!L.contact(id)?.parcours;
  const cs = (p.contacts || []).slice().sort((a, b) => enParc(b) - enParc(a)).map((id) => S.cn[id]).filter(Boolean);
  const sub = [cs.slice(0, 2).join(", ") + (cs.length > 2 ? ` et ${cs.length - 2} autre${cs.length > 3 ? "s" : ""}` : ""), (p.tags || []).map(lab).join(", ")].filter(Boolean).join(" · ");
  const href = `#/pistes/${p.id}`, plan = S.lf.plan === p.id && !nx;
  const act = !p.prochaineCalculee ? `<span class="small muted">Prochaine action non calculée</span>`
    : nx ? `<a href="${esc(hrefProchaine(nx))}">${nx.activite ? repereActivite(nx) : ic("todo", "ic-sm") + " "}${esc(nx.nom)}</a>`
    : `<span class="nx-none">Aucune action planifiée</span><button class="lnk" data-plplan="${p.id}" aria-expanded="${plan}">Planifier</button>`;
  return `<div class="prow pl-row" data-plrow="${href}" data-plpiste="${p.id}">
    <div class="pr-who pl-whob"><a class="pl-who" href="${href}"><span class="av pl-cible" aria-hidden="true">${ic("target", "ic-sm")}</span><span class="pl-wt"><span class="pr-n">${esc(p.nom)} ${ctx.stars(p.prio)}</span>${sub ? `<span class="pr-s">${esc(sub)}</span>` : ""}</span></a>${viaHTML(L.via(p))}</div>
    <div class="pr-act">${etape ? pastille(etape[1], etape[0]) : ""}${act}${plan ? ctx.planForm(p.id, S.busy.has("plan:" + p.id), "ln") : ""}</div>
    <span class="pr-dt ${dateCl(l.ech)}">${dateTxt(l.ech)}</span>
    ${pisteGo(ctx, p, busy)}</div>`;
}

/** Bouton vers le Status suivant (ordre de Notion, jamais vers Gagné) et menu « ⋯ » des étapes et des issues. */
function pisteGo(ctx, p, busy) {
  // Étape suivante dans le pipe seul (08/12/2026) : jamais vers ni depuis Sourcing agent.
  const S = ctx.S, ETP = etapesPipe(S.etapes), i = ETP.indexOf(p.etape), nx = pisteEnCours(p) && i >= 0 ? ETP[i + 1] : null;
  const dis = busy ? "disabled" : "";
  const main = nx && lab(nx) !== "Gagné" ? `<button class="btn sm" data-plset="${p.id}" data-k="Status" data-v="${esc(nx)}" ${dis} title="Passer à ${esc(lab(nx))}">${esc(lab(nx))} ›</button>` : "";
  const item = (k, v, l, col, on) => `<button type="button" class="${on ? "on" : ""}" ${lab(v) === "Gagné" && k === "Gagné/Perdu" ? `data-plwin="${p.id}"` : `data-plset="${p.id}" data-k="${k}" data-v="${esc(v)}"`} ${dis} ${on ? 'aria-current="true"' : ""}><i class="dot" style="background:${col}"></i>${esc(l)}</button>`;
  const etapes = ETP.filter((e) => lab(e) !== "Gagné").map((e) => item("Status", e, lab(e), ctx.stCol(e), p.etape === e)).join("");
  const issues = S.issues.map((v) => item("Gagné/Perdu", v, ISSUE_LAB[lab(v)] || lab(v), SORTIE_COL[SORTIE_I[lab(v)]] || "#008078", p.issue === v)).join("");
  return `<div class="pgo">${main}<details class="pmenu" data-plmenu="${p.id}"><summary aria-label="Changer l'étape de ${esc(p.nom)}" title="Autre étape">⋯</summary><div class="pm-pop"><span class="pm-g">Étapes</span>${etapes}<span class="pm-g">Issues</span>${issues}</div></details></div>`;
}

// ---------------- Écriture ----------------

const valLab = (k, v) => (!v ? "vide" : k === "Gagné/Perdu" ? ISSUE_LAB[lab(v)] || lab(v) : lab(v));

/** Change l'étape (Status) ou l'issue d'une piste dans Notion ; « Annuler » pendant 6 secondes remet la valeur d'avant. */
export async function setPiste(ctx, id, k, v, undoable = true) {
  const S = ctx.S, p = (S.items || []).find((x) => x.id === id);
  if (!p || S.busy.has(id)) return;
  const was = k === "Status" ? p.etape : p.issue;
  // « Annuler » écrit toujours la valeur d'avant, même si la liste relue montre déjà autre chose.
  if (undoable && (was || "") === (v || "")) return;
  let ok = false;
  await ctx.withBusy(id, async () => { await ctx.update(id, { [k]: v || null }); ok = true; });
  if (!ok) return;
  if (undoable) toastUndo(`${p.nom}, ${valLab(k, v)}. Enregistré dans Notion.`, () => setPiste(ctx, id, k, was, false));
  else toast(`${p.nom} revient à ${valLab(k, was)}.`);
}

/**
 * Rangement des doublons, sur le clic de Jean-Baptiste seulement : chaque personne du bandeau passe à « Opportunité
 * créée » dans Notion (fonction reseau, une par une). « Annuler » pendant 6 secondes remet chaque étape d'avant.
 */
async function ranger(ctx) {
  const S = ctx.S, v = optOf("Opportunité créée");
  if (S.lf.range) return;
  if (!v) { toast("L'étape « Opportunité créée » est absente de Notion.", "err"); return; }
  const list = doublons(ctx);
  if (!list.length) return;
  S.lf.range = true; ctx.render();
  const faits = [];
  try { for (const c of list) { const was = c.parcours; if (await setParcours(c.id, v, false)) faits.push([c.id, was]); } }
  finally { S.lf.range = false; ctx.render(); }
  if (!faits.length) return;
  const n = faits.length, tous = n === list.length ? "" : ` sur ${list.length}`;
  toastUndo(`${n}${tous} personne${n > 1 ? "s passées" : " passée"} à Piste créée. Enregistré dans Notion.`, async () => {
    let ok = 0;
    for (const [id, was] of faits) if (await setParcours(id, was, false)) ok++;
    toast(ok === n ? `Étape${n > 1 ? "s" : ""} d'avant remise${n > 1 ? "s" : ""}.` : `${ok} étape${ok > 1 ? "s" : ""} sur ${n} remise${ok > 1 ? "s" : ""}.`);
  });
}

// ---------------- Événements ----------------

export function bindLignes(root, ctx) {
  root.addEventListener("click", (e) => {
    if (!ctx.ici()) return;
    const S = ctx.S;
    const f = e.target.closest("[data-plf]");
    if (f) {
      const [k, ...v] = f.dataset.plf.split(":"), val = v.join(":");
      if (k === "relire") { ctx.relireReseau(); return; }
      if (k === "tag") { S.lf.tag = null; S.lf.toutes = false; } else S.lf[k] = val;
      ctx.render(); return;
    }
    root.querySelectorAll("details.pmenu[open]").forEach((d) => { if (!d.contains(e.target)) d.open = false; });
    const set = e.target.closest("[data-plset]");
    if (set) { set.closest("details")?.removeAttribute("open"); S.focus = `[data-plmenu="${set.dataset.plset}"] summary`; setPiste(ctx, set.dataset.plset, set.dataset.k, set.dataset.v); return; }
    const win = e.target.closest("[data-plwin]");
    if (win) { win.closest("details")?.removeAttribute("open"); ctx.gagner(win.dataset.plwin); return; }
    if (e.target.closest("[data-plranger]")) { ranger(ctx); return; }
    const pl = e.target.closest("[data-plplan]");
    if (pl) { S.lf.plan = S.lf.plan === pl.dataset.plplan ? null : pl.dataset.plplan; ctx.render(); setTimeout(() => root.querySelector(`#ln-n-${CSS.escape(pl.dataset.plplan)}`)?.focus(), 0); return; }
    // Un clic sur la ligne, hors liens et boutons, ouvre la fiche.
    const r = e.target.closest("[data-plrow]");
    if (r && !e.target.closest("a, button, summary, details, input, select, form, label")) location.hash = r.dataset.plrow;
  });
  root.addEventListener("input", (e) => { if (e.target.id === "pl-q" && ctx.ici()) { ctx.S.lf.q = e.target.value; ctx.render(); } });
  root.addEventListener("change", (e) => { const k = e.target.dataset?.plsel; if (k && ctx.ici()) { ctx.S.lf[k] = e.target.value; ctx.render(); } });
}
