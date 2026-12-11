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
// Rien n'est écrit dans Notion depuis l'onglet Charge.
//
// Pilotage P3 (11/12/2026, branche pilotage-p3-commercial-2026-12-11) :
//   - Onglet Charge : le pipe pondéré des pistes (bloc `pipe` de GET /pilotage/charge) se pose au-dessus des barres, en
//     hachures, et dans le tableau (ligne « Pipe pondéré » en lecture seule, dépliable, et « Reste après le pipe »).
//   - Onglet Commercial (#/pilotage/commercial, GET /pilotage/commercial) : tuiles, date limite de signature, pistes à
//     compléter (saisie sur place, écrite dans Notion par la fonction pistes, « Annuler » 6 secondes), entonnoir,
//     besoin et pipe par mois, issues. Seules écritures Notion de l'écran : CA estimé, Taille, Date de signature
//     prévue, Démarrage prévu et Durée (mois) d'une piste.
import { pilotageApi, pistesApi, reglagesApi } from "./api.js";
import { COULEURS } from "./couleurs.js";
import { $, esc, ic, toast, toastUndo } from "./ui.js";

const ONGLETS = [
  { id: "synthese", label: "Synthèse", livre: false },
  { id: "charge", label: "Charge", livre: true },
  { id: "finances", label: "Finances", livre: false },
  { id: "commercial", label: "Commercial", livre: true },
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
  dataCle: null,         // fenêtre de la charge lue (« AAAA-MM:9 »), null si elle est à relire
  pipeOuvert: false,     // ligne « Pipe pondéré » dépliée (ordinateur)
  com: null, comCle: null, comLoading: false, comErr: null, comRelire: false, // onglet Commercial
  busy: new Set(),       // champs de piste en cours d'écriture (« id:champ »)
};
const cle = () => `${S.debut}:${S.mois}`;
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
  onglet(id) {
    if (!LIVRES.some((o) => o.id === id) || S.onglet === id) return;
    S.onglet = id; S.edit = null; render();
    if ((id === "commercial" ? S.comCle : S.dataCle) !== cle()) load();
  },
  open() {}, close() {},
  reload: () => load(),
};

ETROIT.addEventListener?.("change", () => { if (host?.isConnected) render(); });

async function load() {
  if (S.onglet === "commercial") return loadCom();
  if (S.loading) return;
  S.loading = true; S.error = null; render();
  try {
    const k = cle();
    const r = await pilotageApi.charge(S.debut, S.mois);
    S.data = r.charge; S.dataCle = k;
    // Une mission ajoutée qui a maintenant une ligne quitte la liste des ajouts.
    S.ajouts = S.ajouts.filter((a) => !S.data.missions.some((m) => m.id === a.id));
  } catch (e) { S.error = e.message; }
  finally { S.loading = false; render(); }
}

/** Onglet Commercial : relu sans effacer l'affichage ; une demande pendant une lecture relit une fois de plus. */
async function loadCom({ silencieux = false } = {}) {
  if (S.comLoading) { S.comRelire = true; return; }
  S.comLoading = true;
  if (!silencieux) { S.comErr = null; render(); }
  try {
    const k = cle();
    const r = await pilotageApi.commercial(S.debut, S.mois);
    if (k === cle()) { S.com = r.commercial; S.comCle = k; }
    S.comErr = null;
  } catch (e) { S.comErr = e.message; }
  finally {
    S.comLoading = false; render();
    if (S.comRelire) { S.comRelire = false; loadCom({ silencieux: true }); }
  }
}

// ---------------- Rendu ----------------

function render() {
  if (!host || !host.isConnected) return;
  // Le champ en cours de saisie garde le focus quand l'écran se redessine (liste « À compléter »).
  const actif = host.contains(document.activeElement) && document.activeElement.id ? document.activeElement.id : null;
  const tabs = `<div class="pl-tabs" role="tablist" aria-label="Pilotage">${LIVRES.map((o) => `<a role="tab" href="#/pilotage/${o.id}" aria-selected="${o.id === S.onglet}" class="${o.id === S.onglet ? "on" : ""}">${esc(o.label)}</a>`).join("")}</div>`;
  host.innerHTML = `<div class="pl" data-onglet="${esc(S.onglet)}">${tabs}${S.onglet === "charge" ? charge() : S.onglet === "commercial" ? commercial() : ""}</div>`;
  if (actif && !S.edit) host.querySelector(`#${CSS.escape(actif)}`)?.focus();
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
  ${o ? `<p class="pl-obj small muted">Objectif de ${esc(eur(o.caMensuel))} HT par mois, soit ${esc(n1(o.jours))} jours à ${esc(eur(o.tjReference))}${o.capaciteJours != null ? `. Capacité de ${esc(n1(o.capaciteJours))} jours par mois` : ""}. <a href="#/reglages" data-pl="reglages">Régler</a>${(S.onglet === "commercial" ? S.comLoading : S.loading) ? ". Mise à jour…" : ""}</p>` : ""}`;
}

/** Valeur d'une mission pour un mois, dans l'unité choisie. */
const val = (m, mois) => m.jours?.[mois] ?? null;
const caMission = (m, j) => (m.tj == null ? 0 : j * m.tj);
const fmt = (x) => (S.unite === "euros" ? eur(x) : n1(x));
const totalMois = (pm) => (S.unite === "euros" ? pm.caSigne + pm.caProbable : pm.total);
const cibleMois = (d) => (S.unite === "euros" ? d.objectif.caMensuel : d.objectif.jours);
const capMois = (d) => (S.unite === "euros" || d.objectif.capaciteJours == null ? null : d.objectif.capaciteJours);
/** Pipe pondéré de la charge (P3), null s'il manque ou n'a pas pu être lu. */
const pipeDe = (d) => (d?.pipe && !d.pipe.erreur && Array.isArray(d.pipe.parMois) ? d.pipe : null);
/** Pipe pondéré d'un mois (rang i de la fenêtre), dans l'unité choisie. */
const pipeMois = (d, i) => { const p = pipeDe(d)?.parMois?.[i]; return p ? (S.unite === "euros" ? p.ca : p.jours) : 0; };
const pct = (x) => `${Math.round((Number(x) || 0) * 100)} %`;
const pl = (n, un, plusieurs) => `${n} ${n > 1 ? plusieurs : un}`;

// ---------------- Graphique (ordinateur) ----------------

function graphique(d) {
  const W = 760, H = 230, G = 34, B = 24, T = 18, n = d.mois.length;
  const pas = (W - G) / n, bw = Math.min(46, pas * 0.62);
  const cible = cibleMois(d), cap = capMois(d);
  const max = Math.max(1, cible, cap ?? 0, ...d.parMois.map((pm, i) => totalMois(pm) + pipeMois(d, i))) * 1.12;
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
    // Pipe pondéré (P3) : au-dessus des barres, en hachures claires.
    const vp = pipeMois(d, i);
    if (vp > 0) {
      const y0 = y(haut + vp), h = y(haut) - y0;
      segs += `<rect class="pl-s pipe" x="${x.toFixed(1)}" y="${y0.toFixed(1)}" width="${bw.toFixed(1)}" height="${Math.max(0, h).toFixed(1)}"><title>${esc(`Pipe pondéré, ${fmt(vp)}${S.unite === "jours" ? " j" : ""} en ${nomMois(m)}`)}</title></rect>`;
    }
    const pm = d.parMois[i], tot = totalMois(pm);
    const rouge = S.unite === "jours" && pm.depasseCapacite;
    return `<g class="${S.focus === m ? "pl-foc" : ""}">${segs}<text class="pl-tot${rouge ? " neg" : ""}" x="${(x + bw / 2).toFixed(1)}" y="${(y(haut + vp) - 5).toFixed(1)}" text-anchor="middle">${esc(S.unite === "euros" ? `${n1(tot / 1000)} k` : n1(tot))}</text><text class="pl-ax" x="${(x + bw / 2).toFixed(1)}" y="${H - 6}" text-anchor="middle">${esc(courtMois(m))}</text></g>`;
  }).join("");
  const ligne = (v, cl, lab) => `<line class="${cl}" x1="${G}" x2="${W}" y1="${y(v).toFixed(1)}" y2="${y(v).toFixed(1)}"/><text class="pl-ax" x="${G - 4}" y="${(y(v) + 4).toFixed(1)}" text-anchor="end">${esc(lab)}</text>`;
  const alt = `Plan de charge de ${nomMois(d.debut)} à ${nomMois(d.fin)}, en ${S.unite}. ${d.parMois.map((pm) => `${maj1(nomMois(pm.mois))} ${S.unite === "euros" ? eur(totalMois(pm)) : `${n1(pm.total)} jours`}`).join(", ")}. Objectif ${S.unite === "euros" ? eur(cible) : `${n1(cible)} jours`} par mois${cap != null ? `, capacité ${n1(cap)} jours` : ""}.${pipeDe(d) ? ` Pipe pondéré, ${d.mois.map((m, i) => `${nomMois(m)} ${fmt(pipeMois(d, i))}`).join(", ")}.` : ""}`;
  const leg = `<div class="pl-leg small muted"><span><i class="pl-k signe"></i>Signé</span><span><i class="pl-k probable"></i>Probable</span><span><i class="pl-k interne"></i>Interne</span>${pipeDe(d) ? `<span><i class="pl-k pipe"></i>Pipe pondéré</span>` : ""}<span><i class="pl-k obj"></i>Objectif</span>${cap != null ? `<span><i class="pl-k cap"></i>Capacité</span>` : ""}</div>`;
  const motif = `<defs><pattern id="pl-hach" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect class="pl-hf" width="6" height="6"/><line class="pl-hl" x1="0" y1="0" x2="0" y2="6"/></pattern></defs>`;
  return `<figure class="pl-graph card"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(alt)}" preserveAspectRatio="xMidYMid meet">${motif}${barres}${ligne(cible, "pl-obj-l", S.unite === "euros" ? `${n1(cible / 1000)} k` : n1(cible))}${cap != null ? ligne(cap, "pl-cap-l", n1(cap)) : ""}</svg>${leg}</figure>`;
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
  const pp = pipeDe(d);
  const vPipe = (x, mois) => { const v = euros ? x.caParMois?.[mois] : x.jours?.[mois]; return v ? esc(euros ? eur(v) : n1(v)) : `<span class="muted">–</span>`; };
  const lignePipe = pp ? `<tr class="pl-pipe"><th scope="row"><button type="button" class="pl-pb" data-pl="pipe" aria-expanded="${S.pipeOuvert}">${ic("chev", "pl-chev")}Pipe pondéré</button> <span class="small muted">${esc(pl(pp.placees.length, "piste", "pistes"))}</span></th>
      ${d.mois.map((mo, i) => { const v = pipeMois(d, i); return `<td class="pl-pv${S.focus === mo ? " foc" : ""}">${v ? esc(fmt(v)) : `<span class="muted">–</span>`}</td>`; }).join("")}
      <td class="pl-t">${esc(fmt(euros ? pp.totaux.ca : pp.totaux.jours))}</td><td class="pl-vb small">Lecture seule, pondéré par la probabilité</td></tr>
    ${S.pipeOuvert ? pp.placees.map((x) => `<tr class="pl-pipe-l"><th scope="row"><span class="pl-nom"><a href="#/pistes/${esc(x.id)}">${esc(x.nom)}</a></span></th>${d.mois.map((mo) => `<td class="pl-pv">${vPipe(x, mo)}</td>`).join("")}<td class="pl-t">${esc(euros ? eur(x.caFenetre) : n1(x.joursFenetre))}</td><td class="pl-vb small">${esc([x.etape, pct(x.probabilite)].filter(Boolean).join(", "))}</td></tr>`).join("")
      || `<tr class="pl-pipe-l"><td colspan="${d.mois.length + 3}" class="small muted" style="text-align:left;padding:6px 10px">Aucune piste placée sur ces mois.</td></tr>` : ""}` : "";
  const restesApres = pp ? pp.parMois.map((x) => `<td class="${x.resteApresEur > 0 ? "pl-reste" : "muted"}${S.focus === x.mois ? " foc" : ""}">${x.resteApresEur > 0 ? esc(euros ? eur(x.resteApresEur) : n1(x.resteApresJours)) : "0"}</td>`).join("") : "";
  const propos = (d.proposes || []).filter((p) => !S.ajouts.some((a) => a.id === p.id));
  const ajout = S.choix
    ? `<div class="pl-ajout"><label for="pl-choix" class="small">Mission à ajouter</label><select id="pl-choix" class="sel" data-pl-choix><option value="">Choisir…</option>${propos.map((p) => `<option value="${esc(p.id)}">${esc(p.nom)} (${esc(p.etat || "")})</option>`).join("")}</select><button type="button" class="btn sm" data-pl="ajout-fermer">Fermer</button></div>`
    : `<button type="button" class="btn sm" data-pl="ajout" ${propos.length ? "" : "disabled title=\"Tous les projets En cours ou Prospect sont déjà dans le tableau\""}>${ic("plus", "ic-sm")}Ajouter une mission</button>`;
  return `<div class="pl-tw"><table class="pl-tab${euros ? " euros" : ""}">
    <caption class="sr">Plan de charge par mission et par mois, en ${euros ? "euros" : "jours"}</caption>
    <thead><tr><th scope="col">Mission</th>${d.mois.map((m) => `<th scope="col" class="${S.focus === m ? "foc" : ""}" data-pl-th="${m}"><abbr title="${esc(nomMois(m))}">${esc(courtMois(m))}</abbr></th>`).join("")}<th scope="col">Total</th><th scope="col">Vendu ou budget</th></tr></thead>
    <tbody>${lignesHTML || `<tr><td colspan="${d.mois.length + 3}" class="empty">Aucune mission planifiée sur ces mois.</td></tr>`}${lignePipe}</tbody>
    <tfoot><tr class="pl-tp"><th scope="row">Total planifié</th>${totaux}<td>${esc(fmt(sommeTot))}</td><td></td></tr>
      <tr class="pl-rs"><th scope="row">Reste pour l'objectif</th>${restes}<td>${esc(euros ? eur(sommeReste) : n1(sommeReste))}</td><td></td></tr>
      ${pp ? `<tr class="pl-rs pl-ra"><th scope="row">Reste après le pipe</th>${restesApres}<td>${esc(euros ? eur(pp.totaux.resteApresEur) : n1(pp.parMois.reduce((t, x) => t + x.resteApresJours, 0)))}</td><td></td></tr>` : ""}</tfoot>
  </table></div>${notePipe(d)}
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
    const i = d.mois.indexOf(m), vp = pipeMois(d, i), pm2 = pipeDe(d)?.parMois?.[i];
    const max = Math.max(tot + vp, cible, capMois(d) ?? 0) * 1.08 || 1;
    const larg = (v) => `${Math.max(0, (v / max) * 100).toFixed(1)}%`;
    const parts = euros ? [["signe", pm.caSigne], ["probable", pm.caProbable]] : [["signe", pm.signe], ["probable", pm.probable], ["interne", pm.interne]];
    const rouge = !euros && pm.depasseCapacite;
    if (vp > 0) parts.push(["pipe", vp]);
    const resume = (euros ? `${eur(tot)} sur ${eur(cible)}` : `${n1(tot)} j sur ${n1(cible)}`) + (vp > 0 ? `, pipe ${euros ? eur(vp) : `${n1(vp)} j`}` : "");
    const det = ouvert ? `<ul class="pl-mm">${ls.filter((x) => val(x, m) != null || x.ajout || !euros).map((x) => {
      const j = val(x, m);
      const alerte = x.alertes?.mois?.[m];
      return `<li class="pl-mi${alerte ? " alerte" : ""}"><div class="pl-mn"><span class="pl-nom"><i class="pjdot ${pjc(x.couleur)}" aria-hidden="true"></i><a href="#/projets/${esc(x.id)}">${esc(x.nom)}</a></span>${pastilleCouche(x.couche)}${alerte ? `<span class="pl-al">${ic("alert", "ic-sm")}${esc(maj1(alerte))}</span>` : ""}</div>
        ${euros ? `<b class="pl-mv">${j ? esc(eur(caMission(x, j))) : "–"}</b>` : `<div class="pl-pm"><button type="button" class="pl-btn" data-pl-pas="-0.5" data-pl-p="${esc(x.id)}" data-pl-m="${m}" aria-label="${esc(`Retirer une demi-journée à ${x.nom} en ${nomMois(m)}`)}" ${!j ? "disabled" : ""}>−</button><b class="pl-mv" aria-live="polite">${j == null ? "0" : esc(n1(j))}</b><button type="button" class="pl-btn" data-pl-pas="0.5" data-pl-p="${esc(x.id)}" data-pl-m="${m}" aria-label="${esc(`Ajouter une demi-journée à ${x.nom} en ${nomMois(m)}`)}" ${(j || 0) >= 31 ? "disabled" : ""}>+</button></div>`}</li>`;
    }).join("")}${(pm2?.pistes || []).map((x) => `<li class="pl-mi pipe"><div class="pl-mn"><span class="pl-nom"><a href="#/pistes/${esc(x.id)}">${esc(x.nom)}</a></span><span class="pl-c pipe">Pipe pondéré</span></div><b class="pl-mv">${esc(euros ? eur(x.ca) : n1(x.jours))}</b></li>`).join("")}</ul>${euros ? "" : `<p class="small muted pl-reste-m">${pm.resteEur > 0 ? `Il reste ${esc(n1(pm.resteJours))} jours à vendre pour l'objectif (${esc(eur(pm.resteEur))}).${pm2 ? ` Après le pipe, ${pm2.resteApresEur > 0 ? `il en reste ${esc(n1(pm2.resteApresJours))}.` : "le reste est couvert."}` : ""}` : "Objectif atteint par le signé."}</p>`}` : "";
    return `<li class="pl-mo${ouvert ? " on" : ""}${S.focus === m ? " foc" : ""}" data-pl-mo="${m}">
      <button type="button" class="pl-mh" data-pl-ouvrir="${m}" aria-expanded="${ouvert}">
        <span class="pl-ml"><b>${esc(maj1(nomMois(m)))}</b><span class="${rouge ? "neg" : ""}">${esc(resume)}</span></span>
        <span class="pl-hb" role="img" aria-label="${esc(`${maj1(nomMois(m))}, ${resume}${rouge ? ", au-dessus de la capacité" : ""}`)}">${parts.filter(([, v]) => v > 0).map(([c, v]) => `<i class="pl-hs ${c}" style="width:${larg(v)}"></i>`).join("")}<i class="pl-cible" style="left:${larg(cible)}"></i></span>
        ${ic("chev", "pl-chev")}
      </button>${det}</li>`;
  }).join("")}</ul>${notePipe(d)}`;
}

/** Pistes du pipe hors du graphique (sans date, déjà dans le plan), ou pipe illisible. */
function notePipe(d) {
  if (d.pipe?.erreur) return `<p class="small muted pl-np">${esc(d.pipe.erreur)}</p>`;
  const pp = pipeDe(d);
  if (!pp) return "";
  const t = [];
  if (pp.nonPlacees.length) t.push(`${pl(pp.nonPlacees.length, "piste du pipe n'est pas placée", "pistes du pipe ne sont pas placées")}, faute de date de signature ou de démarrage.`);
  if (pp.dejaDansPlan.length) t.push(`${pl(pp.dejaDansPlan.length, "piste est déjà dans le plan", "pistes sont déjà dans le plan")} par son projet, elle${pp.dejaDansPlan.length > 1 ? "s ne comptent" : " ne compte"} pas deux fois.`);
  return t.length ? `<p class="small muted pl-np">${esc(t.join(" "))} <a href="#/pilotage/commercial">Onglet Commercial</a></p>` : "";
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
  if (a === "pipe") { S.pipeOuvert = !S.pipeOuvert; render(); }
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

// ---------------- Onglet Commercial (P3) ----------------

const MANQUE = { volume: "volume", signature: "date de signature", demarrage: "démarrage" };
const fd = (d) => (d ? `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}` : "");

function commercial() {
  const k = S.com;
  const tete = enTete(k);
  if (S.comErr && !k) return `${tete}<div class="banner">${ic("alert", "ic-sm")}<span>${esc(S.comErr)} <button class="lnk" type="button" data-pl="relire">Réessayer</button></span></div>`;
  if (!k) return `${tete}<p class="empty">Lecture des pistes…</p>`;
  return `${tete}${S.comErr ? `<div class="banner" style="margin-bottom:10px">${ic("alert", "ic-sm")}<span>${esc(S.comErr)}</span></div>` : ""}
    ${tuiles(k)}${limite(k)}${aCompleter(k)}
    <div class="pl-cols">${entonnoir(k)}${issues(k)}</div>
    ${besoin(k)}`;
}

function tuiles(k) {
  const i = k.indicateurs;
  const couv = i.couverture == null ? "–" : pct(i.couverture);
  return `<div class="kpis pl-kpis">
    <div class="kpi"><span>Pistes en cours</span><b>${i.enCours}</b><small>${esc(`${i.actives} actives avec le nurturing`)}</small></div>
    <div class="kpi"><span>Propositions en attente</span><b>${i.propositions}</b><small>À l'étape Proposition et suivi</small></div>
    <div class="kpi"><span>Pipe pondéré</span><b>${esc(n1(i.pipeJours))}<small> j</small></b><small>${esc(`${eur(i.pipeCa)} HT, dont ${n1(i.placeJours)} j placés sur ces mois`)}</small></div>
    <div class="kpi${i.couverture != null && i.couverture < 0.5 ? " alert" : ""}"><span>Couverture</span><b>${esc(couv)}</b><small>${esc(i.couverture == null ? "Rien à vendre sur ces mois" : `${eur(i.placeCa)} placés pour ${eur(i.resteEur)} à vendre`)}</small></div>
  </div>`;
}

function limite(k) {
  const l = k.limite, m = k.delai?.mesure;
  const mesure = m?.mediane != null ? ` Sur tes ${m.n} pistes gagnées datées, il s'écoule en médiane ${m.mediane} jours entre la création et la signature.` : "";
  if (!l) return `<p class="pl-lim small muted">Pas de creux sur ces mois, donc pas de date limite de signature.</p>`;
  return `<div class="banner info pl-lim">${ic("flag", "ic-sm")}<div><b>${esc(l.message)}</b>
    <p class="small">Délai de signature de ${esc(String(l.delai))} jours. <a href="#/reglages">Le régler</a>.${esc(mesure)}</p></div></div>`;
}

function aCompleter(k) {
  const i = k.indicateurs, liste = k.aCompleter;
  const tete = `<div class="card-h"><h2 id="plc-h">À compléter <span class="count">${liste.length}</span></h2></div>
    <p class="small pl-cpt"><b>${i.completes} sur ${i.enCours}</b> pistes en cours ont une date de signature et un montant.</p>
    <p class="small muted">Pistes en qualification ou en proposition à qui il manque un volume, une date de signature ou un mois de démarrage. Chaque champ part dans Notion dès qu'il change.</p>`;
  if (!liste.length) return `<section class="card pl-sec" aria-labelledby="plc-h">${tete}<p class="empty">Tout est complet. Le pipe est entièrement placé.</p></section>`;
  const tailles = k.tailles || [];
  const ligne = (x) => {
    const b = (f) => S.busy.has(`${x.id}:${f}`);
    const id = (f) => `plc-${f}-${x.id}`;
    const manque = (f) => (x.manques.includes(f) ? " manque" : "");
    return `<li class="pl-pc" data-plc-piste="${esc(x.id)}">
      <div class="pl-pch"><a class="pl-pcn" href="#/pistes/${esc(x.id)}">${esc(x.nom)}</a>
        <span class="small muted">${esc([x.etape, x.issue === "Nurturing" ? "nurturing" : null, x.probabilite != null ? pct(x.probabilite) : null].filter(Boolean).join(", "))}</span>
        <span class="small pl-man">Il manque ${esc(x.manques.map((f) => MANQUE[f]).join(", "))}.</span>
        ${x.dejaDansPlan ? `<span class="small muted">Déjà dans le plan par son projet.</span>` : ""}</div>
      <div class="pl-pcf">
        <div class="fld${manque("volume")}"><label for="${id("ca")}">CA estimé</label><div class="pa-l"><input id="${id("ca")}" data-plc="ca" type="text" inputmode="decimal" autocomplete="off" placeholder="Montant" value="${x.caEstime == null ? "" : esc(String(x.caEstime))}" ${b("ca") ? "disabled" : ""}><span class="pa-u" aria-hidden="true">€ HT</span></div></div>
        <div class="fld${manque("volume")}"><label for="${id("taille")}">ou taille</label><select id="${id("taille")}" class="sel" data-plc="taille" ${b("taille") ? "disabled" : ""}><option value="">Non choisie</option>${tailles.map((t) => `<option value="${esc(t)}" ${t === x.taille ? "selected" : ""}>${esc(t)}</option>`).join("")}</select></div>
        <div class="fld${manque("signature")}"><label for="${id("signature")}">Signature prévue</label><input id="${id("signature")}" data-plc="signature" type="date" value="${esc(x.dateSignature || "")}" ${b("signature") ? "disabled" : ""}></div>
        <div class="fld${manque("demarrage")}"><label for="${id("demarrage")}">Démarrage</label><input id="${id("demarrage")}" data-plc="demarrage" type="month" placeholder="AAAA-MM" pattern="\\d{4}-\\d{2}" value="${esc((x.demarrage || "").slice(0, 7))}" ${b("demarrage") ? "disabled" : ""}></div>
        <div class="fld"><label for="${id("duree")}">Durée</label><div class="pa-l"><input id="${id("duree")}" data-plc="duree" type="number" inputmode="numeric" min="1" max="36" step="1" placeholder="1" value="${x.duree == null ? "" : esc(String(x.duree))}" ${b("duree") ? "disabled" : ""}><span class="pa-u" aria-hidden="true">mois</span></div></div>
      </div></li>`;
  };
  return `<section class="card pl-sec" aria-labelledby="plc-h">${tete}<ul class="pl-pcl">${liste.map(ligne).join("")}</ul>
    <p class="small muted">Sans démarrage, la mission commence le mois qui suit la signature. Sans durée, elle tient en un mois.</p></section>`;
}

/** Barres horizontales (entonnoir, issues), avec leurs nombres. */
function barres(lignes, cl) {
  const max = Math.max(1, ...lignes.map((l) => l.n));
  return `<ul class="pl-hbars ${cl}">${lignes.map((l) => `<li><span class="pl-hbl">${esc(l.label)}</span><span class="pl-hbt" role="img" aria-label="${esc(`${l.label}, ${l.n}`)}"><i class="${esc(l.cl || "")}" style="width:${((l.n / max) * 100).toFixed(1)}%"></i></span><b>${l.n}</b>${l.sous ? `<small class="muted">${esc(l.sous)}</small>` : ""}</li>`).join("")}</ul>`;
}

function entonnoir(k) {
  return `<section class="card pl-sec" aria-labelledby="ple-h"><div class="card-h"><h2 id="ple-h">Entonnoir des pistes en cours</h2></div>
    ${barres(k.entonnoir.map((e) => ({ label: e.etape, n: e.total, sous: e.joursPonderes ? `${n1(e.joursPonderes)} j pondérés` : "" })), "ent")}
    <p class="small muted">Même décompte que l'écran Pistes, issue En cours ou Nurturing.</p></section>`;
}

function issues(k) {
  const cl = { gagnees: "ok", perdues_proposition: "ko", perdues_avant: "ko2", sans_reponse: "nr" };
  return `<section class="card pl-sec" aria-labelledby="pli-h"><div class="card-h"><h2 id="pli-h">Issues depuis l'ouverture de la base</h2></div>
    ${barres(k.issues.map((x) => ({ label: x.label, n: x.n, cl: cl[x.cle] })), "iss")}
    <p class="small muted">Les pistes écartées du sourcing ne comptent pas.</p></section>`;
}

function besoin(k) {
  const euros = S.unite === "euros";
  const v = (x, cle) => (euros ? eur(x[`${cle}Eur`]) : n1(x[`${cle}Jours`]));
  const tot = (cle) => k.besoin.reduce((s, x) => s + (x[`${cle}${euros ? "Eur" : "Jours"}`] || 0), 0);
  const ecartCl = (e) => (e >= 0 ? "pl-ok" : "pl-reste");
  const ecart = (e) => `${e > 0 ? "+" : ""}${euros ? eur(e) : n1(e)}`;
  const corps = ETROIT.matches
    ? `<ul class="pl-bes">${k.besoin.map((x) => `<li><b>${esc(maj1(nomMois(x.mois)))}</b><dl>
        <dt>Reste pour l'objectif</dt><dd>${esc(v(x, "reste"))}</dd><dt>Pipe pondéré</dt><dd>${esc(v(x, "pipe"))}</dd>
        <dt>Écart</dt><dd class="${ecartCl(euros ? x.ecartEur : x.ecartJours)}">${esc(ecart(euros ? x.ecartEur : x.ecartJours))}</dd></dl></li>`).join("")}
        <li class="pl-bes-t"><b>Total</b><dl><dt>Reste pour l'objectif</dt><dd>${esc(euros ? eur(tot("reste")) : n1(tot("reste")))}</dd><dt>Pipe pondéré</dt><dd>${esc(euros ? eur(tot("pipe")) : n1(tot("pipe")))}</dd>
        <dt>Écart</dt><dd class="${ecartCl(tot("ecart"))}">${esc(ecart(tot("ecart")))}</dd></dl></li></ul>`
    : `<div class="pl-tw"><table class="pl-tab pl-btab"><caption class="sr">Besoin et pipe par mois, en ${euros ? "euros" : "jours"}</caption>
        <thead><tr><th scope="col">Mois</th><th scope="col">Reste pour l'objectif</th><th scope="col">Pipe pondéré</th><th scope="col">Écart</th></tr></thead>
        <tbody>${k.besoin.map((x) => `<tr><th scope="row">${esc(maj1(nomMois(x.mois)))}</th><td>${esc(v(x, "reste"))}</td><td>${esc(v(x, "pipe"))}</td><td class="${ecartCl(euros ? x.ecartEur : x.ecartJours)}">${esc(ecart(euros ? x.ecartEur : x.ecartJours))}</td></tr>`).join("")}</tbody>
        <tfoot><tr><th scope="row">Total</th><td>${esc(euros ? eur(tot("reste")) : n1(tot("reste")))}</td><td>${esc(euros ? eur(tot("pipe")) : n1(tot("pipe")))}</td><td class="${ecartCl(tot("ecart"))}">${esc(ecart(tot("ecart")))}</td></tr></tfoot></table></div>`;
  const pp = k.pipe;
  const lien = (x) => `<a href="#/pistes/${esc(x.id)}">${esc(x.nom)}</a>`;
  const hors = [
    pp.nonPlacees.length ? `<p class="small">Pas encore placées, faute de date : ${pp.nonPlacees.map(lien).join(", ")}.</p>` : "",
    pp.dejaDansPlan.length ? `<p class="small muted">Déjà dans le plan par leur projet, comptées une seule fois : ${pp.dejaDansPlan.map(lien).join(", ")}.</p>` : "",
  ].join("");
  return `<section class="card pl-sec" aria-labelledby="plb-h"><div class="card-h"><h2 id="plb-h">Besoin et pipe par mois</h2></div>
    <p class="small muted">Le pipe pondéré vient des pistes placées dans le temps. Un écart négatif reste à trouver.</p>${corps}${hors}</section>`;
}

/** Valeur saisie → valeur pour Notion, ou une erreur à afficher. */
function lireChamp(f, brut) {
  const t = String(brut ?? "").trim();
  if (f === "ca") {
    if (!t) return { prop: "CA estimé ", v: null };
    const n = Number(t.replace(/[\s  €]/g, "").replace(",", "."));
    if (!Number.isFinite(n) || n <= 0) return { err: "Le CA estimé est un montant positif en euros, ou vide." };
    return { prop: "CA estimé ", v: n };
  }
  if (f === "taille") return { prop: "Taille", v: t || null };
  if (f === "signature") {
    if (t && !/^\d{4}-\d{2}-\d{2}$/.test(t)) return { err: "Date de signature au format AAAA-MM-JJ." };
    return { prop: "Date de signature prévue", v: t || null };
  }
  if (f === "demarrage") {
    if (t && !/^\d{4}-(0[1-9]|1[0-2])$/.test(t)) return { err: "Mois de démarrage au format AAAA-MM." };
    return { prop: "Démarrage prévu", v: t ? `${t}-01` : null };
  }
  if (f === "duree") {
    if (!t) return { prop: "Durée (mois)", v: null };
    const n = Number(t);
    if (!Number.isInteger(n) || n < 1 || n > 36) return { err: "La durée est un nombre entier de mois, de 1 à 36." };
    return { prop: "Durée (mois)", v: n };
  }
  return { err: "Champ inconnu." };
}
const CHAMP = { "CA estimé ": ["caEstime", "CA estimé"], "Taille": ["taille", "taille"], "Date de signature prévue": ["dateSignature", "signature prévue"], "Démarrage prévu": ["demarrage", "démarrage"], "Durée (mois)": ["duree", "durée"] };

/** Écrit un champ d'une piste dans Notion (fonction pistes), « Annuler » 6 secondes, puis relit l'onglet. */
async function ecrirePiste(id, f, prop, v, { annuler = true } = {}) {
  const x = S.com?.aCompleter.find((p) => p.id === id);
  const nom = x?.nom ?? "Piste";
  const [cleLoc, label] = CHAMP[prop];
  const avant = x ? x[cleLoc] ?? null : null;
  if (x) x[cleLoc] = typeof v === "string" ? v.slice(0, 10) : v;
  // Dessin différé : le focus a le temps de passer au champ suivant (Tab), qui le garde ensuite.
  S.busy.add(`${id}:${f}`); setTimeout(render, 0);
  try {
    await pistesApi.update(id, { [prop]: v });
    S.dataCle = null; // la charge (pipe) est relue au prochain passage sur l'onglet Charge
    if (annuler) toastUndo(`${nom}, ${label} enregistré dans Notion.`, () => ecrirePiste(id, f, prop, avant, { annuler: false }).then(() => toast("Valeur d'avant rétablie.")));
  } catch (e) {
    if (x) x[cleLoc] = avant;
    toast(e.message, "err");
  } finally {
    S.busy.delete(`${id}:${f}`); render();
    loadCom({ silencieux: true });
  }
}

document.addEventListener("change", (e) => {
  if (!host?.isConnected || !host.contains(e.target)) return;
  const el = e.target.closest?.("[data-plc]");
  if (!el) return;
  const id = el.closest("[data-plc-piste]")?.dataset.plcPiste;
  if (!id) return;
  const f = el.dataset.plc;
  const r = lireChamp(f, el.value);
  if (r.err) { toast(r.err, "err"); return; }
  const x = S.com?.aCompleter.find((p) => p.id === id);
  const [cleLoc] = CHAMP[r.prop];
  const cur = x ? x[cleLoc] ?? null : null;
  if (String(cur ?? "").slice(0, 10) === String(r.v ?? "").slice(0, 10)) return;
  ecrirePiste(id, f, r.prop, r.v);
});
// Entrée dans un champ de la liste : enregistre (le navigateur ne déclenche « change » qu'à la sortie du champ).
document.addEventListener("keydown", (e) => {
  if (e.key !== "Enter" || !e.target.matches?.("[data-plc]") || e.target.tagName !== "INPUT") return;
  e.preventDefault();
  e.target.blur();
});

// ---------------- Réglages, carte « Pilotage » ----------------

const R = { valeur: null, defaut: { objectif_ca_mensuel: 7500, tj_reference: 650, capacite_jours: null, delai_signature_jours: 45 }, err: null, busy: false, lu: false };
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
        <div class="fld"><label for="plr-delai">Délai de signature</label><div class="pa-l"><input id="plr-delai" type="number" inputmode="numeric" min="1" max="365" step="1" required value="${esc(v.delai_signature_jours ?? 45)}"><span class="pa-u" aria-hidden="true">jours</span></div></div>
        <p><button class="btn pri" type="submit" ${R.busy ? "disabled" : ""}>${R.busy ? "Enregistrement…" : "Enregistrer"}</button></p>
      </form>
      <p class="small muted">L'écran Pilotage compare le chiffre d'affaires planifié à cet objectif. Le tarif de référence sert quand une mission n'a pas de TJ vendu dans Notion. Laisse la capacité vide pour ne pas la suivre. Le délai de signature donne la date limite de l'onglet Commercial. 45 jours est une première hypothèse, ajuste-la.${R.valeur ? "" : " Rien n'est encore enregistré, ce sont les valeurs par défaut."}</p>`;
  rHote.innerHTML = `<section class="card" style="margin-top:14px" aria-labelledby="plr-h"><div class="card-h"><h2 id="plr-h">Pilotage</h2></div>${corps}</section>`;
}

async function enregistrerReglage(form) {
  const lire = (id) => String(form.querySelector(id)?.value ?? "").trim().replace(",", ".");
  const obj = Number(lire("#plr-obj")), tj = Number(lire("#plr-tj")), capT = lire("#plr-cap");
  const cap = capT === "" ? null : Number(capT);
  const delai = Number(lire("#plr-delai") || 45);
  if (!(obj > 0)) { toast("L'objectif mensuel doit être un nombre positif.", "err"); return; }
  if (!(tj > 0)) { toast("Le tarif de référence doit être un nombre positif.", "err"); return; }
  if (cap != null && !(cap >= 1 && cap <= 31)) { toast("La capacité va de 1 à 31 jours, ou reste vide.", "err"); return; }
  if (!Number.isInteger(delai) || delai < 1 || delai > 365) { toast("Le délai de signature est un nombre entier de jours, de 1 à 365.", "err"); return; }
  R.busy = true; dessinerReglage();
  try {
    const r = await reglagesApi.enregistrer("pilotage", { objectif_ca_mensuel: obj, tj_reference: tj, capacite_jours: cap, delai_signature_jours: delai });
    R.valeur = r.valeur;
    toast("Réglages du pilotage enregistrés.");
    S.data = null; S.dataCle = null; S.com = null; S.comCle = null; // l'écran Pilotage relit la charge et l'onglet Commercial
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
