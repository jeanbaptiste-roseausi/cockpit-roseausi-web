// Appels aux Edge Functions avec le jeton de la session en cours.
import { SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY } from "../config.js";
import { sessionPourAppel, renouvelerSession, deconnexionLocale } from "./session.js";

export class ApiError extends Error {
  constructor(status, code, message, details) { super(message); this.status = status; this.code = code; this.details = details; }
}

const RESEAU = "Réseau indisponible, vérifie ta connexion.";

/** Jeton de la session pour un appel (renouvelé d'abord s'il expire dans moins de 60 s). */
async function jetonPourAppel() {
  const { session, reseau } = await sessionPourAppel();
  if (session) return session.access_token;
  if (reseau) throw new ApiError(0, "network", RESEAU);
  throw new ApiError(401, "no_session", "Connexion requise.");
}

/**
 * Envoi avec rejeu sur 401 (session persistante, 08/12/2026) : le jeton refusé est renouvelé une fois (renouvellement
 * partagé entre les appels parallèles), puis la requête est rejouée. La session n'est oubliée, localement, que si le
 * serveur refuse le renouvellement ou si la requête rejouée est encore refusée. Une panne réseau ne déconnecte jamais.
 */
async function envoyer(envoi) {
  let jeton = await jetonPourAppel();
  let res;
  try { res = await envoi(jeton); } catch { throw new ApiError(0, "network", RESEAU); }
  if (res.status !== 401) return res;
  const r = await renouvelerSession(jeton);
  if (r.reseau) throw new ApiError(0, "network", RESEAU);
  if (!r.session) { deconnexionLocale("renouvellement refusé"); return res; }
  jeton = r.session.access_token;
  try { res = await envoi(jeton); } catch { throw new ApiError(0, "network", RESEAU); }
  if (res.status === 401) deconnexionLocale("requête rejouée refusée");
  return res;
}

// Le paramètre ?simuler (panne de Notion simulée, recette du lot M) a été retiré le 26/11/2026 :
// une panne ne se simule plus que dans les tests locaux (tests/page.test.mjs).
try { sessionStorage.removeItem("cockpit.simulation"); } catch { /* stockage indisponible */ }

export async function call(fn, path = "", { method = "GET", body } = {}) {
  const res = await envoyer((jeton) => fetch(`${SUPABASE_URL}/functions/v1/${fn}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${jeton}`,
      apikey: SUPABASE_PUBLISHABLE_KEY,
      ...(body ? { "Content-Type": "application/json" } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  }));
  let data = null;
  try { data = await res.json(); } catch { /* réponse vide */ }
  if (!res.ok) {
    const err = data?.error ?? {};
    throw new ApiError(res.status, err.code ?? "http", err.message ?? `Erreur ${res.status}`, err.details);
  }
  return data;
}

/**
 * Appel avec étapes en direct (27/11/2026) : la fonction agent renvoie une ligne JSON par étape, puis la réponse.
 * onEtape reçoit chaque étape ; la promesse rend la réponse habituelle. Une fonction qui répond encore en JSON
 * (ancienne version, demande de livrable, erreur de validation) est lue comme avant.
 */
export async function callFlux(fn, path, body, onEtape) {
  const res = await envoyer((jeton) => fetch(`${SUPABASE_URL}/functions/v1/${fn}${path}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${jeton}`, apikey: SUPABASE_PUBLISHABLE_KEY, "Content-Type": "application/json", Accept: "application/x-ndjson, application/json" },
    body: JSON.stringify(body),
  }));
  if (!(res.headers.get("content-type") || "").includes("ndjson") || !res.body) {
    let data = null;
    try { data = await res.json(); } catch { /* réponse vide */ }
    if (!res.ok) {
      const err = data?.error ?? {};
      throw new ApiError(res.status, err.code ?? "http", err.message ?? `Erreur ${res.status}`, err.details);
    }
    return data;
  }
  const lecteur = res.body.getReader(), dec = new TextDecoder();
  let reste = "", fin = null, erreur = null;
  const ligne = (l) => {
    if (!l.trim()) return;
    let o; try { o = JSON.parse(l); } catch { return; }
    if (o.etape) { try { onEtape?.(o.etape); } catch { /* affichage seulement */ } }
    else if (o.fin) fin = o.fin;
    else if (o.erreur) erreur = o.erreur;
  };
  try {
    for (;;) {
      const { value, done } = await lecteur.read();
      if (done) break;
      reste += dec.decode(value, { stream: true });
      const l = reste.split("\n"); reste = l.pop();
      l.forEach(ligne);
    }
    ligne(reste + dec.decode());
  } catch {
    // Code « coupe » (09/12/2026) : la demande est partie, le serveur va au bout de l'échange ; la page relit le fil.
    throw new ApiError(0, "coupe", "La connexion a été coupée pendant l'échange. Réessaie dans un instant.");
  }
  if (erreur) throw new ApiError(erreur.status ?? 500, erreur.code ?? "http", erreur.message ?? "L'agent n'a pas pu répondre.");
  if (!fin) throw new ApiError(0, "coupe", "La connexion a été coupée pendant l'échange. Réessaie dans un instant.");
  return fin;
}

// Une entrée par fiche. L'agent de fiche ajoutera la sienne ici.
export const contactsApi = {
  list: () => call("contacts"),
  schema: () => call("contacts", "/schema"),
  get: (id) => call("contacts", `/${id}`),
  aCreer: () => call("contacts", "/a-creer"),
  doublons: (nom) => call("contacts", `/doublons?nom=${encodeURIComponent(nom)}`),
  // Fiche alignée sur l'artefact (26/11/2026) : échanges du contact, Mémoire (corps de la page Notion).
  // Échanges en fil chronologique (08/12/2026) : fil, fiche courte, saisie, Annuler, recherche.
  echanges: (id, frais = false) => call("contacts", `/${id}/echanges${frais ? "?frais=1" : ""}`),
  echange: (canal, id) => call("contacts", `/echanges/${encodeURIComponent(canal)}/${encodeURIComponent(id)}`),
  saisieEchange: (b) => call("contacts", "/echanges/saisie", { method: "POST", body: b }),
  annulerEchange: (b) => call("contacts", "/echanges/annuler", { method: "POST", body: b }),
  rechercheEchanges: (q) => call("contacts", `/echanges/recherche?q=${encodeURIComponent(q)}`),
  memoire: (id, frais = false) => call("contacts", `/${id}/memoire${frais ? "?frais=1" : ""}`),
  memoireBloc: (id, bloc) => call("contacts", `/${id}/memoire/${bloc}`),
  create: (values, { piste = null, confirmerDoublon = false, confirmerDoublonOrganisation = false } = {}) => call("contacts", "", { method: "POST", body: { values, ...(piste ? { piste } : {}), confirmerDoublon, ...(confirmerDoublonOrganisation ? { confirmerDoublonOrganisation } : {}) } }),
  update: (id, changes, avant) => call("contacts", `/${id}`, { method: "PATCH", body: { changes, ...(avant ? { avant } : {}) } }),
};

export const todoApi = {
  list: ({ scope, contact } = {}) => call("todo", contact ? `?contact=${encodeURIComponent(contact)}` : scope ? `?scope=${encodeURIComponent(scope)}` : ""),
  schema: () => call("todo", "/schema"),
  get: (id) => call("todo", `/${id}`),
  update: (id, changes, avant) => call("todo", `/${id}`, { method: "PATCH", body: { changes, ...(avant ? { avant } : {}) } }),
  create: (values) => call("todo", "", { method: "POST", body: { values } }),
  // Onglet Détail (30/11/2026) : corps de la page Notion de la tâche, lecture seule.
  detail: (id, frais = false) => call("todo", `/${id}/detail${frais ? "?frais=1" : ""}`),
  detailBloc: (id, bloc) => call("todo", `/${id}/detail/${bloc}`),
};

export const projetsApi = {
  list: () => call("projets"),
  get: (id) => call("projets", `/${id}`),
  update: (id, changes, avant) => call("projets", `/${id}`, { method: "PATCH", body: { changes, ...(avant ? { avant } : {}) } }),
  // Couleurs des projets (07/12/2026) : celles qui manquent sont attribuées et écrites dans Notion, puis toutes rendues.
  couleurs: () => call("projets", "/couleurs", { method: "POST", body: {} }),
  // Météo forcée jusqu'à une date, et rendue à l'automate (08/12/2026).
  forcerMeteo: (id, body) => call("projets", `/${id}/meteo`, { method: "POST", body }),
  rendreMeteo: (id) => call("projets", `/${id}/meteo/rendre`, { method: "POST", body: {} }),
};

// Lot 2 : pistes (base Pistes/Opportunités) et réseau (parcours et mises en lien, base Contacts).
export const pistesApi = {
  list: () => call("pistes"),
  ofContact: (id) => call("pistes", `?contact=${encodeURIComponent(id)}`),
  ofProjet: (id) => call("pistes", `?projet=${encodeURIComponent(id)}`),
  get: (id) => call("pistes", `/${id}`),
  echanges: (id, frais = false) => call("pistes", `/${id}/echanges${frais ? "?frais=1" : ""}`),
  update: (id, changes, avant) => call("pistes", `/${id}`, { method: "PATCH", body: { changes, ...(avant ? { avant } : {}) } }),
  schema: () => call("pistes", "/schema"),
  // Création (26/11/2026) : pistes proches d'abord, puis création confirmée.
  doublons: (nom, contacts = []) => call("pistes", `/doublons?nom=${encodeURIComponent(nom)}&contacts=${encodeURIComponent(contacts.join(","))}`),
  create: (values, { confirmerDoublon = false, parcours = true } = {}) => call("pistes", "", { method: "POST", body: { values, confirmerDoublon, parcours } }),
  // Onglet Détail (08/12/2026) : corps de la page Notion de la piste.
  detail: (id, frais = false) => call("pistes", `/${id}/detail${frais ? "?frais=1" : ""}`),
  detailBloc: (id, bloc) => call("pistes", `/${id}/detail/${bloc}`),
  // Pistes du sourcing (08/12/2026) : Retenir (tâche TO DO, Prospect identifié, Trié le) et son Annuler.
  retenir: (id, tache) => call("pistes", `/${id}/retenir`, { method: "POST", body: { tache } }),
  annulerRetenir: (id, { tache, avant }) => call("pistes", `/${id}/retenir/annuler`, { method: "POST", body: { tache, avant } }),
};

// Onglet Détail modifiable au clic (08/12/2026) : mêmes routes dans les fonctions todo, contacts, pistes et journal.
export const detailApi = {
  // Onglet Détail en Markdown (08/12/2026) : lecture, enregistrement { avant, md } (Annuler : le même en sens inverse).
  markdown: (fn, id) => call(fn, `/${id}/detail/markdown`),
  enregistrer: (fn, id, body) => call(fn, `/${id}/detail/markdown`, { method: "POST", body }),
};

export const reseauApi = {
  list: () => call("reseau"),
  update: (id, changes) => call("reseau", `/${id}`, { method: "PATCH", body: { changes } }),
  relier: (recommandeur, recommande) => call("reseau", "/lien", { method: "POST", body: { recommandeur, recommande } }),
  // Retire une mise en lien et remet les étapes d'avant (Annuler du message, Jean-Baptiste seul).
  retirerLien: (recommandeur, recommande, etapes) => call("reseau", "/lien", { method: "POST", body: { recommandeur, recommande, retirer: true, etapes } }),
  creer: (values) => call("reseau", "/contact", { method: "POST", body: values }),
};

// Lot 3 : fil Agent des fiches Contact et Tâche (type : "contact" ou "tache").
export const agentApi = {
  fil: (type, id) => call("agent", `/${type}/${id}`),
  fraicheur: (type, id, force = false) => call("agent", `/fraicheur/${type}/${id}${force ? "?force=1" : ""}`),
  // Images (07/12/2026) : [{ media_type, data }] en base64, réduites par la page ; absentes, l'appel reste texte seul.
  envoyer: (type, id, texte, onEtape, images) => callFlux("agent", `/${type}/${id}`, { texte, ...(images?.length ? { images } : {}) }, onEtape),
  annuler: (n) => call("agent", `/action/${n}/annuler`, { method: "POST", body: {} }),
  appliquer: (n) => call("agent", `/action/${n}/appliquer`, { method: "POST", body: {} }),
  // Agent d'écran (lot 3 bis ; un fil par écran depuis le 26/11/2026, soir) et gestes groupés.
  filEcran: (vue) => call("agent", `/ecran/${vue}`),
  envoyerEcran: (vue, texte, ecran, onEtape, images) => callFlux("agent", `/ecran/${vue}`, { texte, ecran, ...(images?.length ? { images } : {}) }, onEtape),
  groupe: (n, geste, body = {}) => call("agent", `/groupe/${n}/${geste}`, { method: "POST", body }),
  // Mémoire dans la fiche (27/11/2026) : Clore et Agent neuf (fiche), Nouveau fil (écran), Arrêter (les deux).
  clore: (type, id, neuf = false, onEtape) => callFlux("agent", `/${type}/${id}/${neuf ? "neuf" : "clore"}`, {}, onEtape),
  nouveauFil: (vue) => call("agent", `/ecran/${vue}/nouveau`, { method: "POST", body: {} }),
  nouveauFilMail: (fil) => call("agent", `/mail/${encodeURIComponent(fil)}/nouveau`, { method: "POST", body: {} }),
  arreter: (type, id) => call("agent", `/${type}/${id}/arreter`, { method: "POST", body: {} }),
  // Livrables à la demande (27/11/2026) : mail rédigé, geste « envoyer » ou « annuler-envoi ».
  mail: (n, geste) => call("agent", `/mail/${n}/${geste}`, { method: "POST", body: {} }),
  // Panneau Agents (31/12/2026) : travaux de tous les fils ; quoi « lu » (fil affiché) ou « vu » (« C'est vu »).
  travaux: () => call("agent", "/travaux"),
  marquerTravail: (quoi, { type, id, jusqua }) => call("agent", `/travaux/${quoi}`, { method: "POST", body: { type, id, jusqua } }),
  // Éditeur des mails et livrables (30/11/2026).
  edition: {
    mail: (q) => call("agent", `/edition/mail?${new URLSearchParams(q)}`),
    enregistrerMail: (body) => call("agent", "/edition/mail", { method: "POST", body }),
    livrables: (tache) => call("agent", `/edition/livrables/${tache}`),
    enregistrerLivrable: (tache, bloc, body) => call("agent", `/edition/livrable/${tache}/${bloc}`, { method: "POST", body }),
    annulerLivrable: (tache, body) => call("agent", `/edition/livrable/${tache}/annuler`, { method: "POST", body }),
    reformuler: (body) => call("agent", "/edition/reformuler", { method: "POST", body }),
  },
};

// Miroir de Notion (lot M) : relecture des pages modifiées dans Notion, à la demande (Actualiser).
export const miroirApi = {
  sync: () => call("miroir", "/sync", { method: "POST", body: { mode: "incrementale", attendre: true } }),
  etat: () => call("miroir", "/etat"),
};

// Activités planifiées, lot A (08/12/2026) : rappels datés posés sur une fiche (base Notion « Activités »).
export const activitesApi = {
  /** q : { filtre: "echues,jour" } | { fiche: "<type>:<id>" } | { fil: "<id Gmail>" } ; rien : toutes les ouvertes. */
  list: (q = {}) => { const p = new URLSearchParams(Object.entries(q).filter(([, v]) => v)); return call("activites", p.toString() ? `?${p}` : ""); },
  get: (id, frais = false) => call("activites", `/${id}${frais ? "?frais=1" : ""}`),
  create: (body) => call("activites", "", { method: "POST", body }),
  patch: (id, body) => call("activites", `/${id}`, { method: "PATCH", body }),
  /**
   * Correction depuis la fiche (14/12/2026). changes : { "Activité"?, "Type"?, "Échéance"?, "Note"?, "Résultat"? } ;
   * avant : textes affichés de la Note et du Résultat (contrôle de conflit). Réponse : { activite, precedent, noms }.
   */
  modifier: (id, changes, avant) => call("activites", `/${id}`, { method: "PATCH", body: avant ? { changes, avant } : { changes } }),
  // Depuis le 15/12/2026, changes accepte aussi "Lien source" (https, vide permis) et les liens "Contacts",
  // "Pistes/Opportunités", "Projets", "Tâche", "Échange" : { add: [id], remove: [id] }. precedent en donne l'inverse.
  /** Fiches proposées au sélecteur « + Lien » (15/12/2026). type : contact, piste, projet, tache, echange. */
  choix: (type) => call("activites", `/choix?type=${encodeURIComponent(type)}`),
  /** Bascule ou sous-page du corps de la page, lue à la demande. */
  detailBloc: (id, bloc) => call("activites", `/${id}/detail/${bloc}`),
  verifier: (force = false) => call("activites", "/verifier-retours", { method: "POST", body: { force } }),
  /** Lot B (08/12/2026) : tâches TO DO Relance ouvertes converties en activités. mode : "essai" (rien n'est écrit) ou "reel". */
  convertir: (mode) => call("activites", "/convertir-relances", { method: "POST", body: { mode } }),
};

/** Index léger des projets (id, nom, état), partagé par les vues, chargé une fois. */
let projetsIdx = null;
export function projetsIndex() {
  if (!projetsIdx) projetsIdx = todoApi.schema().then((r) => r.projets || []).catch((e) => { projetsIdx = null; throw e; });
  return projetsIdx;
}

// Lot 5a : Ma journée et Vue d'ensemble (lecture seule, miroir), Journal de bord.
export const journeeApi = {
  get: () => call("journee"),
  ensemble: () => call("journee", "/ensemble"),
  // Ma journée bâtie sur le brief du matin (28/11/2026) : brief du jour (ou ?id=), gestes des lignes sans tâche.
  brief: (id, frais = false) => call("journee", `/brief${id || frais ? "?" + [id ? `id=${encodeURIComponent(id)}` : "", frais ? "frais=1" : ""].filter(Boolean).join("&") : ""}`),
  cocher: (brief, ligne, coche) => call("journee", `/brief/${brief}/lignes/${ligne}`, { method: "POST", body: { coche } }),
  tacheLigne: (brief, ligne, values) => call("journee", `/brief/${brief}/lignes/${ligne}/tache`, { method: "POST", body: { values } }),
  commenterLigne: (brief, ligne, texte) => call("journee", `/brief/${brief}/lignes/${ligne}/commentaire`, { method: "POST", body: { texte } }),
  // Santé des automates (01/12/2026) : état de chaque tâche programmée, lu dans le miroir (lecture seule).
  sante: () => call("journee", "/sante"),
};

export const journalApi = {
  list: (depuis) => call("journal", depuis ? `?depuis=${encodeURIComponent(depuis)}` : ""),
  get: (id) => call("journal", `/${id}`),
  rattacher: (id, changes) => call("journal", `/${id}`, { method: "PATCH", body: { changes } }),
  action: (id, values) => call("journal", `/${id}/action`, { method: "POST", body: { values } }),
  // Compte rendu (corps de la page Notion, lu à la demande) et bloc replié (transcript, sous-page).
  contenu: (id, frais = false) => call("journal", `/${id}/contenu${frais ? "?frais=1" : ""}`),
  bloc: (id, bloc) => call("journal", `/${id}/contenu/${bloc}`),
  initiatives: () => call("journal", "/initiatives"),
  // Préparer une réunion (04/12/2026) : cartes Prépa, choix du formulaire, création, texte de préparation.
  preparations: (depuis) => call("journal", `/preparations${depuis ? `?depuis=${encodeURIComponent(depuis)}` : ""}`),
  choix: (contact) => call("journal", `/choix${contact ? `?contact=${encodeURIComponent(contact)}` : ""}`),
  preparer: (values) => call("journal", "/preparation", { method: "POST", body: values }),
  preparation: (id) => call("journal", `/${id}/preparation`),
  ecrirePreparation: (id, texte, avant) => call("journal", `/${id}/preparation`, { method: "PUT", body: { texte, avant } }),
};

// Lot 5b : liaison Google (google-auth) et lectures Gmail et Agenda (google), chargées à part de chaque bloc :
// une panne de Google n'empêche pas le reste de la page de s'afficher.
export const googleAuthApi = {
  etat: () => call("google-auth", "/etat"),
  debut: (retour) => call("google-auth", "/debut", { method: "POST", body: { retour } }),
  delier: () => call("google-auth", "/delier", { method: "POST", body: {} }),
};
export const googleApi = {
  // jours (07/12/2026) : 3 par défaut (Ma journée), 14 pour « À venir » du Journal. Agenda principal et agenda P&C.
  // du (07/12/2026, écran Agenda) : premier jour lu, AAAA-MM-JJ (aujourd'hui par défaut, 8 semaines autour au plus).
  agenda: (frais = false, jours = null, du = null) => { const q = [du ? `du=${du}` : "", jours ? `jours=${jours}` : "", frais ? "frais=1" : ""].filter(Boolean).join("&"); return call("google", `/agenda${q ? "?" + q : ""}`); },
  aTraiter: (frais = false) => call("google", `/a-traiter${frais ? "?frais=1" : ""}`),
  contact: (id) => call("google", `/echanges?contact=${encodeURIComponent(id)}`),
  journal: (depuis) => call("google", `/echanges${depuis ? `?depuis=${encodeURIComponent(depuis)}` : ""}`),
  // Rédaction (27/11/2026) : opérations internes, sans bouton dans l'interface (livrables à la demande, essai réel).
  creerBrouillon: (b) => call("google", "/brouillons", { method: "POST", body: b }),
  envoyerBrouillon: (id) => call("google", `/brouillons/${encodeURIComponent(id)}/envoyer`, { method: "POST", body: {} }),
  // Fiche mail (07/12/2026) : fil lu à la demande dans Gmail, Ignorer et Rétablir (Annuler).
  fil: (id, frais = false) => call("google", `/fils/${encodeURIComponent(id)}${frais ? "?frais=1" : ""}`),
  ignorer: (id) => call("google", `/fils/${encodeURIComponent(id)}/ignorer`, { method: "POST", body: {} }),
  retablir: (id) => call("google", `/fils/${encodeURIComponent(id)}/retablir`, { method: "POST", body: {} }),
};

// Préférences de l'utilisateur gardées dans le cockpit (28/11/2026) : menu du téléphone.
export const reglagesApi = {
  preferences: () => call("reglages", "/preferences"),
  enregistrer: (cle, valeur) => call("reglages", `/preferences/${encodeURIComponent(cle)}`, { method: "POST", body: { valeur } }),
  // Plafond mensuel des agents et dépense du mois (30/11/2026).
  agents: () => call("reglages", "/agents"),
};

// Pilotage, plan de charge (11/12/2026) : charge d'une fenêtre (9, 12 ou 18 mois), écriture d'une case.
export const pilotageApi = {
  charge: (debut, mois) => call("pilotage", `/charge?debut=${encodeURIComponent(debut)}&mois=${encodeURIComponent(mois)}`),
  ecrire: (body) => call("pilotage", "/charge", { method: "PUT", body }),
  // Pilotage P3 (11/12/2026) : onglet Commercial.
  commercial: (debut, mois) => call("pilotage", `/commercial?debut=${encodeURIComponent(debut)}&mois=${encodeURIComponent(mois)}`),
};

// Notifications des activités du jour sur le téléphone (09/12/2026).
export const notificationsApi = {
  clePublique: () => call("notifications", "/cle-publique"),
  etat: (endpoint) => call("notifications", `/etat${endpoint ? `?endpoint=${encodeURIComponent(endpoint)}` : ""}`),
  abonner: (b) => call("notifications", "/abonnement", { method: "POST", body: b }),
  desabonner: (endpoint) => call("notifications", "/abonnement", { method: "DELETE", body: { endpoint } }),
  essai: (endpoint) => call("notifications", "/essai", { method: "POST", body: { endpoint } }),
};
