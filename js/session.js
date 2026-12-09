// Session Supabase : connexion par lien magique, réservée à l'adresse autorisée.
import { createClient } from "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.49.4/+esm";
import { SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, ALLOWED_EMAIL } from "../config.js";

// Le lien du mail d'invitation (et de confirmation) revient avec les jetons dans le fragment
// de l'adresse (#access_token=…&refresh_token=…&type=invite). supabase-js, réglé en PKCE pour
// les liens magiques, refuse ce format : on récupère ces jetons nous-mêmes avant de créer le
// client, et on les retire de l'adresse pour qu'ils ne restent ni à l'écran ni dans l'historique.
const hash = new URLSearchParams(location.hash.slice(1));
const urlTokens = hash.get("access_token") && hash.get("refresh_token")
  ? { access_token: hash.get("access_token"), refresh_token: hash.get("refresh_token"), type: hash.get("type") }
  : null;
if (urlTokens) history.replaceState(null, "", location.pathname + location.search);

// Session gardée malgré un ancien lien de connexion (09/12/2026). Sur Android, l'appli installée est relancée (ou
// restaurée depuis les applis récentes) sur l'adresse d'origine du lien magique, avec ?code=… déjà consommé.
// supabase-js (detectSessionInUrl) tentait l'échange, le serveur répondait flow_state_not_found, et supabase-js
// effaçait alors la session valide enregistrée. Le code est donc lu ici, retiré tout de suite de l'adresse, et
// traité par consumeUrlTokens() : ignoré si une session est enregistrée, échangé une seule fois sinon.
const query = new URLSearchParams(location.search);
const urlCode = query.get("code");
if (query.has("code")) {
  query.delete("code");
  const q = query.toString();
  history.replaceState(history.state, "", location.pathname + (q ? `?${q}` : "") + location.hash);
}

export const supabase = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
  auth: { flowType: "pkce", detectSessionInUrl: false, persistSession: true, autoRefreshToken: true },
});

// Chrome (Android) peut vider le stockage d'une appli installée quand la place manque : on demande un stockage
// persistant, sans attendre ni rien bloquer.
try { navigator.storage?.persist?.()?.catch?.(() => { /* refus sans conséquence */ }); } catch { /* idem */ }

/** Derniers codes de lien déjà tentés (clé hors préfixe sb-, gardée à la déconnexion) : jamais retentés. */
const CLE_CODES = "cockpit-codes-tentes";
const codesTentes = () => {
  try { const v = JSON.parse(localStorage.getItem(CLE_CODES) || "[]"); return Array.isArray(v) ? v : []; } catch { return []; }
};
const noterCode = (code, garder = true) => {
  try {
    const l = codesTentes().filter((c) => c !== code);
    if (garder) l.push(code);
    localStorage.setItem(CLE_CODES, JSON.stringify(l.slice(-20)));
  } catch { /* stockage indisponible */ }
};

/**
 * Efface la clé code_verifier de supabase-js après une connexion réussie : aucun échange de code ne peut plus être
 * retenté avec elle.
 */
function effacerVerifieur() {
  try { localStorage.removeItem(`${supabase.auth.storageKey}-code-verifier`); } catch { /* stockage indisponible */ }
}

/**
 * Ouvre la session à partir de l'adresse de lancement : jetons d'un lien d'invitation, ou ?code= d'un lien magique.
 * Un code n'est échangé que sans session enregistrée et s'il n'a jamais été tenté ; un échec ne touche à rien.
 */
export async function consumeUrlTokens() {
  if (urlTokens) {
    const { data, error } = await supabase.auth.setSession(urlTokens);
    if (error) throw new Error("Lien d'invitation invalide ou expiré.");
    effacerVerifieur();
    return data.session;
  }
  if (!urlCode || sessionEnregistree() || codesTentes().includes(urlCode)) return null;
  noterCode(urlCode);
  let r;
  try { r = await supabase.auth.exchangeCodeForSession(urlCode); }
  catch (e) { r = { error: e }; }
  if (r.data?.session) { effacerVerifieur(); return r.data.session; }
  if (erreurReseau(r.error)) {
    noterCode(urlCode, false); // code jamais parvenu au serveur : il pourra être tenté au prochain lancement
    throw new Error("Pas de réseau pour ouvrir le lien de connexion : réessaie dès que le réseau est là.");
  }
  throw new Error("Ce lien a expiré ou a déjà servi, demande un nouveau lien.");
}

/**
 * Adresse de base de la page, calculée depuis l'adresse courante : dossier de la page, sans
 * fichier, requête ni ancre. Fonctionne à la racine d'un domaine (https://cockpit.roseausi.fr/)
 * comme sous un sous-chemin (https://….github.io/cockpit-roseausi-web/) ou en local.
 */
export const appBaseUrl = () => new URL("./", location.href).href;

export const isAllowed = (email) => (email || "").trim().toLowerCase() === ALLOWED_EMAIL;

export async function sendMagicLink(email) {
  const e = (email || "").trim().toLowerCase();
  if (!isAllowed(e)) throw new Error("Cette adresse n'est pas autorisée à utiliser le cockpit.");
  const { error } = await supabase.auth.signInWithOtp({
    email: e,
    // Pas de création de compte depuis la page : seul le compte créé dans Supabase peut se connecter.
    options: { shouldCreateUser: false, emailRedirectTo: appBaseUrl() },
  });
  if (error) throw new Error(otpMessage(error));
}

/**
 * Appli installée (28/11/2026) : sur iPhone, le lien du mail s'ouvre dans Safari, qui n'a pas le stockage de
 * l'appli. Jean-Baptiste copie le lien et le colle dans l'appli : on en lit le jeton à usage unique et on le
 * vérifie auprès de Supabase Auth (verifyOtp), sans quitter l'appli. Seul un lien de vérification de ce projet
 * Supabase est accepté.
 */
export async function connexionParLien(lien) {
  let u;
  try { u = new URL(String(lien || "").trim()); } catch { throw new Error("Ce n'est pas un lien : copie le lien du mail en entier."); }
  if (u.origin !== new URL(SUPABASE_URL).origin || u.pathname !== "/auth/v1/verify" || !u.searchParams.get("token")) {
    throw new Error("Ce lien n'est pas un lien de connexion du cockpit.");
  }
  const type = u.searchParams.get("type") === "invite" ? "invite" : "magiclink";
  const { data, error } = await supabase.auth.verifyOtp({ token_hash: u.searchParams.get("token"), type });
  if (error) throw new Error(/expired|invalid/i.test(error.message || "") ? "Ce lien a expiré ou a déjà servi : demande un nouveau lien." : "Connexion impossible : " + error.message);
  effacerVerifieur();
  return data.session;
}

// Traduction des erreurs d'envoi de lien, d'après le code renvoyé par Supabase Auth.
function otpMessage(error) {
  const code = error.code || "";
  const msg = error.message || "";
  // Supabase traite un compte invité mais jamais confirmé comme une nouvelle inscription :
  // avec les inscriptions désactivées, il répond « signup_disabled » même si le compte existe.
  if (code === "signup_disabled" || /signups not allowed/i.test(msg)) {
    return "Ton compte existe mais n'est pas encore confirmé. Clique sur le lien du mail d'invitation Supabase "
      + "(avec cette page lancée sur http://localhost:8080), ou renvoie une invitation depuis Authentication › Users.";
  }
  if (code === "over_email_send_rate_limit" || code === "over_request_rate_limit" || /rate limit|security purposes|seconds/i.test(msg)) {
    return "Trop de demandes de lien, attends quelques minutes avant de réessayer.";
  }
  if (code === "otp_disabled" || code === "email_provider_disabled") return "La connexion par mail est désactivée dans Supabase.";
  if (code === "user_not_found") return "Aucun compte pour cette adresse dans Supabase.";
  return "Envoi du lien impossible : " + msg + (code ? ` (${code})` : "");
}

export async function currentSession() {
  return (await lireSession()).session;
}

// Session persistante sur téléphone (08/12/2026). Sur iPhone, iOS gèle l'appli en arrière-plan : le renouvellement
// automatique de supabase-js ne tourne plus et le jeton d'accès (1 h) expire. Au retour, un 401 ou une panne réseau ne
// doit plus jamais faire perdre la session : on renouvelle, on rejoue, et on ne déconnecte (localement) que si le
// serveur refuse le renouvellement.

/** Échec réseau de supabase-js (renouvellement impossible faute de réseau, session gardée). */
const erreurReseau = (e) => e?.name === "AuthRetryableFetchError";

/** Une session est-elle enregistrée dans ce navigateur (clé sb-…-auth-token), même non renouvelable pour l'instant ? */
export function sessionEnregistree() {
  try {
    const v = JSON.parse(localStorage.getItem(supabase.auth.storageKey) || "null");
    return !!(v && (v.refresh_token || v.currentSession?.refresh_token));
  } catch { return false; }
}

/**
 * Session en cours, et la raison de son absence : { session, reseau }. reseau vaut true quand une session est
 * enregistrée mais que son renouvellement a échoué faute de réseau : il ne faut pas afficher l'écran de connexion.
 */
export async function lireSession() {
  let r;
  try { r = await supabase.auth.getSession(); }
  catch (e) { return { session: null, reseau: erreurReseau(e) && sessionEnregistree() }; }
  const session = r.data?.session ?? null;
  if (session) return { session, reseau: false };
  return { session: null, reseau: (erreurReseau(r.error) || navigator.onLine === false) && sessionEnregistree() };
}

/** Résultat du renouvellement en cours, partagé par tous les appels qui le demandent en même temps. */
let renouvellement = null;

/**
 * Renouvelle la session une seule fois pour tous les appels en attente. Rend { session } si le serveur a donné un
 * nouveau jeton, { reseau: true } si le réseau a manqué (session gardée), { refus: true } si le serveur a refusé
 * (session révoquée, utilisateur supprimé, jeton de renouvellement invalide).
 * jetonUtilise : jeton refusé par la fonction ; s'il a déjà été remplacé (un autre appel a renouvelé), on rend la
 * session à jour sans renouveler une seconde fois.
 */
export function renouvelerSession(jetonUtilise = null) {
  if (renouvellement) return renouvellement;
  renouvellement = (async () => {
    if (jetonUtilise) {
      const { session, reseau } = await lireSession();
      if (reseau) return { reseau: true };
      if (!session) return { refus: true };
      if (session.access_token !== jetonUtilise) return { session };
    }
    let r;
    try { r = await supabase.auth.refreshSession(); }
    catch (e) { return erreurReseau(e) ? { reseau: true } : { refus: true }; }
    if (r.data?.session) return { session: r.data.session };
    if (erreurReseau(r.error)) return { reseau: true };
    return { refus: true };
  })().finally(() => { renouvellement = null; });
  return renouvellement;
}

/**
 * Session prête pour un appel : le jeton est renouvelé d'abord s'il expire dans moins de 60 s. Rend
 * { session } ou { reseau: true } ou { session: null } (pas de session).
 */
export async function sessionPourAppel() {
  const lu = await lireSession();
  if (!lu.session) return lu;
  const reste = (lu.session.expires_at ?? Infinity) * 1000 - Date.now();
  if (reste >= 60_000) return lu;
  const r = await renouvelerSession();
  if (r.session) return { session: r.session, reseau: false };
  return { session: null, reseau: !!r.reseau };
}

/**
 * Déconnexion forcée (session devenue invalide côté serveur) : locale seulement. Aucun appel au serveur, la session
 * n'est pas révoquée (elle l'est déjà, ou le serveur l'a refusée) ; le navigateur l'oublie et la page est prévenue.
 */
export function deconnexionLocale(raison = "renouvellement refusé") {
  noterPerte(raison);
  try {
    for (const k of Object.keys(localStorage)) if (k.startsWith("sb-")) localStorage.removeItem(k);
  } catch { /* stockage indisponible */ }
  authListeners.forEach((cb) => cb(null, "SIGNED_OUT"));
}

/**
 * Réveil de l'appli : Supabase recommande de piloter soi-même le renouvellement automatique là où les minuteurs
 * sont gelés (appli installée sur iPhone). Il reprend quand la page redevient visible (visibilitychange, pageshow) et
 * s'arrête quand elle est cachée.
 */
export function suivreReveil(auReveil) {
  const auto = (marche) => {
    try { (marche ? supabase.auth.startAutoRefresh?.() : supabase.auth.stopAutoRefresh?.())?.catch?.(() => { /* reprise au prochain réveil */ }); }
    catch { /* idem */ }
  };
  const reveil = () => {
    if (document.visibilityState === "hidden") return;
    auto(true);
    auReveil?.();
  };
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") auto(false); else reveil(); });
  window.addEventListener("pageshow", reveil);
  if (document.visibilityState !== "hidden") auto(true);
}

/**
 * Trace locale de la dernière perte de session (09/12/2026) : { date, raison }, dans la clé cockpit-perte-session
 * (hors préfixe sb-, gardée à la déconnexion). Rien n'est envoyé au serveur. Depuis la console :
 *   JSON.parse(localStorage.getItem("cockpit-perte-session"))
 */
const CLE_PERTE = "cockpit-perte-session";
let perteNotee = 0;
function noterPerte(raison) {
  perteNotee = Date.now();
  try { localStorage.setItem(CLE_PERTE, JSON.stringify({ date: new Date().toISOString(), raison })); } catch { /* stockage indisponible */ }
}
// Session effacée par supabase-js lui-même (sans passer par la page) : tracée aussi.
supabase.auth.onAuthStateChange((evt) => {
  if (evt === "SIGNED_OUT" && Date.now() - perteNotee > 2000) noterPerte("effacée par supabase-js");
});

// Écouteurs de session, prévenus aussi quand la déconnexion est forcée côté page.
const authListeners = new Set();

/**
 * Déconnexion qui aboutit toujours. supabase-js abandonne la déconnexion quand la session
 * enregistrée ne peut plus être rafraîchie (session révoquée ou expirée côté serveur) : il
 * renvoie une erreur sans rien effacer, et la page reste bloquée sur « Session expirée ».
 * Dans ce cas on efface nous-mêmes la session du navigateur et on prévient la page.
 * Réservée au bouton Se déconnecter et à l'adresse non autorisée : elle révoque la session côté serveur.
 */
export async function signOut(raison = "bouton Se déconnecter") {
  noterPerte(raison);
  try {
    const { error } = await supabase.auth.signOut();
    if (!error) return;
  } catch { /* on passe à l'effacement local */ }
  try { await supabase.auth.signOut({ scope: "local" }); } catch { /* idem */ }
  try {
    for (const k of Object.keys(localStorage)) if (k.startsWith("sb-")) localStorage.removeItem(k);
  } catch { /* stockage indisponible */ }
  authListeners.forEach((cb) => cb(null, "SIGNED_OUT"));
}

/** cb(session, évènement) : évènement de supabase-js (INITIAL_SESSION, SIGNED_IN, TOKEN_REFRESHED, SIGNED_OUT…). */
export const onAuth = (cb) => {
  authListeners.add(cb);
  return supabase.auth.onAuthStateChange((evt, session) => cb(session, evt));
};
