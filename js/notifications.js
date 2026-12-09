// Notifications des activités du jour sur le téléphone (09/12/2026, branche notifications-activites-2026-12-09).
// Rubrique « Notifications » des Réglages : « Activer sur cet appareil » demande l'autorisation du navigateur, abonne
// l'appareil (pushManager.subscribe avec la clé publique VAPID de la fonction notifications) et enregistre
// l'abonnement. Ensuite, état, « Envoyer un essai » et « Désactiver ». Du lundi au vendredi à 7h30, la fonction envoie
// une notification par activité À faire du jour ; un toucher ouvre #/activites/<id> (sw.js).
import { notificationsApi } from "./api.js";
import { esc, ic, toast } from "./ui.js";
import { estIOS, enAppli } from "./appli.js";

const N = { etat: null, err: null, busy: false, msg: null, sub: null };
let hote = null;

/** Le navigateur sait-il recevoir des notifications poussées ? */
export const pris = () => typeof window !== "undefined" && "serviceWorker" in navigator && "PushManager" in window && "Notification" in window && window.isSecureContext;
const permission = () => { try { return Notification.permission; } catch { return "default"; } };

/** Enregistrement du service worker (null s'il n'y en a pas, par exemple dans le banc). */
async function enregistrement() {
  try {
    const r = await navigator.serviceWorker.getRegistration("./");
    if (r) return r;
  } catch { /* indisponible */ }
  return Promise.race([navigator.serviceWorker.ready, new Promise((ok) => setTimeout(() => ok(null), 4000))]);
}
async function abonnementLocal() {
  const r = await enregistrement();
  try { return r ? await r.pushManager.getSubscription() : null; } catch { return null; }
}
/** Clé base64url → octets (applicationServerKey). */
function octets(b64) {
  const t = b64.replace(/-/g, "+").replace(/_/g, "/");
  const bin = atob(t + "=".repeat((4 - (t.length % 4)) % 4));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}
const versJson = (s) => (typeof s?.toJSON === "function" ? s.toJSON() : s);
const jm = (iso) => { if (!iso) return ""; const d = new Date(iso); return isNaN(d) ? "" : d.toLocaleDateString("fr-FR", { day: "2-digit", month: "2-digit", timeZone: "Europe/Paris" }); };

const AIDE_REFUS = "Les notifications du Cockpit sont bloquées sur cet appareil. Sur Android, ouvre Paramètres, Applications, Cockpit (ou Chrome), Notifications, et autorise-les. Reviens ensuite ici et touche Activer.";

async function charger() {
  if (!pris()) { dessiner(); return; }
  N.sub = await abonnementLocal();
  try { N.etat = await notificationsApi.etat(N.sub?.endpoint || null); N.err = null; }
  catch (e) { N.err = e.message; }
  dessiner();
}

/** État affiché : non_pris, refuse, non_configure, active, non_active. */
export function etatAffiche({ pris: p, permission: perm, etat, sub }) {
  if (!p) return "non_pris";
  if (perm === "denied") return "refuse";
  if (etat && !etat.configure) return "non_configure";
  if (sub && etat?.cetAppareil?.actif && perm === "granted") return "active";
  return "non_active";
}

function dessiner() {
  if (!hote?.isConnected) return;
  const st = etatAffiche({ pris: pris(), permission: pris() ? permission() : "default", etat: N.etat, sub: N.sub });
  const chip = st === "active" ? `<span class="chip c-good">Activées</span>` : st === "refuse" ? `<span class="chip c-crit">Bloquées</span>` : `<span class="chip dash">Non activées</span>`;
  const b = N.busy ? "disabled" : "";
  let corps;
  if (N.err && st !== "non_pris" && st !== "refuse") {
    corps = `<div class="banner">${ic("alert", "ic-sm")}<span>${esc(N.err)} <button class="lnk" type="button" data-nt="relire">Réessayer</button></span></div>`;
  } else if (st === "non_pris") {
    corps = estIOS && !enAppli()
      ? `<p data-nt-etat="non_pris">Sur iPhone, installe d'abord le cockpit sur l'écran d'accueil (carte Appli plus bas), puis ouvre-le depuis son icône pour activer les notifications.</p>`
      : `<p data-nt-etat="non_pris">Ce navigateur ne sait pas recevoir les notifications du cockpit. Sur Android, ouvre le cockpit dans Chrome ou depuis son icône.</p>`;
  } else if (st === "refuse") {
    corps = `<div class="banner" data-nt-etat="refuse">${ic("alert", "ic-sm")}<span>${esc(AIDE_REFUS)}</span></div>
      <p style="margin-top:10px"><button class="btn" type="button" data-nt="relire" ${b}>${ic("refresh", "ic-sm")}J'ai autorisé, vérifier</button></p>`;
  } else if (!N.etat) {
    corps = `<p class="empty">Lecture de l'état…</p>`;
  } else if (st === "non_configure") {
    corps = `<p data-nt-etat="non_configure">Les clés de notification ne sont pas encore en place côté cockpit (secrets VAPID, voir le README).</p>`;
  } else if (st === "active") {
    const a = N.etat.cetAppareil;
    corps = `<p data-nt-etat="active">Activées sur cet appareil, depuis le ${esc(jm(a.depuis))}.</p>
      <p class="small muted">${esc(N.etat.horaire)}, une notification par activité à faire du jour. Un toucher ouvre l'activité.</p>
      ${a.derniereErreur && a.dernierEchec ? `<p class="small muted">Dernier échec le ${esc(jm(a.dernierEchec))}.</p>` : ""}
      <p style="margin-top:10px;display:flex;gap:8px;flex-wrap:wrap"><button class="btn pri" type="button" data-nt="essai" ${b}>${ic("check", "ic-sm")}Envoyer un essai</button><button class="btn" type="button" data-nt="desactiver" ${b}>${ic("close", "ic-sm")}Désactiver</button></p>`;
  } else {
    corps = `<p data-nt-etat="non_active">${esc(N.etat.horaire)}, une notification par activité à faire du jour, sur cet appareil. Un toucher ouvre l'activité.</p>
      <p style="margin-top:10px"><button class="btn pri" type="button" data-nt="activer" ${b}>${ic("check", "ic-sm")}${N.busy ? "Activation…" : "Activer sur cet appareil"}</button></p>`;
  }
  hote.innerHTML = `<section class="card" id="carte-notifications" style="margin-top:14px"><div class="card-h"><h2>Notifications</h2>${chip}</div>
    ${corps}
    ${N.msg ? `<p class="small" role="status" data-nt-msg style="margin-top:8px">${esc(N.msg)}</p>` : ""}
    <p class="small muted" style="margin-top:10px">Chaque notification porte le type, le titre de l'activité et la fiche liée. Rien d'autre ne part sur le téléphone.</p></section>`;
}

async function activer() {
  N.busy = true; N.msg = null; dessiner();
  try {
    const perm = await Notification.requestPermission();
    if (perm !== "granted") { N.msg = perm === "denied" ? null : "Autorisation non donnée, rien n'a été activé."; return; }
    const reg = await enregistrement();
    if (!reg) { N.msg = "Le cockpit n'est pas encore prêt sur cet appareil. Recharge la page puis réessaie."; return; }
    const { cle } = await notificationsApi.clePublique();
    let sub = await reg.pushManager.getSubscription();
    if (sub && cle && sub.options?.applicationServerKey) {
      // Abonnement fait avec une autre clé : on le remplace.
      const k = new Uint8Array(sub.options.applicationServerKey), c = octets(cle);
      if (k.length !== c.length || k.some((x, i) => x !== c[i])) { await sub.unsubscribe().catch(() => {}); sub = null; }
    }
    if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: octets(cle) });
    const j = versJson(sub);
    N.etat = await notificationsApi.abonner({ endpoint: j.endpoint, keys: j.keys, appareil: navigator.userAgent });
    N.sub = sub;
    toast("Notifications activées sur cet appareil.");
  } catch (e) {
    N.msg = `Activation impossible (${e.message || e}).`;
  } finally { N.busy = false; dessiner(); }
}

async function essai() {
  N.busy = true; N.msg = null; dessiner();
  try { await notificationsApi.essai(N.sub.endpoint); N.msg = "Essai envoyé. La notification arrive dans quelques secondes."; }
  catch (e) { N.msg = e.message; if (e.code === "expire" || e.code === "inconnu") await charger(); }
  finally { N.busy = false; dessiner(); }
}

async function desactiver() {
  N.busy = true; N.msg = null; dessiner();
  try {
    const endpoint = N.sub?.endpoint;
    if (endpoint) await notificationsApi.desabonner(endpoint);
    await N.sub?.unsubscribe?.().catch(() => {});
    N.sub = null;
    if (N.etat) N.etat = { ...N.etat, cetAppareil: null };
    toast("Notifications désactivées sur cet appareil.");
  } catch (e) { N.msg = e.message; }
  finally { N.busy = false; dessiner(); }
}

/** Monte la rubrique « Notifications » dans Réglages. */
export function monterCarteNotifications(el) {
  hote = el; N.msg = null;
  el.addEventListener("click", (e) => {
    const t = e.target.closest("[data-nt]");
    if (!t || N.busy) return;
    const a = t.dataset.nt;
    if (a === "activer") activer();
    else if (a === "essai") essai();
    else if (a === "desactiver") desactiver();
    else if (a === "relire") charger();
  });
  dessiner();
  charger();
}

// Le service worker demande d'aller sur une activité quand navigate() lui est refusé (toucher sur une notification).
if (typeof navigator !== "undefined" && navigator.serviceWorker) {
  navigator.serviceWorker.addEventListener("message", (e) => {
    const m = e.data || {};
    if (m.type !== "aller" || typeof m.url !== "string") return;
    try {
      const u = new URL(m.url, location.href);
      if (u.origin === location.origin && u.hash) location.hash = u.hash;
    } catch { /* adresse illisible */ }
  });
}
