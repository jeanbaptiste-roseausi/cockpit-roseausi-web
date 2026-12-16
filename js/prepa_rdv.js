// Association des cartes Prépa aux rendez-vous de l'agenda (16/12/2026, branche prepa-rdv-association-2026-12-16).
// Module sans dépendance, partagé par Ma journée, la liste « À venir » du Journal et l'Agenda semaine, et testé seul.
//
// Règle :
//   1. Une carte va d'abord au rendez-vous du même jour (Paris) qui porte son titre (titres normalisés égaux). Si
//      plusieurs rendez-vous du jour portent ce titre, le plus proche en heure l'emporte.
//   2. À défaut, une carte ne va à un rendez-vous par l'heure que si l'écart est de 15 minutes au plus (le formulaire
//      Préparer reprend l'heure exacte du rendez-vous : une carte renommée garde son lien). Le plus proche d'abord.
//      Une carte dont le titre est celui d'un autre rendez-vous du même jour n'est jamais prise par l'heure.
//   3. Une carte ne va jamais à plus d'un rendez-vous, un rendez-vous n'a qu'une carte.

/** Écart maximal, en millisecondes, pour rattacher une carte à un rendez-vous par l'heure seule. */
export const ECART_MAX_MS = 15 * 60_000;

const PARIS = new Intl.DateTimeFormat("fr-CA", { timeZone: "Europe/Paris" });
/** Jour (AAAA-MM-JJ, Paris) d'une date ISO, avec ou sans heure. */
export const jourParis = (iso) => iso ? PARIS.format(new Date(/T/.test(iso) ? iso : iso + "T12:00:00Z")) : "";
/** Titre comparable : sans accents ni casse, espaces resserrés. */
export const titreNormalise = (s) => String(s ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\s+/g, " ").trim();

const aHeure = (iso) => !!iso && /T/.test(iso) && !Number.isNaN(Date.parse(iso));
const ecart = (a, b) => aHeure(a) && aHeure(b) ? Math.abs(Date.parse(a) - Date.parse(b)) : Infinity;

/**
 * Associe les cartes Prépa aux rendez-vous. `rdvs` : { debut, titre, journee? }, `cartes` : { id, titre, date }.
 * Rend une Map rendez-vous (l'objet de la liste) → carte. Un rendez-vous sans carte n'y est pas.
 */
export function associerPrepas(rdvs, cartes) {
  const out = new Map();
  const rs = (rdvs || []).filter((r) => r?.debut).map((r) => ({ r, j: jourParis(r.debut), t: titreNormalise(r.titre), h: !r.journee && aHeure(r.debut) }));
  const cs = (cartes || []).filter((c) => c?.date).map((c) => ({ c, j: jourParis(c.date), t: titreNormalise(c.titre) }));
  if (!rs.length || !cs.length) return out;
  const titresDuJour = new Map();
  for (const x of rs) if (x.t) { if (!titresDuJour.has(x.j)) titresDuJour.set(x.j, new Set()); titresDuJour.get(x.j).add(x.t); }

  const prisR = new Set(), prisC = new Set();
  const attribuer = (paires) => {
    paires.sort((a, b) => a.d - b.d || a.ir - b.ir || a.ic - b.ic);
    for (const p of paires) {
      if (prisR.has(p.ir) || prisC.has(p.ic)) continue;
      prisR.add(p.ir); prisC.add(p.ic); out.set(rs[p.ir].r, cs[p.ic].c);
    }
  };
  // 1. Même titre, même jour.
  const parTitre = [];
  rs.forEach((x, ir) => cs.forEach((y, ic) => { if (x.t && x.j === y.j && x.t === y.t) parTitre.push({ ir, ic, d: ecart(x.r.debut, y.c.date) }); }));
  attribuer(parTitre);
  // 2. Par l'heure, 15 minutes au plus, sauf carte au titre d'un rendez-vous du jour.
  const parHeure = [];
  rs.forEach((x, ir) => {
    if (prisR.has(ir) || !x.h) return;
    cs.forEach((y, ic) => {
      if (prisC.has(ic) || x.j !== y.j || (y.t && titresDuJour.get(y.j)?.has(y.t))) return;
      const d = ecart(x.r.debut, y.c.date);
      if (d <= ECART_MAX_MS) parHeure.push({ ir, ic, d });
    });
  });
  attribuer(parHeure);
  return out;
}
