// Suivi des agents, lot 1 (31/12/2026, branche suivi-agents-lot1-2026-12-31) : bouton et panneau Agents, message quand
// un travail finit.
//
// Le bouton est dans l'en-tête de tous les écrans et des fiches. Il porte le nombre de travaux qui attendent
// Jean-Baptiste (groupe À toi) et un point quand un agent travaille. Le panneau liste tous les fils, en trois groupes ;
// une ligne ouvre la conversation dans sa fiche ou son écran (ouvrirAgent de agent.js).
//
// Lot 2 (31/12/2026) : « Répondre » ouvre la conversation dans le panneau même, avec tous ses gestes, sans quitter
// l'écran ni la fiche ouverte (epingler de agent.js). La flèche ramène à la liste.
//
// La liste vient de GET /agent/travaux : relue toutes les 5 secondes quand un travail tourne, sinon chaque minute, au
// retour au premier plan, à chaque demande et à chaque fin. Jamais quand la page est cachée.
import { agentApi } from "./api.js";
import { $, esc, ic, fd, toast } from "./ui.js";
import { iconeDe, iconeVue } from "./ariane.js";
import { depingler, epingler, filAffiche, filsAffiches, ouvrirAgent, preparerDans } from "./agent.js";

const VITE = 5000, LENT = 60_000;
const VUE = { contact: "contacts", tache: "todo", projet: "projets", piste: "pistes", echange: "journal", mail: "a-traiter" };
const ETATS = {
  en_cours: ["En cours", "st-encours"], brouillon: ["Brouillon à relire", "st-relire"], copier: ["Texte à copier", "st-relire"],
  changements: ["Changements à valider", "st-attente"], reponse: ["Réponse à lire", "st-relire"], termine: ["Terminé", "st-termine"],
  pas_abouti: ["Pas abouti", "c-crit"], arrete: ["Arrêté", ""],
};
// Mêmes mots que la notification du téléphone (_shared/notifier.ts).
const FINS = {
  brouillon: "Brouillon prêt", copier: "Texte à copier", changements: "Changements à valider", reponse: "Réponse prête",
  pas_abouti: "L'agent n'a pas pu finir", arrete: "Agent arrêté", clos: "Session close", neuf: "Fiche prête pour un agent neuf",
  mail_envoye: "Mail envoyé", mail_non_parti: "Mail non parti",
};
const ECHECS = ["pas_abouti", "mail_non_parti"], A_RELIRE = ["brouillon", "copier", "mail_non_parti"];
const GROUPES = [["a_toi", "À toi"], ["en_cours", "En cours"], ["recents", "Récents"]];

let liste = null, erreur = false, ouvert = false, ouvreur = null, conv = null; // conv : ligne dont la conversation est ouverte dans le panneau
const tel = () => window.matchMedia("(max-width: 900px)").matches;
const connecte = () => !!document.querySelector(".top [data-act='agents']");
const hrefDe = (l) => `#/${l.type === "ecran" ? l.id : `${VUE[l.type]}/${l.id}`}`;
const icone = (l) => l.type === "ecran" ? iconeVue(l.id) : iconeDe(hrefDe(l), VUE[l.type]);

// ---------------------------------------------------------------------------------------------
// Lecture de la liste

let minuteur = 0, enVol = false, encore = false, vifJusqua = 0, demandes = 0, appliquee = 0;

/** Applique une liste reçue, sauf si une plus récente est déjà là (un « C'est vu » peut croiser une relecture). */
function recevoir(n, r) {
  if (n < appliquee || !Array.isArray(r?.lignes)) return;
  appliquee = n; liste = r; erreur = false;
  lireAffiche(); annoncer(); peindre();
}
async function relire() {
  clearTimeout(minuteur);
  if (document.visibilityState !== "visible") return;
  if (!connecte()) { planifier(); return; }
  if (enVol) { encore = true; return; }
  enVol = true;
  const n = ++demandes;
  try { recevoir(n, await agentApi.travaux()); }
  catch { erreur = true; peindre(); }
  enVol = false;
  if (encore) { encore = false; relire(); } else planifier();
}
function planifier() {
  clearTimeout(minuteur);
  if (document.visibilityState !== "visible") return;
  minuteur = setTimeout(relire, liste?.compteurs.enCours || Date.now() < vifJusqua ? VITE : LENT);
}
async function marquer(quoi, l) {
  const n = ++demandes;
  recevoir(n, await agentApi.marquerTravail(quoi, l));
}

/** Le fil affiché dans une page visible est lu : une réponse simple, un échec ou un arrêt sort d'À toi. */
const lus = new Set(), relus = new Set();
function lireAffiche() {
  for (const a of filsAffiches()) {
    const l = liste?.lignes.find((x) => x.cle === a.key);
    if (!l?.fin?.nonLu || a.busy) continue;
    const k = `${l.cle}:${l.fin.id}`;
    // La réponse n'est pas encore dans le fil affiché : il est relu d'abord (paint rappelle ici ensuite).
    if (a.jusqua < l.fin.id && !relus.has(k)) { relus.add(k); a.relire(); continue; }
    if (lus.has(k)) continue;
    lus.add(k);
    marquer("lu", l).catch(() => { lus.delete(k); });
  }
}

// ---------------------------------------------------------------------------------------------
// Message de fin de travail. Une seule fois par fin, même après un rechargement : la dernière fin annoncée de chaque fil
// est gardée dans ce navigateur. Le message reste jusqu'à un geste.

const CLE = "cockpit.travaux.annonces";
const FINIS = new Map(); // clé du fil → ligne
const annonces = () => { try { return JSON.parse(localStorage.getItem(CLE) || "{}") || {}; } catch { return {}; } };

function annoncer() {
  const deja = annonces(), visibles = new Set(filsAffiches().map((f) => f.key));
  let neuf = false;
  for (const l of liste.lignes) {
    if (!l.fin?.nonLu || l.enCours || (deja[l.cle] || 0) >= l.fin.id) continue;
    deja[l.cle] = l.fin.id; neuf = true;
    if (!visibles.has(l.cle) && (!ouvert || conv)) FINIS.set(l.cle, l);
  }
  if (neuf) {
    const garder = Object.fromEntries(Object.entries(deja).sort((a, b) => b[1] - a[1]).slice(0, 100));
    try { localStorage.setItem(CLE, JSON.stringify(garder)); } catch { /* stockage indisponible */ }
  }
  // Lu ou écarté entre-temps (conversation ouverte, autre appareil) : le message n'a plus d'objet.
  for (const k of FINIS.keys()) if (visibles.has(k) || !liste.lignes.some((l) => l.cle === k && l.fin?.nonLu)) FINIS.delete(k);
  peindreFini();
}

let finiHTML = "";
function peindreFini() {
  const el = $("#fini"), l = [...FINIS.values()];
  let h = "";
  if (l.length && connecte()) {
    const echec = l.some((x) => ECHECS.includes(x.fin.resultat));
    const titre = l.length > 1 ? `${l.length} travaux sont ${echec ? "finis" : "prêts"}` : FINS[l[0].fin.resultat] ?? FINS.reponse;
    h = `<div class="fini${echec ? " ko" : ""}">${ic(l.length > 1 ? "agents" : echec ? "alert" : icone(l[0]))}
      <div class="fini-t"><b>${esc(titre)}</b>${l.length > 1 ? "" : `<span>${esc(l[0].nom)}</span>`}</div>
      <div class="fini-b"><button class="btn sm pri" type="button" data-fini="ouvrir">${l.length === 1 && A_RELIRE.includes(l[0].fin.resultat) ? "Relire" : "Voir"}</button>
      <button class="btn sm ghost" type="button" data-fini="tard">Plus tard</button></div></div>`;
  }
  if (h !== finiHTML) { finiHTML = h; el.innerHTML = h; }
  placerFini();
}
/**
 * Le message est en haut à droite. S'il y couvrait l'en-tête, les boutons ou la saisie d'une conversation, ou le champ en
 * cours de saisie, il passe à gauche de cette conversation, ou juste sous ses boutons, sinon en bas.
 */
function placerFini() {
  const m = $("#fini .fini"), a = document.activeElement;
  if (!m) return;
  m.classList.remove("bas"); m.style.top = m.style.right = "";
  // Sur téléphone, le panneau Agents ouvert cache les autres conversations.
  const zones = [...(ouvert && tel() ? $("#agts") : document).querySelectorAll(".agts-h, .agp-h, .ag-top, .ag-form")];
  if (a?.matches?.("input, textarea, [contenteditable='true']")) zones.push(a);
  const pris = zones.filter((z) => z.getClientRects().length).map((z) => [z, z.getBoundingClientRect()]);
  const bas = window.visualViewport ? window.visualViewport.offsetTop + window.visualViewport.height : window.innerHeight;
  const gene = () => {
    const x = m.getBoundingClientRect();
    if (x.left < 8 || x.bottom > bas) return [m, x];
    return pris.find(([, y]) => x.left < y.right && y.left < x.right && x.top < y.bottom && y.top < x.bottom);
  };
  const g = gene();
  if (!g) return;
  const cadre = g[0].closest(".agp, #agts, .dr-side");
  const essayer = (cote, px) => { m.style[cote] = `${Math.round(px)}px`; if (!gene()) return true; m.style[cote] = ""; return false; };
  const gauche = () => !tel() && essayer("right", window.innerWidth - cadre.getBoundingClientRect().left + 16);
  const dessous = () => { const t = cadre.querySelector(".ag-top"); return !!t && essayer("top", t.getBoundingClientRect().bottom + 8); };
  // Dans une fiche, la gauche est prise par les boutons de la fiche : sous ceux de la conversation d'abord.
  if (cadre && (cadre.matches(".dr-side") ? dessous() || gauche() : gauche() || dessous())) return;
  m.classList.add("bas");
}
$("#fini").addEventListener("click", (e) => {
  const g = e.target.closest("[data-fini]")?.dataset.fini;
  if (!g) return;
  const l = [...FINIS.values()];
  if (g === "ouvrir" && l.length === 1 && !aller(l[0])) return;
  FINIS.clear(); peindreFini();
  if (g !== "ouvrir" || l.length < 2) return;
  if (conv) retourListe(); else ouvrir(document.querySelector("#drawer.on [data-act='agents']") || document.querySelector(".top [data-act='agents']"));
});
document.addEventListener("focusin", placerFini);
// Fenêtre Agent déplacée ou agrandie, page redimensionnée.
document.addEventListener("pointerup", () => setTimeout(placerFini, 0));
window.addEventListener("resize", placerFini);

// ---------------------------------------------------------------------------------------------
// Bouton de l'en-tête

export const boutonAgents = () => `<button class="btn sm agtsbtn" data-act="agents" type="button" aria-haspopup="dialog" aria-expanded="false" title="Travaux des agents" aria-label="Agents">${ic("agents", "ic-sm")}<span class="nl">Agents</span><span class="nbadge avenir" hidden></span><i class="tv-act" aria-hidden="true" hidden></i></button>`;

function peindreBoutons() {
  const { aToi = 0, enCours = 0 } = liste?.compteurs ?? {};
  const nom = ["Agents", aToi ? `${aToi} ${aToi > 1 ? "travaux t'attendent" : "travail t'attend"}` : "", enCours ? `${enCours} en cours` : ""].filter(Boolean).join(", ");
  for (const b of document.querySelectorAll("[data-act='agents']")) {
    const n = b.querySelector(".nbadge");
    n.hidden = !aToi; n.textContent = aToi || "";
    b.querySelector(".tv-act").hidden = !enCours;
    b.setAttribute("aria-label", nom); b.title = nom === "Agents" ? "Travaux des agents" : nom;
    b.setAttribute("aria-expanded", String(ouvert));
  }
}

// ---------------------------------------------------------------------------------------------
// Panneau

const heure = (iso) => {
  const d = new Date(iso), h = d.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });
  return d.toDateString() === new Date().toDateString() ? h : `${fd(iso)}, ${h}`;
};
const duree = (iso) => {
  const s = Math.max(0, Math.floor((Date.now() - Date.parse(iso)) / 1000));
  return s < 60 ? `${s} s` : `${Math.floor(s / 60)} min ${String(s % 60).padStart(2, "0")} s`;
};

function ligneHTML(l) {
  const [lab, cl] = ETATS[l.etat] ?? ETATS.termine;
  return `<li class="tv-r"><button class="tv-l" type="button" data-tv="${esc(l.cle)}">${ic(icone(l))}<span class="tv-c">
      <span class="tv-n">${esc(l.nom)}</span><span class="tv-d">${esc(l.demande)}</span>
      <span class="tv-s"><span class="chip ${cl}">${esc(lab)}</span><time datetime="${esc(l.le)}">${esc(heure(l.le))}</time></span>
      ${l.enCours && l.depuis ? `<span class="tv-e"><i class="tv-act" aria-hidden="true"></i><span>${esc(l.etape || "L'agent travaille")}</span><span class="tv-t" data-tv-depuis="${esc(l.depuis)}">${duree(l.depuis)}</span></span>` : ""}
      ${l.raison ? `<span class="tv-x">${esc(l.raison)}</span>` : ""}</span></button>
    <span class="tv-b"><button class="btn sm" type="button" data-tv-rep="${esc(l.cle)}" aria-label="Répondre, ${esc(l.nom)}">Répondre</button>
    ${l.groupe === "a_toi" ? `<button class="btn sm ghost" type="button" data-tv-vu="${esc(l.cle)}" aria-label="C'est vu, ${esc(l.nom)}">C'est vu</button>` : ""}</span></li>`;
}

let panneauHTML = "";
function peindrePanneau() {
  if (!ouvert) return;
  const el = $("#agts-b");
  const de = (g) => liste.lignes.filter((l) => l.groupe === g);
  let h;
  if (!liste) h = `<p class="muted tv-vide">${erreur ? "La liste n'a pas pu être lue. Elle se relit toute seule dès que possible." : "Chargement…"}</p>`;
  else {
    h = de("a_toi").length || de("en_cours").length ? "" : `<p class="muted tv-vide">Rien n'est en cours et rien ne t'attend.</p>`;
    for (const [g, titre] of GROUPES) {
      const l = de(g);
      if (l.length) h += `<section class="tv-g"><h3>${titre}${g === "recents" ? "" : ` <span class="tv-nb">${l.length}</span>`}</h3><ul>${l.map(ligneHTML).join("")}</ul></section>`;
    }
  }
  // Les durées changent chaque seconde sans redessiner ; le reste seulement s'il a changé, en gardant le focus.
  const sans = h.replace(/(data-tv-depuis="[^"]*">)[^<]*/g, "$1");
  if (sans === panneauHTML) return;
  panneauHTML = sans;
  const f = el.contains(document.activeElement) ? document.activeElement.dataset : null;
  el.innerHTML = h;
  if (f) ([...el.querySelectorAll("button")].find((b) => ["tv", "tvRep", "tvVu"].some((k) => f[k] && b.dataset[k] === f[k])) ?? $("[data-agts-close]")).focus({ preventScroll: true });
}
function peindre() { peindreBoutons(); peindrePanneau(); }

/** En-tête du panneau : la liste, ou le nom de la conversation ouverte avec le retour et l'accès à la fiche. */
function peindreTete() {
  $("#agts").classList.toggle("conv", !!conv);
  $("#agts-b").hidden = !!conv; $("#agts-c").hidden = !conv;
  $("[data-agts-retour]").hidden = $("[data-agts-fiche]").hidden = !conv;
  $("#agts-i").toggleAttribute("hidden", !!conv); // SVG : pas de propriété hidden
  $("#agts-t").textContent = conv ? conv.nom : "Agents";
  if (conv) $("[data-agts-fiche]").textContent = conv.type === "ecran" ? "Voir l'écran" : conv.type === "mail" ? "Voir le mail" : "Voir la fiche";
}
function repondre(l, ecrire = !tel()) {
  conv = l;
  FINIS.delete(l.cle); peindreFini();
  peindreTete(); epingler(l);
  // Au clavier, la saisie est prête. Sur téléphone, elle ouvrirait le clavier par-dessus la réponse à lire.
  const ta = ecrire ? $("#agts-c [data-ag-in]") : null;
  (ta ?? $("[data-agts-retour]")).focus({ preventScroll: true });
  ta?.setSelectionRange(ta.value.length, ta.value.length);
}
/**
 * Demande depuis la recherche (lot 3) : la conversation s'ouvre dans le panneau, saisie prête, texte déjà écrit s'il y en a
 * un. Rien ne part sans Envoyer. l : { cle, type, id, nom }.
 */
export function demanderA(l, texte = "") {
  if (tel() && document.querySelector(".ed.plein:not([hidden])")) { toast("Enregistre ou ferme d'abord l'éditeur.", "err"); return; }
  if (!ouvert) ouvrir(document.querySelector("#drawer.on [data-act='agents']") || document.querySelector(".top [data-act='agents']"));
  preparerDans(l.cle, texte);
  repondre(liste?.lignes.find((x) => x.cle === l.cle) ?? l, true);
}
function retourListe() {
  const cle = conv.cle;
  FINIS.clear(); peindreFini(); // la liste les montre, comme à l'ouverture du panneau
  document.body.classList.remove("ag-typing"); // la saisie disparaît, le clavier du téléphone avec
  conv = null; depingler(); peindreTete(); panneauHTML = ""; peindrePanneau(); relire();
  ([...document.querySelectorAll("#agts [data-tv-rep]")].find((b) => b.dataset.tvRep === cle) ?? $("[data-agts-close]")).focus({ preventScroll: true });
}

let seconde = 0;
function ouvrir(bouton) {
  if (ouvert) { fermer(); return; }
  ouvert = true; ouvreur = bouton; panneauHTML = "";
  const p = $("#agts");
  conv = null; peindreTete();
  p.hidden = false; p.setAttribute("aria-modal", String(tel()));
  FINIS.clear(); peindreFini();
  peindre(); relire();
  seconde = setInterval(() => { for (const t of document.querySelectorAll("[data-tv-depuis]")) t.textContent = duree(t.dataset.tvDepuis); }, 1000);
  $("[data-agts-close]").focus({ preventScroll: true });
}
function fermer(rendreFocus = true) {
  if (!ouvert) return;
  ouvert = false; clearInterval(seconde);
  $("#agts").hidden = true; $("#agts-b").innerHTML = ""; conv = null; depingler(); peindreTete();
  document.body.classList.remove("ag-typing");
  peindreBoutons(); lireAffiche();
  if (!rendreFocus) return;
  // L'écran a pu être redessiné : le même bouton, dans la fiche ouverte ou dans l'en-tête.
  const b = ouvreur?.isConnected && ouvreur.getClientRects().length ? ouvreur : document.querySelector("#drawer.on [data-act='agents']") || document.querySelector(".top [data-act='agents']");
  b?.focus({ preventScroll: true });
}

/** Ouvre la fiche, le mail ou l'écran sur sa conversation. Rend false si l'éditeur plein écran est ouvert (téléphone). */
function aller(l) {
  if (tel() && document.querySelector(".ed.plein:not([hidden])")) { toast("Enregistre ou ferme d'abord l'éditeur.", "err"); return false; }
  fermer(false);
  FINIS.delete(l.cle); peindreFini();
  if (filAffiche()?.key !== l.cle && location.hash !== hrefDe(l)) location.hash = hrefDe(l);
  ouvrirAgent(l.cle);
  return true;
}

document.addEventListener("click", (e) => {
  const b = e.target.closest?.("[data-act='agents']");
  if (b) ouvrir(b);
});
$("#agts").addEventListener("click", async (e) => {
  if (e.target.closest("[data-agts-close]")) { fermer(); return; }
  if (e.target.closest("[data-agts-retour]")) { retourListe(); return; }
  if (e.target.closest("[data-agts-fiche]")) { aller(conv); return; }
  // Lien vers une fiche ou un écran dans la conversation : le panneau laisse la place.
  if (e.target.closest("#agts-c a[href^='#/']")) { fermer(false); return; }
  const cle = (sel, k) => { const b = e.target.closest(sel); return b && liste?.lignes.find((l) => l.cle === b.dataset[k]); };
  const vu = cle("[data-tv-vu]", "tvVu");
  if (vu) { try { await marquer("vu", vu); } catch (x) { toast(x.message, "err"); } return; }
  const rep = cle("[data-tv-rep]", "tvRep");
  if (rep) { repondre(rep); return; }
  const l = cle("[data-tv]", "tv");
  if (l) aller(l);
});
// Échap ferme le panneau d'abord, pas la fiche dessous. Plein écran (téléphone), le focus reste dans le panneau.
document.addEventListener("keydown", (e) => {
  // L'éditeur d'un mail ou une image en grand, au-dessus du panneau, gèrent Échap eux-mêmes.
  if (!ouvert || document.body.classList.contains("ed-on") || document.querySelector(".ag-zoom")) return;
  if (e.key === "Escape" && !e.isComposing) { e.preventDefault(); e.stopPropagation(); if (conv) retourListe(); else fermer(); return; }
  if (e.key !== "Tab" || !tel()) return;
  const f = [...$("#agts").querySelectorAll("button, a[href], summary, textarea, input:not([type=file])")].filter((x) => !x.disabled && x.getClientRects().length), i = f.indexOf(document.activeElement);
  if (e.shiftKey ? i <= 0 : i === f.length - 1) { e.preventDefault(); f.at(e.shiftKey ? -1 : 0)?.focus(); }
}, true);

// ---------------------------------------------------------------------------------------------
// Quand relire

// Une demande part ou finit : relecture tout de suite, puis rapprochée le temps que le serveur la range.
window.addEventListener("cockpit:agent-travail", () => { vifJusqua = Date.now() + 20_000; setTimeout(relire, 600); });
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") relire(); else clearTimeout(minuteur); });
navigator.serviceWorker?.addEventListener("message", (e) => { if (e.data?.type === "agent-fini") relire(); });
// Le fil affiché a changé, ou l'écran a été redessiné (nouveau bouton).
window.addEventListener("cockpit:agent-place", () => { if (liste) { lireAffiche(); annoncer(); } });
window.addEventListener("cockpit:vue", () => { peindreBoutons(); if (!liste) relire(); });
