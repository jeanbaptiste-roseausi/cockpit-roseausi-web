// Écran « Pilotage » (Pilotage P1, 11/12/2026, branche pilotage-p1-plan-de-charge-2026-12-11).
//
// Barre d'onglets prévue pour Synthèse, Charge, Finances, Commercial, Rentabilité ; seuls les onglets livrés
// s'affichent (Charge dans ce lot). Adresses #/pilotage et #/pilotage/charge.
//
// Onglet Charge : plan de charge par mission et par mois (fonction pilotage, table pilotage.plan_charge), comparé à
// l'objectif de chiffre d'affaires mensuel (préférence « pilotage » de Réglages) et aux jours vendus de chaque mission.
// Tout le calcul (couches, totaux, chiffre d'affaires, reste, alertes) est fait par la fonction ; la page l'affiche.
//   - Ordinateur : graphique en barres empilées, tableau modifiable au clic (pas de 0,5, Entrée ou sortie du champ
//     enregistre, Échap annule, puis « Annuler » 6 secondes), « Ajouter une mission », alertes.
//   - Téléphone : aucun tableau, les mois en liste ; un appui déplie les missions du mois, « − » et « + » d'une
//     demi-journée. Lecture d'abord.
// Rien n'est écrit dans Notion depuis cet écran.
import { pilotageApi, reglagesApi } from "./api.js";
import { COULEURS } from "./couleurs.js";
import { $, esc, ic, toast, toastUndo } from "./ui.js";

const ONGLETS = [
  { id: "synthese", label: "Synthèse", livre: false },
  { id: "charge", label: "Charge", livre: true },
  { id: "finances", label: "Finances", livre: false },
  { id: "commercial", label: "Commercial", livre: false },
  { id: "rentabilite", label: "Rentabilité", livre: false },
];
const LIVRES = ONGLETS.filter((o) => o.livre);
const FENETRES = [9, 12, 18];
const COUCHE = { signe: "Signé", probable: "Probable", interne: "Interne" };
const MOIS = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"];
const MOIS_C = ["janv.", "févr.", "mars", "avr.", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."];
const ETROIT = window.matchMedia("(max-width: 900px)");

/** Mois en cours à Paris, AAAA-MM. */
const moisCourant = () => new Date().toLocaleString("sv-SE", { timeZone: "Europe/Paris" }).slice(0, 7);
function decaler(m, n) {
  const y = Number(m.slice(0, 4)), mo = Number(m.slice(5, 7)) - 1 + n;
  const yy = y + Math.floor(mo / 12), mm = ((mo % 12) + 12) % 12;
  return `${yy}-${String(mm + 1).padStart(2, "0")}`;
}
const nomMois = (m) => `${MOIS[Number(m.slice(5, 7)) - 1]} ${m.slice(0, 4)}`;
const courtMois = (m) => `${MOIS_C[Number(m.slice(5, 7)) - 1]} ${m.slice(2, 4)}`;
const maj1 = (s) => s.charAt(0).toUpperCase() + s.slice(1);
export const n1 = (x) => String(Math.round((Number(x) || 0) * 10) / 10).replace(".", ",");
export const eur = (x) => `${Math.round(Number(x) || 0).toLocaleString("fr-FR")} €`;
const pjc = (c) => (c && COULEURS[c] ? `pjc-${COULEURS[c]}` : "pjc-gray");

const S = {
  onglet: "charge", debut: moisCourant(), mois: 9, unite: "jours",
  data: null, loading: false, error: null,
  ajouts: [],            // missions ajoutées, encore sans ligne enregistrée
  choix: false,          // liste « Ajouter une mission » ouverte
  edit: null,            // { projet, mois } case en cours de saisie
  deplie: new Set(),     // mois dépliés (téléphone)
  focus: null,           // mois mis en avant depuis une alerte
};
let host = null;
let file = Promise.resolve(); // écritures l'une après l'autre (+ et − rapides)

export const pilotageView = {
  id: "pilotage", label: "Pilotage", short: "Pilotage", icon: "gauge",
  /** Sous-adresses de l'écran (onglets), qui n'ouvrent pas de fiche : #/pilotage/charge. */
  sousAdresse: (id) => ONGLETS.some((o) => o.id === id),
  async mount(container) {
    host = container;
    const [, , sous] = (location.hash || "").split("/");
    if (sous && LIVRES.some((o) => o.id === sous)) S.onglet = sous;
    render();
    await load();
  },
  onglet(id) { if (LIVRES.some((o) => o.id === id) && S.onglet !== id) { S.onglet = id; render(); } },
  open() {}, close() {},
  reload: () => load(),
};

ETROIT.addEventListener?.("change", () => { if (host?.isConnected) render(); });

async function load() {
  if (S.loading) return;
  S.loading = true; S.error = null; render();
  try {
    const r = await pilotageApi.charge(S.debut, S.mois);
    S.data = r.charge;
    // Une mission ajoutée qui a maintenant une ligne quitte la liste des ajouts.
    S.ajouts = S.ajouts.filter((a) => !S.data.missions.some((m) => m.id === a.id));
  } catch (e) { S.error = e.message; }
  finally { S.loading = false; render(); }
}

// ---------------- Rendu ----------------

function render() {
  if (!host || !host.isConnected) return;
  const tabs = `<div class="pl-tabs" role="tablist" aria-label="Pilotage">${LIVRES.map((o) => `<a role="tab" href="#/pilotage/${o.id}" aria-selected="${o.id === S.onglet}" class="${o.id === S.onglet ? "on" : ""}">${esc(o.label)}</a>`).join("")}</div>`;
  host.innerHTML = `<div class="pl" data-onglet="${esc(S.onglet)}">${tabs}${S.onglet === "charge" ? charge() : ""}</div>`;
  if (S.edit) {
    const i = host.querySelector(".pl-in");
    if (i) { i.focus(); i.select(); }
  }
}

function charge() {
  const d = S.data;
  const tete = enTete(d);
  if (S.error && !d) return `${tete}<div class="banner">${ic("alert", "ic-sm")}<span>${esc(S.error)} <button class="lnk" type="button" data-pl="relire">Réessayer</button></span></div>`;
  if (!d) return `${tete}<p class="empty">Lecture du plan de charge…</p>`;
  const corps = ETROIT.matches ? listeMois(d) : `${graphique(d)}${tableau(d)}`;
  return `${tete}${S.error ? `<div class="banner" style="margin-bottom:10px">${ic("alert", "ic-sm")}<span>${esc(S.error)}</span></div>` : ""}${corps}${alertes(d)}`;
}

function enTete(d) {
  const o = d?.objectif;
  const fen = d ? `${courtMois(d.debut)} à ${courtMois(d.fin)}` : "";
  return `<div class="pl-bar">
    <div class="seg" role="group" aria-label="Unité">${[["jours", "Jours"], ["euros", "Euros"]].map(([k, l]) => `<button type="button" data-pl-unite="${k}" class="${S.unite === k ? "on" : ""}" aria-pressed="${S.unite === k}">${l}</button>`).join("")}</div>
    <div class="seg" role="group" aria-label="Durée">${FENETRES.map((n) => `<button type="button" data-pl-fen="${n}" class="${S.mois === n ? "on" : ""}" aria-pressed="${S.mois === n}">${n} mois</button>`).join("")}</div>
    <div class="pl-nav"><button type="button" class="iconbtn" data-pl-dec="-1" aria-label="Mois précédent">${ic("back")}</button><span class="pl-fen">${esc(fen)}</span><button type="button" class="iconbtn pl-suiv" data-pl-dec="1" aria-label="Mois suivant">${ic("back")}</button>${S.debut !== moisCourant() ? `<button type="button" class="lnk small" data-pl="ce-mois">Ce mois</button>` : ""}</div>
  </div>
  ${o ? `<p class="pl-obj small muted">Objectif de ${esc(eur(o.caMensuel))} HT par mois, soit ${esc(n1(o.jours))} jours à ${esc(eur(o.tjReference))}${o.capaciteJours != null ? `. Capacité de ${esc(n1(o.capaciteJours))} jours par mois` : ""}. <a href="#/reglages" data-pl="reglages">Régler</a>${S.loading ? ". Mise à jour…" : ""}</p>` : ""}`;
}

/** Valeur d'une mission pour un mois, dans l'unité choisie. */
const val = (m, mois) => m.jours?.[mois] ?? null;
const caMission = (m, j) => (m.tj == null ? 0 : j * m.tj);
const fmt = (x) => (S.unite === "euros" ? eur(x) : n1(x));
const totalMois = (pm) => (S.unite === "euros" ? pm.caSigne + pm.caProbable : pm.total);
const cibleMois = (d) => (S.unite === "euros" ? d.objectif.caMensuel : d.objectif.jours);
const capMois = (d) => (S.unite === "euros" || d.objectif.capaciteJours == null ? null : d.objectif.capaciteJours);

// ---------------- Graphique (ordinateur) ----------------

function graphique(d) {
  const W = 760, H = 230, G = 34, B = 24, T = 18, n = d.mois.length;
  const pas = (W - G) / n, bw = Math.min(46, pas * 0.62);
  const cible = cibleMois(d), cap = capMois(d);
  const max = Math.max(1, cible, cap ?? 0, ...d.parMois.map(totalMois)) * 1.12;
  const y = (v) => H - B - (v / max) * (H - B - T);
  const barres = d.mois.map((m, i) => {
    const x = G + i * pas + (pas - bw) / 2;
    let haut = 0, segs = "";
    for (const c of ["signe", "probable", "interne"]) {
      for (const ms of d.missions.filter((x) => x.couche === c)) {
        const j = val(ms, m) || 0;
        const v = S.unite === "euros" ? caMission(ms, j) : j;
        if (!v) continue;
        const y0 = y(haut + v), h = y(haut) - y0;
        segs += `<rect class="pl-s ${c} ${c === "interne" ? "" : pjc(ms.couleur)}" x="${x.toFixed(1)}" y="${y0.toFixed(1)}" width="${bw.toFixed(1)}" height="${Math.max(0, h - (c === "probable" ? 0 : 0.6)).toFixed(1)}"><title>${esc(`${ms.nom}, ${COUCHE[c].toLowerCase()}, ${fmt(v)}${S.unite === "jours" ? " j" : ""} en ${nomMois(m)}`)}</title></rect>`;
        haut += v;
      }
    }
    const pm = d.parMois[i], tot = totalMois(pm);
    const rouge = S.unite === "jours" && pm.depasseCapacite;
    return `<g class="${S.focus === m ? "pl-foc" : ""}">${segs}<text class="pl-tot${rouge ? " neg" : ""}" x="${(x + bw / 2).toFixed(1)}" y="${(y(haut) - 5).toFixed(1)}" text-anchor="middle">${esc(S.unite === "euros" ? `${n1(tot / 1000)} k` : n1(tot))}</text><text class="pl-ax" x="${(x + bw / 2).toFixed(1)}" y="${H - 6}" text-anchor="middle">${esc(courtMois(m))}</text></g>`;
  }).join("");
  const ligne = (v, cl, lab) => `<line class="${cl}" x1="${G}" x2="${W}" y1="${y(v).toFixed(1)}" y2="${y(v).toFixed(1)}"/><text class="pl-ax" x="${G - 4}" y="${(y(v) + 4).toFixed(1)}" text-anchor="end">${esc(lab)}</text>`;
  const alt = `Plan de charge de ${nomMois(d.debut)} à ${nomMois(d.fin)}, en ${S.unite}. ${d.parMois.map((pm) => `${maj1(nomMois(pm.mois))} ${S.unite === "euros" ? eur(totalMois(pm)) : `${n1(pm.total)} jours`}`).join(", ")}. Objectif ${S.unite === "euros" ? eur(cible) : `${n1(cible)} jours`} par mois${cap != null ? `, capacité ${n1(cap)} jours` : ""}.`;
  const leg = `<div class="pl-leg small muted"><span><i class="pl-k signe"></i>Signé</span><span><i class="pl-k probable"></i>Probable</span><span><i class="pl-k interne"></i>Interne</span><span><i class="pl-k obj"></i>Objectif</span>${cap != null ? `<span><i class="pl-k cap"></i>Capacité</span>` : ""}</div>`;
  return `<figure class="pl-graph card"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(alt)}" preserveAspectRatio="xMidYMid meet">${barres}${ligne(cible, "pl-obj-l", S.unite === "euros" ? `${n1(cible / 1000)} k` : n1(cible))}${cap != null ? ligne(cap, "pl-cap-l", n1(cap)) : ""}</svg>${leg}</figure>`;
}

// ---------------- Tableau (ordinateur) ----------------

function venduOuBudget(m) {
  const p = [];
  if (m.joursVendus != null) p.push(`${n1(m.joursVendus)} j vendus`);
  if (m.plafond != null) p.push(p.length ? `plafond ${n1(m.plafond)}` : `Plafond de ${n1(m.plafond)} j`);
  if (m.budgetMensuel != null) p.push(p.length ? `budget de ${n1(m.budgetMensuel)} j par mois` : `Budget de ${n1(m.budgetMensuel)} j par mois`);
  return p.length ? p.join(", ") : "–";
}
const pastilleCouche = (c) => `<span class="pl-c ${c}">${COUCHE[c]}</span>`;
/** Missions affichées : celles de la fonction, plus les ajouts encore vides. */
const lignes = (d) => [...d.missions, ...S.ajouts.map((a) => ({ ...a, jours: a.jours || {}, total: 0, totalTable: 0, alertes: { mois: {}, total: null }, ajout: true, tj: a.couche === "interne" ? null : d.objectif.tjReference }))];

function tableau(d) {
  const ls = lignes(d);
  const euros = S.unite === "euros";
  const cellule = (m, mois) => {
    const j = val(m, mois);
    const alerte = m.alertes?.mois?.[mois];
    const cl = `pl-v${alerte ? " alerte" : ""}${S.focus === mois ? " foc" : ""}`;
    if (euros) {
      const v = j ? caMission(m, j) : 0;
      return `<td class="${cl}"${alerte ? ` title="${esc(alerte)}"` : ""}>${v ? `${esc(eur(v))}${m.estime ? `<sup title="Estimé au tarif de référence">*</sup>` : ""}` : `<span class="muted">${m.couche === "interne" && j ? "interne" : "–"}</span>`}</td>`;
    }
    if (S.edit && S.edit.projet === m.id && S.edit.mois === mois) {
      return `<td class="${cl} edit"><input class="pl-in" type="text" inputmode="decimal" autocomplete="off" pattern="[0-9]+([,.]5|[,.]0)?" value="${j == null ? "" : n1(j)}" aria-label="${esc(`${m.nom}, jours en ${nomMois(mois)}`)}" data-pl-in></td>`;
    }
    return `<td class="${cl}"${alerte ? ` title="${esc(alerte)}"` : ""}><button type="button" class="pl-case" data-pl-case="${esc(m.id)}" data-pl-mois="${mois}" aria-label="${esc(`${m.nom}, ${nomMois(mois)}, ${j == null ? "aucun jour" : `${n1(j)} jours`}${alerte ? `. Alerte, ${alerte}` : ""}. Modifier`)}">${j == null ? "" : esc(n1(j))}</button></td>`;
  };
  const totalMission = (m) => euros ? d.mois.reduce((s, mo) => s + caMission(m, val(m, mo) || 0), 0) : m.total;
  const lignesHTML = ls.map((m) => `<tr class="pl-l ${m.couche}${m.ajout ? " ajout" : ""}">
      <th scope="row"><span class="pl-nom"><i class="pjdot ${pjc(m.couleur)}" aria-hidden="true"></i><a href="#/projets/${esc(m.id)}">${esc(m.nom)}</a></span>${pastilleCouche(m.couche)}</th>
      ${d.mois.map((mo) => cellule(m, mo)).join("")}
      <td class="pl-t${m.alertes?.total ? " alerte" : ""}"${m.alertes?.total ? ` title="${esc(m.alertes.total)}"` : ""}>${esc(fmt(totalMission(m)))}</td>
      <td class="pl-vb small">${esc(venduOuBudget(m))}</td></tr>`).join("");
  const totaux = d.parMois.map((pm) => `<td class="${pm.depasseCapacite && !euros ? "alerte" : ""}${S.focus === pm.mois ? " foc" : ""}"${pm.depasseCapacite && !euros ? ` title="${esc(`${n1(pm.total)} jours pour une capacité de ${n1(d.objectif.capaciteJours)}`)}"` : ""}>${esc(fmt(totalMois(pm)))}${euros && pm.estime ? "<sup>*</sup>" : ""}</td>`).join("");
  const restes = d.parMois.map((pm) => `<td class="${pm.resteEur > 0 ? "pl-reste" : "muted"}${S.focus === pm.mois ? " foc" : ""}">${pm.resteEur > 0 ? esc(euros ? eur(pm.resteEur) : n1(pm.resteJours)) : "0"}</td>`).join("");
  const sommeTot = euros ? d.parMois.reduce((s, pm) => s + totalMois(pm), 0) : d.totaux.jours;
  const sommeReste = d.parMois.reduce((s, pm) => s + (euros ? pm.resteEur : pm.resteJours), 0);
  const propos = (d.proposes || []).filter((p) => !S.ajouts.some((a) => a.id === p.id));
  const ajout = S.choix
    ? `<div class="pl-ajout"><label for="pl-choix" class="small">Mission à ajouter</label><select id="pl-choix" class="sel" data-pl-choix><option value="">Choisir…</option>${propos.map((p) => `<option value="${esc(p.id)}">${esc(p.nom)} (${esc(p.etat || "")})</option>`).join("")}</select><button type="button" class="btn sm" data-pl="ajout-fermer">Fermer</button></div>`
    : `<button type="button" class="btn sm" data-pl="ajout" ${propos.length ? "" : "disabled title=\"Tous les projets En cours ou Prospect sont déjà dans le tableau\""}>${ic("plus", "ic-sm")}Ajouter une mission</button>`;
  return `<div class="pl-tw"><table class="pl-tab${euros ? " euros" : ""}">
    <caption class="sr">Plan de charge par mission et par mois, en ${euros ? "euros" : "jours"}</caption>
    <thead><tr><th scope="col">Mission</th>${d.mois.map((m) => `<th scope="col" class="${S.focus === m ? "foc" : ""}" data-pl-th="${m}"><abbr title="${esc(nomMois(m))}">${esc(courtMois(m))}</abbr></th>`).join("")}<th scope="col">Total</th><th scope="col">Vendu ou budget</th></tr></thead>
    <tbody>${lignesHTML || `<tr><td colspan="${d.mois.length + 3}" class="empty">Aucune mission planifiée sur ces mois.</td></tr>`}</tbody>
    <tfoot><tr class="pl-tp"><th scope="row">Total planifié</th>${totaux}<td>${esc(fmt(sommeTot))}</td><td></td></tr>
      <tr class="pl-rs"><th scope="row">Reste pour l'objectif</th>${restes}<td>${esc(euros ? eur(sommeReste) : n1(sommeReste))}</td><td></td></tr></tfoot>
  </table></div>
  <div class="pl-sous">${ajout}<span class="small muted">${euros ? "En euros, les cases ne se modifient pas. * estimé au tarif de référence." : "Clique une case pour la modifier, par demi-journée. Entrée enregistre, Échap annule."}</span></div>`;
}

// ---------------- Liste des mois (téléphone) ----------------

function listeMois(d) {
  const cible = cibleMois(d);
  const ls = lignes(d);
  const euros = S.unite === "euros";
  return `<ul class="pl-mois">${d.parMois.map((pm) => {
    const m = pm.mois, ouvert = S.deplie.has(m);
    const tot = totalMois(pm);
    const max = Math.max(tot, cible, capMois(d) ?? 0) * 1.08 || 1;
    const larg = (v) => `${Math.max(0, (v / max) * 100).toFixed(1)}%`;
    const parts = euros ? [["signe", pm.caSigne], ["probable", pm.caProbable]] : [["signe", pm.signe], ["probable", pm.probable], ["interne", pm.interne]];
    const rouge = !euros && pm.depasseCapacite;
    const resume = euros ? `${eur(tot)} sur ${eur(cible)}` : `${n1(tot)} j sur ${n1(cible)}`;
    const det = ouvert ? `<ul class="pl-mm">${ls.filter((x) => val(x, m) != null || x.ajout || !euros).map((x) => {
      const j = val(x, m);
      const alerte = x.alertes?.mois?.[m];
      return `<li class="pl-mi${alerte ? " alerte" : ""}"><div class="pl-mn"><span class="pl-nom"><i class="pjdot ${pjc(x.couleur)}" aria-hidden="true"></i><a href="#/projets/${esc(x.id)}">${esc(x.nom)}</a></span>${pastilleCouche(x.couche)}${alerte ? `<span class="pl-al">${ic("alert", "ic-sm")}${esc(maj1(alerte))}</span>` : ""}</div>
        ${euros ? `<b class="pl-mv">${j ? esc(eur(caMission(x, j))) : "–"}</b>` : `<div class="pl-pm"><button type="button" class="pl-btn" data-pl-pas="-0.5" data-pl-p="${esc(x.id)}" data-pl-m="${m}" aria-label="${esc(`Retirer une demi-journée à ${x.nom} en ${nomMois(m)}`)}" ${!j ? "disabled" : ""}>−</button><b class="pl-mv" aria-live="polite">${j == null ? "0" : esc(n1(j))}</b><button type="button" class="pl-btn" data-pl-pas="0.5" data-pl-p="${esc(x.id)}" data-pl-m="${m}" aria-label="${esc(`Ajouter une demi-journée à ${x.nom} en ${nomMois(m)}`)}" ${(j || 0) >= 31 ? "disabled" : ""}>+</button></div>`}</li>`;
    }).join("")}</ul>${euros ? "" : `<p class="small muted pl-reste-m">${pm.resteEur > 0 ? `Il reste ${esc(n1(pm.resteJours))} jours à vendre pour l'objectif (${esc(eur(pm.resteEur))}).` : "Objectif atteint par le signé."}</p>`}` : "";
    return `<li class="pl-mo${ouvert ? " on" : ""}${S.focus === m ? " foc" : ""}" data-pl-mo="${m}">
      <button type="button" class="pl-mh" data-pl-ouvrir="${m}" aria-expanded="${ouvert}">
        <span class="pl-ml"><b>${esc(maj1(nomMois(m)))}</b><span class="${rouge ? "neg" : ""}">${esc(resume)}</span></span>
        <span class="pl-hb" role="img" aria-label="${esc(`${maj1(nomMois(m))}, ${resume}${rouge ? ", au-dessus de la capacité" : ""}`)}">${parts.filter(([, v]) => v > 0).map(([c, v]) => `<i class="pl-hs ${c}" style="width:${larg(v)}"></i>`).join("")}<i class="pl-cible" style="left:${larg(cible)}"></i></span>
        ${ic("chev", "pl-chev")}
      </button>${det}</li>`;
  }).join("")}</ul>`;
}

// ---------------- Alertes ----------------

function alertes(d) {
  if (!d.alertes.length) return `<section class="pl-als"><h2>Alertes</h2><p class="small muted">Aucune alerte sur ces mois.</p></section>`;
  const lien = (a) => a.projet ? `<a href="#/projets/${esc(a.projet)}">Fiche projet</a>` : a.mois && d.mois.includes(a.mois) ? `<button type="button" class="lnk" data-pl-voir="${esc(a.mois)}">Voir ${esc(nomMois(a.mois))}</button>` : "";
  return `<section class="pl-als"><h2>Alertes <span class="count">${d.alertes.length}</span></h2><ul>${d.alertes.map((a) => `<li class="pl-a ${esc(a.type)}">${ic(a.type === "creux" ? "info" : "alert", "ic-sm")}<span>${esc(a.message)} ${lien(a)}</span></li>`).join("")}</ul></section>`;
}

// ---------------- Écritures ----------------

const mission = (id) => (S.data ? lignes(S.data).find((m) => m.id === id) : null);

/** Écrit une case (PUT /pilotage/charge), affichage aussitôt, puis la charge recalculée par la fonction. */
function ecrire(projet, mois, jours, { annuler = true } = {}) {
  const m = mission(projet);
  if (!m) return Promise.resolve();
  const avantLocal = m.jours?.[mois] ?? null;
  // Affichage aussitôt (la fonction renvoie ensuite la charge recalculée).
  const dm = S.data.missions.find((x) => x.id === projet) || S.ajouts.find((x) => x.id === projet);
  if (dm) dm.jours = { ...dm.jours, [mois]: jours };
  render();
  const nom = m.nom;
  file = file.then(async () => {
    try {
      const r = await pilotageApi.ecrire({ projet, mois, jours, fenetre: { debut: S.debut, mois: S.mois } });
      if (r.charge && r.charge.debut === S.debut && r.charge.mois.length === S.mois) {
        S.data = r.charge;
        S.ajouts = S.ajouts.filter((a) => !S.data.missions.some((x) => x.id === a.id));
      }
      S.error = null;
      render();
      if (annuler) {
        const avant = r.avant;
        toastUndo(`${nom}, ${nomMois(mois)}, ${n1(jours)} j.`, () => ecrire(projet, mois, avant ?? 0, { annuler: false }).then(() => toast("Valeur d'avant rétablie.")));
      }
    } catch (e) {
      if (dm) dm.jours = { ...dm.jours, [mois]: avantLocal };
      if (dm && avantLocal == null) delete dm.jours[mois];
      render();
      toast(e.message, "err");
    }
  });
  return file;
}

function valider(input) {
  const e = S.edit;
  if (!e) return;
  S.edit = null;
  const brut = String(input.value).trim().replace(",", ".");
  const m = mission(e.projet);
  const avant = m?.jours?.[e.mois] ?? null;
  if (brut === "") { render(); return; }
  const j = Number(brut);
  if (!Number.isFinite(j) || j < 0 || j > 31 || Math.abs(j * 2 - Math.round(j * 2)) > 1e-9) {
    toast("Un nombre de jours de 0 à 31, par demi-journée (0,5).", "err");
    render();
    return;
  }
  if (avant === j) { render(); return; }
  ecrire(e.projet, e.mois, j);
}

function pas(projet, mois, delta) {
  const m = mission(projet);
  if (!m) return;
  const j = Math.min(31, Math.max(0, (m.jours?.[mois] ?? 0) + delta));
  if (j === (m.jours?.[mois] ?? 0) && m.jours?.[mois] != null) return;
  ecrire(projet, mois, j);
}

// ---------------- Événements ----------------

document.addEventListener("click", (e) => {
  if (!host?.isConnected || !host.contains(e.target)) return;
  const t = e.target;
  const u = t.closest("[data-pl-unite]");
  if (u) { S.unite = u.dataset.plUnite; S.edit = null; render(); return; }
  const f = t.closest("[data-pl-fen]");
  if (f) { S.mois = Number(f.dataset.plFen); S.edit = null; load(); return; }
  const dc = t.closest("[data-pl-dec]");
  if (dc) { S.debut = decaler(S.debut, Number(dc.dataset.plDec)); S.edit = null; load(); return; }
  const c = t.closest("[data-pl-case]");
  if (c) { if (S.unite === "jours") { S.edit = { projet: c.dataset.plCase, mois: c.dataset.plMois }; render(); } return; }
  const o = t.closest("[data-pl-ouvrir]");
  if (o) { const m = o.dataset.plOuvrir; if (S.deplie.has(m)) S.deplie.delete(m); else S.deplie.add(m); render(); return; }
  const p = t.closest("[data-pl-pas]");
  if (p) { pas(p.dataset.plP, p.dataset.plM, Number(p.dataset.plPas)); return; }
  const v = t.closest("[data-pl-voir]");
  if (v) { voirMois(v.dataset.plVoir); return; }
  const a = t.closest("[data-pl]")?.dataset.pl;
  if (a === "relire") load();
  if (a === "ce-mois") { S.debut = moisCourant(); load(); }
  if (a === "ajout") { S.choix = true; render(); $("#pl-choix", host)?.focus(); }
  if (a === "ajout-fermer") { S.choix = false; render(); }
});
document.addEventListener("change", (e) => {
  if (!host?.isConnected || !e.target.matches?.("[data-pl-choix]")) return;
  const p = (S.data?.proposes || []).find((x) => x.id === e.target.value);
  if (!p) return;
  S.ajouts.push(p); S.choix = false;
  render();
  toast(`${p.nom} ajoutée. Elle s'enregistre à la première case remplie.`);
});
document.addEventListener("keydown", (e) => {
  if (!e.target.matches?.("[data-pl-in]")) return;
  if (e.key === "Enter") { e.preventDefault(); valider(e.target); }
  else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); S.edit = null; render(); }
}, true);
document.addEventListener("focusout", (e) => { if (e.target.matches?.("[data-pl-in]") && S.edit) valider(e.target); });

function voirMois(m) {
  S.focus = m;
  if (ETROIT.matches) S.deplie.add(m);
  render();
  const el = host.querySelector(ETROIT.matches ? `[data-pl-mo="${m}"]` : `[data-pl-th="${m}"]`);
  el?.scrollIntoView({ behavior: "smooth", block: "center", inline: "center" });
  setTimeout(() => { if (S.focus === m) { S.focus = null; render(); } }, 4000);
}

// ---------------- Réglages, carte « Pilotage » ----------------

const R = { valeur: null, defaut: { objectif_ca_mensuel: 7500, tj_reference: 650, capacite_jours: null }, err: null, busy: false, lu: false };
let rHote = null;

async function chargerReglage() {
  try { const r = await reglagesApi.preferences(); R.valeur = r?.preferences?.pilotage?.valeur ?? null; R.err = null; R.lu = true; }
  catch (e) { R.err = e.message; }
  dessinerReglage();
}

function dessinerReglage() {
  if (!rHote?.isConnected) return;
  const v = { ...R.defaut, ...(R.valeur || {}) };
  const corps = !R.lu && R.err ? `<div class="banner">${ic("alert", "ic-sm")}<span>${esc(R.err)} <button class="lnk" type="button" data-plr-relire>Réessayer</button></span></div>`
    : !R.lu ? `<p class="empty">Lecture des réglages du pilotage…</p>`
    : `<form class="pl-rf" data-plr-form novalidate>
        <div class="fld"><label for="plr-obj">Objectif de chiffre d'affaires mensuel</label><div class="pa-l"><input id="plr-obj" type="number" inputmode="decimal" min="1" step="50" required value="${esc(v.objectif_ca_mensuel)}"><span class="pa-u" aria-hidden="true">€ HT</span></div></div>
        <div class="fld"><label for="plr-tj">Tarif journalier de référence</label><div class="pa-l"><input id="plr-tj" type="number" inputmode="decimal" min="1" step="10" required value="${esc(v.tj_reference)}"><span class="pa-u" aria-hidden="true">€ HT</span></div></div>
        <div class="fld"><label for="plr-cap">Capacité maximale par mois</label><div class="pa-l"><input id="plr-cap" type="number" inputmode="decimal" min="1" max="31" step="0.5" value="${esc(v.capacite_jours ?? "")}" placeholder="Vide"><span class="pa-u" aria-hidden="true">jours</span></div></div>
        <p><button class="btn pri" type="submit" ${R.busy ? "disabled" : ""}>${R.busy ? "Enregistrement…" : "Enregistrer"}</button></p>
      </form>
      <p class="small muted">L'écran Pilotage compare le chiffre d'affaires planifié à cet objectif. Le tarif de référence sert quand une mission n'a pas de TJ vendu dans Notion. Laisse la capacité vide pour ne pas la suivre.${R.valeur ? "" : " Rien n'est encore enregistré, ce sont les valeurs par défaut."}</p>`;
  rHote.innerHTML = `<section class="card" style="margin-top:14px" aria-labelledby="plr-h"><div class="card-h"><h2 id="plr-h">Pilotage</h2></div>${corps}</section>`;
}

async function enregistrerReglage(form) {
  const lire = (id) => String(form.querySelector(id)?.value ?? "").trim().replace(",", ".");
  const obj = Number(lire("#plr-obj")), tj = Number(lire("#plr-tj")), capT = lire("#plr-cap");
  const cap = capT === "" ? null : Number(capT);
  if (!(obj > 0)) { toast("L'objectif mensuel doit être un nombre positif.", "err"); return; }
  if (!(tj > 0)) { toast("Le tarif de référence doit être un nombre positif.", "err"); return; }
  if (cap != null && !(cap >= 1 && cap <= 31)) { toast("La capacité va de 1 à 31 jours, ou reste vide.", "err"); return; }
  R.busy = true; dessinerReglage();
  try {
    const r = await reglagesApi.enregistrer("pilotage", { objectif_ca_mensuel: obj, tj_reference: tj, capacite_jours: cap });
    R.valeur = r.valeur;
    toast("Réglages du pilotage enregistrés.");
    S.data = null; // l'écran Pilotage relit la charge avec ces valeurs
  } catch (e) { toast(`Réglages non enregistrés (${e.message}).`, "err"); }
  finally { R.busy = false; dessinerReglage(); }
}

/** Monte la carte « Pilotage » dans Réglages. */
export function monterCartePilotage(el) {
  rHote = el;
  el.addEventListener("submit", (e) => {
    const f = e.target.closest("[data-plr-form]");
    if (!f) return;
    e.preventDefault();
    if (!R.busy) enregistrerReglage(f);
  });
  el.addEventListener("click", (e) => { if (e.target.closest("[data-plr-relire]")) chargerReglage(); });
  dessinerReglage();
  chargerReglage();
}
